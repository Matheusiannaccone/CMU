# CMU — Publicação e retirada do verificador legado

Login e cadastro usam diretamente o Firebase Auth. O Identity Platform avalia o reCAPTCHA Enterprise para e-mail e senha. A inicialização antecipada do SDK ficou para uma etapa separada. A reautenticação, a alteração de e-mail por link, a autorização das Functions, as Rules e o App Check preservam as configurações existentes.

## Impacto esperado

| Operação | Antes | Depois |
| --- | --- | --- |
| Tentativa que passava pelo verificador personalizado | Uma invocação de `verifyRecaptcha` e, em produção, um POST da Function para `SiteVerify` | Zero invocações e zero chamadas ao `SiteVerify` por esse caminho |
| Login bem-sucedido | `syncEmail` consulta o estado do perfil e sincroniza o endereço canônico | Mesmo fluxo, com gravação privada quando o valor muda |
| Cadastro bem-sucedido | `onUserCreated`, `syncEmail` e a transação de conclusão do perfil | Mesmo fluxo, com as mesmas operações do Firestore |
| Tentativa recusada | O verificador da interface podia interromper a operação antes do Auth | O Auth decide pela proteção nativa e pelos demais controles já configurados |

A economia de Firestore é zero por chamada retirada, pois o verificador legado não consultava nem gravava dados. A remoção elimina a espera pela callable e pelo POST ao Google. A latência observada ainda depende do App Check, da rede e do carregamento e de eventuais repetições do SDK de Auth. As avaliações nativas e as atestações do App Check seguem seus próprios fluxos e cotas. A queda de chamadas ao `SiteVerify` reduz execução do backend e pode reduzir avaliações legadas faturáveis. A diferença na fatura depende de tráfego, franquias e do projeto de cobrança da chave. [Cotas e faturamento do reCAPTCHA](https://docs.cloud.google.com/recaptcha/quotas) · [Preços do reCAPTCHA](https://cloud.google.com/security/products/recaptcha)

## Ordem de publicação

1. Após autorização, valide em homologação cadastro, login, logout, reautenticação, troca de senha, alteração de e-mail e exclusão com contas sintéticas. Confira recusas nativas, métricas de Auth e App Check, ausência da chamada legada no navegador e integridade acadêmica. O CMU não oferece uma tela de recuperação de senha nesta versão. A suíte valida a recuperação diretamente no SDK e Auth Emulator.
2. Publique primeiro o frontend no ambiente de produção do CMU. Mantenha a Function legada publicada para abas abertas e versões em cache. Valide a nova versão com cache limpo e com uma aba antiga. Avalie as invocações da Function por uma janela que cubra os tempos de cache do ambiente e o uso das abas antigas. Após a retirada, oriente clientes remanescentes a recarregar a página.
3. Durante a transição, evite um deploy geral de Functions. O Firebase CLI pode detectar a Function ausente no código e oferecer sua exclusão implícita. Se outra Function precisar ser atualizada nesse período, selecione nominalmente apenas as Functions necessárias. As Firestore Rules podem ser publicadas separadamente se uma publicação autorizada exigir isso. Esta retirada não depende de mudança nas Rules. [Exclusão explícita e implícita](https://firebase.google.com/docs/functions/manage-functions#delete_functions)
4. Depois de validar o frontend e confirmar que o tráfego legado residual é aceitável, execute a exclusão explícita com confirmação interativa:

   ```powershell
   firebase functions:delete verifyRecaptcha --project calculadora-medias --region southamerica-east1
   ```

5. Após a janela de reversão, confira se alguma revisão implantada, outro ambiente ou ferramenta ainda usa o segredo `RECAPTCHA_SECRET` no Secret Manager. Essa referência existia apenas no verificador dentro do código revisado. A cópia do segredo pode ser retirada separadamente quando já estiver dispensada. **Preserve a chave reCAPTCHA v3 registrada para o App Check**, pois é a mesma chave pública antes presente no verificador legado. Preserve também a credencial registrada no App Check e as chaves gerenciadas pelo Identity Platform. O escopo desta auditoria não confirma se o valor no Secret Manager é uma cópia da credencial usada pelo provedor de App Check.

## Reversão

Enquanto a Function legada estiver publicada, a versão anterior do frontend pode ser reaplicada mantendo a política nativa. Após excluir a Function, só use um frontend que volte a chamá-la depois de restaurar e validar a Function da revisão anterior em `southamerica-east1`, com seu segredo disponível. Para falhas da interface que não exijam o verificador legado, recupere uma versão conhecida do frontend que use apenas o Firebase Auth. Faça qualquer publicação ou restauração mediante autorização.
