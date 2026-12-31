# CMU V3.1.3 — Etapa 5 de segurança

## 5.1 — Runtime das Functions

O runtime do backend é declarado em `functions/package.json` e reproduzido no arquivo de dependências travadas. Use Node.js 22 para executar os testes e uma versão atual do Firebase CLI com suporte a `nodejs22` em ambas as gerações. A configuração `firebase.json` seleciona a pasta `functions` e deixa o runtime ser determinado pelo manifesto.

Em homologação, confira o inventário e o runtime depois de uma publicação autorizada. `onUserCreated` e `onUserDeleted` devem continuar na 1ª geração. As cinco funções callable, o endpoint `deleteAccount` e o gatilho `deleteUserData` devem continuar na 2ª geração. Use contas sintéticas para exercitar criação do perfil privado, exclusão iniciada pela interface e limpeza disparada pelos eventos do Auth e do Firestore.

Para testar localmente, use `node --test tests/unit/*.test.cjs functions/test/*.test.cjs` com Node.js 22. Para os testes de navegador, use uma instância isolada do Emulator Suite com Auth, Firestore, Functions e Hosting, e rode `npm run test:e2e` e `npm run test:e2e:analytics`. Em uma cópia usada exclusivamente para testes, use um projeto `demo-` compatível com a configuração local do navegador e do teste, e um valor sintético para o segredo que o emulador espera.

O cronograma oficial registra a retirada do Node.js 20 em 30 de outubro de 2026. Para uma recuperação em ambiente publicado, reaplique a última versão funcional do código sobre um runtime suportado. [Runtimes suportados](https://docs.cloud.google.com/functions/docs/runtime-support) · [Opções de runtime do Firebase](https://firebase.google.com/docs/functions/manage-functions)

## 5.2 — Proteção nativa do Auth

O SDK Web 11.0.1 já suporta a integração para e-mail e senha e obtém a configuração nativa ao autenticar. Os formulários continuam exigindo a aprovação de `verifyRecaptcha`. As recusas nativas reconhecidas têm mensagem em português e reutilizam `recaptcha_failure` no cadastro e no login. A reautenticação apresenta a mesma mensagem sem atribuir a falha a um formulário de cadastro ou login.

1. Em homologação, confirme o plano e as cotas de avaliações e de usuários ativos. Com autorização para mudanças no console, habilite Firebase Authentication com Identity Platform, a API reCAPTCHA Enterprise, a conta de serviço da integração e os domínios autorizados. Use as chaves gerenciadas pelo Identity Platform.
2. Aplique `AUDIT` ao provedor de e-mail e senha pelo procedimento oficial. Confira as métricas de tokens e vereditos durante cadastro, login e reautenticação com contas sintéticas. Teste aceite, recusa e nova tentativa com o navegador e os domínios que realmente serão usados.
3. Confirme troca de senha, alteração de e-mail, retomada de cadastro incompleto e exclusão com senha recente. Se a proteção contra enumeração estiver ativa, a troca por `updateEmail` é incompatível. Nesse caso, primeiro valide uma mudança própria para `verifyBeforeUpdateEmail`, incluindo sincronização após confirmação do novo endereço. No fluxo de exclusão, confira a remoção da conta, do perfil privado e dos dados acadêmicos, além do encerramento da sessão.
4. Aplique `ENFORCE` em homologação e valide as mesmas jornadas. Após uma aprovação separada para produção, valide o bloqueio nativo no Auth antes de retirar a chamada da interface. Desative `verifyRecaptcha` somente depois de confirmar que os clientes ativos já usam a versão compatível. Para recuar durante a transição, volte o provedor a `AUDIT` ou `OFF` mantendo a verificação atual disponível.

A preparação local acrescenta tratamento de erros sem chamadas a serviços externos. A retirada futura de `verifyRecaptcha` economiza uma chamada ao backend do CMU por tentativa normal. [Integração do Identity Platform](https://docs.cloud.google.com/identity-platform/docs/recaptcha-enterprise) · [Enumeração de e-mails](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection) · [Códigos do SDK Web](https://firebase.google.com/docs/reference/js/auth#autherrorcodes)
