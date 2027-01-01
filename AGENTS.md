# CMU — Codex Instructions

## Project

CMU (Calculadora de Médias Universitárias) is a Firebase web application.

Current release candidate: V3.1.3.

Read the original V3 roadmap and versioning documents for historical product decisions. Use [CMU-Arquitetura.md](Docs/CMU-Arquitetura.md) and [CHANGELOG.md](CHANGELOG.md) for the current behavior and [CMU-Publicacao-e-Recuperacao.md](Docs/CMU-Publicacao-e-Recuperacao.md) for the release procedure and open items.

## Current architecture

Frontend:
- public/

Firebase Cloud Functions:
- functions/

Firestore security:
- firestore.rules

Firestore indexes:
- firestore.indexes.json

Firebase configuration:
- firebase.json

## Source of truth

The frontend source of truth is:

public/

Do not use another duplicated frontend directory as a source.

## Current product scope

- Free calculator with up to 8 subjects for visitors.
- Free registration, account management and access to up to 20 semesters and 12 subjects per semester.
- Free global average for registered users and preservation of legacy semesters.
- Use the callable backend for academic writes and enforce access through Firestore Rules.
- Keep the current scope. Premium, subscriptions, checkout and future roadmap features require separate authorization.

## Safety

Never expose, print, commit or modify secrets unnecessarily.

Do not read or expose:
- .env
- functions/.env

Never hardcode secret keys.

## Ignored/generated directories

Do not inspect or modify unless explicitly requested:

- node_modules/
- functions/node_modules/
- .git/
- Backup/
- .firebase/
- log files

## Working rules

Before making a large or architectural change:

1. inspect the affected code;
2. explain the current behavior;
3. identify the files that need modification;
4. prefer small and isolated changes;
5. preserve unrelated existing behavior.

Do not rewrite entire files when a targeted modification is sufficient.

After meaningful changes, check for:
- JavaScript errors;
- broken imports;
- authentication regressions;
- Firestore permission problems;
- responsive layout regressions.
