# CMU — Segurança

[Auth](#proteção-nativa-do-auth) · [Administração do Auth](#administração-do-auth) · [App Check](#app-check) · [Monitoramento e faturamento](#limites-operacionais-monitoramento-e-faturamento)

## Runtime das Functions

O runtime do backend é declarado em `functions/package.json` e reproduzido no arquivo de dependências travadas. Use Node.js 22 para executar os testes e uma versão atual do Firebase CLI com suporte a `nodejs22` em ambas as gerações. A configuração `firebase.json` seleciona a pasta `functions` e deixa o runtime ser determinado pelo manifesto.

Em homologação, confira o inventário e o runtime depois de uma publicação autorizada. `onUserCreated` e `onUserDeleted` devem continuar na 1ª geração. As quatro funções callable, o endpoint `deleteAccount` e o gatilho `deleteUserData` devem continuar na 2ª geração. Use contas sintéticas para exercitar criação do perfil privado, exclusão iniciada pela interface e limpeza disparada pelos eventos do Auth e do Firestore.

Para testar localmente, use `node --test tests/unit/*.test.cjs functions/test/*.test.cjs` com Node.js 22. Para os testes de navegador, use uma instância isolada do Emulator Suite com Auth, Firestore, Functions e Hosting, e rode `npm run test:e2e -- v3-flows.spec.js` e `npm run test:e2e:analytics`. Use o projeto local `testes-3f44e` esperado pelas suítes e uma instância isolada. [Ambiente local](CMU-Arquitetura.md#desenvolvimento-e-testes)

O cronograma oficial registra a retirada do Node.js 20 em 30 de outubro de 2026. Para uma recuperação em ambiente publicado, reaplique a última versão funcional do código sobre um runtime suportado. [Runtimes suportados](https://docs.cloud.google.com/functions/docs/runtime-support) · [Opções de runtime do Firebase](https://firebase.google.com/docs/functions/manage-functions)

## Proteção nativa do Auth

Para consultar o estado do provedor ou alterar sua política em ambiente autorizado, siga a [administração do Auth](#administração-do-auth).

O SDK Web 11.0.1 obtém a configuração nativa ao autenticar. Login e cadastro chamam o Firebase Auth diretamente. As recusas nativas reconhecidas têm mensagem em português e reutilizam `recaptcha_failure` no cadastro e no login. A reautenticação apresenta a mesma mensagem sem atribuir a falha a um formulário de cadastro ou login.

O proprietário informou que e-mail e senha estão em modo `ENFORCE` em produção. A auditoria não consultou o console nem confirmou independentemente domínios, política de enumeração ou limiares. A inicialização antecipada com `initializeRecaptchaConfig(auth)` foi adiada. Em homologação, use contas sintéticas para verificar aceitação, recusa e nova tentativa. [Publicação e recuperação](CMU-Publicacao-e-Recuperacao.md)

### Alteração de e-mail e outras operações sensíveis

A tela solicita a senha atual para reautenticar. Para alterar o e-mail, `verifyBeforeUpdateEmail` envia um link ao novo endereço. O endereço anterior permanece válido até a confirmação do Firebase. O retorno aponta para a página de login sem os parâmetros da ação. No login seguinte, `syncEmail` reconcilia `usuarios_priv` com o Auth. O e-mail exibido vem do Auth e a solicitação não grava o endereço proposto no Firestore. Dados acadêmicos permanecem no mesmo UID. O fluxo usa confirmação neutra para o destino ocupado e depende da configuração do provedor para a proteção contra enumeração. [Validação manual](CMU-Publicacao-e-Recuperacao.md#validação-manual) · [Proteção contra enumeração](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection)

A alteração de senha também exige reautenticação. Para excluir a conta, `deleteAccount` aceita POST com token válido, verifica revogação e exige autenticação nos últimos 300 segundos. O marcador privado impede gravações durante a limpeza. O backend exclui os dados acadêmicos, o perfil e o Auth, e os gatilhos reconciliam limpezas incompletas. Se uma solicitação falhar, o marcador permite retomar as etapas ainda pendentes. Exclusões administrativas em lote no Admin Auth exigem atenção, pois não geram os eventos individuais. [Admin SDK e exclusão em lote](https://firebase.google.com/docs/auth/admin/manage-users#delete_multiple_users)

### Regras e concorrência

As [Rules](../firestore.rules) limitam a leitura de perfil, semestres, matérias e médias ao proprietário, cercam os campos de perfil e vedam escrita acadêmica direta. As callables exigem Auth, usam o UID verificado e validam entrada e limites antes da gravação. A criação e a identificação usam transações para serializar mudanças da lista. O salvamento confere a revisão do semestre, reconhece a repetição da última solicitação confirmada com o mesmo conteúdo e grava matérias e média atomicamente. A interface trata falhas de rede e conflitos. [Modelo de dados e responsabilidades](CMU-Arquitetura.md#modelo-de-dados-e-autorização)

A retirada de `verifyRecaptcha` economiza uma chamada ao backend do CMU por tentativa normal. [Integração do Identity Platform](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise) · [Enumeração de e-mails](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection) · [Códigos do SDK Web](https://firebase.google.com/docs/reference/js/auth#autherrorcodes)

## App Check

As callables acadêmicas `createSemester`, `saveSemesterGrades` e `migrateLegacySemester` usam a opção nativa `enforceAppCheck`, controlada pela variável de ambiente `CMU_APP_CHECK_ACADEMICO`. A callable `syncEmail` usa `CMU_APP_CHECK_PERFIL`, que pode ser ativada depois da validação de login e conclusão de cadastro. Cada variável precisa valer exatamente `true` para ativar a exigência fora do emulador. A autorização por UID continua sendo aplicada pelos handlers. O frontend inicializa o provedor reCAPTCHA v3 fora de localhost. O enforcement nas callables foi adiado pelo proprietário. Confira no console a exigência em cada serviço, como Firestore e Authentication, separadamente das callables. Os passos abaixo são referência administrativa futura.

1. No Firebase Console de cada projeto, abra **App Check → Apps** e confira o cadastro da app Web, o provedor reCAPTCHA v3, os domínios autorizados, o TTL e o limiar do score. Em **APIs**, acompanhe as requisições verificadas, ausentes e inválidas do Firestore. Nas callables, use os registros estruturados de verificação e o campo `jsonPayload.verifications.app` emitido pelo SDK.
2. Depois de validar o tráfego legítimo em homologação, aplique enforcement no Firestore pelo console. Confirme leitura e gravação do próprio usuário, negação de acesso de terceiros e funcionamento em navegadores e redes representativas.
3. Em publicação autorizada de homologação, forneça `CMU_APP_CHECK_ACADEMICO=true` na configuração de ambiente das Functions para esse projeto e confira as três operações acadêmicas. Em seguida, varie `CMU_APP_CHECK_PERFIL` separadamente e teste login, cadastro, retomada e alteração de e-mail. Verifique que uma chamada sem atestação é rejeitada pelo SDK antes da lógica de negócio. As variáveis controlam as callables e a configuração do console controla o Firestore.
4. Para recuar, volte a opção do Firestore ao estado de monitoramento ou devolva a variável da callable afetada a `false` e reaplique sua configuração em uma publicação autorizada.

`deleteAccount` continua protegido por reautenticação, revogação e recência. Os gatilhos recebem eventos internos. A atestação pode rejeitar parte do tráfego automatizado sem adicionar operações Firestore ao caminho normal. Solicitações feitas por clientes atestados ainda exigem monitoramento de volume. [Configuração das callables](https://firebase.google.com/docs/app-check/cloud-functions) · [Métricas das callables](https://firebase.google.com/docs/app-check/monitor-functions-metrics) · [Enforcement por produto](https://firebase.google.com/docs/app-check/enable-enforcement) · [Parâmetros de configuração](https://firebase.google.com/docs/functions/config-env)

## Limites operacionais, monitoramento e faturamento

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

## Salvamentos repetidos e leituras legadas

O formulário guarda em memória o último envio confirmado para aquele contexto de semestre. A comparação inclui a revisão, os IDs das matérias e os valores validados para persistência. Clicar novamente com o mesmo conteúdo confirma localmente que as notas estão atualizadas. Cada clique desse tipo evita uma invocação e, no modelo atual, até 15 leituras de um semestre de 12 matérias. O clique ainda é medido e `save_grades` continua reservado à confirmação da Function.

Cada novo envio substitui o estado confirmado por uma tentativa pendente. Se a resposta se perder, a mesma revisão e o mesmo conteúdo repetem o identificador da solicitação. Voltar ao conteúdo anterior após a perda da resposta passa pelo servidor, que pode detectar o conflito. Trocar de semestre ou recarregar descarta o estado local e volta a usar a validação do backend.

Para conferir, salve um semestre sintético e repita o clique observando a aba Rede. Em seguida, altere uma nota, simule perda da resposta após a gravação e repita o envio. Verifique o reaproveitamento da solicitação e confirme que voltar ao conteúdo anterior após um envio sem resposta passa pela checagem de revisão.

Na média global, o cliente já reutiliza as matérias do semestre carregado e consulta matérias adicionais quando uma média antiga identificada não indica se está completa. A identificação de um legado ainda lê semestres para comparar períodos normalizados e lê todas as matérias daquele legado para recalcular. Aplicar os limites de novos registros a essas consultas pode ocultar duplicatas antigas ou alterar médias. As consultas foram mantidas após a avaliação, sem truncar dados ou acrescentar leituras e escritas. Revise paginação ou processamento em lotes somente se houver volume legado relevante.

## Administração do Auth

O script `scripts/recaptcha-auth.cjs` consulta a configuração de autenticação de um projeto indicado explicitamente. A saída mostra a modalidade do Auth, o estado do provedor de e-mail, se a configuração exige senha, os modos do reCAPTCHA por provedor e os indicadores de proteção por telefone. A lista `managedRules` mostra os valores de `action` e `endScore` de cada regra. O script omite chaves e tokens. [Consulta da configuração](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/getConfig)

### Pré-requisitos e permissões

- Use Node.js 22, as dependências já declaradas na pasta `functions` e o Google Cloud CLI para autenticação local. Execute `npm ci --prefix functions` se as dependências ainda não estiverem instaladas.
- Use Application Default Credentials (ADC) com uma identidade pessoal autorizada ou impersonação aprovada. Conceda `firebaseauth.configs.get` para consulta e também `firebaseauth.configs.update` para alterações. Prefira permissões restritas a esse projeto. Os papéis predefinidos `roles/firebaseauth.viewer` e `roles/firebaseauth.admin` incluem, respectivamente, acesso de leitura e de administração mais amplo. A identidade também precisa de `serviceusage.services.use` no projeto usado para quota, que o script fixa no destino explícito. O ADC local fica fora do repositório. [ADC](https://docs.cloud.google.com/docs/authentication/provide-credentials-adc) · [IAM do Firebase Auth](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth)
- Para ativar a integração, aguarde autorização para confirmar ou fazer o upgrade para Firebase Authentication com Identity Platform, habilitar a API reCAPTCHA Enterprise (`recaptchaenterprise.googleapis.com`), conferir a API Identity Toolkit, o agente de serviço do Identity Platform com `roles/identitytoolkit.serviceAgent` e os domínios Web autorizados. O operador que provisiona APIs e IAM precisa das permissões administrativas correspondentes. O SDK Web 11.0.1 usado no CMU supera o mínimo de 9.20.0 documentado para e-mail e senha. [Pré-requisitos oficiais](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise)
- Use as chaves gerenciadas pelo Identity Platform. Sem `--bloquear-ate`, a máscara da API permite alterar apenas `recaptchaConfig.emailPasswordEnforcementState`. A opção explícita `--bloquear-ate` pode atualizar também `recaptchaConfig.managedRules`. Domínios, provedores, modos de telefone e SMS Defense ficam fora da atualização. [Máscara de atualização](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/updateConfig)

### Política inicial de pontuação

O verificador legado rejeitava scores **menores que 0,7**. O corte abaixo é uma referência de comparação para homologação. A retirada do verificador preserva a política já configurada no Identity Platform. Na API administrativa, `managedRules` contém intervalos com `endScore` **inclusivo** e admite valores de 0 a 1 em décimos. Para reproduzir o corte numérico na escala discreta, configure `BLOCK` até **0,6**. Usar `endScore: 0.7` incluiria o próprio 0,7 no bloqueio. A referência do Admin SDK para `endScore` descreve a direção oposta. Esta orientação segue a definição explícita da API administrativa para o intervalo e o exemplo de bloqueio de scores baixos no guia da integração. [API administrativa do Identity Platform](https://docs.cloud.google.com/identity-platform/docs/reference/rpc/google.cloud.identitytoolkit.admin.v2#recaptchamanagedrule) · [Referência do Admin SDK](https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.recaptchamanagedrule) · [Guia de integração](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise)

O reCAPTCHA v3 e o Enterprise usam a mesma direção de risco, de 0 para alto risco a 1 para menor risco. O Enterprise documenta até 11 níveis. Antes da revisão de segurança disparada pela adição de faturamento, estão disponíveis 0,1, 0,3, 0,7 e 0,9. Nessa escala reduzida, a regra até 0,6 cobre 0,1 e 0,3. Os scores são produzidos por chaves e fluxos diferentes, portanto valide a distribuição e os vereditos em `AUDIT` antes de aplicar bloqueio. [Scores v3](https://developers.google.com/recaptcha/docs/v3) · [Escala Enterprise](https://docs.cloud.google.com/recaptcha/docs/interpret-assessment-website)

A API confirma que `managedRules` é compartilhada entre os provedores da configuração do projeto ou tenant. O script opera na configuração do projeto. Ele recusa alterações da lista quando detecta proteção de telefone ativa, estado de telefone desconhecido ou SMS Defense. Também preserva listas com vários intervalos ou ações diferentes de `BLOCK`, que precisam de revisão própria. Uma regra única `BLOCK` pode ser substituída ou removida com confirmação explícita. [Regras compartilhadas e configuração de telefone](https://docs.cloud.google.com/identity-platform/docs/reference/rpc/google.cloud.identitytoolkit.admin.v2#recaptchaconfig)

### Comandos manuais

Use os comandos na raiz do repositório. Substitua `ID_DO_PROJETO_TESTES` pelo ID exibido no console, e confira a identidade do ADC antes de iniciar. O exemplo usa um projeto de teste autorizado. Para produção, consulte primeiro a configuração efetiva e confirme o destino.

```powershell
gcloud auth application-default login
$projetoCmu = 'ID_DO_PROJETO_TESTES'
node scripts/recaptcha-auth.cjs --projeto $projetoCmu
```

Guarde o modo e a lista de regras mostrados na consulta. Execute alterações individualmente, em um terminal interativo, somente com autorização. A confirmação exige o projeto, o modo e a política. Os comandos a seguir exemplificam uma transição em homologação. Para produção, use o modo e as regras previstos na mudança autorizada.

```powershell
node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo AUDIT --bloquear-ate 0.6
node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo ENFORCE
```

Comece em `AUDIT`, que coleta avaliações sem bloquear por essa política. Revise vereditos e erros de token no Identity Platform em uma janela representativa. Use `ENFORCE` após validar a política em homologação, inclusive o comportamento no corte de 0,7, com contas sintéticas e navegadores nos domínios autorizados. O segundo comando mantém a lista consultada e a inclui na confirmação. Confira `BLOCK` até 0,6 antes de confirmar.

Para recuar de `ENFORCE` mantendo a política em observação, execute `node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo AUDIT`. Se o estado anterior registrado era de proteção desativada e lista vazia, o comando correspondente é `node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo OFF --bloquear-ate nenhuma`. Se o estado anterior já tinha uma regra única, informe o `endScore` anterior com `--bloquear-ate` e o modo registrado com `--modo`. Chaves gerenciadas, APIs e upgrade do Auth têm ciclos próprios e precisam de revisão administrativa separada.

O script consulta novamente antes de gravar e após o PATCH. A segunda consulta reduz a janela de concorrência, mas a API usada aqui não oferece uma precondição de versão na gravação. Coordene mudanças administrativas do mesmo campo. Se a resposta de escrita se perder ou o estado retornado divergir, consulte novamente antes de repetir. Um teste aprovado no emulador não confirma o provisionamento da integração, as permissões, os domínios ou a política de score.

### O que pode ser validado no Spark

**O projeto Testes pode ser candidato a homologar o Auth nativo mantendo o Spark.** Consulte as cotas de usuários ativos e de avaliações aplicáveis ao projeto antes de homologar no Spark. A integração de e-mail e senha não depende de Functions publicadas. A disponibilidade efetiva da API e o provisionamento das chaves no projeto Testes ainda precisam ser conferidos após autorização. Se o console ou a API exigir faturamento para o projeto, interrompa a ativação e revise o requisito exibido. [Firebase Auth no Spark](https://firebase.google.com/docs/auth) · [Cotas do reCAPTCHA](https://docs.cloud.google.com/recaptcha/quotas)

| Validação | Ambiente necessário |
| --- | --- |
| Seleção do projeto, confirmação, máscara, preservação de campos e erros administrativos | Testes locais com respostas simuladas. Use `node --test tests/unit/recaptcha-auth-admin.test.cjs`. |
| Emissão de avaliações, score, vereditos, domínios autorizados e rejeição do Auth em `ENFORCE` | Serviços reais do Identity Platform e reCAPTCHA. Use contas sintéticas e um cliente de homologação isolado que chame o Auth pelo SDK Web sem depender do verificador legado. O emulador não assegura esse comportamento. |
| Cadastro e login completos nas telas atuais, sincronização de e-mail e exclusão com as Functions reais | Ambiente com as Functions do CMU publicadas, o que exige **Blaze**. O projeto Testes informado não possui essas Functions. Os emuladores cobrem o fluxo funcional e a integração de serviços simulados. |

Um registro administrativo anterior apontava enforcement do App Check para Firestore e Authentication em produção. Confirme o estado atual de cada serviço no console. Ele exige atestação do app nas APIs desses serviços. A política reCAPTCHA do Identity Platform avalia a operação de e-mail e senha no Auth e aplica seu próprio modo. Em produção, uma recusa de App Check pode acontecer antes de qualquer avaliação nativa. Em Testes, sem App Check informado, use métricas do Identity Platform para atribuir a recusa à política correta. [Firebase App Check](https://firebase.google.com/docs/app-check) · [Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth) · [Publicação de Functions](https://firebase.google.com/docs/functions/get-started)

### Custos potenciais

- No Spark, acompanhe as cotas diárias de Auth e mensais de avaliações. A falta de faturamento pode impedir novas avaliações quando a cota gratuita se esgotar. Cadastro, login e a medição em `AUDIT` podem consumir avaliações.
- Em um projeto com faturamento, confirme as franquias, tarifas e SKUs do Identity Platform e do reCAPTCHA antes de ampliar o tráfego. [Preços do Identity Platform](https://cloud.google.com/identity-platform/pricing) · [Preços do reCAPTCHA](https://cloud.google.com/security/products/recaptcha)
