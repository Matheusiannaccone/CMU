# Google Analytics — testes E2E locais

## Funcionamento confirmado no código

`public/firebase/analytics.js` é o ponto único de Analytics. Seleciona a propriedade Development em localhost, carrega o Firebase SDK 11.0.1, define o contexto antes da tag e mantém `send_page_view: true`. Não há um `page_view` manual. `trackEvent()` aceita somente eventos e parâmetros autorizados, descarta campos extras e bloqueia parâmetros obrigatórios inválidos. A oposição impede inicialização e novos eventos; sua aplicação também tenta remover cookies acessíveis.

As análises implementadas abrangem:

- Aquisição, páginas e navegação: contexto fixo das oito páginas, inclusive 404; links de cabeçalho, menu, rodapé e troca entre formulários. Origem orgânica, social, links externos agrupados e campanhas aprovadas. Primeira visita, sessão, dispositivo, navegador e engajamento usam os recursos nativos do GA4.
- Calculadora: início, adição/remoção concluída de matéria, primeiro uso válido de cada campo AC1/AC2/AF/AG/AS, AS vantajosa, cálculo de AF com meta padrão/personalizada e falha na leitura da configuração. Não envia notas, matérias ou valores de meta.
- Personalização: mudanças entre os oito temas e modos claro/escuro. Restaurar uma preferência automaticamente não gera mudança.
- Conversão: início/tentativa/validação/resultado de cadastro, início/tentativa/resultado de login, troca entre páginas de autenticação, saída e falha de saída, tentativa de salvar e bloqueio anônimo, salvamento confirmado e classificação `first_save`/`update_existing`, tentativa/resultado de atualização do perfil e mudança da preferência de média sem o valor.
- Qualidade: recuperação da 404, falhas classificadas do reCAPTCHA, permissão Firestore, rede e erros nativos de JavaScript que interrompem ações. Não existe captura global indiscriminada de erros.
- Desempenho: `duration_ms` em login, falha de login, salvamento confirmado e carregamento de semestre com sucesso/falha. Usa `performance.now()`, mínimo de 100 ms e arredondamento em intervalos de 100 ms.

O catálogo atual contém **44 eventos personalizados**. As cinco jornadas históricas preservam a cobertura dos 34 eventos originais. A jornada da Etapa 6 acrescenta interesse, limites, criação manual e automática, origem do carregamento, modalidades e resultado do salvamento. A jornada da Etapa 6.1 verifica os cinco eventos de identificação de semestres antigos, os três valores de `migration_source`, a falha de comunicação e a oposição à coleta. Consulte a [referência técnica](Google-Analytics-Referencia-Tecnica.md) e o [roteiro da Etapa 6.1](CMU-Etapa-6.1-Validacao.md).

## Jornadas históricas e Etapa 6

Cada teste recebe um contexto novo do navegador, com armazenamento e cookies isolados. As segundas abas das jornadas 1 e da Etapa 6 representam outros clientes da mesma pessoa. A jornada adicional usa uma resposta perdida após uma gravação no emulador para conferir a confirmação idempotente e uma lista de semestres desatualizada para observar a recusa do 21º.

| Pessoa | Cadastro | Jornada |
| --- | --- | --- |
| 1 | Sim | Usa todos os 34 eventos, incluindo caminhos de falha controlada, calculadora completa, temas, perfil, salvamento/atualização/recarga, login, saída, 404 e oposição/reativação. |
| 2 | Sim | Chega por busca orgânica, cadastra, calcula sem AS e salva uma vez; não muda perfil ou tema. |
| 3 | Sim | Chega por rede social, cadastra e sai sem calcular ou salvar. |
| 4 | Não | Chega por link externo, usa calculadora, AS e AF, tenta salvar e recebe o bloqueio anônimo. |
| 5 | Não | Chega com campanha rejeitada, navega pelas páginas institucionais, começa o cadastro e sai sem submeter. |

## Execução

Pré-requisitos: Node conforme o projeto, dependências de desenvolvimento e de Functions já instaladas, Chrome instalado, Java compatível com Firebase Emulator Suite e acesso de leitura aos scripts oficiais do Firebase e Google Tag.

Em um terminal, inicie o ambiente Development na raiz do repositório, caso ele ainda não esteja ativo:

```powershell
firebase emulators:start --only 'auth,firestore,functions,hosting' --project testes-3f44e
```

Em outro terminal:

```powershell
npm run test:e2e:analytics
```

A configuração dedicada `playwright.analytics.config.js` não usa o `globalSetup` da suíte funcional preexistente, que limpa integralmente outro projeto nos emuladores. Aqui não há limpeza global: somente as contas sintéticas criadas pela própria jornada e seus documentos são removidos ao final, inclusive após falhas. O projeto do Admin SDK fica fixo em `testes-3f44e`, com endpoints de Auth e Firestore fixos em loopback. Os testes não reiniciam nem encerram emuladores já disponíveis.

Para abrir o relatório:

```powershell
npx playwright show-report playwright-report/analytics
```

O relatório JSON fica em `test-results/analytics-results.json`. Cada jornada anexa os payloads interceptados, os eventos entregues ao SDK, as falhas injetadas e as diferenças de entrega. Falhas produzem captura de tela e trace. Os artefatos são locais e já estão cobertos pelas exclusões do Git.

## O que é real e o que é simulado

- Reais: navegador, DOM, interações de formulário, código da aplicação, Firebase SDK, Google Tag, Authentication Emulator, Firestore Emulator e chamadas normais às Functions locais. Salvamento, atualização, limpeza de matérias e recarga usam o banco emulado.
- Concorrência: duas abas leem a coleção vazia no Firestore Emulator. Uma barreira exclusiva do teste libera ambas antes de gravarem. As transações reais arbitram o primeiro salvamento; o teste exige um `first_save` e um `update_existing`.
- Simulados: erros finais do reCAPTCHA nativo no SDK de Auth, respostas de registro de instalação/configuração remota do Analytics e falhas explicitamente injetadas nos limites do SDK/callable. A suíte bloqueia chamadas ao verificador legado e ao reCAPTCHA externo. A negação no carregamento usa uma consulta real a um semestre não autorizado no Firestore Emulator. As negações de salvamento e perfil são injetadas para testar os respectivos tratamentos; elas não comprovam por si só uma negação pelas regras nesses dois fluxos.
- O navegador também fica offline em um cenário. O erro de autenticação desse cenário é injetado, evitando depender das tentativas internas e do timeout variável do SDK. Isso valida o ramo `navigator.onLine === false`, não a duração de uma pane real de rede.
- O script publicitário independente já presente no HTML é substituído por uma resposta vazia no navegador de teste. Ele está fora do escopo desta auditoria de Analytics. O arquivo da aplicação não é alterado.
- As requisições `g/collect` são interceptadas e respondidas localmente. Não são encaminhadas ao GA4. Demais endpoints externos de dados são bloqueados; scripts oficiais explicitamente permitidos podem ser baixados.

Os adaptadores são servidos somente pelas rotas do Playwright. Eles mantêm as chamadas normais ao SDK e permitem observar `logEvent()` ou lançar uma falha solicitada. Não são arquivos publicados em `public/`.

## Asserções e limites da aprovação

O teste confere todos os tipos de evento na jornada completa, parâmetros e valores permitidos, durações, contextos fixos, ausência de dados sensíveis sintéticos, destino Development, restauração de dados sem início artificial da calculadora, classificação de falhas e oposição. As demais jornadas conferem também a ausência de conversões que não foram realizadas.

Eventos com página mantida aberta são aguardados na rede. Para cliques e resultados com navegação/saída (`navigation_click`, `not_found_recovery_click`, `sign_up`, `login`, `logout`), a asserção principal verifica a entrega ao SDK; o transporte observado é registrado separadamente. A instrumentação existente é de melhor esforço e pode perder envios durante uma navegação rápida. Não há atraso artificial de navegação para esconder essa condição.

Para exigir que todos os eventos entregues ao SDK também apareçam na captura de rede:

```powershell
$env:CMU_ANALYTICS_STRICT_DELIVERY = '1'
npm run test:e2e:analytics
Remove-Item Env:CMU_ANALYTICS_STRICT_DELIVERY
```

Esse modo deve reprovar se o relatório identificar perdas; uma aprovação no modo normal não comprova entrega integral. A captura de rede também não comprova ingestão, classificação ou exibição na propriedade GA4.

O teste inspeciona os marcadores observados `_fv`, `_ss` e o tempo nativo `_et`, compatíveis com primeira visita, início de sessão e engajamento, sem fabricar eventos automáticos. Esses nomes internos do transporte não constituem um contrato público estável; mudanças da tag podem exigir revisão do adaptador. A confirmação dos eventos com seus nomes de relatório depende do GA4. Retenção D7/D30, métricas agregadas, regras de canal no relatório, configurações administrativas e recebimento no DebugView não podem ser comprovados por essas jornadas curtas. A execução cobre Chrome de desktop; não cobre outros navegadores ou dispositivos reais.

## Resultados desta revisão

Execução final em 28/11/2026: **cinco jornadas aprovadas em 6,3 minutos**, no escopo funcional, dos emuladores, dos argumentos entregues ao SDK e dos payloads que chegaram à captura. Foram inspecionados **146 payloads de eventos**, incluindo os automáticos. A jornada 1 observou os **34 tipos de eventos personalizados** no SDK. As jornadas 2 a 5 observaram, respectivamente, oito, quatro, seis e dois tipos personalizados, conforme suas ações parciais.

Essa aprovação não inclui entrega integral: na jornada 1, os seis `navigation_click`, o `sign_up`, o `login`, o `logout` e o `not_found_recovery_click` observados no SDK não apareceram na captura. Algumas ocorrências de início/tentativa e de carregamento também não foram observadas. Nas outras jornadas cadastradas, o relatório também mostra eventos de conversão sem requisição correspondente até o encerramento. O anexo `analytics-delivery` detalha contagens por evento e pessoa. São lacunas observadas de transporte; não foram corrigidas pela suíte nem tratadas como aprovação da coleta no serviço.

Os testes históricos dos quatro módulos permanecem separados na referência técnica. Nenhum resultado histórico foi reutilizado como aprovação desta suíte.

- **Aprovados:** 23 testes existentes de unidade/Functions. As verificações isoladas de offline e das quatro classificações de reCAPTCHA também passaram durante o ajuste do roteiro; seus arquivos temporários não fazem parte da suíte final.
- **Reprovado:** modo estrito executado na jornada 5. Foram observados três `navigation_click` no SDK e zero requisições correspondentes. A falha é registrada pelo teste, sem atrasar artificialmente a navegação ou modificar o código da aplicação.
- **Não executados:** ingestão no GA4/DebugView, serviços de produção, reCAPTCHA real, retorno D7/D30 e dispositivos reais.
- **Verificações adicionais aprovadas:** sintaxe dos três arquivos JavaScript novos, catálogo independente com os mesmos 34 eventos permitidos, links locais, `git diff --check` e ausência de alterações no código da aplicação/configurações Firebase. As alterações documentais e de aprendizado preexistentes permaneceram preservadas.

## Referências oficiais usadas na conferência

- [Configuração do Firebase Analytics](https://firebase.google.com/docs/reference/js/analytics.gtagconfigparams): `send_page_view: true` solicita a visualização automática na inicialização.
- [Eventos automáticos do GA4](https://support.google.com/analytics/answer/9234069): primeira visita, sessão e demais eventos nativos.
- [Engajamento do usuário](https://support.google.com/analytics/answer/11109416): o tempo pode acompanhar o próximo evento, além do evento de engajamento.
