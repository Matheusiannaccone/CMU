# CMU V3.1.3 — Etapa 5 de segurança

## 5.1 — Runtime das Functions

O runtime do backend é declarado em `functions/package.json` e reproduzido no arquivo de dependências travadas. Use Node.js 22 para executar os testes e uma versão atual do Firebase CLI com suporte a `nodejs22` em ambas as gerações. A configuração `firebase.json` seleciona a pasta `functions` e deixa o runtime ser determinado pelo manifesto.

Em homologação, confira o inventário e o runtime depois de uma publicação autorizada. `onUserCreated` e `onUserDeleted` devem continuar na 1ª geração. As cinco funções callable, o endpoint `deleteAccount` e o gatilho `deleteUserData` devem continuar na 2ª geração. Use contas sintéticas para exercitar criação do perfil privado, exclusão iniciada pela interface e limpeza disparada pelos eventos do Auth e do Firestore.

Para testar localmente, use `node --test tests/unit/*.test.cjs functions/test/*.test.cjs` com Node.js 22. Para os testes de navegador, use uma instância isolada do Emulator Suite com Auth, Firestore, Functions e Hosting, e rode `npm run test:e2e` e `npm run test:e2e:analytics`. Em uma cópia usada exclusivamente para testes, use um projeto `demo-` compatível com a configuração local do navegador e do teste, e um valor sintético para o segredo que o emulador espera.

O cronograma oficial registra a retirada do Node.js 20 em 30 de outubro de 2026. Para uma recuperação em ambiente publicado, reaplique a última versão funcional do código sobre um runtime suportado. [Runtimes suportados](https://docs.cloud.google.com/functions/docs/runtime-support) · [Opções de runtime do Firebase](https://firebase.google.com/docs/functions/manage-functions)

## 5.2 — Proteção nativa do Auth

Para consultar o estado do provedor, preparar a ativação e comparar o teste no Spark com a homologação completa, consulte o [roteiro administrativo do Auth](CMU-Etapa-5.2-Administracao-Auth.md).

O SDK Web 11.0.1 já suporta a integração para e-mail e senha e obtém a configuração nativa ao autenticar. Os formulários continuam exigindo a aprovação de `verifyRecaptcha`. As recusas nativas reconhecidas têm mensagem em português e reutilizam `recaptcha_failure` no cadastro e no login. A reautenticação apresenta a mesma mensagem sem atribuir a falha a um formulário de cadastro ou login.

1. Em homologação, confirme o plano e as cotas de avaliações e de usuários ativos. Com autorização para mudanças no console, habilite Firebase Authentication com Identity Platform, a API reCAPTCHA Enterprise, a conta de serviço da integração e os domínios autorizados. Use as chaves gerenciadas pelo Identity Platform.
2. Aplique `AUDIT` ao provedor de e-mail e senha pelo procedimento oficial. Confira as métricas de tokens e vereditos durante cadastro, login e reautenticação com contas sintéticas. Teste aceite, recusa e nova tentativa com o navegador e os domínios que realmente serão usados.
3. Confirme troca de senha, alteração de e-mail, retomada de cadastro incompleto e exclusão com senha recente. Se a proteção contra enumeração estiver ativa, a troca por `updateEmail` é incompatível. Nesse caso, primeiro valide uma mudança própria para `verifyBeforeUpdateEmail`, incluindo sincronização após confirmação do novo endereço. No fluxo de exclusão, confira a remoção da conta, do perfil privado e dos dados acadêmicos, além do encerramento da sessão.
4. Aplique `ENFORCE` em homologação e valide as mesmas jornadas. Após uma aprovação separada para produção, valide o bloqueio nativo no Auth antes de retirar a chamada da interface. Desative `verifyRecaptcha` somente depois de confirmar que os clientes ativos já usam a versão compatível. Para recuar durante a transição, volte o provedor a `AUDIT` ou `OFF` mantendo a verificação atual disponível.

A preparação local acrescenta tratamento de erros sem chamadas a serviços externos. A retirada futura de `verifyRecaptcha` economiza uma chamada ao backend do CMU por tentativa normal. [Integração do Identity Platform](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise) · [Enumeração de e-mails](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection) · [Códigos do SDK Web](https://firebase.google.com/docs/reference/js/auth#autherrorcodes)

## 5.3 — App Check

As callables acadêmicas `createSemester`, `saveSemesterGrades` e `migrateLegacySemester` usam a opção nativa `enforceAppCheck`, controlada pela variável de ambiente `CMU_APP_CHECK_ACADEMICO`. A callable `syncEmail` usa `CMU_APP_CHECK_PERFIL`, que pode ser ativada depois da validação de login e conclusão de cadastro. Cada variável precisa valer exatamente `true` para ativar a exigência fora do emulador. A autorização por UID continua sendo aplicada pelos handlers.

1. No Firebase Console de cada projeto, abra **App Check → Apps** e confira o cadastro da app Web, o provedor reCAPTCHA v3, os domínios autorizados, o TTL e o limiar do score. Em **APIs**, acompanhe as requisições verificadas, ausentes e inválidas do Firestore. Nas callables, use os registros estruturados de verificação e o campo `jsonPayload.verifications.app` emitido pelo SDK.
2. Depois de validar o tráfego legítimo em homologação, aplique enforcement no Firestore pelo console. Confirme leitura e gravação do próprio usuário, negação de acesso de terceiros e funcionamento em navegadores e redes representativas.
3. Em publicação autorizada de homologação, forneça `CMU_APP_CHECK_ACADEMICO=true` na configuração de ambiente das Functions para esse projeto e confira as três operações acadêmicas. Em seguida, varie `CMU_APP_CHECK_PERFIL` separadamente e teste login, cadastro, retomada e alteração de e-mail. Verifique que uma chamada sem atestação é rejeitada pelo SDK antes da lógica de negócio. As variáveis controlam as callables e a configuração do console controla o Firestore.
4. Para recuar, volte a opção do Firestore ao estado de monitoramento ou devolva a variável da callable afetada a `false` e reaplique sua configuração em uma publicação autorizada.

`verifyRecaptcha` segue o plano de transição do Auth. `deleteAccount` continua protegido por reautenticação, revogação e recência. Os gatilhos recebem eventos internos. A atestação pode rejeitar parte do tráfego automatizado sem adicionar operações Firestore ao caminho normal. Solicitações feitas por clientes atestados ainda exigem monitoramento de volume. [Configuração das callables](https://firebase.google.com/docs/app-check/cloud-functions) · [Métricas das callables](https://firebase.google.com/docs/app-check/monitor-functions-metrics) · [Enforcement por produto](https://firebase.google.com/docs/app-check/enable-enforcement) · [Parâmetros de configuração](https://firebase.google.com/docs/functions/config-env)

## 5.4 — Limites operacionais, monitoramento e faturamento

### Como dimensionar as Functions

Reúna uma linha de base por operação e por geração antes de definir números. Use a taxa de pico de requisições, latência p95 e p99, contagem de instâncias, concorrência observada e erros `429` e `5xx`. Registre separadamente tráfego normal, rajadas de cadastro e o encerramento de contas. Os testes funcionais no emulador validam comportamento e concorrência lógica em dados sintéticos. O dimensionamento depende de métricas do ambiente publicado e de medições autorizadas em homologação.

| Controle | Critério para configurar |
| --- | --- |
| Instâncias máximas | Na 2ª geração, estime a demanda simultânea multiplicando a taxa de pico sustentável pela duração em segundos. Divida pela concorrência por instância que a operação sustenta no p95 e valide com margem para rajadas, inicialização e retries. O limite final também depende da capacidade que o serviço de destino pode absorver. Na 1ª geração, dimensione pelos eventos ativos com uma execução por instância. Acompanhe fila, latência e rejeições depois de qualquer alteração. |
| Concorrência | Avalie CPU e memória por instância, contenda nas transações e latência antes de aumentar a concorrência na 2ª geração. Trate chamadas de Auth, Firestore e Google como dependências independentes. |
| Timeout | Use o tempo medido por operação com margem para o pior caso aceito. Preserve os 120 segundos de exclusão e a validade da trava associada até medir a limpeza de uma conta sintética cheia, uma falha intermediária e a retomada. Considere os gatilhos de exclusão e seus retries ao avaliar qualquer ajuste. |

Os testes locais ainda não sustentam um teto de escala numérico para o tráfego real do CMU. Reduzir a capacidade de limpeza cedo demais pode prolongar o bloqueio de contas em exclusão. Escalonamento limita simultaneidade e pode provocar fila e rejeições sob carga. [Escalonamento e runtime](https://firebase.google.com/docs/functions/manage-functions) · [Retries e idempotência](https://firebase.google.com/docs/functions/retries)

### O que acompanhar no console

| Onde | Sinal e ação |
| --- | --- |
| Cloud Monitoring e Cloud Logging | Monte um painel por projeto e serviço com volume, p95/p99, `401`/`403`, `429`, `5xx`, instâncias e duração das Functions. Observe o resultado da verificação de App Check por callable. Use filtros separados para gatilhos de exclusão e alertas para falha persistente, retries anormais ou aumento sustentado de duração. Confira o rótulo do recurso selecionado conforme a geração. |
| Firestore Usage e Identity Platform | Compare leituras, gravações e exclusões do Firestore com as invocações das Functions. Compare criação de contas e avaliações reCAPTCHA com perfis concluídos. Investigue aumento sustentado acima do pico normal e da projeção da franquia. Volume alto de leituras sem aumento de gravações é um sinal para investigar consultas repetidas ou salvamentos iguais. |
| Cloud Billing | Configure orçamento de alertas por projeto no valor mensal aceito e defina canais e responsáveis que consigam agir. Use notificações por gasto real e previsto. Inclua detecção mais rápida pelo painel de uso, já que os dados de faturamento podem chegar com atraso. Separe projetos de desenvolvimento e produção para identificar a origem do consumo. |

Para verificar os alertas, use séries e notificações de teste ou operações de baixo volume com contas sintéticas em homologação. Em incidentes, identifique projeto, serviço, operação e código de retorno antes de ajustar configuração. Para investigar exclusão pendente, use somente acesso administrativo autorizado e confira a etapa do marcador e os eventos correspondentes. Retome pelo fluxo existente após resolver a falha observada. A remoção isolada do marcador pode perder a informação usada para bloquear escritas e retomar a limpeza. Consulte métricas agregadas e códigos técnicos sem registrar e-mails, notas, tokens ou IDs pessoais em alertas.

### Como conter gastos

- **Alertas de orçamento** notificam e permitem intervenção. O processamento de requisições segue até uma ação operacional ou um controle de serviço entrar em vigor.
- **Limites operacionais e cotas** restringem capacidade ou frequência técnica. As cotas podem afetar todo o projeto, e um limite de instâncias permite consumo contínuo dentro da capacidade disponível.
- **Spend cap** é um controle separado, em Preview, para serviços elegíveis, como as Functions cujo custo é cobrado pelo Cloud Run subjacente. Confirme a cobertura das gerações e SKUs antes de contar com ele. A aplicação pode atrasar e pausar operações durante o mês, inclusive a limpeza de contas. Firestore e Auth têm cobrança fora do escopo desse cap. Avalie o impacto da pausa e um procedimento de retomada antes de habilitar a configuração.

Se um ajuste causar indisponibilidade, reverta apenas o limite alterado para o último valor validado e confira a recuperação das latências, filas e exclusões. Ajustes de painéis e alertas podem ser removidos individualmente no console após confirmar o restabelecimento da cobertura operacional. [Cloud Monitoring e preços](https://cloud.google.com/products/observability/pricing) · [Alertas de orçamento](https://firebase.google.com/docs/projects/billing/budget-alerts) · [Spend caps do Firebase](https://firebase.google.com/docs/projects/billing/spend-caps)

## 5.5 — Salvamentos repetidos e leituras legadas

O formulário guarda em memória o último envio confirmado para aquele contexto de semestre. A comparação inclui a revisão, os IDs das matérias e os valores validados para persistência. Clicar novamente com o mesmo conteúdo confirma localmente que as notas estão atualizadas. Cada clique desse tipo evita uma invocação e, no modelo atual, até 15 leituras de um semestre de 12 matérias. O clique ainda é medido e `save_grades` continua reservado à confirmação da Function.

Cada novo envio substitui o estado confirmado por uma tentativa pendente. Se a resposta se perder, a mesma revisão e o mesmo conteúdo repetem o identificador da solicitação. Voltar ao conteúdo anterior após a perda da resposta passa pelo servidor, que pode detectar o conflito. Trocar de semestre ou recarregar descarta o estado local e volta a usar a validação do backend.

Para conferir, salve um semestre sintético e repita o clique observando a aba Rede. Em seguida, altere uma nota, simule perda da resposta após a gravação e repita o envio. Verifique o reaproveitamento da solicitação e confirme que voltar ao conteúdo anterior após um envio sem resposta passa pela checagem de revisão.

Na média global, o cliente já reutiliza as matérias do semestre carregado e consulta matérias adicionais quando uma média antiga identificada não indica se está completa. A identificação de um legado ainda lê semestres para comparar períodos normalizados e lê todas as matérias daquele legado para recalcular. Aplicar os limites de novos registros a essas consultas pode ocultar duplicatas antigas ou alterar médias. As consultas foram mantidas após a avaliação, sem truncar dados ou acrescentar leituras e escritas. Revise paginação ou processamento em lotes somente se houver volume legado relevante.
