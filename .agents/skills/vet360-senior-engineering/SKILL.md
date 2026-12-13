---
name: vet360-senior-engineering
description: >-
  Senior engineering standards, systematic debugging, security hardening, and
  test-driven verification for the Vet360 monorepo.
---

# Vet360 Senior Engineering

Apply these standards whenever building, refactoring, or debugging features in Vet360.

## Spec & Scope First
- Clarify edge cases (species categories, Czech declensions, offline/mobile viewports, paid module gating) before editing.
- Inspect existing exports in `@vet360/shared-domain`, `@vet360/ui`, `@vet360/module-sdk`, and `@vet360/module-*` first—reuse existing domain types, helpers, and Brevo UI components instead of introducing duplicate abstractions.

## Security & Data Integrity
- Use parameterized SQLite queries only (`?` placeholders)—never interpolate user or dynamic input into SQL strings.
- Enforce tenant isolation, user role permissions, and paid-module gating (`M01`–`M11`) on every backend route.
- Enforce path-traversal protection (`path.resolve` + prefix containment check) on all static asset, upload, and photo-serving routes.
- Never hardcode production secrets, bypass authentication, or weaken access checks.

## React & TypeScript Guardrails
- Keep all React hooks (`useState`, `useEffect`, `useCallback`, `useMemo`, `useRef`) strictly above any conditional or early `return` (prevents React Error #310 on login/logout state transitions).
- Always resolve API URLs via `resolveApiBaseUrl()` from `@vet360/ui` so unified single-port serving (`/`, `/mobile/`, `/tablet/`, `/portal/`) and Vite dev ports (`5171`–`5174`) both work without hardcoded `localhost`.
- Keep functions small, cohesive, and strongly typed; use shared utilities for formatting/normalization rather than copy-pasting logic across apps.

## Brevo Design System & Vet360 Domain Checks
- Follow `.agents/rules/brevo-design-system.md` without exception:
  - `16px` base typography (`--vet-font-size-base`), Brevo color tokens (`#ffffff`, `#f9fff6`, `#6358de`, `#0b996f`), `letter-spacing: 0`.
  - Never render circular avatars or species badges in client/patient/user profile headers.
  - `SlideoutDrawer` closes exclusively via `ESC`, `×`, `Zrušit`, or explicit save (never backdrop click-away).
  - Include voice dictation support on every `Textarea` and rich-text editor.
  - Keep all animal features segmented across the 5 categories (`COMPANION`, `EQUINE`, `LIVESTOCK`, `EXOTIC`, `WILDLIFE`).

## Verification Gate
- After final edits, run and verify all three gates pass:
  1. `npm run typecheck`
  2. `npm run test`
  3. `npm run build`
- Restore any modified `**/tsconfig.tsbuildinfo` files before committing so commits stay clean.
