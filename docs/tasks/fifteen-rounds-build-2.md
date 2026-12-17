# Task: build one round (batch 2) of docs/FIFTEEN_ROUNDS_PLAN_2.md

The prompt names the round number. Build exactly that round as written in
`docs/FIFTEEN_ROUNDS_PLAN_2.md` (its Why, Files and Done when), including the
shared rules at the top of "Build order".

## Rules

- Read `AGENTS.md` and `DESIGN.md` first. This Next.js version differs from what you know.
- Touch only the files the round lists, plus new test files beside them. If you
  must touch another file, keep it minimal and say why in your summary.
- Do not commit, push, run database or supabase commands, add dependencies or
  start a dev server. Another agent may be editing other files in this checkout;
  never revert, reformat or stage changes you did not make.
- No migrations, no payment changes, no removed features, no invented prices,
  no plaster quantity changes.
- When done, run `npm run lint`, `npx tsc --noEmit --incremental false` and
  `npm run test:unit`. All must pass. Fix what you broke.

## Summary (your final message)

1. What changed, per file, in plain words.
2. Test results (counts).
3. Anything from "Done when" you could not do, and why.
4. The exact browser checks Claude should run (you cannot open a browser).
