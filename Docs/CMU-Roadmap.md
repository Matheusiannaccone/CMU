# CMU — Roadmap

Este documento registra prioridades e critérios de decisão. O [Changelog](../CHANGELOG.md) descreve as entregas e a [Arquitetura](CMU-Arquitetura.md) descreve o produto atual.

## Prioridades

1. **Publicar e estabilizar a V3.1.3.** Preservar a experiência gratuita, incluindo múltiplos semestres e média global. Acompanhar autenticação, gravações, integridade do histórico e métricas após a publicação. O [guia de publicação e recuperação](CMU-Publicacao-e-Recuperacao.md) reúne a sequência de corte, reversão e pendências aceitas.
2. **Resolver as pendências técnicas por impacto.** Avaliar preservação de médias históricas e rascunhos, parser HTTP gerenciado, proteção do Auth e enforcement do App Check. Usar as pendências do guia de publicação como lista de referência.
3. **Avaliar a operação com AdSense.** Confirmar aprovação, compatibilidade com o uso da calculadora e controles de privacidade e publicidade antes de ampliar a veiculação. Medir os efeitos sobre estabilidade e uso. [Arquitetura](CMU-Arquitetura.md#componentes) · [Avaliação preliminar de legítimo interesse](Google-Analytics-Avaliacao-de-Legitimo-Interesse.md)
4. **Validar propostas futuras com pesquisa.** Usar dados agregados de uso, recorrência e retenção e pesquisa voluntária com usuários cadastrados. Intercâmbio permanece uma hipótese de público. Funções pagas e uma eventual assinatura mensal simples dependem de uma decisão futura, após experiência gratuita estável, aprovação do AdSense e evidência de demanda. Múltiplos semestres e média global pertencem ao escopo gratuito atual.

## Versionamento

A versão de produto aparece no [Changelog](../CHANGELOG.md). Sufixos adicionais no histórico dos commits identificam incrementos internos da linha em desenvolvimento. O estado da publicação é registrado separadamente das mudanças locais.
