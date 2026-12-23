# Phase 08 — Design System & Motion Polish

Status: **PASS** (typecheck + production build on final code; static rendering verified; interactive browser automation unavailable)

## Tokens (`frontend/src/index.css`)
- Colors (light default + `.dark` theme): canvas, card, surface, text, secondary, accent, accent-strong, on-accent, success/warning/danger, border.
- Shape & depth: card radius 20px, control radius 12px, two-layer contact + ambient shadow, hairline border.
- Focus: visible 2px focus ring with 3px offset on `:focus-visible`; skip link on dashboard.
- Motion: `--tj-motion-spatial` 600ms `cubic-bezier(0.22, 1, 0.36, 1)`, `--tj-motion-micro` 280ms; press feedback 0.96; block/stagger entrance (≤250ms stagger); sheet-up for auth card. `prefers-reduced-motion: reduce` collapses animation, transition and press transform to ~0.
- Touch targets: `--tj-touch: 44px` utility `.tj-tap` applied to primary actions.

## Applied
- `ThemeToggle` (lucide `Sun`/`Moon` only, text label, aria-label) in Dashboard and Studio headers; theme persisted in localStorage and initialized from `prefers-color-scheme`.
- Pages/components migrated from ad-hoc slate/emerald classes to semantic tokens; storefront pages keep per-store tokens from `BlockRenderer`.
- Notices are announced via `role="status" aria-live="polite"`; inputs carry aria-labels.
- `lucide-react` remains the only icon library; no emoji.

## Measured contrast (WCAG AA ≥ 4.5:1 normal text)
| Pair | Ratio |
|---|---|
| text / card (light) | 12.94 |
| secondary / card (light) | 4.66 |
| on-accent / accent-strong (light) | 4.86 |
| accent-strong / card (light) | 4.50 |
| text / card (dark) | 13.71 |
| secondary / card (dark) | 7.09 |
| on-accent / accent-strong (dark) | 10.02 |
| accent-strong / card (dark) | 9.15 |

## Checks
- `pnpm exec tsc -b` exit 0; `vite build` exit 0 (220.5 kB JS / 67.2 kB gzip, 27.0 kB CSS / 6.1 kB gzip).
- Headless Chromium screenshots: login at 1280×900 and 390×844 (RTL, no overflow, tokens applied).
- Not verified: interactive flows (register → studio → publish) in the browser because the browser tool's interaction API failed in this environment; backend API tested with curl and automated tests, and Studio/publish flows covered by `apps.storefront` tests. Dark-theme screenshot not captured; contrast values computed from the token hex values.
