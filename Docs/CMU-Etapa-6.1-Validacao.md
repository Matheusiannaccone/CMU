# Etapa 6.1 — Identificação de semestres antigos

Na `main`, `resolveSingleSemester` criava `semestre-unico` com o nome “Semestre atual” e vinculava o ID em `semestreUnicoId`. Quando já havia um documento, reutilizava seu ID. A Custom Claim `multiSemester` separava os fluxos. Na branch atual, a listagem autenticada inclui todos os documentos da conta e as regras reservam as escritas acadêmicas às Functions. A migração preserva o ponteiro antigo e dispensa a claim.

A identificação usa o período normalizado no nome. Um documento com período válido permanece identificado, inclusive quando tem ID `semestre-unico`. A data de criação serve apenas de sugestão, e um período fora da janela permitida exige que o usuário escolha outro período ou adie. Matérias com notas em branco, ausentes ou incompatíveis continuam no documento de origem. Somente valores numéricos finitos entre zero e dez participam do recálculo. Se a média anterior divergir, seu valor fica em `mediaGeralLegada` no documento da média. A revisão das notas continua com o valor anterior, ou zero implícito. A transação usa a revisão de criação no perfil para serializar a identificação e a criação de semestres.

## Validação no ambiente de teste

1. Entre em uma conta sintética com um semestre sem período e notas salvas. Confira a sugestão, os períodos desabilitados e o bloqueio de Escape. Repita em tema claro e escuro e em uma tela estreita.
2. Escolha **Decidir depois**. Confira o aviso, retorne por **Nomear o semestre** e verifique se a escolha foi mantida. Adie e confirme a ciência.
3. Saia e entre novamente. Selecione **Semestre não identificado**, confira o aviso discreto, edite e salve uma nota. Compare as duas modalidades da média global.
4. Use **Nomear o semestre**, confirme um período e confira o seletor e a média sem recarregar a página. Repita com período atual parcial, zero e período anterior incompleto. Confira os IDs e as matérias no emulador.
5. Simule uma falha na chamada `migrateLegacySemester`. Confira a mensagem, a seleção preservada e a possibilidade de tentar novamente. Entre em outra conta no mesmo navegador e confira seu próprio estado.

## Analytics Development

O catálogo tem 44 eventos. Confira os cinco eventos no DebugView da propriedade Development e cadastre `migration_source` como uma dimensão personalizada com escopo de evento se precisar de relatórios por caminho. Evite marcar todos os eventos como eventos principais. O parâmetro só acompanha `legacy_semester_identified` e aceita `initial_prompt`, `warning_return` e `semester_selector`. Nenhum identificador, período ou nota é enviado.

`warning_return` distingue o retorno do aviso na abertura automática. A abertura posterior pelo seletor conserva a origem `semester_selector` durante aquela interação.

| Evento | Gatilho |
| --- | --- |
| `legacy_semester_prompt_view` | Abertura efetiva da janela de identificação. Voltar do aviso retoma a mesma janela. |
| `legacy_semester_warning_view` | Primeira exibição da confirmação de adiamento naquela abertura. |
| `legacy_semester_deferred` | Ciência confirmada e adiamento gravado pela primeira vez no semestre. |
| `legacy_semester_identify_attempt` | Envio de um período habilitado, incluindo uma nova tentativa após falha. |
| `legacy_semester_identified` | Identificação gravada e confirmada pelo backend, com a origem em `migration_source`. |

| Pergunta | Medida sugerida |
| --- | --- |
| Identificação imediata | Sessões observadas com abertura e sucesso `initial_prompt` na sequência, divididas pelas sessões com abertura. Para medir confirmação antes do adiamento, inclua `warning_return` e explicite esse recorte. |
| Adiamento | Sessões com aviso seguido de `legacy_semester_deferred`, divididas pelas sessões com aviso. |
| Reconsideração | Sessões com aviso seguido de sucesso `warning_return`, divididas pelas sessões com aviso. A medida capta reconsiderações que chegaram ao sucesso. |
| Identificação posterior | Usuários observados com adiamento seguido de sucesso `semester_selector`, divididos pelos usuários observados com adiamento na coorte. Use uma janela fixa para o retorno. |
| Sucesso das tentativas | Eventos de sucesso divididos por eventos de tentativa no mesmo intervalo. Uma nova tentativa após falha entra no denominador. Confirmação recuperada por repetição idempotente não gera um segundo sucesso. |
| Abandono estimado | Sessões com abertura sem adiamento confirmado nem identificação até o fim da sessão. Trata-se de uma estimativa sensível a falhas de coleta e sessões de retorno. |

Contagens de eventos incluem usos repetidos, sessões agrupam interações na mesma visita e usuários observados representam identificadores pseudônimos do GA4. Oposição, navegadores diferentes, cookies, bloqueadores e perda de eventos limitam a cobertura. Um mesmo usuário observado pode operar mais de uma conta. O catálogo mede as interações observadas, sem representar um censo das contas.

## Consumo adicional estimado

| Cenário | Leituras | Escritas | Exclusões | Invocações |
| --- | ---: | ---: | ---: | ---: |
| Conta nova ou antiga vazia | 0 | 0 | 0 | 0 |
| Conta antiga já identificada | 0 | 0 | 0 | 0 |
| Confirmação | 4 + N + máx(1, M) | 2–3 | 0 | 1 |
| Adiamento | 2 | 1 | 0 | 1 |
| Retorno depois de adiar | 0 | 0 | 0 | 0 |
| Repetição da mesma identificação | 3 | 0 | 0 | 1 |

N é o total de semestres e M o total de matérias do semestre. A estimativa é incremental sobre o fluxo existente, inclui a leitura do marcador de exclusão e supõe uma tentativa de transação. A gravação da média ocorre só quando necessário. Repetições automáticas por concorrência podem acrescentar leituras. O adiamento usa o documento já lido pela listagem. Alternar a modalidade da média continua sem operações. A listagem inicial de médias continua existente, e semestres não identificados deixam de disparar verificações de conclusão legada.

## Arquivos da etapa

- Backend em `functions/index.js`, `functions/legacySemester.js` e `functions/semesterGrades.js`.
- Janelas e integração em `public/index.html`, `public/styles/index.css`, `public/js/legacySemesterDialog.js` e `public/js/index.js`.
- Listagem, cache e Analytics em `public/firestore/carregarSemestres.js`, `public/firestore/mediaGlobal.js` e `public/firebase/analytics.js`.
- Testes em `functions/test/legacy-semester.test.cjs`, `functions/test/v3-functional-fixes.test.cjs`, `tests/unit/global-average-session.test.cjs`, `tests/e2e/v3-flows.spec.js` e `tests/e2e/analytics/{harness,journeys.e2e}.cjs`.
- Documentação neste roteiro, em [Testes E2E](Google-Analytics-Testes-E2E.md) e em [Configuração das propriedades](Google-Analytics-Configuracao-das-Propriedades.md).
