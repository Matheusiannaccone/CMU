# CMU — Administração da proteção nativa do Auth

O script `scripts/recaptcha-auth.cjs` consulta a configuração de autenticação de um projeto indicado explicitamente. A saída mostra a modalidade do Auth, o estado do provedor de e-mail, se a configuração exige senha e o modo do reCAPTCHA para e-mail e senha. O script usa a API administrativa do Identity Platform e mostra apenas esses campos e a presença de uma regra de bloqueio por score. [Consulta da configuração](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/getConfig)

## Pré-requisitos e permissões

- Use Node.js 22, as dependências já declaradas na pasta `functions` e o Google Cloud CLI para autenticação local. Execute `npm ci --prefix functions` se as dependências ainda não estiverem instaladas.
- Use Application Default Credentials (ADC) com uma identidade pessoal autorizada ou impersonação aprovada. Conceda `firebaseauth.configs.get` para consulta e também `firebaseauth.configs.update` para alterações. Prefira permissões restritas a esse projeto. Os papéis predefinidos `roles/firebaseauth.viewer` e `roles/firebaseauth.admin` incluem, respectivamente, acesso de leitura e de administração mais amplo. A identidade também precisa de `serviceusage.services.use` no projeto usado para quota, que o script fixa no destino explícito. O ADC local fica fora do repositório. [ADC](https://docs.cloud.google.com/docs/authentication/provide-credentials-adc) · [IAM do Firebase Auth](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth)
- Para ativar a integração, aguarde autorização para confirmar ou fazer o upgrade para Firebase Authentication com Identity Platform, habilitar a API reCAPTCHA Enterprise (`recaptchaenterprise.googleapis.com`), conferir a API Identity Toolkit, o agente de serviço do Identity Platform com `roles/identitytoolkit.serviceAgent` e os domínios Web autorizados. O operador que provisiona APIs e IAM precisa das permissões administrativas correspondentes. O SDK Web 11.0.1 usado no CMU supera o mínimo de 9.20.0 documentado para e-mail e senha. [Pré-requisitos oficiais](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise)
- Use as chaves gerenciadas pelo Identity Platform. O script altera somente `recaptchaConfig.emailPasswordEnforcementState`. A máscara da API preserva regras por score, opções de telefone, domínios, provedores e demais campos. O roteiro oficial de configuração inicial também demonstra uma regra `BLOCK` com limiar. Avalie o limiar em `AUDIT` e trate eventual criação ou ajuste de regra como uma alteração separada e autorizada. A consulta informa a presença de regra `BLOCK`, sem aferir sua eficácia. [Máscara de atualização](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/projects/updateConfig) · [Configuração do provedor](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise)

## Comandos manuais

Use os comandos na raiz do repositório. Substitua `ID_DO_PROJETO_TESTES` pelo ID exibido no console, e confira a identidade do ADC antes de iniciar. A configuração de exemplo usa Testes como destino.

```powershell
gcloud auth application-default login
$projetoCmu = 'ID_DO_PROJETO_TESTES'
node scripts/recaptcha-auth.cjs --projeto $projetoCmu
```

Guarde o modo mostrado na consulta. Execute cada comando de alteração individualmente, em um terminal interativo, somente com autorização. A confirmação exige o texto apresentado pelo script, como `ID_DO_PROJETO_TESTES AUDIT`.

```powershell
node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo AUDIT
node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo ENFORCE
node scripts/recaptcha-auth.cjs --projeto $projetoCmu --modo OFF
```

Comece em `AUDIT`, que coleta avaliações sem bloquear por essa política. Revise vereditos e erros de token no Identity Platform em uma janela representativa. Use `ENFORCE` após validar aceitação e rejeição com usuários sintéticos e navegadores nos domínios autorizados. Para recuar, volte ao modo anterior registrado ou use `OFF` para desativar a proteção nativa se o estado inicial estava ausente. `OFF` muda o modo do provedor. Chaves gerenciadas, APIs e upgrade do Auth têm ciclos próprios e precisam de revisão administrativa separada.

O script consulta novamente antes de gravar e após o PATCH. A segunda consulta reduz a janela de concorrência, mas a API usada aqui não oferece uma precondição de versão na gravação. Coordene mudanças administrativas do mesmo campo. Se a resposta de escrita se perder ou o estado retornado divergir, consulte novamente antes de repetir. Um teste aprovado no emulador não confirma o provisionamento da integração, as permissões, os domínios ou a política de score.

## O que pode ser validado no Spark

**O projeto Testes pode ser candidato a homologar o Auth nativo mantendo o Spark.** A documentação prevê Identity Platform no Spark com até **3.000 usuários ativos por dia** no nível que inclui e-mail e senha. O reCAPTCHA permite **10.000 avaliações mensais gratuitas por organização**, agregadas entre os projetos e sites, inclusive sem faturamento. A integração de e-mail e senha não depende de Functions publicadas. A disponibilidade efetiva da API e o provisionamento das chaves no projeto Testes ainda precisam ser conferidos após autorização. Se o console ou a API exigir faturamento para o projeto, interrompa a ativação e revise o requisito exibido. [Firebase Auth no Spark](https://firebase.google.com/docs/auth) · [Cotas do reCAPTCHA](https://docs.cloud.google.com/recaptcha/quotas)

| Validação | Ambiente necessário |
| --- | --- |
| Seleção do projeto, confirmação, máscara, preservação de campos e erros administrativos | Testes locais com respostas simuladas. Use `node --test tests/unit/recaptcha-auth-admin.test.cjs`. |
| Emissão de avaliações, score, vereditos, domínios autorizados e rejeição do Auth em `ENFORCE` | Serviços reais do Identity Platform e reCAPTCHA. Use contas sintéticas e um cliente de homologação isolado que chame o Auth pelo SDK Web sem depender do verificador legado. O emulador não assegura esse comportamento. |
| Cadastro e login completos nas telas atuais, sincronização de e-mail e exclusão com as Functions reais | Ambiente com as Functions do CMU publicadas, o que exige **Blaze**. O projeto Testes informado não possui essas Functions. Os emuladores cobrem o fluxo funcional e a integração de serviços simulados. |

O App Check do Firestore e do Authentication já está em enforcement em produção. Ele exige atestação do app nas APIs desses serviços. A política reCAPTCHA do Identity Platform avalia a operação de e-mail e senha no Auth e aplica seu próprio modo. Em produção, uma recusa de App Check pode acontecer antes de qualquer avaliação nativa. Em Testes, sem App Check informado, use métricas do Identity Platform para atribuir a recusa à política correta. [Firebase App Check](https://firebase.google.com/docs/app-check) · [Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth) · [Publicação de Functions](https://firebase.google.com/docs/functions/get-started)

## Custos potenciais

- No Spark, acompanhe as cotas diárias de Auth e mensais de avaliações. A falta de faturamento pode impedir novas avaliações quando a cota gratuita se esgotar. Cadastro, login e a medição em `AUDIT` podem consumir avaliações.
- Em um projeto com faturamento, o Identity Platform inclui até **50.000 usuários ativos mensais** na faixa gratuita de e-mail, com **US$ 0,0055 por usuário ativo** na primeira faixa excedente. O reCAPTCHA sob demanda publica **US$ 8** para 10.001–100.000 avaliações por mês e **US$ 1 por 1.000 avaliações** adicionais acima disso. Confirme as tarifas e as SKUs do projeto antes de qualquer ampliação. [Preços do Identity Platform](https://cloud.google.com/identity-platform/pricing) · [Preços do reCAPTCHA](https://cloud.google.com/security/products/recaptcha)
