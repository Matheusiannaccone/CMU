# Google Analytics — Referência técnica do CMU

Referência consolidada dos quatro módulos, confrontada com o código local em 28/11/2026. Os nomes de eventos, parâmetros, valores de configuração e caminhos de código conservam sua grafia técnica.

## 1. Visão geral e arquitetura

O frontend em `public/` usa módulos ES e navegação por documentos HTML, sem roteador de aplicação de página única. `public/firebase/app.js` seleciona o Firebase e `public/firebase/analytics.js` centraliza a integração do Analytics SDK 11.0.1, a configuração da Google Tag, a validação dos eventos, a oposição e os cliques compartilhados.

A [configuração das propriedades](Google-Analytics-Configuracao-das-Propriedades.md) trata do painel. A [avaliação preliminar de legítimo interesse](Google-Analytics-Avaliacao-de-Legitimo-Interesse.md) conserva sua finalidade e conteúdo jurídico. Seu inventário de tratamento e eventos permanece pendente de revisão especializada após a ampliação da instrumentação.

## 2. Inicialização do Firebase Analytics

`isSupported()` precede `initializeAnalytics()`. A promessa de inicialização é reutilizada no documento. Antes de carregar a tag, o código coloca no `dataLayer` um comando `set` com o contexto controlado da página, a aquisição e as opções de privacidade. A inicialização usa **`send_page_view: true`** e a Google Tag envia a visualização inicial. Não há `logEvent("page_view")` manual.

Essa configuração substituiu o envio manual que produzia um segundo evento após a visualização automática com título do HTML. O teste histórico da correção encontrou uma visualização em Início, Sobre e Privacidade com SDK real e envios interceptados. `pageshow` apenas reaplica a preferência. O código não cria uma visualização manual para uma página restaurada pelo cache do histórico. A coleta automática de histórico e seus efeitos precisam ser conferidos na propriedade.

## 3. Separação de ambientes

| Ambiente | Domínio autorizado para Analytics | Projeto Firebase | Fluxo |
| --- | --- | --- | --- |
| Desenvolvimento (Development) | `localhost`, `127.0.0.1` e previews com padrão `calculadora-medias-universitarias-[a-z0-9-]+.vercel.app` | `testes-3f44e` | `G-M12HXN869H` |
| Produção (Production) | `calculadora-medias-universitarias.vercel.app` | `calculadora-medias` | `G-T8E85KH615` |

Outros hosts não inicializam Analytics, embora a seleção geral de Firebase de `app.js` use desenvolvimento fora do domínio oficial. Validar os aliases reais de preview. A correspondência de nome de domínio é um controle do cliente e não comprova propriedade do host.

## 4. Registro de eventos

`trackEvent(eventName, parameters)` aceita apenas o catálogo da seção 14. O módulo reconstrói o objeto enviado com os campos aprovados. Parâmetros excedentes são descartados. Parâmetro obrigatório inválido impede o evento. A função verifica ambiente e oposição antes e depois de obter a instância e absorve falhas de medição.

`trackAuthFormStart()`, `operationDuration()` e `trackOperationFailure()` reutilizam esse mesmo registro. Os módulos funcionais não inicializam outra instância do Analytics.

## 5. Oposição à coleta

A ausência de oposição habilita a coleta nos ambientes autorizados. `cmu_analytics_opt_out=true` bloqueia a inicialização e novos eventos. `false` permite reativação. A antiga decisão `cmu_analytics_consent=denied` é migrada para oposição quando a nova chave não existe. A antiga aceitação não conta como oposição.

A desativação aciona `ga-disable-<ID>`, o controle do Firebase e a tentativa de remoção dos cookies próprios `_ga` e `_ga_<ID>` acessíveis no host. A preferência é reaplicada em outras páginas e sincronizada entre abas via `storage`. Ela não exclui dados históricos nem desfaz requisições já transmitidas.

O botão da página Privacidade permite consultar, desativar e reativar. A chamada de abertura automática do aviso está comentada. Assim, a coleta padrão pode começar antes que o visitante encontre esse controle. Fechar o painel usa a chave independente `cmu_analytics_notice_dismissed`. Falha de leitura do armazenamento bloqueia a coleta. Se a gravação falhar, a escolha vale na página e a interface informa a limitação.

## 6. Contexto e identificação das páginas

Todos os eventos personalizados recebem `page_title` fixo, `page_path` controlado, `page_location` formado pela origem atual mais a rota controlada e `page_referrer=""`. O contexto também é fornecido à configuração da tag para os eventos automáticos. Consultas e fragmentos são descartados.

| Rota | Título |
| --- | --- |
| `/index.html` (inclui `/`) | Início |
| `/cadastro.html` | Criar conta |
| `/login.html` | Entrar |
| `/usuario.html` | Perfil |
| `/sobre.html` | Sobre |
| `/contato.html` | Contato |
| `/privacidade.html` | Política de Privacidade |
| `/404.html` e caminhos desconhecidos | Página não encontrada |

A 404 usa o mesmo `page_view`. Seu link de recuperação gera exclusivamente `not_found_recovery_click`. Os links institucionais do rodapé continuam em `navigation_click`.

## 7. Aquisição e navegação

`first_visit`, `session_start` e `user_engagement` são recursos automáticos do GA4. Origem, mídia, campanha e grupo de canais são analisados nas dimensões de primeiro usuário ou de sessão. Categoria de dispositivo, sistema, navegador e informações de tela disponíveis dependem da coleta automática e dos controles da propriedade. Nenhuma coleta própria de User-Agent ou cronômetro de engajamento foi adicionada.

O módulo configura campos nativos da tag (`campaign_source`, `campaign_medium`, `campaign_name`). O GA4 aplica suas regras de atribuição e agrupamento. A classificação real em relatórios precisa ser confirmada em Development.

- **Busca orgânica:** um referenciador reconhecido de Google (incluindo google.com.br), Bing, DuckDuckGo ou Yahoo gera uma origem aprovada e mídia `organic`.
- **Redes sociais:** Facebook, Instagram, LinkedIn e X/Twitter reconhecidos geram uma origem aprovada e mídia `social`.
- **Links externos:** outros referenciadores HTTP/HTTPS geram apenas `external / referral`. O domínio e o caminho reais são descartados.
- **Acesso direto** ou navegação interna sem campanha válida: nenhum campo de campanha adicional. Ausência de referenciador também pode ocorrer por políticas do navegador ou do site de origem. O GA4 pode atribuir uma sessão sem nova origem identificável a uma origem não direta anterior.
- **Campanhas:** só é aceito o identificador público `cmu_divulgacao`, com um dos pares `instagram/social`, `facebook/social`, `linkedin/social`, `newsletter/email` ou `parceiro/referral`. Exemplo de consulta aprovada: `?utm_source=newsletter&utm_medium=email&utm_campaign=cmu_divulgacao`. Outros valores, inclusive pessoais, e parâmetros como `utm_term` e `utm_content` não são copiados. Uma campanha rejeitada segue a classificação normal do referenciador.

O nome de campanha e os pares são convenções fixas deste módulo. Novas campanhas exigem revisão da lista no código. Um link com UTM aceita informa a etiqueta declarada no link, não comprova sua origem. Nenhum novo identificador persistente foi introduzido.

### Elementos instrumentados

| navigation_area | Onde | destination |
| --- | --- | --- |
| `header` | Links Fazer login e Cadastrar/Usuário no cabeçalho de Início, Sobre, Contato e Privacidade | `login`, `signup`, `user` |
| `auth` | Links entre as páginas de login e cadastro | `login`, `signup` |
| `main_menu` | Menu principal de Início, Sobre, Contato, Privacidade e Perfil | `home`, `about`, `contact`, `privacy` |
| `footer` | Links institucionais das oito páginas, inclusive 404 | `about`, `contact`, `privacy` |
| `calculator_help` | Link Como calculamos as médias, na calculadora | `about` |

O destino é resolvido pelo caminho interno aprovado no momento do clique, inclusive quando o cabeçalho troca Cadastrar por Usuário. Os botões de formulário, troca de tema, saída, preferências, o link avulso da 404 e os links no conteúdo institucional ficam fora desse evento. A navegação segue seu comportamento padrão, inclusive com teclado. O envio é de melhor esforço: fechamento ou navegação imediata antes da inicialização da tag pode resultar em perda de um clique.

## 8. Calculadora e personalização visual

- `public/js/index.js`: início, edição manual, AS, operação concluída de matéria e solicitação de AF. Início, cada tipo de campo e uso de AS são registrados no máximo uma vez por documento da calculadora, por estado em memória. Uma nova carga começa sem esse estado e ainda exige interação. Uma restauração do mesmo documento pelo navegador conserva o estado. Isso não é o identificador nem a sessão oficial do GA4.
- `public/js/calcularAF.js`: retorna a classificação da meta após o cálculo e registra a falha na leitura. Reutiliza a única leitura existente para visitantes autenticados e usa diretamente a meta padrão para os demais. Cliques enquanto a tentativa está pendente são agrupados na mesma operação. Uma próxima tentativa deliberada pode registrar outra falha.
- `public/js/theme.js`: os controles manuais enviam o tema ou o modo aplicado. Selecionar o tema atual não registra uma mudança. O carregamento de preferências em `themeBootstrap.js` não gera eventos.

Os pesos, a comparação da média com AS e a fórmula da AF continuam os mesmos. A instrumentação de AS observa a substituição vantajosa na comparação existente. Ela não roda em recálculos automáticos de notas carregadas ou por remoção. A AF continua registrando a solicitação após a execução, inclusive se não houver dados suficientes para exibir um resultado em alguma matéria. Uma falha de leitura interrompe a execução, sem enviar o evento de conclusão. Os limites são de oito matérias para visitantes e 12 para autenticados. Uma tentativa bloqueada gera o resultado de limite e preserva a classificação de adição concluída em subject_add.

## 9. Cadastro, autenticação e saída

`public/js/cadastro.js` e `public/js/login.js` instrumentam os formulários. O início ocorre uma vez por documento e uma nova carga exige nova digitação ou seleção. Formulários ignoram submissões simultâneas durante a operação e novas submissões após o sucesso antes do redirecionamento. `public/js/script.js` dispara os eventos de saída. Em `public/js/usuario.js`, a comparação usa a média já carregada e a última gravação confirmada, sem nova leitura. O redirecionamento do perfil aguarda a entrega do evento de saída ao SDK, sem depender da confirmação de rede. Em `public/firebase/analytics.js`, `auth_page_switch` usa as duas rotas fixas e não repete o evento ao recarregar ou restaurar uma página pelo histórico. Políticas que omitem o caminho do referenciador podem impedir a medição. O `navigation_click` do Módulo 01 continua sendo o clique na origem. O `auth_page_switch` mede a chegada.

`sign_up` também representa a conclusão efetiva de um perfil recuperado. `update_profile` representa a confirmação do formulário de nome, sobrenome e média mínima, inclusive quando a interface detecta que o perfil já está atualizado. A solicitação por link, a confirmação do novo e-mail, a sincronização canônica e a exclusão de conta ficam fora desse evento. A solicitação também fica fora de `profile_update_attempt`. O login após confirmar o endereço mantém o evento normal de login. O fluxo de e-mail não envia endereços, senhas, tokens ou links de confirmação ao Analytics.

## 10. Salvamento e atualização de dados

`public/firestore/salvarNotas.js` emite `save_grades` após confirmação de `saveSemesterGrades`. O backend devolve o tipo do salvamento e informa se houve mudança. Uma resposta perdida registra falha técnica. A primeira resposta confirmada após a repetição da mesma operação registra o sucesso uma vez. O identificador de requisição permanece no fluxo operacional de salvamento e fica fora do Analytics.

`first_save` indica a primeira gravação de matérias em um semestre que estava vazio. `update_existing` inclui confirmações sem alterações, identificadas separadamente por `save_result=unchanged`. A faixa de matérias usa o conjunto confirmado pela Function. Legados com mais de 12 são recusados antes do envio e pertencem ao resultado de validação. `save_grades_unauthenticated` continua cobrindo o bloqueio anônimo. `save_grades_failure` cobre as demais falhas, com motivos controlados.

Um clique em um estado idêntico ao que a Function já confirmou no formulário atual emite `save_grades_attempt`. A interface informa que as notas estão atualizadas. `save_grades` é emitido quando há uma nova confirmação da Function.

## 11. Conversão e retenção

| Pergunta | Análise disponível |
| --- | --- |
| Descoberta até cadastro | Funil fechado com `first_visit → sign_up_start → sign_up`. Para medir a taxa entre primeiras visitas e cadastro incluindo quem pulou um início observável, comparar também a sequência `first_visit → sign_up`. |
| Abandono estimado | Funis `sign_up_start → sign_up_attempt → sign_up` e `login_start → login_attempt → login`. Ausência de conclusão na janela escolhida não confirma abandono definitivo. Não há evento de saída de página para inferir abandono. |
| Primeiro salvamento após cadastro | Funil `sign_up → save_grades`, com `save_type = first_save` na segunda etapa. A taxa corresponde aos navegadores observados com a sequência completa. |
| Intervalo até primeiro salvamento | Usar **Mostrar tempo decorrido** nesse funil. O GA4 calcula a média para quem alcançou a etapa final. O código não envia data de cadastro nem cria identificador para vincular as ações. [Exploração de funil do GA4](https://support.google.com/analytics/answer/9327974). |
| Retorno em sete ou 30 dias | Usar coorte diária com primeiro contato como entrada para visitantes, ou `sign_up` para novos cadastrados, e atividade como retorno. Ler D7 e D30 como dias no fuso da propriedade, conforme a continuidade do identificador. [Exploração de coortes](https://support.google.com/analytics/answer/9670133). |
| Retorno para editar | Observar `save_grades` com `save_type=update_existing` e `save_result=changed` numa sessão ou dia posterior. A análise usa o navegador observado. |
| Incentivos ao cadastro | Comparar funis fechados com `page_view` de Início, bloqueio anônimo por incentivo, `page_view` de Criar conta, `sign_up_start`, `sign_up`, primeiro salvamento e retorno. O bloco da nona matéria usa `academic_limit_reached` com `subjects_guest/blocked`. Os outros dois usam `account_feature_blocked`. Um navegador pode aparecer em mais de um incentivo. |

### Limites de identidade, consulta e prazo

O GA4 associa eventos observados pelo identificador pseudônimo do navegador. A configuração existente usa `cookie_domain: "none"` (restrito ao host), `cookie_expires: 2592000` (30 dias) e `cookie_update: false` (sem renovação a cada visita). Navegadores, políticas de armazenamento, troca de dispositivo/host e oposição podem quebrar a continuidade antes de D7. D30 fica no limite dessa validade. Se a pessoa recebeu o cookie antes de se cadastrar, a validade restante começa ainda menor para a coorte de cadastro. Portanto D30 é cobertura incompleta, não uma taxa confiável de retorno de contas. Decidir futuramente se essa medição limitada é suficiente, sem ampliar a persistência dentro deste módulo. [Configuração da tag](https://developers.google.com/analytics/devguides/collection/ga4/reference/config#cookie_update) e [cookies do GA4](https://support.google.com/analytics/answer/11397207).

O evento operacional de carregamento indica consulta e processamento concluídos, inclusive de semestre vazio. Ele não demonstra leitura das notas pelo visitante. Perfil ou login isolados também não comprovam consulta efetiva.

## 12. Monitoramento de erros

- **reCAPTCHA:** `public/js/recaptcha.js` registra `recaptcha_failure` para o erro final reconhecido do SDK Firebase Auth em login ou cadastro. Token ou ação inválida e falha explícita do captcha geram `rejected`. Token ausente ou integração indisponível geram `unavailable`. As categorias `timeout` e `unknown` continuam no catálogo histórico. Falhas genéricas de rede ou timeout seguem o diagnóstico de rede quando classificáveis. As tentativas representam submissões do usuário, inclusive quando o SDK repete a solicitação internamente. A reautenticação mantém a mensagem de erro local.
- **Firestore:** `permission-denied` ou `firestore/permission-denied` nas operações selecionadas. O código homônimo de Cloud Functions não comprova que a negação veio do Firestore.
- **Rede:** o classificador central usa códigos explícitos de timeout, rede ou indisponibilidade. Rede/indisponibilidade com navegador desconectado resulta em `offline`. Erro explícito de rede com navegador conectado resulta em `connection`. Indisponibilidade sem causa mais específica resulta em `unknown`. Credenciais, validações, permissões e códigos genéricos do backend ficam fora dessa classificação.
- **JavaScript:** as capturas locais das operações selecionadas reconhecem erros nativos de programação, como `TypeError` e `ReferenceError`. A configuração da AF continua com o evento próprio do Módulo 02. Apenas uma falha durante o processamento da AF pode gerar o novo evento. Erros de outras partes da página não são observados globalmente.
- **Deduplicação:** o classificador escolhe no máximo uma categoria técnica. Falhas de reCAPTCHA ficam no próprio fluxo e não entram novamente no classificador. Um erro técnico pode coexistir com o resultado de login ou com a medição de carregamento, que representam a conclusão da operação, e não outra causa técnica.

## 13. Métricas de desempenho

O relógio é `performance.now()`. A duração é arredondada ao múltiplo de 100 ms mais próximo, com mínimo de 100 ms. Nenhum timestamp absoluto é transmitido.

| Operação | Janela medida | Taxa de sucesso |
| --- | --- | --- |
| Login | Da submissão aceita até o retorno de Authentication. Inclui a espera anterior do reCAPTCHA para as tentativas que chegam à autenticação. | `login / login_attempt` para o funil completo, incluindo formulários interrompidos antes de autenticar. Para avaliar só autenticações com resultado, `login / (login + login_failure)`. Duração em ambos os resultados. |
| Salvamento | Da validação local concluída até a resposta confirmada da Function. | Para tentativas autenticadas com resultado observado, comparar confirmações e `save_grades_failure`. Separar bloqueios, conflitos e falhas técnicas. Duração só nas confirmações. |
| Carregamento | Do início da carga selecionada até leitura, renderização e recálculo concluídos, ou falha. | Comparar sucesso e falha por origem. Respostas obsoletas ficam fora da amostra. Abertura de um semestre novo vazio também é medida. |

Comparar os eventos no mesmo período e fluxo. O GA4 pode perder tentativas ou resultados por bloqueio, oposição ou saída da página. O evento de desempenho de consulta existe para esta métrica operacional e não identifica o semestre nem comprova que o visitante visualizou notas.

## 14. Catálogo completo de eventos e parâmetros

Cada linha indica parâmetros específicos além do contexto comum da seção 6. `duration_ms` exige inteiro seguro, mínimo 100 e múltiplo de 100. `auth_page_switch` exige páginas diferentes. Os arquivos e os detalhes dos gatilhos estão nas seções funcionais.

| Evento | Parâmetros e valores permitidos | Gatilho e comportamento |
| --- | --- | --- |
| `calculator_start` | Nenhum | Primeiro nome de matéria preenchido, primeira nota válida digitada, primeira adição ou remoção concluída, ou primeira solicitação de AF. |
| `subject_add` | Nenhum | Após a inserção da matéria no formulário. |
| `subject_remove` | Nenhum | Após a remoção da matéria do formulário. |
| `grade_field_used` | `field_name`: `ac1`, `ac2`, `af`, `ag`, `as` | Primeira entrada manual válida em cada tipo de campo. Inclui as matérias criadas dinamicamente. |
| `as_calculation_used` | Nenhum | Quando uma edição de nota faz a rotina usar AS para melhorar a média da matéria editada. Preencher AS sem uma substituição vantajosa não basta. |
| `calculate_af` | `minimum_mode`: `default`, `custom` | No ponto existente, após o cálculo com configuração carregada. `default` indica a meta padrão, inclusive o valor padrão salvo no cadastro. `custom` indica uma meta diferente. |
| `af_config_load_failure` | Nenhum | Quando falha a leitura da configuração do perfil necessária para calcular a AF. |
| `theme_change` | `theme_name`: `default`, `gold`, `blue-tech`, `green`, `rose`, `crimson`, `midnight`, `cyber` | Quando a nova escolha altera o tema aplicado. Inclui voltar ao padrão. |
| `theme_mode_change` | `mode`: `light`, `dark` | Após alternar o modo visual. |
| `sign_up_start` | — | Primeira entrada manual com valor no formulário de cadastro. |
| `sign_up_attempt` | — | Submissão efetiva, antes da validação local. |
| `sign_up` | `method: email` | Após criar a conta e gravar o perfil. |
| `sign_up_validation_error` | — | Campos obrigatórios faltantes ou reprovação da validação de idade já existente. |
| `sign_up_failure` | `failure_stage: account_creation\|profile_creation` | Rejeição da operação correspondente. Falhas anteriores à criação da conta, como reCAPTCHA, não pertencem a essas etapas. |
| `login_start` | — | Primeira entrada manual com valor no formulário de login. |
| `login_attempt` | — | Submissão efetiva do formulário. |
| `login` | `method: email`; `duration_ms` | Após a autenticação bem-sucedida. |
| `login_failure` | `duration_ms` | Rejeição da autenticação pelo Firebase. Campos vazios, reCAPTCHA e outros passos anteriores à chamada de autenticação não geram esse evento. |
| `auth_page_switch` | `from_page` e `to_page`: `login` ou `signup` | Chegada por nova navegação entre as duas páginas na mesma origem, quando o referenciador identifica a origem. |
| `logout` | — | Saída concluída. |
| `logout_failure` | — | Rejeição da operação de saída. |
| `save_grades_attempt` | — | Clique no botão de salvar. |
| `save_grades_unauthenticated` | — | A mesma tentativa é bloqueada por ausência de autenticação. |
| `save_grades` | `save_type: first_save\|update_existing`; `duration_ms`; `save_result: changed\|unchanged`; `subject_count_band: up_to_8\|9_to_11\|12` | Confirmação da Function. |
| `save_grades_failure` | `save_failure_reason: no_semester\|validation\|conflict\|technical` | Tentativa autenticada sem confirmação. |
| `profile_update_attempt` | — | Submissão do formulário de perfil com sessão ativa. |
| `update_profile` | — | Após confirmar o formulário de perfil, inclusive quando não há mudança a gravar. |
| `minimum_grade_preference_changed` | — | Após gravar uma média mínima diferente da última conhecida no perfil. |
| `page_view` | Contexto comum | Visualização inicial pela Google Tag; seção 2. |
| `first_visit`, `session_start`, `user_engagement` | Parâmetros automáticos do GA4 | Primeira visita, sessão e engajamento; validar parâmetros na propriedade. |
| `navigation_click` | `navigation_area`, `destination`; combinações na seção 7 | Clique nos links internos instrumentados, por teclado, botão principal ou central. |
| `not_found_recovery_click` | Nenhum específico | Clique efetivo no link de recuperação da página 404 para o início; excluído de navigation_click. |
| `recaptcha_failure` | `operation`: `login`, `signup`. `failure_type`: `rejected`, `timeout`, `unavailable`, `unknown` | Uma falha que impede concluir a verificação de segurança; classificação conforme seção 12. |
| `firestore_permission_denied` | `operation`: `load_semester`, `save_semester`, `update_profile` | Negação explícita do Firestore nas operações selecionadas; não inclui validações locais. |
| `network_failure` | `operation`: `login`, `signup`, `load_semester`, `save_semester`, `update_profile`. `failure_type`: `offline`, `timeout`, `connection`, `unknown` | Falha de conectividade que interrompe a operação; sem duplicar reCAPTCHA ou permissão. |
| `javascript_action_failure` | `operation`: `login`, `signup`, `load_semester`, `save_semester`, `update_profile` ou `calculate_af` | Erro nativo de programação capturado na operação e que impede sua conclusão; sem listener global. |
| `semester_load_performance` | `duration_ms`, `result: success\|failure` e `load_source: initial\|manual_switch\|after_create` quando aplicável | Resultado da carga atual. Recargas do mesmo semestre sem troca deliberada podem omitir a origem. |
| `account_feature_blocked` | `feature: semester_selector\|global_average` | Interação anônima bloqueada, uma vez por recurso e documento. |
| `academic_limit_reached` | `limit_type: subjects_guest\|subjects_signed_in\|semesters_signed_in`; `result: reached\|blocked` | Adição atinge o teto ou uma tentativa observável é bloqueada. Uma vez por combinação e documento. Semestres carregados ficam fora da medição de alcance. |
| `semester_created` | `creation_mode: automatic\|manual`; `semester_count_band: one\|multiple` quando confiável | Backend retorna `created: true`. A primeira criação automática tem faixa `one`. A manual usa `multiple` quando já havia histórico na lista. |
| `global_average_mode_changed` | `mode: complete_only\|include_current` | Alteração deliberada e efetiva por usuário autenticado. |

## 15. Regras de deduplicação

As regras por documento da calculadora e os bloqueios de tentativas em andamento estão nas seções 8 e 9. O primeiro salvamento usa a transação da seção 10. O classificador escolhe uma categoria técnica por captura, conforme seção 12. O carregamento passa o instante inicial ao processamento interno para gerar uma única medição. Um mesmo erro pode gerar o diagnóstico e o resultado da operação porque estes representam dimensões diferentes.

Interesse e limites são deduplicados em memória por documento, incluindo chamadas simultâneas. Uma recarga ou nova aba pode registrar uma nova ocorrência. Restaurar o mesmo documento preserva o estado. A recusa do 21º semestre pode ser observada pelo retorno do backend quando a lista ficou desatualizada. A opção nativa desabilitada deixa cliques sem evento confiável. A deduplicação não usa um identificador próprio nem as sessões oficiais do GA4.

## 16. Privacidade e dados proibidos

Não incluir nomes, sobrenomes, e-mails, senhas, data de nascimento, UID, curso, área, notas, médias, nomes de matérias, valores de meta, resultados acadêmicos, IDs de documentos ou semestres, tokens, scores, mensagens livres, stack traces, caminhos internos ou URLs de requisições. Os eventos de falha contêm somente categorias.

O código desativa sinais e personalização publicitária na configuração e não usa User-ID, propriedades de usuário para dados de conta, remarketing ou identificadores persistentes próprios. A existência de cookies e do identificador técnico de instalação do Firebase exige tratar os dados como pseudônimos. A expiração de cookies não implica expiração do identificador de instalação ou dos dados no servidor.

As regras de aquisição e contexto limitam o que o CMU fornece à tag. Confirmar também os parâmetros automáticos na rede e os destinos da propriedade. A adequação técnica não constitui aprovação jurídica. Os controles administrativos e as condições jurídicas têm referências separadas.

## 17. Estratégia de testes e resultados históricos

Os resultados abaixo foram transferidos dos registros das implementações. Não são testes reexecutados nesta consolidação documental e não comprovam automaticamente o estado atual. Contagens de testes refletem cada etapa.

Para manutenção, separar testes unitários de fluxo, simulações de serviços, SDK real com tráfego interceptado, emuladores e recebimento no GA4. Os roteiros temporários de navegador não estão versionados junto com todos os resultados relatados. Os testes locais disponíveis estão em `tests/unit/` e `functions/test/`. Dados de retenção exigem observação real ao longo do período, sem inferir D7/D30 de testes curtos.

### Etapa histórica — Módulo 01

**Executados e aprovados.** Chrome local com páginas e JavaScript reais do repositório e SDKs externos simulados. As rotas locais e as requisições foram interceptadas sem transmitir dados. Foram verificados as oito páginas, o tratamento HTTP 404 do servidor simulado, uma visualização por carga, a restauração simulada pelo histórico, os cliques do menu, rodapé e conta, a ativação por teclado e as submissões de login e cadastro simuladas. Também passaram a seleção do fluxo Dev/Prod, os casos de busca, social, referência, ausência de nova origem e campanha, a rejeição de UTM e parâmetros fora da lista, a oposição, a reativação sem duplicação, e o cálculo de média. Os 18 testes existentes de unidade e Functions, a sintaxe de JavaScript e `git diff --check` passaram.

**Executados e reprovados.** A consulta ao CDN do Firebase a partir do ambiente local retornou `ENOTFOUND`. Os testes locais concluídos não tiveram falhas.

**Não executados pela limitação de ambiente.** SDK real e requisições ao GA4, recebimento no DebugView, dimensões reais de aquisição e dispositivo, métricas de engajamento, primeira visita, sessão e fluxos reais com Authentication/Firestore. A conferência de parâmetros no teste local cobre os argumentos entregues ao SDK simulado, não o payload integral gerado pelo Google tag.

### Etapa histórica — Módulo 02

#### Executados e aprovados

- Chrome local em Development com Firebase Analytics SDK 11.0.1 e Google Tag reais. A aplicação e os controles foram usados no navegador, com perfis de Authentication e respostas de Firestore simulados. As requisições de coleta foram interceptadas antes de chegar ao GA4.
- Fluxos cobertos: carregamento sem interação, uso inicial, inclusão e remoção com os limites existentes, cinco tipos de campo e deduplicação entre matérias, AS sem substituição e com substituição, AF com meta padrão e personalizada, falha única sob cliques simultâneos, temas e retorno ao padrão, alternância de modo e restauração sem evento.
- Nas 41 ocorrências interceptadas dos nove tipos de evento, foi conferido o destino Development e a ausência de valores de notas, média mínima, dados de perfil, UID, nomes de matérias e detalhes de erro. A oposição bloqueou novos disparos. A validação também observou `navigation_click` com a página de origem mantida aberta até o envio e `page_view` na página de destino.
- Os 18 testes existentes de unidade e Functions passaram. A sintaxe dos JavaScripts de `public/` e `git diff --check` também passaram.

#### Executados e reprovados durante a validação

- As primeiras execuções do roteiro tiveram uma expectativa aritmética incorreta e, depois, fecharam a página de origem antes da entrega de um clique. As duas condições foram corrigidas no roteiro e a execução final passou.

#### Limitações e testes não realizados

- Não houve envio ao GA4 ou confirmação no DebugView. A inspeção verificou as requisições montadas no navegador antes do envio. O ambiente Production e uma autenticação real com leitura de perfil real não foram exercitados.
- Os cliques do Módulo 01 continuam sujeitos à limitação conhecida de entrega quando o navegador sai imediatamente da página.

### Etapa histórica — Módulo 03

#### Executados e aprovados

- Revisão de concorrência: três testes adicionais simulam dois clientes lendo um semestre vazio, registros antigos sem `materia1` e falha da primeira transação seguida de nova tentativa. Na disputa, um cliente emite `first_save`, o outro emite `update_existing` e remove as matérias excedentes. A suíte local passou com 21 testes. A concorrência foi simulada, sem executar operações em um emulador ou banco real.

- Chrome isolado, com o Firebase Analytics SDK 11.0.1 e a Google Tag reais. Os fluxos de Authentication, Firestore e reCAPTCHA usaram respostas simuladas. As requisições foram interceptadas antes de chegar ao GA4.
- Foram inspecionados **36 payloads dos 18 tipos de evento**, todos endereçados ao fluxo Development. Cobertura: cadastro bem-sucedido e rejeitado em cada etapa, validação, login e logout com sucesso e falha, troca nas duas direções e recarga sem nova troca, salvamento anônimo, escrita rejeitada, primeira gravação, atualizações sucessivas e depois de recarregar, atualização de perfil e mudança de média somente após gravação. Verificados os parâmetros estritos e a ausência de dados pessoais, acadêmicos e identificadores de conta.
- No teste, as navegações no mesmo host mantiveram um identificador pseudônimo da tag. A oposição removeu os cookies analíticos acessíveis no perfil de teste e bloqueou novos disparos. Também foram observados eventos do Módulo 01 e do Módulo 02.
- Os 18 testes existentes de unidade e Functions, sintaxe de JavaScript e `git diff --check` passaram.

#### Executados e reprovados

- Nenhum erro de aplicação nos testes concluídos. A primeira captura em rede não continha todos os eventos de formulário antes dos redirecionamentos. A segunda execução deu tempo adicional somente no roteiro isolado e capturou os 18 tipos. Contagens reais podem ser afetadas pelo fechamento da página antes da entrega.

#### Não executados

- Autenticação, persistência e regras com serviços reais ou emuladores Firebase. A persistência após recarga foi testada com armazenamento simulado.
- Recebimento no DebugView, criação dos funis no painel, sessão nova após inatividade, retorno efetivo em D7/D30 e tráfego em Production. Nenhum resultado de retenção foi estimado a partir dos testes.

### Etapa histórica — Módulo 04

#### Executados e aprovados

- Chrome isolado com o SDK Firebase Analytics 11.0.1 e a Google Tag reais. Foram inspecionados 21 payloads dos seis eventos novos e três eventos reaproveitados com duração. Todos tinham destino Development. As requisições foram interceptadas antes de chegar à propriedade. O teste verificou os parâmetros admitidos, as durações e a ausência de dados pessoais, acadêmicos e detalhes de erro.
- Confirmados um `page_view` canônico na resposta 404, o clique de recuperação sem `navigation_click` concorrente, classificação do reCAPTCHA, offline, conexão, timeout, credenciais inválidas sem diagnóstico de rede, falha JavaScript localizada e ausência de evento para erro inofensivo. Verificados login, cadastro, cálculo, salvamento, recarga com persistência simulada, carregamento com sucesso/falha, perfil, tema, navegação e oposição.
- Emulador Firestore temporário com as regras do repositório: a consulta REST sem autenticação retornou HTTP 403 e `PERMISSION_DENIED`. A classificação e a ausência de duplicação foram verificadas no Chrome com o código resultante injetado no fluxo.
- Os 23 testes locais passaram, incluindo os novos testes de classificação e validação de parâmetros e os testes de primeiro salvamento concorrente. A sintaxe de JavaScript e `git diff --check` passaram.

#### Executados sem aprovação

- A primeira execução no Chrome encontrou uma referência incompleta no simulador do Firestore. A referência foi corrigida no roteiro. A tentativa de ligar o SDK web diretamente ao emulador falhou no transporte WebChannel. O roteiro final separou a verificação das regras via REST da classificação no navegador.

#### Não executados

- Recebimento no GA4/DebugView, testes em Production, verificação reCAPTCHA real, autenticação real e gravação de semestre em banco real. Os testes de escrita e persistência executaram com dados simulados. Nenhuma configuração administrativa foi alterada.

### Correção posterior de visualizações

Na investigação da duplicação, o relatório Development mostrou oito eventos em quatro identificadores de página, com títulos curtos e títulos de HTML. Após a correção da inicialização, o teste no Chrome com SDK real e requisições interceptadas observou uma visualização por carregamento em Início, Sobre e Política de Privacidade, com títulos e URLs controlados e oposição respeitada. Esse resultado substitui a descrição antiga de envio manual da etapa 01. O relatório observado confirma dados históricos em Development, mas não certifica o recebimento de todo o catálogo atual no GA4.

## 18. Limitações e pendências

- Confirmar no GA4/DebugView os eventos e parâmetros atuais, as dimensões de aquisição, os eventos automáticos, os destinos da tag e o comportamento de navegação pelo histórico.
- Validar autenticação, persistência, salvamento e carregamento com os serviços ou emuladores integrados. As verificações anteriores de escrita usaram simulações. A negação via REST não substitui um teste integrado do SDK web.
- Considerar perda de eventos em bloqueadores, oposição, falhas de rede e saída imediata. A emissão de evento no código não comprova sua entrega ao serviço.
- Os dados pseudônimos não fornecem total exato de contas nem continuidade entre dispositivos. D30 permanece limitado pela persistência existente; detalhes na seção 11.
- A garantia do primeiro salvamento depende do fluxo atualizado e da permanência dos documentos existentes. Não é uma garantia de entrega única ao GA4.
- O inventário ampliado e o tratamento de dados precisam de revisão especializada na avaliação de legítimo interesse. O conteúdo jurídico foi preservado durante a renomeação.
- Configurar dimensões e métricas e conferir os controles de privacidade usando o [roteiro operacional](Google-Analytics-Configuracao-das-Propriedades.md). Nenhuma configuração do painel foi alterada nesta consolidação.

## Referências oficiais

- [Referência oficial 1](https://support.google.com/analytics/answer/9234069)
- [Referência oficial 2](https://support.google.com/analytics/answer/11109416)
- [Referência oficial 3](https://support.google.com/analytics/answer/11080067)
- [Referência oficial 4](https://support.google.com/analytics/answer/9756891)
- [Referência oficial 5](https://developers.google.com/analytics/devguides/collection/ga4/reference/config)
- [Referência oficial 6](https://support.google.com/analytics/table/13948007)
- [Referência oficial 7](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Referência oficial 8](https://support.google.com/analytics/answer/9327974)
- [Referência oficial 9](https://support.google.com/analytics/answer/9670133)
- [Referência oficial 10](https://developers.google.com/analytics/devguides/collection/ga4/reference/config#cookie_update)
- [Referência oficial 11](https://support.google.com/analytics/answer/11397207)
- [Referência oficial 12](https://support.google.com/analytics/answer/14239619)
