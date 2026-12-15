# Resume plan · updated 15 December 2026

Where the plan-reading and pricing work stands, for whoever picks it up next (Claude or Codex). Read this first, then [MEASURED_PLAN_CHECKS.md](MEASURED_PLAN_CHECKS.md) and [PRICE_AND_PLAN_AUDIT_2026-12-15.md](PRICE_AND_PLAN_AUDIT_2026-12-15.md). The earlier UI work is recorded in [UI_UX_FIVE_MINUTE_SPRINTS.md](UI_UX_FIVE_MINUTE_SPRINTS.md).

## Done

| Item | Evidence |
|---|---|
| UI/UX sprints 1–48, smoke tests green again | `60b80d8`, `0587f48`, CI green |
| Deferred-work pricing bug ($30,000 for an exterior-only estimate) | `7a6cb9a`, 432 pricing scenarios |
| Supplier comparisons use the same filters as headline prices; empty weekly refreshes are flagged | `2afae6d` |
| Printed room areas on two measured surveys | 25 / 25 |
| Brochure room sizes read from images | 3 / 15 → 14 / 15, none wrong |
| Full uncropped brochure pages | 6 / 15 → 13 / 15; a 55 m² bathroom from dropped inch marks is gone |
| Missing rooms and uncertain reads are flagged before pricing (already in the app) | `planReview.ts`, `checkAgainstPrinted` in `planCheck.ts`, the area reconciliation in `FloorPlanEditor.tsx` |
| Label reader on 60 real uploads, old against new | None worse; a door schedule no longer gives 36 rooms (see MEASURED_PLAN_CHECKS.md) |
| Multi-page PDFs | The floor plan page is found by its room names and sent alone; people can choose another page |
| Dimension chains in PDFs | AI room sizes within 15 % of a printed chain figure take that figure (see MEASURED_PLAN_CHECKS.md) |

The brochure benchmark was also the development set, so 14 / 15 overstates accuracy on unseen plans.

## Next, in order

| # | Task | Done when |
|---|---|---|
| 1 | Benchmark Zimbabwean plans with known sizes. Two drawings were hand-sized from their chains; chains in screenshots and photos (about half of those with chains) are not read | At least three plans with sizes the owner confirms |
| 2 | Check wall lengths against a dimensioned drawing | Exterior and interior wall length within 5 % |
| 3 | Check doors and windows counts against the same drawing | Counts match or differences explained |
| 4 | Compare BOQ quantities (bricks, cement, roofing) with a hand take-off for one plan | Within 5 %, differences explained |
| 5 | Supplier price refresh (needs the owner, below) | Next weekly run writes rows |
| 6 | Mobile plan upload and review pass on a real phone | Physical-device notes recorded |

Tasks 1–4 need drawings with known sizes, so they wait on the owner (below).

## Needs the owner

- **Supplier mappings.** The weekly collector has zero confirmed product matches, so it writes no prices. The newest public price was 64 days old on 15 December. Approve matches at `/admin/price-matches` (17 of 30 materials have suggestions). Agents must not approve them.
- **Zimbabwean measured drawings.** One or more plans with known room sizes. The private samples have no reference sizes, so they show what changed, not what is right.
- **Physical-device testing** of the mobile changes.
- **CI test account.** The authenticated smoke test is skipped because CI has no credentials.

## Benchmarks

The four external drawings live outside the repo. The `PLAN_BENCHMARK_DIR` steps are in [MEASURED_PLAN_CHECKS.md](MEASURED_PLAN_CHECKS.md#repeat-locally). Copies were in `/tmp` on 15 December and a reboot clears them. The real-upload comparison harness is described in the memory notes and kept outside the repo.
