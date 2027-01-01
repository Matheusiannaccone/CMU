# CMU — Arquitetura e regras de negócio

## Componentes

- [`public/`](../public/) contém todo o frontend. `firebase/` inicializa os SDKs, `firestore/` integra os dados acadêmicos e `js/` implementa cálculos, autenticação, perfil e interação. Vercel serve as páginas e os módulos estáticos. Firebase Hosting é usado no ambiente local.
- [`functions/`](../functions/) contém o backend. Firebase Cloud Functions executa na região `southamerica-east1` com Node.js 22. Cloud Firestore persiste os dados e Identity Platform protege o login por e-mail e senha. O navegador usa Firebase App Check fora de localhost.
- [`scripts/`](../scripts/) contém a ferramenta administrativa de proteção nativa do Auth. Execute procedimentos administrativos apenas no ambiente autorizado. [Administração do Auth](CMU-Etapa-5.2-Administracao-Auth.md)
- O Firebase Analytics envia eventos ao GA4 nas propriedades separadas de Development e Production. O AdSense tem integração própria na página inicial. [Referência técnica de Analytics](Google-Analytics-Referencia-Tecnica.md)

## Modelo de dados e autorização

| Caminho | Conteúdo e acesso |
| --- | --- |
| `usuarios/{uid}` | Nome, sobrenome, nascimento, curso, média mínima e metadados de coordenação. O proprietário lê e atualiza apenas os campos autorizados pelas Rules. |
| `usuarios_priv/{uid}` | Cópia canônica do e-mail, sincronizada pelo backend a partir do Auth. Sem acesso direto pelo cliente. |
| `usuarios/{uid}/semestres/{id}` | Nome/período, data de criação, estado da identificação legada e revisão das notas. |
| `usuarios/{uid}/semestres/{id}/materias/{id}` | Nome e notas AC1, AC2, AF, AG e AS. |
| `usuarios/{uid}/medias/{id}` | Média geral do semestre, indicador de conclusão e, quando aplicável, registro de média legada. |
| `accountDeletions/{uid}` | Marcador privado e estado da limpeza de conta, usados para bloquear gravações e coordenar a retomada. |

As Rules concedem leitura acadêmica apenas para o UID autenticado e vedam as gravações acadêmicas diretas. As Functions usam o UID verificado e o Admin SDK para escrever. No cadastro, o backend garante o perfil privado e o cliente completa o perfil principal sob as Rules. A exclusão exige autenticação recente. [Segurança](CMU-Etapa-5-Seguranca.md) · [Rules](../firestore.rules)

| Function | Tipo | Responsabilidade |
| --- | --- | --- |
| `createSemester` | Callable, 2ª geração | Inicializa o primeiro semestre ou valida e cria um período, verificando duplicidades e teto. |
| `migrateLegacySemester` | Callable, 2ª geração | Identifica ou registra o adiamento da identificação de um semestre antigo. |
| `saveSemesterGrades` | Callable, 2ª geração | Valida o lote e sua revisão. Persiste diferenças nas matérias e recalcula a média na transação. |
| `syncEmail` | Callable, 2ª geração | Obtém o e-mail da conta no Auth, sincroniza a cópia privada e pode verificar a completude do perfil. |
| `deleteAccount` | HTTP, 2ª geração | Valida token, revogação e recência e inicia a exclusão da conta e dos dados. |
| `deleteUserData` | Firestore, 2ª geração | Reconcilia a remoção de um perfil e seus dados associados. |
| `onUserCreated` | Auth, 1ª geração | Inicializa o perfil privado após a criação da conta. |
| `onUserDeleted` | Auth, 1ª geração | Reconcilia a limpeza após a exclusão no Auth. |

## Regras de negócio

- Visitantes podem calcular com até 8 matérias. Toda conta cadastrada tem acesso gratuito a até 20 semestres e 12 matérias por semestre. A claim histórica `multiSemester` deixou de ser necessária. Registros legados excedentes continuam visíveis. Para salvar um semestre acima de 12 matérias, é preciso reduzi-lo ao limite.
- O calendário usa o fuso `America/Sao_Paulo`. Os períodos são normalizados como `AAAA/1` ou `AAAA/2`. A criação e a identificação rejeitam duplicidades, períodos futuros e anos anteriores ao ano atual menos 10. O limite é por **ano civil**, com ambos os períodos do ano inicial elegíveis se estiverem no passado.
- Com a lista vazia, a primeira abertura autenticada solicita a criação do período atual. Se já houver semestres, a interface abre o período identificado mais recente. Se todos forem não identificados, tenta o ID histórico `semestre-unico` e então a primeira opção da lista.

### Cálculos

**Média da matéria** = AC1 × 0,15 + AC2 × 0,30 + AF × 0,45 + AG × 0,10. São consideradas notas válidas de 0 a 10. Campos vazios não redistribuem seu peso. A AS é avaliada como substituta de cada nota já preenchida e só é aplicada se aumentar a média.

**Média geral** é a média aritmética das matérias calculáveis, a partir dos resultados individuais antes do arredondamento. A média semestral é arredondada para duas casas. O semestre é completo quando tem matérias e todas têm AC1, AC2, AF e AG válidas. AS é opcional.

**AF necessária** = (meta − AC1 × 0,15 − AC2 × 0,30 − AG × 0,10) ÷ 0,45. Requer AC1 e AC2. AG ausente contribui com zero. A meta padrão é 5, com opção de usar a meta do perfil. Resultado abaixo de zero aparece como 0. Acima de 10, a interface informa que atingir a meta é impossível.

**Média global** dá peso igual a cada média semestral salva e elegível. A modalidade padrão inclui semestres completos. A segunda acrescenta a média parcial do período acadêmico atual quando o período tem um único semestre identificado com média válida. Períodos não identificados ficam fora de ambas. A mudança de modalidade recalcula em memória.

### Semestres legados

Na linha anterior, `resolveSingleSemester` criava ou reutilizava um semestre e mantinha `semestreUnicoId` no perfil. A V3.1.3 mantém os IDs, notas e ponteiros existentes. A identificação normaliza o nome no documento já armazenado. `createdAt` sugere um período na interface. Um período já válido continua identificado, inclusive no ID `semestre-unico`.

O adiamento fica salvo em `legacyIdentificationDeferred` e a identificação pode ser retomada no seletor. A migração recalcula a média a partir das notas válidas, mantém as matérias originais e guarda a média anterior divergente em `mediaGeralLegada` quando aplicável. O salvamento posterior sem média calculável pode excluir esse registro. [Pendências aceitas](CMU-Publicacao-e-Recuperacao.md#pendências-aceitas)

A migração e a criação serializam mudanças por meio de `semesterCreationRevision`. Em uma tentativa, a identificação consulta 4 documentos pontuais, a lista de semestres e as matérias do semestre e faz 2 a 3 escritas. O adiamento novo usa 2 leituras e 1 escrita. A repetição da identificação confirmada usa 3 leituras e zero escritas. São estimativas de operações, sujeitas a retentativas.

## Desenvolvimento e testes

Use Node.js 22 para Functions, npm e Firebase CLI. A raiz declara Node.js 24 no manifesto do tooling. A auditoria validou todas as suítes com Node.js 22.17.1, Firebase CLI 15.9.0 e JDK 22. Chromium é necessário para E2E funcional e o Chrome instalado é usado no Analytics. [Comandos de instalação e execução](../README.md#desenvolvimento-local)

Em localhost, o SDK usa o projeto `testes-3f44e` nos emuladores. O filtro `v3-flows.spec.js` executa os 43 cenários funcionais versionados, mesmo em cópias com testes locais de aprendizado. Use somente dados sintéticos e uma instância isolada. O E2E funcional limpa Auth e Firestore locais no início. O projeto padrão do CLI em `.firebaserc` é o de produção. Passe `--project testes-3f44e` no comando de emuladores. As suítes esperam portas fixas em loopback, com Hosting 5000, Functions 5001, Firestore 8080 e Auth 9099. Integrações com CDN e Google Tag exigem acesso aos seus arquivos públicos.

Apenas o domínio público canônico ativa a configuração de produção do frontend. Localhost e previews previstos usam a configuração Development, com emulação automática em localhost. O E2E usa as Rules locais e cobre perfis reais do Auth Emulator. O Analytics observa eventos e intercepta o transporte para GA4. Emuladores não reproduzem a decisão de risco real do reCAPTCHA, a entrega de e-mail, IAM, cobrança nem o comportamento do ingresso gerenciado. [Testes de Analytics](Google-Analytics-Testes-E2E.md) · [Validação manual](CMU-Publicacao-e-Recuperacao.md#validação-manual)
