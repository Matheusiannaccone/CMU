# Configuração manual das propriedades Google Analytics

**Status:** roteiro de revisão. As configurações reais, inclusive os vínculos, estão pendentes de verificação. As rotas abaixo partem do menu Administrador. Os rótulos podem variar conforme o idioma e a versão do painel.

## Desenvolvimento (Development)

1. No seletor de propriedades, abra a propriedade ligada ao projeto Firebase Development. Em **Coleta e modificação de dados → Fluxos de dados → fluxo Web**, confirme o ID G-M12HXN869H e compare com o ID de desenvolvimento de `public/firebase/app.js`.
2. Aplique os controles da tabela somente após revisão. Use localhost, 127.0.0.1 ou um preview autorizado. O Analytics aceita os previews com prefixo `calculadora-medias-universitarias-` e sufixo `.vercel.app`. Confirme no painel da Vercel que os aliases reais usam esse padrão. A regra é de roteamento do cliente e não comprova propriedade do domínio.
3. Em **Exibição de dados → DebugView** ou no painel Em tempo real desta propriedade, confirme os eventos com dados sintéticos. Confirme nas requisições de medição que todos os destinos são Development e que não há transmissão para Production.

## Produção (Production)

1. Abra separadamente a propriedade ligada ao projeto Firebase Production. Em **Coleta e modificação de dados → Fluxos de dados → fluxo Web**, confirme o ID G-T8E85KH615 e compare com o ID de produção de `public/firebase/app.js`.
2. Aplique os controles da tabela somente depois da revisão especializada e da validação em Development. Use apenas o domínio oficial `calculadora-medias-universitarias.vercel.app`.
3. Após autorização para publicação, valide primeiro o destino e o conteúdo via interceptação de rede. Confira os relatórios desta propriedade para o domínio oficial e verifique ausência de eventos de localhost e de previews. Não crie contas ou registros reais para a validação.

## Controles a verificar em cada ambiente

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
| Eventos e parâmetros | Propriedade → Exibição de dados → Eventos e DebugView. Em Fluxos de dados → fluxo Web, revisar também os segredos de API do Measurement Protocol | Usar o [catálogo central](Google-Analytics-Referencia-Tecnica.md#14-catálogo-completo-de-eventos-e-parâmetros), com os parâmetros e durações atuais. Remover produtores não autorizados, revisar regras de criação/modificação e definições personalizadas que capturam dados além do necessário. | Exercitar cada fluxo em Development, comparar rede e DebugView e confirmar ausência de dados pessoais ou acadêmicos. Revisar o destino do evento e o payload integral, inclusive os parâmetros automáticos. |

O código controla a oposição, os parâmetros explícitos e as opções da tag. Ele não muda retenção no servidor, compartilhamento, identidades de relatório, vinculações, destinos, regras de eventos ou configurações de medição otimizada no painel. Não habilitar personalização da publicidade como extensão desta avaliação de Analytics.

### Validação da Etapa 6 em Development

1. Ative a depuração para o navegador de testes e abra **Administrador → Exibição de dados → DebugView**. Confirme o destino Development na rede. O harness automatizado intercepta os envios e não preenche o DebugView.
2. Na calculadora como visitante, tente abrir os dois seletores e adicionar a nona matéria. Confira `account_feature_blocked` e `academic_limit_reached`. Repita as interações no mesmo documento para validar a deduplicação e a exibição dos avisos.
3. Cadastre uma conta sintética. Confirme `semester_created` automático e `semester_load_performance` com `after_create`. Crie outro semestre e alterne manualmente. Recarregue e confira `initial`. Mude a modalidade da média e repita a escolha atual para conferir a ausência de novo evento.
4. Salve, repita sem editar e tente salvar uma entrada inválida. Confira `save_result`, `subject_count_band` e `save_failure_reason`. Inspecione o payload integral para verificar que notas, médias, nomes, UIDs e identificadores de operações ficaram fora dos envios.
5. Na página Privacidade, ative a oposição. Repita ações em duas abas e confira a interrupção. Após reativar, confira novas ações e o destino da coleta. [DebugView](https://support.google.com/analytics/answer/7201382).

## Dimensões e métrica personalizadas

Em **Administrador → Exibição de dados → Definições personalizadas**, cadastrar as categorias do [catálogo central](Google-Analytics-Referencia-Tecnica.md#14-catálogo-completo-de-eventos-e-parâmetros) como dimensões de evento conforme os relatórios desejados. O catálogo é a fonte dos nomes e valores. Evitar duplicar dimensões nativas de página. Cadastrar `duration_ms` como métrica de evento em **Milissegundos** e separar por nome de evento nas análises. Verificar valores positivos em múltiplos de 100 e as definições em ambas as propriedades. Nenhuma configuração aplicada é comprovada por este roteiro.

Para a Etapa 6, priorize `feature`, `limit_type`, `save_result` e `save_failure_reason` para o funil e a qualidade. Registre `creation_mode`, `semester_count_band`, `load_source`, `mode` e `subject_count_band` conforme o relatório precisar. Reutilize `result`, `navigation_area` e `duration_ms` se já existirem. O valor `12` da faixa deve ser conferido no DebugView e no relatório. [Dimensões com escopo de evento](https://support.google.com/analytics/answer/14239696).

Para a Etapa 6.1, confira os cinco eventos no DebugView de Development e registre `migration_source` como dimensão de evento se precisar comparar as origens da identificação. Consulte a [referência técnica sobre adesão dos semestres legados](Google-Analytics-Referencia-Tecnica.md#adesão-à-identificação-de-semestres-legados).

## Referências

- [Controles de privacidade da tag](https://developers.google.com/tag-platform/security/guides/privacy) e [parâmetros da tag](https://developers.google.com/analytics/devguides/collection/ga4/reference/config).
- [Google Signals](https://support.google.com/analytics/answer/9445345), [personalização de anúncios](https://support.google.com/analytics/answer/9626162) e [atualização dos controles](https://support.google.com/analytics/answer/17016975).
- [Localização e dispositivo](https://support.google.com/analytics/answer/12002752), [compartilhamento](https://support.google.com/analytics/answer/1011397) e [retenção](https://support.google.com/analytics/answer/7667196).
- [Identidade dos relatórios](https://support.google.com/analytics/answer/10976610), [medição otimizada](https://support.google.com/analytics/answer/9216061) e [redação](https://support.google.com/analytics/answer/13544947).
- [Firebase Analytics Web](https://firebase.google.com/docs/reference/js/analytics) e [URLs geradas pela Vercel](https://vercel.com/docs/deployments/generated-urls).
