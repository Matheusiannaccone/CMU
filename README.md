# **CMU — Calculadora de Médias Universitárias**

Aplicação web gratuita e independente para calcular, acompanhar e entender médias acadêmicas. Desenvolvida por **Matheus Iannaccone**, sem vínculo oficial com a Facens ou outras instituições de ensino.

**Versão desta branch** — V3.1.3, candidata à publicação

**Site público** — [calculadora-medias-universitarias.vercel.app](https://calculadora-medias-universitarias.vercel.app/)

---

## Funcionalidades

- Calculadora sem cadastro com até **8 matérias**, notas de 0 a 10, média individual, média geral, AF necessária e aplicação da AS quando melhora o resultado.
- Conta gratuita com até **20 semestres e 12 matérias por semestre**. Permite salvar, consultar e editar notas. A primeira abertura sem histórico cria o semestre atual.
- Média global gratuita para contas cadastradas. Por padrão, considera os semestres completos. A outra modalidade inclui também a média parcial do período atual, quando disponível e inequívoca.
- Cadastro, login, edição do perfil e da meta de aprovação, alteração de e-mail por confirmação, alteração de senha e exclusão de conta. [Regras de negócio e cálculos](Docs/CMU-Arquitetura.md#regras-de-negócio)

## Tecnologias e estrutura

| Caminho | Responsabilidade |
| --- | --- |
| [public/](public/) | HTML, CSS e JavaScript ES Modules no Vercel. Integra Firebase Web SDK, Google Analytics 4 e AdSense. |
| [functions/](functions/) | Oito Cloud Functions do Firebase. Backend em Node.js 22, com Firebase Admin SDK. |
| [firestore.rules](firestore.rules) e [firebase.json](firebase.json) | Controle de acesso, ambiente local, Hosting Emulator e configuração do Firebase. |
| [tests/](tests/) e [functions/test/](functions/test/) | Suítes Node.js, Playwright e cenários integrados aos emuladores. |

O Firebase Auth identifica a conta. O Firestore limita as leituras ao proprietário e reserva as escritas acadêmicas às Functions. Login e cadastro usam a proteção nativa do reCAPTCHA Enterprise via Identity Platform. O App Check está integrado no navegador e tem controles separados de enforcement. [Segurança e estado da configuração](Docs/CMU-Etapa-5-Seguranca.md)

## Desenvolvimento local

Na raiz, com Node.js, npm, Firebase CLI, JDK e os navegadores de teste disponíveis:

```powershell
npm ci
npm --prefix functions ci
npx playwright install chromium
firebase emulators:start --project testes-3f44e --only 'auth,firestore,functions,hosting'
```

Abra [http://127.0.0.1:5000](http://127.0.0.1:5000). Em outro terminal, rode as suítes:

```powershell
node --test tests/unit/*.test.cjs functions/test/*.test.cjs
npm run test:e2e -- v3-flows.spec.js
npm run test:e2e:analytics
```

Use Node.js 22 para executar o backend e os emuladores de Functions. O manifesto raiz declara Node.js 24 para o tooling. O fluxo completo também foi validado com Node.js 22 na auditoria, embora o npm possa avisar sobre a engine da raiz. A suíte de Analytics usa Google Chrome instalado. [Pré-requisitos, ambientes e testes](Docs/CMU-Arquitetura.md#desenvolvimento-e-testes)

## Documentação

- [Arquitetura, regras de negócio e desenvolvimento](Docs/CMU-Arquitetura.md)
- [Segurança](Docs/CMU-Etapa-5-Seguranca.md) e [administração do Auth](Docs/CMU-Etapa-5.2-Administracao-Auth.md)
- [Publicação, recuperação e pendências aceitas](Docs/CMU-Publicacao-e-Recuperacao.md)
- [Analytics — referência técnica](Docs/Google-Analytics-Referencia-Tecnica.md), [configuração](Docs/Google-Analytics-Configuracao-das-Propriedades.md), [testes](Docs/Google-Analytics-Testes-E2E.md) e [avaliação preliminar de legítimo interesse](Docs/Google-Analytics-Avaliacao-de-Legitimo-Interesse.md)
- [Changelog](CHANGELOG.md) e [planejamento histórico da V3](Docs/CMU_V3_Roadmap_de_Alteracoes.txt)

As próximas melhorias registradas incluem preservar médias históricas e rascunhos, avaliar a inicialização antecipada do reCAPTCHA e a exigência de App Check nas Functions, e confirmar o parser HTTP gerenciado. [Pendências aceitas](Docs/CMU-Publicacao-e-Recuperacao.md#pendências-aceitas)

---

## Licença

Copyright (c) 2026 Matheus Iannaccone. All Rights Reserved.

Este repositório é público apenas para fins de visualização. Nenhuma parte deste código pode ser copiada, modificada, distribuída ou utilizada sem autorização explícita do autor.

## Autor

**Matheus Iannaccone**
