# Task: audit ZimEstimate and propose a second batch of 15 improvement rounds (read-only)

The owner wants the site made much better over 15 rounds. Each round will be
one self-contained brief that Codex builds and Claude reviews in a browser.
Your job now is only the plan. **Do not edit any file except the one output
file below. Do not commit, push, run database or supabase commands, or add
dependencies.**

## Read first

- `AGENTS.md` (this Next.js version differs from what you know)
- `DESIGN.md` (the design rules; follow them)
- `docs/FIFTEEN_ROUNDS_PLAN.md` (batch 1, all 15 rounds built and live 16 December 2026; read its rounds and Progress table and do not propose them again, but you may propose follow-ups to gaps it left)
- `docs/RESUME_PLAN.md`, `docs/UX_AUDIT_2026-11-15.md`, `docs/UX_REAUDIT_2026-11-16.md`,
  the end of `docs/UI_UX_FIVE_MINUTE_SPRINTS.md` (what is already done; do not propose it again)
- `src/app/**` routes, the main components behind them, and `src/lib/**`

## Settled owner decisions (never propose against these)

- Light/dark follows the system setting; no in-app switch. Pop-up sheets stay navy.
- No line-art illustrations (empty states, errors, contractors).
- Home: flat quiet navy, no glow or grid; brick house drawing.
- App screens: one brand blue (#1d4ed8) per page for actions; green/amber/red only for real status (DESIGN.md One Status Scheme Rule).
- Icons: Phosphor duotone, navy outline, soft gold fill, pale tiles. Not in data tables.
- Phone first, 44px tap targets, 12px minimum text, respect reduced motion.
- BOQ rules: 230/115 walls, footings under all walls, 100 mm slab, hipped roof default, labour per trade inside each stage. Never invent prices: unpriced items get an "add from your quote" note.
- Plaster quantities are on hold. Do not change them.
- Plan reading never dead-ends: every failure offers a way forward (manual builder, another page, a retry).
- Solar buyers value battery, panels and inverter first; never silently override a choice the person made in the UI.
- No paid infrastructure or paid add-ons.
- Nothing that needs a database migration, payments changes or removing features (those need the owner; you may list them separately at the end as "needs the owner").

## What to look for

Rank by real value to a Zimbabwean user on a phone (most arrive from Facebook/TikTok ads and try the
quick budget or plan upload first): broken or misleading behaviour first, then trust and clarity
(numbers people can believe, sources, dates), then speed (bundle size, slow pages, loading states),
then SEO/shareability of public pages, then polish and consistency, then code health that blocks
future work (huge files, missing tests on money maths).

Check things yourself: run `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, and read the
code. You cannot open a browser; say where a browser check is needed.

## Output

Write `docs/FIFTEEN_ROUNDS_PLAN_2.md` with:

1. A short "state of the site" (10 lines max) with the evidence you found (file:line).
2. Exactly 15 rounds, in the order they should be built. For each:
   - title, why it matters (with evidence), the files involved, what "done" means as checks,
     and its size (S/M/L). Each round must be buildable by one agent in one sitting without a
     migration, and must not touch the same files as the round before it where avoidable.
3. A short "needs the owner" list (items you found but cannot do under the rules above).
