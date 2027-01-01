# CMU — Alteração de e-mail com verificação

O diálogo de segurança solicita o novo endereço e reautentica a conta com a senha atual. `verifyBeforeUpdateEmail` solicita ao Firebase o link para o novo endereço. O Identity Platform pode omitir se o destino já está em uso. Por isso, a confirmação na interface informa que o endereço atual continua válido até a verificação e orienta o usuário a entrar novamente com o novo e-mail. [Proteção contra enumeração](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection)

O Firebase hospeda a página que consome o link e apresenta falhas como código inválido, expirado ou já usado. O endereço de retorno é a página de login do CMU, sem parâmetros da ação. Depois do novo login, o CMU usa o usuário retornado pelo Auth e o `syncEmail` existente lê o endereço canônico e reconcilia `usuarios_priv`. O e-mail exibido no perfil vem do Auth. A solicitação de link não grava o endereço proposto no Firestore. Notas, semestres e perfil continuam associados ao mesmo UID.

## Validação manual em homologação

1. Use uma conta sintética com acesso a duas caixas de e-mail e pelo menos um semestre salvo. No perfil, confira o endereço atual. Abra **Alterar Email** e tente um endereço inválido e uma senha incorreta. Verifique que os erros aparecem no diálogo.
2. Informe um novo endereço válido e a senha correta. Confira a mensagem **Confirme seu novo e-mail**. Antes de abrir o link, verifique que o endereço atual ainda permite login e que a conta e o perfil privado continuam com o e-mail anterior. Teste a interrupção de rede durante o envio e confirme que o formulário permite tentar novamente.
3. Abra o link recebido no novo endereço. Confira a página de confirmação do Firebase e o retorno para o login do CMU. Se a sessão anterior for invalidada, entre com o novo endereço. Verifique que o perfil exibe o novo e-mail, que `usuarios_priv` reflete o valor canônico e que matérias, notas e configurações permanecem na mesma conta.
4. Tente reutilizar o link. Verifique também o comportamento de um link expirado e que é possível solicitar outro no perfil. Para um destino já cadastrado, confira que a interface apresenta o mesmo estado neutro de solicitação e não indica a existência de outra conta.
5. Edite nome, sobrenome ou média mínima e confirme o salvamento. Exclua a conta sintética com reautenticação e confira a limpeza do Auth, perfil privado e dados acadêmicos.
6. Com a coleta consentida, confira que a solicitação de link não emite `profile_update_attempt` nem `update_profile`. Confirme que o login e a edição dos demais campos mantêm os eventos existentes. Verifique que o retorno ao CMU contém apenas o endereço da página de login, sem código, token, credencial ou endereço de e-mail nos eventos.

## Escopo dos testes automatizados

Os emuladores validam a solicitação de verificação, o código emitido, a manutenção do endereço antigo, a aplicação e a rejeição na reutilização do código, a recuperação após uma expiração de sessão simulada e a reconciliação canônica no login. A suíte de navegador também cobre falhas de reautenticação e de envio, edição do perfil e exclusão. A suíte de Analytics usa transporte simulado e verifica a ausência de um evento de atualização durante a solicitação.

Entrega real de e-mail, renderização e idioma do manipulador hospedado, expiração por tempo, domínio de retorno, resposta a um endereço já cadastrado com enumeração ativa e revogação efetiva da sessão devem ser confirmados com serviços reais. Use o ambiente de homologação e contas sintéticas. [Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth)
