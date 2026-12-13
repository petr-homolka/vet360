---
name: vet360-grounded-extraction
description: >-
  Source-grounded structured extraction pattern for Vet360's paid M11 AI
  module (voice dictation to SOAP, lab reports, delivery notes) with verbatim
  citations and clinical safety checks.
---

# Vet360 Grounded Extraction (M11 AI)

Apply this pattern whenever extending `M11` AI capabilities (field dictation to SOAP, lab result parsing, external vet record extraction, or supplier delivery note scanning).

## Architecture
- Implement extraction pipelines directly in TypeScript inside `packages/module-m11` and `apps/api/src/modules/m11Ai.ts`—do not introduce a separate Python service.
- Keep every endpoint and UI trigger strictly gated behind paid module `M11` (return HTTP `403` when `M11` is disabled; render upgrade/activation gate in the client).

## Grounded Output Contract
Every extracted field (`patient`, `owner`, `location`, `anamnesis`, `clinicalFindings`, `vitals`, `therapy`, `schedule`) should follow a grounded structure so clinicians can audit where every value came from:
- `value`: Normalized structured value (or `null` if not stated).
- `sourceQuote`: Verbatim substring from the voice transcript or input document justifying `value`.
- `confidence`: `'high' | 'medium' | 'low'`.
- `needsReview`: `boolean` — set `true` whenever confidence is not `'high'`, an ambiguity exists (e.g., multiple matching patients), or a safety check fires.

## Clinical & Inventory Safety Checks
- **Vital-sign sanity checks**: Flag physiologically implausible values (e.g., canine temperature `> 43 °C` or `< 34 °C`) for immediate clinician confirmation before prefill.
- **Medication & history checks**: Cross-check prior therapies for potential contraindications, duplicate active substances, and food-animal withdrawal periods (`ochranná lhůta`).
- **Human-in-the-loop rule**: Never auto-commit clinical visit records, prescriptions, stock deductions, or calendar events without explicit veterinarian review and confirmation.

## Offline / No-Key Resilience
- Always provide a deterministic local heuristic fallback inside `packages/module-m11` when `GEMINI_API_KEY` is unset, rate-limited, or offline in the field—producing the exact same grounded contract shape.
