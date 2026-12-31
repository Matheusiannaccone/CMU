# CMU V3.1.3 — Etapa 5 de segurança

## 5.1 — Runtime das Functions

O runtime do backend é declarado em `functions/package.json` e reproduzido no arquivo de dependências travadas. Use Node.js 22 para executar os testes e uma versão atual do Firebase CLI com suporte a `nodejs22` em ambas as gerações. A configuração `firebase.json` seleciona a pasta `functions` e deixa o runtime ser determinado pelo manifesto.

Em homologação, confira o inventário e o runtime depois de uma publicação autorizada. `onUserCreated` e `onUserDeleted` devem continuar na 1ª geração. As cinco funções callable, o endpoint `deleteAccount` e o gatilho `deleteUserData` devem continuar na 2ª geração. Use contas sintéticas para exercitar criação do perfil privado, exclusão iniciada pela interface e limpeza disparada pelos eventos do Auth e do Firestore.

Para testar localmente, use `node --test tests/unit/*.test.cjs functions/test/*.test.cjs` com Node.js 22. Para os testes de navegador, use uma instância isolada do Emulator Suite com Auth, Firestore, Functions e Hosting, e rode `npm run test:e2e` e `npm run test:e2e:analytics`. Em uma cópia usada exclusivamente para testes, use um projeto `demo-` compatível com a configuração local do navegador e do teste, e um valor sintético para o segredo que o emulador espera.

O cronograma oficial registra a retirada do Node.js 20 em 30 de outubro de 2026. Para uma recuperação em ambiente publicado, reaplique a última versão funcional do código sobre um runtime suportado. [Runtimes suportados](https://docs.cloud.google.com/functions/docs/runtime-support) · [Opções de runtime do Firebase](https://firebase.google.com/docs/functions/manage-functions)
