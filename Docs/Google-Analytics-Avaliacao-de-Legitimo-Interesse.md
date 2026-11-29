# Avaliação preliminar de legítimo interesse do Google Analytics

**Status:** avaliação técnica para revisão especializada antes da publicação. Não constitui aprovação jurídica ou confirmação das configurações das propriedades.

## Responsáveis e tratamento

- **Controlador identificado na política do CMU:** Matheus Iannaccone da Rosa. Canal do titular: página Contato do CMU. Confirmar a identificação formal e o responsável pelas solicitações antes de publicar.
- **Fornecedor:** Google, por meio do Google Analytics 4 integrado ao SDK web do Firebase. O Google atua tipicamente como operador ao prestar o serviço sob instruções do cliente. Confirmar a entidade contratante, os termos de tratamento aplicáveis e o papel do Google em eventuais usos próprios ou configurações de compartilhamento.
- **Tratamento avaliado:** medição estatística de visitas e interações na calculadora e em páginas públicas ou autenticadas. A análise não requer cadastro. Development e Production usam propriedades distintas. Publicidade, segurança, autenticação e persistência de notas têm fluxos próprios e não fazem parte desta avaliação.

## Fase 1 — Finalidade

A finalidade é medir exclusivamente audiência e desempenho do CMU, por exemplo, estimar o uso das páginas, avaliar a utilidade do cálculo de AF e observar a conclusão dos fluxos de conta e salvamento. Os arts. 7º, IX, e 10 da LGPD são a hipótese proposta, condicionada ao contexto, às expectativas dos titulares, à necessidade dos dados e à proteção de seus direitos. A finalidade exclui remarketing, publicidade personalizada, segmentação por dados educacionais e decisões individuais.

## Fase 2 — Necessidade e minimização

Contagens agregadas no servidor ou uma solução sem identificador persistente seriam menos intrusivas para visitas de página. Para avaliar engajamento e uso de funções no cliente, comparar concretamente a capacidade de uma alternativa sem cookies ou com medição apenas de sessão antes de aprovar a persistência proposta. Autenticação e Firestore são adequados para totalizar contas e registros, mas não representam visitas anônimas. Nenhum dado desses serviços é usado como parâmetro ou identificador do Analytics.

| Categoria | Evidência e limites |
| --- | --- |
| Navegação | Visualização com rota de uma lista fixa e título estático. Rotas desconhecidas são representadas por /404.html. Sem consultas, fragmentos ou endereço de origem da navegação (referrer) nos parâmetros fornecidos pelo CMU. Isso reduz a atribuição em relatórios. |
| Interações | Cadastro e login bem-sucedidos com parâmetro fixo method=email. Cálculo de AF, salvamento de notas e atualização de perfil sem valores de entrada ou resultado. Nenhuma relação com UID, nome, e-mail, curso ou dados acadêmicos. |
| Automáticos esperados | O GA4 pode gerar primeira visita, sessão e engajamento. Navegador, idioma, dispositivo e localização aproximada dependem da configuração e do que é disponibilizado pelo navegador. IP é processado na conexão e pode ser usado para inferir localização. A documentação do GA4 descreve que o serviço não registra nem armazena endereços IP individuais. Auditar a rede e a propriedade para confirmar os campos efetivamente recebidos. |
| Identificadores web | _ga distingue navegadores com um identificador pseudônimo. _ga_* mantém estado de sessão. O CMU configura cookies restritos ao host, por 30 dias, sem extensão automática a cada visita. Verificar expiração real, cookies anteriores e comportamento por navegador. A existência de um identificador persistente impede afirmar anonimização. |
| Identificador de instalação | O SDK Firebase pode tratar um identificador de instalação em armazenamento próprio, inclusive IndexedDB. É distinto do UID do Authentication. A expiração configurada para os cookies não se aplica a ele. Confirmar presença, tempo de retenção aplicável ao serviço e procedimento de exclusão. Não remover indiscriminadamente armazenamento compartilhado com outros serviços Firebase. |
| Preferências locais | A oposição e o fechamento do aviso são armazenados em chaves distintas do navegador, sem prazo imposto pelo CMU. As chaves não são enviadas como eventos analíticos. |
| Retenção no GA4 | Recomenda-se 2 meses para dados de usuário/evento não agregados, sem reiniciar a retenção por nova atividade. Confirmar a configuração em cada propriedade. Esse ajuste não significa que relatórios agregados ou todos os registros operacionais sejam apagados em 2 meses. |

## Fase 3 — Balanceamento e salvaguardas

O uso de uma calculadora universitária pode criar expectativa de que as notas permaneçam na ferramenta. Enviar eventos mínimos, sem valores acadêmicos ou identificadores de conta, reduz o risco. Os eventos de conta ainda revelam ações a um identificador do navegador e permitem relacionar mais de uma visita. O visitante pode usar toda a calculadora sem medição e encontra a oposição no aviso, na política e no rodapé.

| Risco | Medida e validação pendente |
| --- | --- |
| Persistência e associação entre sessões | Cookies de 30 dias sem renovação, retenção mínima no painel, sem User-ID e sem vínculo com dados da conta. Demonstrar que a persistência é necessária. |
| URL, referenciador ou campos vazarem dados | Rotas e títulos fixos, referrer vazio e parâmetros personalizados permitidos por evento. Desativar medição otimizada, configurar redação e inspecionar requisições automáticas reais antes de liberar. |
| Uso publicitário ou compartilhamento adicional | Sinais e personalização desativados na configuração da tag. Verificar as opções das propriedades, retirar vínculos publicitários e revisar compartilhamento, públicos e destinos. O AdSense é independente e está fora desta avaliação. |
| Oposição ignorada ou apagada | Preservar recusas anteriores, bloquear nova inicialização, desligar coleta já iniciada, remover cookies próprios acessíveis e sincronizar abas. Esclarecer que a escolha é por navegador/origem e pode se perder se o armazenamento for apagado. A oposição não apaga dados históricos nem desfaz requisições já transmitidas. |
| Tratamento no exterior | Confirmar entidade, subprocessadores, regiões e instrumentos do Google. Avaliar art. 33 da LGPD e Resolução CD/ANPD nº 19/2024. A base legal do tratamento não substitui o mecanismo de transferência. |

### Menores e idade desconhecida

A audiência esperada é universitária e o cadastro tem um limite mínimo de idade. A calculadora pública é acessível sem cadastro e a idade de seus visitantes é desconhecida. O requisito de idade da conta não comprova que o acesso por menores seja improvável. Não usar a data de nascimento do cadastro para segmentar a análise nem introduzir coleta de idade com essa finalidade.

Avaliar o melhor interesse exigido pelo art. 14 da LGPD. Verificar se o serviço é dirigido a menores ou de acesso provável por eles conforme a Lei nº 15.211/2025 (ECA Digital), à luz de público, divulgação, canais de entrada e contexto de uso. Se aplicável, validar em especial o padrão mais protetivo do art. 7º e as obrigações e regulamentação pertinentes. Não há evidência suficiente aqui para excluir a incidência ou sustentar que coleta por padrão seja adequada nesses casos.

### Direitos e oposição

O botão de oposição interrompe a medição futura sem afetar os recursos do CMU. Pelo canal Contato, o titular pode pedir confirmação, acesso, correção, exclusão e informações sobre compartilhamento, quando cabível. A política deve explicar a oposição e o canal de exercício do art. 18. Avaliar como responder a pedidos relativos a dados pseudônimos sem coletar identificadores adicionais desnecessários. O direito de oposição da LGPD, nas condições do art. 18, § 2º, é distinto da opção técnica oferecida a todos.

## Conclusão e condições para publicação

O modelo foi preparado para revisão local. A publicação depende de justificar a necessidade dos cookies, concluir o balanceamento, validar o público menor ou de idade desconhecida e a eventual incidência do ECA Digital, confirmar termos e transferência internacional, verificar ambas as propriedades e capturar as requisições do SDK real. Se o balanceamento permanecer inconclusivo, manter a coleta por padrão fora de produção e reavaliar uma alternativa menos intrusiva ou outra base legal. Registrar a decisão, a data, o responsável e as evidências. Reavaliar antes de ampliar eventos, retenção, destinos ou finalidade.

## Fontes oficiais

- [LGPD, Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — Guia de legítimo interesse](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_orientativo_hipoteses_legais_tratamento_de_dados_pessoais_legitimo_interesse)
- [ANPD — Guia de cookies](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/anonimizado___guia_de_cookies.pdf)
- [Lei nº 15.211/2025](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm)
- [ANPD — ECA Digital](https://www.gov.br/anpd/pt-br/assuntos/eca-digital)
- [ANPD — Resolução nº 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
- [GA4 — Coleta](https://support.google.com/analytics/answer/11593727?hl=pt-BR) e [retenção](https://support.google.com/analytics/answer/7667196?hl=pt-BR)
- [Privacidade do Firebase](https://firebase.google.com/support/privacy), [Privacidade do Google](https://policies.google.com/privacy?hl=pt-BR) e [Termos do Google Analytics](https://marketingplatform.google.com/about/analytics/terms/br/)
