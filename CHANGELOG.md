# Changelog

## V3.1.3 — Candidata à publicação

- Múltiplos semestres gratuitos para todas as contas cadastradas, com até 20 semestres e 12 matérias por semestre. A calculadora anônima mantém o limite de 8 matérias.
- Criação automática do primeiro semestre, seleção inicial do período mais recente e média global com duas modalidades.
- Identificação de semestres legados com adiamento persistente, manutenção dos IDs e dados existentes e recálculo da média.
- Escrita acadêmica por Functions, validação de limites no backend, salvamento diferencial em transação e tratamento de concorrência e confirmação de alterações.
- Recuperação do cadastro incompleto, sincronização canônica do e-mail, troca de e-mail por confirmação e exclusão com reautenticação e limpeza dos dados.
- Runtime Node.js 22 no backend. Login e cadastro usam o reCAPTCHA Enterprise nativo do Identity Platform. O verificador personalizado sai do código da candidata.
- Melhorias de feedback, seleção de semestres, interação por teclado e em telas estreitas. O catálogo de Analytics passa a 44 eventos personalizados, incluindo limites, identificação legada e salvamentos.
- [Compatibilidade de publicação e riscos aceitos](Docs/CMU-Publicacao-e-Recuperacao.md). A média histórica, os rascunhos na troca de semestre, a inicialização antecipada do reCAPTCHA, o enforcement do App Check e a verificação do parser HTTP seguem pendentes.

## V3.1.2

- Integração com Google Analytics, eventos e preferências de coleta.
- A numeração interna V3.1.2.x continua documentada nos commits que prepararam a V3.1.3.

## V3.1.1

- Otimizações de SEO, desempenho e estabilidade, com ajustes no carregamento do tema, reCAPTCHA e favicons.

## V3.1

- Reformulação do site público, páginas institucionais, acessibilidade, responsividade, SEO e preparação da integração com AdSense e Search Console.

## V3

- MVP gratuito com cadastro, login, cálculo da AF e salvamento de um semestre por conta comum.
- Retirada da apresentação e das restrições Premium anteriores.
