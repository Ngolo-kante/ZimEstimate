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

The brochure benchmark was also the development set, so 14 / 15 overstates accuracy on unseen plans.

## Next, in order

| # | Task | Done when |
|---|---|---|
| 1 | Run the label reader on the private real-upload samples (October 2026) and record how many printed sizes it finds, before and after the December changes | Counts recorded here, no regressions |
| 2 | Benchmark Zimbabwean plans. Most print dimension chains along walls (3850, 5190) rather than "W x L" labels, which this reader ignores | At least three local plans with hand-checked room sizes |
| 3 | Check wall lengths against a dimensioned drawing | Exterior and interior wall length within 5 % |
| 4 | Check doors and windows counts against the same drawing | Counts match or differences explained |
| 5 | Compare BOQ quantities (bricks, cement, roofing) with a hand take-off for one plan | Within 5 %, differences explained |
| 6 | Show missing rooms and low-confidence reads to the person before pricing | An omitted room is never priced as zero without a warning |
| 7 | Supplier price refresh (needs the owner, below) | Next weekly run writes rows |
| 8 | Mobile plan upload and review pass on a real phone | Physical-device notes recorded |

## Needs the owner

- **Supplier mappings.** The weekly collector has zero confirmed product matches, so it writes no prices. The newest public price was 64 days old on 15 December. Approve matches at `/admin/price-matches` (17 of 30 materials have suggestions). Agents must not approve them.
- **Zimbabwean measured drawings.** One or more plans with known room sizes, or permission to use the private upload samples for task 1.
- **Physical-device testing** of the mobile changes.
- **CI test account.** The authenticated smoke test is skipped because CI has no credentials.

## Benchmarks

The four external drawings live outside the repo. The `PLAN_BENCHMARK_DIR` steps are in [MEASURED_PLAN_CHECKS.md](MEASURED_PLAN_CHECKS.md#repeat-locally). Copies were in `/tmp` on 15 December and a reboot clears them.
