# CMU — Google Analytics

[Ambientes](#separação-de-ambientes) · [Catálogo](#catálogo-completo-de-eventos-e-parâmetros) · [Configuração](#configuração-das-propriedades) · [Testes](#testes-de-analytics)

## Visão geral e arquitetura

O frontend em `public/` usa módulos ES e navegação por documentos HTML, sem roteador de aplicação de página única. `public/firebase/app.js` seleciona o Firebase e `public/firebase/analytics.js` centraliza a integração do Analytics SDK 11.0.1, a configuração da Google Tag, a validação dos eventos, a oposição e os cliques compartilhados.

A [configuração das propriedades](#configuração-das-propriedades) reúne as verificações no painel. A [avaliação preliminar de legítimo interesse](Google-Analytics-Avaliacao-de-Legitimo-Interesse.md) tem escopo próprio e segue pendente de revisão especializada.

## Inicialização do Firebase Analytics

`isSupported()` precede `initializeAnalytics()`. A promessa de inicialização é reutilizada no documento. Antes de carregar a tag, o código coloca no `dataLayer` um comando `set` com o contexto controlado da página, a aquisição e as opções de privacidade. A inicialização usa **`send_page_view: true`** e a Google Tag envia a visualização inicial. Não há `logEvent("page_view")` manual.

Essa configuração substituiu o envio manual que produzia um segundo evento após a visualização automática com título do HTML. O teste histórico da correção encontrou uma visualização em Início, Sobre e Privacidade com SDK real e envios interceptados. `pageshow` apenas reaplica a preferência. O código não cria uma visualização manual para uma página restaurada pelo cache do histórico. A coleta automática de histórico e seus efeitos precisam ser conferidos na propriedade.

## Separação de ambientes

| Ambiente | Domínio autorizado para Analytics | Projeto Firebase | Fluxo |
| --- | --- | --- | --- |
| Desenvolvimento (Development) | `localhost`, `127.0.0.1` e previews com padrão `calculadora-medias-universitarias-[a-z0-9-]+.vercel.app` | `testes-3f44e` | `G-M12HXN869H` |
| Produção (Production) | `calculadora-medias-universitarias.vercel.app` | `calculadora-medias` | `G-T8E85KH615` |

Outros hosts não inicializam Analytics, embora a seleção geral de Firebase de `app.js` use desenvolvimento fora do domínio oficial. Validar os aliases reais de preview. A correspondência de nome de domínio é um controle do cliente e não comprova propriedade do host.

## Registro de eventos

`trackEvent(eventName, parameters)` aceita apenas o [catálogo de eventos](#catálogo-completo-de-eventos-e-parâmetros). O módulo reconstrói o objeto enviado com os campos aprovados. Parâmetros excedentes são descartados. Parâmetro obrigatório inválido impede o evento. A função verifica ambiente e oposição antes e depois de obter a instância e absorve falhas de medição.

`trackAuthFormStart()`, `operationDuration()` e `trackOperationFailure()` reutilizam esse mesmo registro. Os módulos funcionais não inicializam outra instância do Analytics.

## Oposição à coleta

A ausência de oposição habilita a coleta nos ambientes autorizados. `cmu_analytics_opt_out=true` bloqueia a inicialização e novos eventos. `false` permite reativação. A antiga decisão `cmu_analytics_consent=denied` é migrada para oposição quando a nova chave não existe. A antiga aceitação não conta como oposição.

A desativação aciona `ga-disable-<ID>`, o controle do Firebase e a tentativa de remoção dos cookies próprios `_ga` e `_ga_<ID>` acessíveis no host. A preferência é reaplicada em outras páginas e sincronizada entre abas via `storage`. Ela não exclui dados históricos nem desfaz requisições já transmitidas.

O botão da página Privacidade permite consultar, desativar e reativar. A chamada de abertura automática do aviso está comentada. Assim, a coleta padrão pode começar antes que o visitante encontre esse controle. Fechar o painel usa a chave independente `cmu_analytics_notice_dismissed`. Falha de leitura do armazenamento bloqueia a coleta. Se a gravação falhar, a escolha vale na página e a interface informa a limitação.

## Contexto e identificação das páginas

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

## Aquisição e navegação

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

## Calculadora e personalização visual

- `public/js/index.js`: início, edição manual, AS, operação concluída de matéria e solicitação de AF. Início, cada tipo de campo e uso de AS são registrados no máximo uma vez por documento da calculadora, por estado em memória. Uma nova carga começa sem esse estado e ainda exige interação. Uma restauração do mesmo documento pelo navegador conserva o estado. Isso não é o identificador nem a sessão oficial do GA4.
- `public/js/calcularAF.js`: retorna a classificação da meta após o cálculo e registra a falha na leitura. Reutiliza a única leitura existente para visitantes autenticados e usa diretamente a meta padrão para os demais. Cliques enquanto a tentativa está pendente são agrupados na mesma operação. Uma próxima tentativa deliberada pode registrar outra falha.
- `public/js/theme.js`: os controles manuais enviam o tema ou o modo aplicado. Selecionar o tema atual não registra uma mudança. O carregamento de preferências em `themeBootstrap.js` não gera eventos.

Os pesos, a comparação da média com AS e a fórmula da AF continuam os mesmos. A instrumentação de AS observa a substituição vantajosa na comparação existente. Ela não roda em recálculos automáticos de notas carregadas ou por remoção. A AF continua registrando a solicitação após a execução, inclusive se não houver dados suficientes para exibir um resultado em alguma matéria. Uma falha de leitura interrompe a execução, sem enviar o evento de conclusão. Os limites são de oito matérias para visitantes e 12 para autenticados. Uma tentativa bloqueada gera o resultado de limite e preserva a classificação de adição concluída em subject_add.

## Cadastro, autenticação e saída

`public/js/cadastro.js` e `public/js/login.js` instrumentam os formulários. O início ocorre uma vez por documento e uma nova carga exige nova digitação ou seleção. Formulários ignoram submissões simultâneas durante a operação e novas submissões após o sucesso antes do redirecionamento. `public/js/script.js` dispara os eventos de saída. Em `public/js/usuario.js`, a comparação usa a média já carregada e a última gravação confirmada, sem nova leitura. O redirecionamento do perfil aguarda a entrega do evento de saída ao SDK, sem depender da confirmação de rede. Em `public/firebase/analytics.js`, `auth_page_switch` usa as duas rotas fixas e não repete o evento ao recarregar ou restaurar uma página pelo histórico. Políticas que omitem o caminho do referenciador podem impedir a medição. `navigation_click` mede o clique na origem. O `auth_page_switch` mede a chegada.

`sign_up` também representa a conclusão efetiva de um perfil recuperado. `update_profile` representa a confirmação do formulário de nome, sobrenome e média mínima, inclusive quando a interface detecta que o perfil já está atualizado. A solicitação por link, a confirmação do novo e-mail, a sincronização canônica e a exclusão de conta ficam fora desse evento. A solicitação também fica fora de `profile_update_attempt`. O login após confirmar o endereço mantém o evento normal de login. O fluxo de e-mail não envia endereços, senhas, tokens ou links de confirmação ao Analytics.

## Salvamento e atualização de dados

`public/firestore/salvarNotas.js` emite `save_grades` após confirmação de `saveSemesterGrades`. O backend devolve o tipo do salvamento e informa se houve mudança. Uma resposta perdida registra falha técnica. A primeira resposta confirmada após a repetição da mesma operação registra o sucesso uma vez. O identificador de requisição permanece no fluxo operacional de salvamento e fica fora do Analytics.

`first_save` indica a primeira gravação de matérias em um semestre que estava vazio. `update_existing` inclui confirmações sem alterações, identificadas separadamente por `save_result=unchanged`. A faixa de matérias usa o conjunto confirmado pela Function. Legados com mais de 12 são recusados antes do envio e pertencem ao resultado de validação. `save_grades_unauthenticated` continua cobrindo o bloqueio anônimo. `save_grades_failure` cobre as demais falhas, com motivos controlados.

Um clique em um estado idêntico ao que a Function já confirmou no formulário atual emite `save_grades_attempt`. A interface informa que as notas estão atualizadas. `save_grades` é emitido quando há uma nova confirmação da Function.

## Conversão e retenção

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

O GA4 associa eventos observados pelo identificador pseudônimo do navegador. A configuração existente usa `cookie_domain: "none"` (restrito ao host), `cookie_expires: 2592000` (30 dias) e `cookie_update: false` (sem renovação a cada visita). Navegadores, políticas de armazenamento, troca de dispositivo/host e oposição podem quebrar a continuidade antes de D7. D30 fica no limite dessa validade. Se a pessoa recebeu o cookie antes de se cadastrar, a validade restante começa ainda menor para a coorte de cadastro. Portanto D30 é cobertura incompleta, não uma taxa confiável de retorno de contas. Reavalie a suficiência dessa medição antes de ampliar a persistência. [Configuração da tag](https://developers.google.com/analytics/devguides/collection/ga4/reference/config#cookie_update) e [cookies do GA4](https://support.google.com/analytics/answer/11397207).

O evento operacional de carregamento indica consulta e processamento concluídos, inclusive de semestre vazio. Ele não demonstra leitura das notas pelo visitante. Perfil ou login isolados também não comprovam consulta efetiva.

### Adesão à identificação de semestres legados

`warning_return` indica retorno do aviso durante a abertura automática. Uma ação iniciada pelo seletor mantém `semester_selector` nessa interação. Acompanhe `migration_source` na propriedade Development e depois na Production, quando configurado.

| Pergunta | Medida sugerida |
| --- | --- |
| Identificação imediata | Sessões observadas com abertura e sucesso `initial_prompt` na sequência, divididas pelas sessões com abertura. Para medir confirmação antes do adiamento, inclua `warning_return` e explicite esse recorte. |
| Adiamento | Sessões com aviso seguido de `legacy_semester_deferred`, divididas pelas sessões com aviso. |
| Reconsideração | Sessões com aviso seguido de sucesso `warning_return`, divididas pelas sessões com aviso. A medida capta reconsiderações que chegaram ao sucesso. |
| Identificação posterior | Usuários observados com adiamento seguido de sucesso `semester_selector`, divididos pelos usuários observados com adiamento na coorte. Use uma janela fixa para o retorno. |
| Sucesso das tentativas | Eventos de sucesso divididos por eventos de tentativa no mesmo intervalo. Uma nova tentativa após falha entra no denominador. Confirmação recuperada por repetição idempotente não gera um segundo sucesso. |
| Abandono estimado | Sessões com abertura sem adiamento confirmado nem identificação até o fim da sessão. Trata-se de uma estimativa sensível a falhas de coleta e sessões de retorno. |

Contagens de eventos incluem usos repetidos, sessões agrupam interações na mesma visita e usuários observados representam identificadores pseudônimos do GA4. Oposição, navegadores diferentes, cookies, bloqueadores e perda de eventos limitam a cobertura. Um mesmo usuário observado pode operar mais de uma conta. O catálogo mede as interações observadas, sem representar um censo das contas.

## Monitoramento de erros

- **reCAPTCHA:** `public/js/recaptcha.js` registra `recaptcha_failure` para o erro final reconhecido do SDK Firebase Auth em login ou cadastro. Token ou ação inválida e falha explícita do captcha geram `rejected`. Token ausente ou integração indisponível geram `unavailable`. As categorias `timeout` e `unknown` continuam no catálogo histórico. Falhas genéricas de rede ou timeout seguem o diagnóstico de rede quando classificáveis. As tentativas representam submissões do usuário, inclusive quando o SDK repete a solicitação internamente. A reautenticação mantém a mensagem de erro local.
- **Firestore:** `permission-denied` ou `firestore/permission-denied` nas operações selecionadas. Para `save_semester`, o código também mapeia `functions/permission-denied`. Esse caso indica recusa na callable, inclusive por exclusão pendente.
- **Rede:** o classificador central usa códigos explícitos de timeout, rede ou indisponibilidade. Rede/indisponibilidade com navegador desconectado resulta em `offline`. Erro explícito de rede com navegador conectado resulta em `connection`. Indisponibilidade sem causa mais específica resulta em `unknown`. Credenciais, validações, permissões e códigos genéricos do backend ficam fora dessa classificação.
- **JavaScript:** as capturas locais das operações selecionadas reconhecem erros nativos de programação, como `TypeError` e `ReferenceError`. Falhas na configuração da AF emitem `af_config_load_failure`. `javascript_action_failure` cobre falhas reconhecidas durante o cálculo. Erros de outras partes da página não são observados globalmente.
- **Deduplicação:** o classificador escolhe no máximo uma categoria técnica. Falhas de reCAPTCHA ficam no próprio fluxo e não entram novamente no classificador. Um erro técnico pode coexistir com o resultado de login ou com a medição de carregamento, que representam a conclusão da operação, e não outra causa técnica.

## Métricas de desempenho

O relógio é `performance.now()`. A duração é arredondada ao múltiplo de 100 ms mais próximo, com mínimo de 100 ms. Nenhum timestamp absoluto é transmitido.

| Operação | Janela medida | Taxa de sucesso |
| --- | --- | --- |
| Login | Da submissão aceita até o retorno de Authentication. Inclui a proteção nativa e suas eventuais repetições internas. A série anterior também podia incluir a espera pelo verificador personalizado. | `login / login_attempt` para o funil completo, incluindo formulários interrompidos antes de autenticar. Para avaliar só autenticações com resultado, `login / (login + login_failure)`. Duração em ambos os resultados. |
| Salvamento | Da validação local concluída até a resposta confirmada da Function. | Para tentativas autenticadas com resultado observado, comparar confirmações e `save_grades_failure`. Separar bloqueios, conflitos e falhas técnicas. Duração só nas confirmações. |
| Carregamento | Do início da carga selecionada até leitura, renderização e recálculo concluídos, ou falha. | Comparar sucesso e falha por origem. Respostas obsoletas ficam fora da amostra. Abertura de um semestre novo vazio também é medida. |

Comparar os eventos no mesmo período e fluxo. O GA4 pode perder tentativas ou resultados por bloqueio, oposição ou saída da página. O evento de desempenho de consulta existe para esta métrica operacional e não identifica o semestre nem comprova que o visitante visualizou notas.

## Catálogo completo de eventos e parâmetros

Cada linha indica parâmetros específicos além do [contexto comum](#contexto-e-identificação-das-páginas). `duration_ms` exige inteiro seguro, mínimo 100 e múltiplo de 100. `auth_page_switch` exige páginas diferentes. Os arquivos e os detalhes dos gatilhos estão nas seções funcionais.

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
| `sign_up_failure` | `failure_stage: account_creation\|profile_creation` | Rejeição da operação correspondente. Recusas nativas durante a criação entram em `account_creation` e podem também emitir `recaptcha_failure`. |
| `login_start` | — | Primeira entrada manual com valor no formulário de login. |
| `login_attempt` | — | Submissão efetiva do formulário. |
| `login` | `method: email`; `duration_ms` | Após a autenticação bem-sucedida. |
| `login_failure` | `duration_ms` | Rejeição da autenticação pelo Firebase. Campos vazios ficam fora. Recusa nativa do Auth pode gerar este evento junto com `recaptcha_failure`. |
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
| `page_view` | Contexto comum | Visualização inicial pela Google Tag. |
| `first_visit`, `session_start`, `user_engagement` | Parâmetros automáticos do GA4 | Primeira visita, sessão e engajamento; validar parâmetros na propriedade. |
| `navigation_click` | `navigation_area`, `destination`. Consulte [Aquisição e navegação](#aquisição-e-navegação). | Clique nos links internos instrumentados, por teclado, botão principal ou central. |
| `not_found_recovery_click` | Nenhum específico | Clique efetivo no link de recuperação da página 404 para o início; excluído de navigation_click. |
| `recaptcha_failure` | `operation`: `login`, `signup`. `failure_type`: `rejected`, `timeout`, `unavailable`, `unknown` | Uma falha que impede concluir a verificação de segurança. Consulte [Monitoramento de erros](#monitoramento-de-erros). |
| `firestore_permission_denied` | `operation`: `load_semester`, `save_semester`, `update_profile` | Negação explícita do Firestore nas operações selecionadas; não inclui validações locais. |
| `network_failure` | `operation`: `login`, `signup`, `load_semester`, `save_semester`, `update_profile`. `failure_type`: `offline`, `timeout`, `connection`, `unknown` | Falha de conectividade que interrompe a operação; sem duplicar reCAPTCHA ou permissão. |
| `javascript_action_failure` | `operation`: `login`, `signup`, `load_semester`, `save_semester`, `update_profile` ou `calculate_af` | Erro nativo de programação capturado na operação e que impede sua conclusão; sem listener global. |
| `semester_load_performance` | `duration_ms`, `result: success\|failure` e `load_source: initial\|manual_switch\|after_create` quando aplicável | Resultado da carga atual. Recargas do mesmo semestre sem troca deliberada podem omitir a origem. |
| `account_feature_blocked` | `feature: semester_selector\|global_average` | Interação anônima bloqueada, uma vez por recurso e documento. |
| `academic_limit_reached` | `limit_type: subjects_guest\|subjects_signed_in\|semesters_signed_in`; `result: reached\|blocked` | Adição atinge o teto ou uma tentativa observável é bloqueada. Uma vez por combinação e documento. Semestres carregados ficam fora da medição de alcance. |
| `semester_created` | `creation_mode: automatic\|manual`; `semester_count_band: one\|multiple` quando confiável | Backend retorna `created: true`. A primeira criação automática tem faixa `one`. A manual usa `multiple` quando já havia histórico na lista. |
| `global_average_mode_changed` | `mode: complete_only\|include_current` | Alteração deliberada e efetiva por usuário autenticado. |
| `legacy_semester_prompt_view` | — | Abertura efetiva da janela de identificação. Voltar do aviso retoma a mesma janela. |
| `legacy_semester_warning_view` | — | Primeira exibição da confirmação de adiamento naquela abertura. |
| `legacy_semester_deferred` | — | Ciência confirmada e adiamento gravado pela primeira vez no semestre. |
| `legacy_semester_identify_attempt` | — | Envio de um período habilitado, incluindo uma nova tentativa após falha. |
| `legacy_semester_identified` | `migration_source`: `initial_prompt`\|`warning_return`\|`semester_selector` | Identificação gravada e confirmada pelo backend, com a origem em `migration_source`. |

Os 44 eventos personalizados incluem as cinco linhas de identificação legada. `page_view`, `first_visit`, `session_start` e `user_engagement` são automáticos e ficam fora dessa contagem.

## Regras de deduplicação

Os formulários bloqueiam tentativas em andamento. O backend usa uma transação para o primeiro salvamento. O classificador escolhe no máximo uma categoria técnica por captura. O carregamento mede o intervalo até concluir a renderização. Um mesmo erro pode registrar o resultado da operação e seu diagnóstico técnico.

Interesse e limites são deduplicados em memória por documento, incluindo chamadas simultâneas. Uma recarga ou nova aba pode registrar uma nova ocorrência. Restaurar o mesmo documento preserva o estado. A recusa do 21º semestre pode ser observada pelo retorno do backend quando a lista ficou desatualizada. A opção nativa desabilitada deixa cliques sem evento confiável. A deduplicação não usa um identificador próprio nem as sessões oficiais do GA4.

## Privacidade e dados proibidos

Não incluir nomes, sobrenomes, e-mails, senhas, data de nascimento, UID, curso, área, notas, médias, nomes de matérias, valores de meta, resultados acadêmicos, IDs de documentos ou semestres, tokens, scores, mensagens livres, stack traces, caminhos internos ou URLs de requisições. Os eventos de falha contêm somente categorias.

O código desativa sinais e personalização publicitária na configuração e não usa User-ID, propriedades de usuário para dados de conta, remarketing ou identificadores persistentes próprios. A existência de cookies e do identificador técnico de instalação do Firebase exige tratar os dados como pseudônimos. A expiração de cookies não implica expiração do identificador de instalação ou dos dados no servidor.

As regras de aquisição e contexto limitam o que o CMU fornece à tag. Confirmar também os parâmetros automáticos na rede e os destinos da propriedade. A adequação técnica não constitui aprovação jurídica. Os controles administrativos e as condições jurídicas têm referências separadas.

## Comparação entre versões

Para comparar séries, marque o lançamento da proteção nativa. Recusas antes do Auth podiam ficar fora de `login_failure` e `sign_up_failure`. Recusas do Auth nativo entram no resultado e podem gerar também o diagnóstico. O primeiro salvamento é medido por semestre. Cliques repetidos reconhecidos no formulário contam como tentativa, sem uma nova confirmação de servidor.

## Limitações e pendências

- Confirmar no GA4/DebugView os eventos e parâmetros atuais, as dimensões de aquisição, os eventos automáticos, os destinos da tag e o comportamento de navegação pelo histórico.
- As suítes em emuladores cobrem autenticação, persistência, salvamento e carregamento. Confirmar os pontos dependentes do ambiente real em homologação e na janela de publicação.
- Considerar perda de eventos em bloqueadores, oposição, falhas de rede e saída imediata. A emissão de evento no código não comprova sua entrega ao serviço.
- Os dados pseudônimos não fornecem total exato de contas nem continuidade entre dispositivos. D30 permanece limitado pela persistência existente. [Conversão e retenção](#conversão-e-retenção)
- A garantia do primeiro salvamento depende do fluxo atualizado e da permanência dos documentos existentes. Não é uma garantia de entrega única ao GA4.
- O inventário ampliado e o tratamento de dados precisam de revisão especializada na avaliação de legítimo interesse. Consulte a [avaliação de legítimo interesse](Google-Analytics-Avaliacao-de-Legitimo-Interesse.md).
- Configurar dimensões e métricas e conferir os controles de privacidade usando o [roteiro de configuração](#configuração-das-propriedades).

## Configuração das propriedades

**Status:** roteiro de revisão. As configurações reais, inclusive os vínculos, estão pendentes de verificação. As rotas abaixo partem do menu Administrador. Os rótulos podem variar conforme o idioma e a versão do painel.

### Desenvolvimento (Development)

1. No seletor de propriedades, abra a propriedade ligada ao projeto Firebase Development. Em **Coleta e modificação de dados → Fluxos de dados → fluxo Web**, confirme o ID G-M12HXN869H e compare com o ID de desenvolvimento de `public/firebase/app.js`.
2. Aplique os controles da tabela somente após revisão. Use localhost, 127.0.0.1 ou um preview autorizado. O Analytics aceita os previews com prefixo `calculadora-medias-universitarias-` e sufixo `.vercel.app`. Confirme no painel da Vercel que os aliases reais usam esse padrão. A regra é de roteamento do cliente e não comprova propriedade do domínio.
3. Em **Exibição de dados → DebugView** ou no painel Em tempo real desta propriedade, confirme os eventos com dados sintéticos. Confirme nas requisições de medição que todos os destinos são Development e que não há transmissão para Production.

### Produção (Production)

1. Abra separadamente a propriedade ligada ao projeto Firebase Production. Em **Coleta e modificação de dados → Fluxos de dados → fluxo Web**, confirme o ID G-T8E85KH615 e compare com o ID de produção de `public/firebase/app.js`.
2. Aplique os controles da tabela somente depois da revisão especializada e da validação em Development. Use apenas o domínio oficial `calculadora-medias-universitarias.vercel.app`.
3. Após autorização para publicação, valide primeiro o destino e o conteúdo via interceptação de rede. Confira os relatórios desta propriedade para o domínio oficial e verifique ausência de eventos de localhost e de previews. Não crie contas ou registros reais para a validação.

### Controles a verificar em cada ambiente

| Controle | Localização | Valor recomendado e justificativa | Como verificar |
| --- | --- | --- | --- |
| Google Signals | Propriedade → Coleta e modificação de dados → Coleta de dados → Coleta de dados do Google Signals | Desativado em todas as regiões. Evita associação com dados de usuários conectados ao Google para relatórios. | Reabrir o cartão e confirmar que a coleta está desativada. |
| Personalização | Propriedade → Coleta e modificação de dados → Coleta de dados → Configurações avançadas para permitir personalização de anúncios, quando disponível | Desativada em todas as regiões. A tag também desativa os sinais de personalização. Controles no painel estão sujeitos à transição anunciada pelo Google. Remover vínculos de publicidade é a proteção contra envio para contas de Ads. | Conferir regiões, vínculos e configuração efetiva da tag. Se o controle regional tiver sido removido, registrar a mudança de interface e conferir todos os destinos. |
| Dados fornecidos pelo usuário | Propriedade → Coleta e modificação de dados → Coleta de dados → Coleta de dados fornecidos pelo usuário, se disponível | Não habilitar. A finalidade não exige e-mails, dados com hash ou correspondência publicitária. | Verificar que a opção está desativada e que a tag não envia campos de dados fornecidos pelo usuário. |
| Localização e dispositivo | Propriedade → Coleta e modificação de dados → Coleta de dados → Dados granulares de localização e dispositivo | Desativar em todas as regiões. As categorias gerais bastam para a finalidade. | Conferir as regiões após salvar e verificar ausência de campos granulares em dados novos. |
| Compartilhamento | Conta → Configurações da conta → Detalhes da conta → Configurações de compartilhamento de dados | Desativar opções facultativas de produtos e serviços do Google, contribuições para modelagem e insights, suporte técnico e recomendações, conforme o painel. Essa configuração pode afetar outras propriedades da mesma conta. | Reabrir a tela em cada conta aplicável, conferir todos os controles e registrar efeitos em outras propriedades antes de salvar. |
| Retenção | Propriedade → Coleta e modificação de dados → Retenção de dados | 2 meses para dados de usuário/evento onde disponível e desativar redefinição em nova atividade. Minimiza persistência no serviço. | Reabrir a tela e conferir prazo e redefinição. Separar o prazo do GA4 da duração dos cookies. |
| Vínculos e públicos | Propriedade → Vinculações de produtos. Conferir também Exibição de dados → Públicos-alvo e Fluxos de dados → fluxo Web → Configurar definições da tag → destinos da tag | Preservar o vínculo Firebase do ambiente correspondente. Desvincular Google Ads e demais produtos publicitários e revisar exportações como BigQuery. Manter apenas destinos justificados para a finalidade e sem públicos para campanhas. | Conferir a lista de destinos, vínculos, públicos e exportações existentes. Validar que nenhuma configuração remanescente transmite eventos para Ads ou para a outra propriedade. Rever dados/públicos anteriormente exportados separadamente. |
| User-ID | Propriedade → Exibição de dados → Identidade dos relatórios. Verificar também tags, eventos e integrações | Usar identidade baseada em dispositivo. A opção afeta relatórios, não bloqueia um User-ID enviado por outro sistema. Nenhum produtor de eventos deve enviar User-ID, UID Firebase ou dados de conta. | Inspecionar payloads e parâmetros da tag, outros produtores e, se disponível, histórico de uso de User-ID. |
| Eventos automáticos e otimizados | Propriedade → Coleta e modificação de dados → Fluxos de dados → fluxo Web → Medição otimizada | Desligar medição otimizada para evitar URL de saída, parâmetros de pesquisa, destinos de formulários e visualizações duplicadas por mudanças de histórico. A Google Tag envia a visualização inicial com send_page_view: true e contexto definido antes da inicialização. Não configurar um disparo paralelo. Conferir os eventos de histórico. | Verificar que os recursos estão desativados e inspecionar primeira visita, sessão, engajamento e page_view no DebugView e na rede. |
| Redação de dados | Propriedade → Coleta e modificação de dados → Fluxos de dados → fluxo Web → Redigir dados | Habilitar redação de e-mail e cadastrar parâmetros sensíveis de URL que venham a ser identificados. O código remove consultas e fragmentos dos campos analíticos que define. | Usar a função de teste de redação com dados sintéticos e inspecionar a rede. Conferir campos da tag, como URL, origem, parâmetros de campanha, destino de formulário, identificadores de publicidade e título. |
| Eventos e parâmetros | Propriedade → Exibição de dados → Eventos e DebugView. Em Fluxos de dados → fluxo Web, revisar também os segredos de API do Measurement Protocol | Usar o [catálogo central](#catálogo-completo-de-eventos-e-parâmetros), com os parâmetros e durações atuais. Remover produtores não autorizados, revisar regras de criação/modificação e definições personalizadas que capturam dados além do necessário. | Exercitar cada fluxo em Development, comparar rede e DebugView e confirmar ausência de dados pessoais ou acadêmicos. Revisar o destino do evento e o payload integral, inclusive os parâmetros automáticos. |

O código controla a oposição, os parâmetros explícitos e as opções da tag. Ele não muda retenção no servidor, compartilhamento, identidades de relatório, vinculações, destinos, regras de eventos ou configurações de medição otimizada no painel. Não habilitar personalização da publicidade como extensão desta avaliação de Analytics.

### Validação em Development

1. Ative a depuração para o navegador de testes e abra **Administrador → Exibição de dados → DebugView**. Confirme o destino Development na rede. O harness automatizado intercepta os envios e não preenche o DebugView.
2. Na calculadora como visitante, tente abrir os dois seletores e adicionar a nona matéria. Confira `account_feature_blocked` e `academic_limit_reached`. Repita as interações no mesmo documento para validar a deduplicação e a exibição dos avisos.
3. Cadastre uma conta sintética. Confirme `semester_created` automático e `semester_load_performance` com `after_create`. Crie outro semestre e alterne manualmente. Recarregue e confira `initial`. Mude a modalidade da média e repita a escolha atual para conferir a ausência de novo evento.
4. Salve, repita sem editar e tente salvar uma entrada inválida. Confira `save_result`, `subject_count_band` e `save_failure_reason`. Inspecione o payload integral para verificar que notas, médias, nomes, UIDs e identificadores de operações ficaram fora dos envios.
5. Na página Privacidade, ative a oposição. Repita ações em duas abas e confira a interrupção. Após reativar, confira novas ações e o destino da coleta. [DebugView](https://support.google.com/analytics/answer/7201382).

### Dimensões e métrica personalizadas

Em **Administrador → Exibição de dados → Definições personalizadas**, cadastrar as categorias do [catálogo central](#catálogo-completo-de-eventos-e-parâmetros) como dimensões de evento conforme os relatórios desejados. O catálogo é a fonte dos nomes e valores. Evitar duplicar dimensões nativas de página. Cadastrar `duration_ms` como métrica de evento em **Milissegundos** e separar por nome de evento nas análises. Verificar valores positivos em múltiplos de 100 e as definições em ambas as propriedades. Nenhuma configuração aplicada é comprovada por este roteiro.

Para os funis e as métricas de qualidade, priorize `feature`, `limit_type`, `save_result` e `save_failure_reason` para o funil e a qualidade. Registre `creation_mode`, `semester_count_band`, `load_source`, `mode` e `subject_count_band` conforme o relatório precisar. Reutilize `result`, `navigation_area` e `duration_ms` se já existirem. O valor `12` da faixa deve ser conferido no DebugView e no relatório. [Dimensões com escopo de evento](https://support.google.com/analytics/answer/14239696).

Para a identificação de semestres legados, confira os cinco eventos no DebugView de Development e registre `migration_source` como dimensão de evento se precisar comparar as origens da identificação. Consulte a [referência técnica sobre adesão dos semestres legados](#adesão-à-identificação-de-semestres-legados).

### Referências

- [Controles de privacidade da tag](https://developers.google.com/tag-platform/security/guides/privacy) e [parâmetros da tag](https://developers.google.com/analytics/devguides/collection/ga4/reference/config).
- [Google Signals](https://support.google.com/analytics/answer/9445345), [personalização de anúncios](https://support.google.com/analytics/answer/9626162) e [atualização dos controles](https://support.google.com/analytics/answer/17016975).
- [Localização e dispositivo](https://support.google.com/analytics/answer/12002752), [compartilhamento](https://support.google.com/analytics/answer/1011397) e [retenção](https://support.google.com/analytics/answer/7667196).
- [Identidade dos relatórios](https://support.google.com/analytics/answer/10976610), [medição otimizada](https://support.google.com/analytics/answer/9216061) e [redação](https://support.google.com/analytics/answer/13544947).
- [Firebase Analytics Web](https://firebase.google.com/docs/reference/js/analytics) e [URLs geradas pela Vercel](https://vercel.com/docs/deployments/generated-urls).

## Testes de Analytics

### Jornadas

Cada teste recebe um contexto novo do navegador, com armazenamento e cookies isolados. As segundas abas das jornadas de uso completo e de limites representam outros clientes da mesma pessoa. A jornada de limites usa uma resposta perdida após uma gravação no emulador para conferir a confirmação idempotente e uma lista de semestres desatualizada para observar a recusa do 21º.

| Pessoa | Cadastro | Jornada |
| --- | --- | --- |
| 1 | Sim | Usa todos os 34 eventos, incluindo caminhos de falha controlada, calculadora completa, temas, perfil, salvamento/atualização/recarga, login, saída, 404 e oposição/reativação. |
| 2 | Sim | Chega por busca orgânica, cadastra, calcula sem AS e salva uma vez; não muda perfil ou tema. |
| 3 | Sim | Chega por rede social, cadastra e sai sem calcular ou salvar. |
| 4 | Não | Chega por link externo, usa calculadora, AS e AF, tenta salvar e recebe o bloqueio anônimo. |
| 5 | Não | Chega com campanha rejeitada, navega pelas páginas institucionais, começa o cadastro e sai sem submeter. |

Além das cinco jornadas históricas, há uma de identificação legada, uma de alteração de e-mail e uma de limites, média global, concorrência e salvamento.

### Execução

Use Node.js 22 para o backend, dependências da raiz e das Functions instaladas, Chrome, um JDK compatível com o Firebase CLI e acesso aos scripts oficiais do Firebase e Google Tag. [Ambiente local](CMU-Arquitetura.md#desenvolvimento-e-testes)

Em um terminal, inicie o ambiente Development na raiz do repositório, caso ele ainda não esteja ativo:

```powershell
firebase emulators:start --only 'auth,firestore,functions,hosting' --project testes-3f44e
```

Em outro terminal:

```powershell
npm run test:e2e:analytics
```

A configuração dedicada `playwright.analytics.config.js` não usa o `globalSetup` da suíte funcional, que limpa Auth e Firestore no projeto de emulação. Execute as suítes em sequência quando compartilharem a instância. Aqui não há limpeza global: somente as contas sintéticas criadas pela própria jornada e seus documentos são removidos ao final, inclusive após falhas. O projeto do Admin SDK fica fixo em `testes-3f44e`, com endpoints de Auth e Firestore fixos em loopback. Os testes não reiniciam nem encerram emuladores já disponíveis.

Para abrir o relatório:

```powershell
npx playwright show-report playwright-report/analytics
```

O relatório JSON fica em `test-results/analytics-results.json`. Cada jornada anexa os payloads interceptados, os eventos entregues ao SDK, as falhas injetadas e as diferenças de entrega. Falhas produzem captura de tela e trace. Os artefatos são locais e já estão cobertos pelas exclusões do Git.

### O que é real e o que é simulado

- Reais: navegador, DOM, interações de formulário, código da aplicação, Firebase SDK, Google Tag, Authentication Emulator, Firestore Emulator e chamadas normais às Functions locais. Salvamento, atualização, limpeza de matérias e recarga usam o banco emulado.
- Concorrência: duas abas leem a coleção vazia no Firestore Emulator. Uma barreira exclusiva do teste libera ambas antes de gravarem. As transações reais arbitram o primeiro salvamento; o teste exige um `first_save` e um `update_existing`.
- Simulados: erros finais do reCAPTCHA nativo no SDK de Auth, respostas de registro de instalação/configuração remota do Analytics e falhas explicitamente injetadas nos limites do SDK/callable. A suíte bloqueia chamadas ao verificador legado e ao reCAPTCHA externo. A negação no carregamento usa uma consulta real a um semestre não autorizado no Firestore Emulator. As negações de salvamento e perfil são injetadas para testar os respectivos tratamentos; elas não comprovam por si só uma negação pelas regras nesses dois fluxos.
- O navegador também fica offline em um cenário. O erro de autenticação desse cenário é injetado, evitando depender das tentativas internas e do timeout variável do SDK. Isso valida o ramo `navigator.onLine === false`, não a duração de uma pane real de rede.
- O script publicitário independente já presente no HTML é substituído por uma resposta vazia no navegador de teste. Ele está fora do escopo desta auditoria de Analytics. O arquivo da aplicação não é alterado.
- As requisições `g/collect` são interceptadas e respondidas localmente. Não são encaminhadas ao GA4. Demais endpoints externos de dados são bloqueados; scripts oficiais explicitamente permitidos podem ser baixados.

Os adaptadores são servidos somente pelas rotas do Playwright. Eles mantêm as chamadas normais ao SDK e permitem observar `logEvent()` ou lançar uma falha solicitada. Não são arquivos publicados em `public/`.

### Asserções e limites da aprovação

O teste confere todos os tipos de evento na jornada completa, parâmetros e valores permitidos, durações, contextos fixos, ausência de dados sensíveis sintéticos, destino Development, restauração de dados sem início artificial da calculadora, classificação de falhas e oposição. As demais jornadas conferem também a ausência de conversões que não foram realizadas.

Eventos com página mantida aberta são aguardados na rede. Para cliques e resultados com navegação/saída (`navigation_click`, `not_found_recovery_click`, `sign_up`, `login`, `logout`), a asserção principal verifica a entrega ao SDK; o transporte observado é registrado separadamente. A instrumentação existente é de melhor esforço e pode perder envios durante uma navegação rápida. Não há atraso artificial de navegação para esconder essa condição.

Para exigir que todos os eventos entregues ao SDK também apareçam na captura de rede:

```powershell
$env:CMU_ANALYTICS_STRICT_DELIVERY = '1'
npm run test:e2e:analytics
Remove-Item Env:CMU_ANALYTICS_STRICT_DELIVERY
```

Esse modo deve reprovar se o relatório identificar perdas; uma aprovação no modo normal não comprova entrega integral. A captura de rede também não comprova ingestão, classificação ou exibição na propriedade GA4.

O teste inspeciona os marcadores observados `_fv`, `_ss` e o tempo nativo `_et`, compatíveis com primeira visita, início de sessão e engajamento, sem fabricar eventos automáticos. Esses nomes internos do transporte não constituem um contrato público estável; mudanças da tag podem exigir revisão do adaptador. A confirmação dos eventos com seus nomes de relatório depende do GA4. Retenção D7/D30, métricas agregadas, regras de canal no relatório, configurações administrativas e recebimento no DebugView não podem ser comprovados por essas jornadas curtas. A execução cobre Chrome de desktop; não cobre outros navegadores ou dispositivos reais.

### Evidências da auditoria V3.1.3

Na auditoria da V3.1.3, as oito jornadas passaram em ambiente local isolado. Sete passaram na primeira execução. A jornada de limites e salvamento passou na repetição após corrigir o encaminhamento local de `route.fetch()`. A auditoria incluiu ainda 43 cenários funcionais e 61 testes unitários e de Functions aprovados. Resultados anteriores, incluindo perdas de eventos durante navegação e falha do modo estrito de entrega, permanecem no histórico do Git. A verificação de ingestão no DebugView continua parte da validação operacional.

### Referências oficiais usadas na conferência

- [Configuração do Firebase Analytics](https://firebase.google.com/docs/reference/js/analytics.gtagconfigparams): `send_page_view: true` solicita a visualização automática na inicialização.
- [Eventos automáticos do GA4](https://support.google.com/analytics/answer/9234069): primeira visita, sessão e demais eventos nativos.
- [Engajamento do usuário](https://support.google.com/analytics/answer/11109416): o tempo pode acompanhar o próximo evento, além do evento de engajamento.

### Referências da instrumentação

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
