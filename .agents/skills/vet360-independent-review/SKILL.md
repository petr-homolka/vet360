---
name: vet360-independent-review
description: >-
  Independent "Goldfish" code and plan review using a fresh isolated research
  subagent before merging non-trivial Vet360 changes into dev.
---

# Vet360 Independent Review ("Goldfish" Pattern)

Use a fresh, context-free reviewer after completing a non-trivial change to catch blind spots, regressions, and design-system drift before merging into `dev`.

## When to Trigger
- Any multi-file feature or cross-package refactor.
- API endpoints, SQLite schema migrations, or auth/module-gating changes.
- Billing, EET 2.0, inventory/batch ledger, or clinical safety logic.
- Layout, drawer, mobile bottom-sheet, or profile UI redesigns.

## How to Run
1. Invoke the `research` subagent in a fresh conversation context (`invoke_subagent` with `TypeName: "research"`).
2. Give a clean, neutral prompt pointing it directly to `git diff dev...HEAD` and any newly added files—do **not** leak your rationale, confidence, or assumptions so the reviewer evaluates the diff with zero confirmation bias.
3. Require concrete `file:line` references for every finding.

## Mandatory Review Checklist
Ask the reviewer to inspect every item below:
1. **Correctness & Edge Cases**: Null/empty states, Czech string matching, error handling, race conditions, and Windows/Docker path handling.
2. **Security & Paid-Module Gating**: Parameterized SQLite queries, auth/role checks, `M01`–`M11` gating (`403` when disabled), and static/upload path-traversal guards.
3. **React Hook Order & URL Portability**: No hooks placed after early `return`s (Error #310 risk); `resolveApiBaseUrl()` used everywhere instead of hardcoded origins.
4. **Brevo DS Compliance & Czech Copy**: Adherence to `.agents/rules/brevo-design-system.md` (typography, tokens, no circular profile avatars, drawer close behavior, natural Czech UI labels).
5. **Repo Hygiene**: No `**/tsconfig.tsbuildinfo` noise, no stray `console.log`/debug code, and relevant unit tests present.

## Triage Output
- Require the reviewer to split findings strictly into:
  - **Blockers (must fix before merge)**
  - **Optional Polish (nice-to-have)**
- Fix every **Blocker**, re-run `npm run typecheck`, `npm run test`, and `npm run build`, and only then merge `--no-ff` into `dev`.
