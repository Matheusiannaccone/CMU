# CMU — Publicação e recuperação da V3.1.3

A V3.1.3 é candidata. O proprietário aceitou as pendências documentadas nesta página após avaliar as auditorias. A publicação tem autorização e execução separadas desta etapa de documentação.

## Compatibilidade durante a transição

| Combinação | Efeito |
| --- | --- |
| Frontend anterior e Rules novas | Clientes antigos tentam escrever diretamente no Firestore. As Rules rejeitam essas gravações. O seletor antigo depende da claim ou do resolver antigo. |
| Frontend novo e backend anterior | Faltam as callables acadêmicas novas. O contrato antigo de `syncEmail` não cobre as novas chamadas de cadastro e verificação de perfil. |
| Frontend novo e Rules antigas | A listagem de vários semestres pode ser bloqueada para contas comuns. Gravações antigas permitidas pelas Rules não atualizam a revisão acadêmica. |
| Versão anterior após criação de múltiplos semestres | O resolver anterior pode recusar contas que agora têm mais de um semestre. As Rules também podem deixar o histórico inacessível para esses clientes. |

## Ordem operacional

1. Registre as revisões atuais das Functions, das Rules e do Vercel, o runtime, a região e o rollback previsto. Confira a capacidade de recuperar dados e ensaie a combinação de versões com contas sintéticas em homologação. Confirme domínios e links do Auth, estado do App Check e destinos do Analytics. Confira, quando houver artefato disponível, a versão efetiva do parser HTTP da revisão.
2. Prepare e valide o frontend candidato em preview. Avise sobre a janela de corte e oriente usuários a salvar os rascunhos e recarregar abas antigas após a troca. A decisão operacional é suspender gravações durante o corte. O código da candidata não introduz um mecanismo automático de transição em abas antigas.
3. Publique nominalmente `createSemester`, `migrateLegacySemester`, `saveSemesterGrades`, `syncEmail` e `onUserCreated` em `southamerica-east1`, com Node.js 22. Se publicar antecipadamente, impeça o uso acadêmico das novas callables até suspender as gravações legadas. Durante o corte, encerre a escrita pelo resolver antigo `resolveSingleSemester`, que usa Admin SDK e não está contido pelas Rules do cliente. Mantenha a Function publicada `verifyRecaptcha` para o login e cadastro em clientes antigos.
4. Com o alias do novo frontend ainda fechado ao tráfego normal, publique as Firestore Rules novas e aguarde a propagação. Confirme leitura multi por UID e recusa de escrita acadêmica direta. Publique ou confirme `deleteAccount`, `deleteUserData` e `onUserDeleted` no mesmo runtime antes de liberar o fluxo novo de exclusão.
5. Promova o frontend versionado para o alias de produção no Vercel. Verifique HTML e módulos com cache frio e uma aba da versão anterior. Execute a validação abaixo com contas sintéticas. Observe erros de chamadas, latência, recusas do Auth e operações de gravação durante a estabilização. [Deploy seletivo de Functions](https://firebase.google.com/docs/functions/manage-functions)

## Retirada do verificador legado

O novo frontend usa o Auth nativo e não chama `verifyRecaptcha` nem o SiteVerify pelo fluxo antigo. A retirada economiza a chamada legada ao backend e a validação externa associada. O verificador antigo não consultava o Firestore.

Preserve temporariamente a Function publicada. Use deploys seletivos para evitar exclusão implícita de funções ausentes do código local. Após uma janela que cubra o cache e o uso observado de abas antigas, confira as invocações remanescentes e valide o rollback com Auth nativo. Execute a exclusão separadamente quando autorizada:

```powershell
firebase functions:delete verifyRecaptcha --project calculadora-medias --region southamerica-east1
```

Após a janela de reversão, verifique as referências remanescentes ao segredo `RECAPTCHA_SECRET` antes de retirá-lo. Preserve as chaves e credenciais do App Check, inclusive sua chave reCAPTCHA v3, e as chaves gerenciadas pelo Identity Platform. [Retirada explícita e implícita](https://firebase.google.com/docs/functions/manage-functions#delete_functions)

## Reversão e preservação de dados

- Antes de habilitar gravações novas, uma reversão integral pode restaurar a combinação compatível de frontend, Rules e endpoints anteriores. Em caso de restauração de código de Functions, use runtime suportado e valide as gerações, a região e os contratos.
- Uma vez gravados múltiplos semestres, mantenha a proteção de escrita e a leitura multi, mesmo se for necessário suspender edições. Use revisão de retorno compatível com os contratos novos ou corrija adiante. Voltar isoladamente à `main` anterior pode tirar o acesso ao histórico de contas comuns. Evite apagar dados recentes como parte do rollback.
- Se o verificador legado já foi excluído, priorize uma revisão com Auth nativo. Qualquer restauração excepcional de cliente que ainda o chame depende da disponibilidade e validação do endpoint e do segredo da revisão antiga.
- A identificação legada mantém os IDs existentes e ocorre por conta. A transição não requer migração destrutiva em lote. Acompanhe marcadores de exclusão antigos em ambiente autorizado e retome o processo pelo fluxo de exclusão.

## Validação manual

- [ ] Confirmar cadastro, recuperação de perfil incompleto, login, logout, troca de senha e recusa nativa do reCAPTCHA.
- [ ] Confirmar solicitação e entrega do link de novo e-mail, manutenção do endereço anterior até o clique, retorno ao login e reconciliação canônica. Validar destino ocupado, link inválido, expirado ou reutilizado e falha de rede. Conferir que notas, dados de perfil e UID permanecem associados.
- [ ] Testar criação inicial, período mais recente, duplicidade, futuro e limites de 8, 12 e 20. Conferir salvamento, reabertura, zero, AF, AS, médias e concorrência em duas abas.
- [ ] Conferir identificação e adiamento de um semestre legado, manutenção de IDs e notas, mudança de conta, média global em ambas as modalidades e comportamento em tela estreita com teclado, toque e os dois temas.
- [ ] Confirmar autorização por UID, negação de gravação acadêmica direta e exclusão com autenticação recente. Conferir Auth, perfil público e privado, histórico e marcador de exclusão.
- [ ] Conferir Analytics em Development e Production com dados sintéticos, oposição à coleta, parâmetros, destinos, eventos de falha e ausência de identificadores, notas ou dados pessoais nos eventos.
- [ ] Conferir cache, logs, pedidos de recarga, recuperação operacional e versão a divulgar. Acompanhar o tráfego do verificador legado antes de retirá-lo.

## Páginas públicas para revisão posterior

- **Privacidade.** Atualizar a seção de exclusão para descrever o botão **Excluir conta** no perfil, a reautenticação e a limpeza do backend. Explicar que contas podem salvar vários semestres, que um período inicial pode ser criado automaticamente e que as notas só são persistidas no fluxo de salvamento. Atualizar o resumo e os metadados que ainda mencionam um semestre. [Página de privacidade](../public/privacidade.html) · [Tela de perfil](../public/usuario.html)
- **Sobre.** Atualizar a versão pública exibida, ainda em V3.1.2, e as descrições de busca e compartilhamento para refletir o histórico gratuito e as modalidades da média global já descritas no corpo. [Página Sobre](../public/sobre.html) · [Versão exibida](../public/js/config.js)
- **Auth e Analytics.** A página de privacidade já descreve a proteção nativa do Auth, o caráter opcional da medição via oposição e a ausência de notas nos eventos próprios. Ao revisar o texto público, conferir a distinção entre App Check inicializado e enforcement por produto, bem como a configuração efetiva das propriedades antes de confirmar a descrição. [Política de privacidade](../public/privacidade.html) · [Avaliação preliminar](Google-Analytics-Avaliacao-de-Legitimo-Interesse.md)

## Pendências aceitas

O proprietário decidiu adiar estes itens após avaliar os resultados da auditoria. Permanecem abertos na candidata.

| Pendência | Efeito conhecido ou verificação em aberto |
| --- | --- |
| Preservação do registro histórico da média legada | A identificação pode salvar `mediaGeralLegada`. Um salvamento posterior sem média calculável pode apagar o documento, inclusive esse registro. |
| Proteção de rascunho ao trocar de semestre | A troca pode descartar alterações não salvas. O tratamento de conflito protege o rascunho no fluxo correspondente. |
| Inicialização antecipada com `initializeRecaptchaConfig(auth)` | Login e cadastro usam o fluxo nativo do SDK, com a inicialização antecipada adiada. |
| Enforcement do App Check nas Functions | A integração no frontend e os controles opcionais das callables existem. A exigência em produção foi adiada. |
| Parser HTTP gerenciado e CVE-2026-111181 | O lockfile da aplicação inclui `body-parser` 1.20.4, mas não confirma o parser efetivo na revisão gerenciada. Verificar qual versão processa o ingresso e se corpos comprimidos chegam ao parser. Caso se confirme exposição, avaliar a correção na árvore efetiva. [Advisory](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828) |
