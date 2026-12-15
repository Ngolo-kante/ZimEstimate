# ZimEstimate UI and UX implementation plan

Start with one phone task. A self-builder changes the roof covering and can immediately tell how much the house costs, how far their money goes and which stage they can finish next.

## Working agreement

- Each numbered row is one sprint capped at **five minutes elapsed**, including checks. Allow 30 seconds to inspect, three minutes to change one thing, one minute to verify and 30 seconds to record the outcome. Use the full slot for inspection or testing when indicated.
- Stop at five minutes. Mark the row done, already satisfied, blocked or split. Record the evidence and the smallest remaining step here. Split unfinished work into new five-minute rows before continuing. Keep incomplete interactions off the release path. Never call a pending check a pass.
- Run in order within each section. Skip verified existing behaviour. The first 32 slots allow up to 160 minutes. The optional 16 slots allow up to 80 more. These are timeboxes, not guaranteed completion times. Extra fixes, environment issues and follow-up checks each get a separate slot.
- Follow [DESIGN.md](../DESIGN.md) and [PRODUCT.md](../PRODUCT.md). Keep navy for structure, gold for selection and blue for primary actions. Use existing components and tokens. Preserve pricing, currency, scope, user choices and saved data. No migration or deployment in this plan.
- Compare against the [previous audit](UX_REAUDIT_2026-11-16.md). Use local or synthetic examples. Record viewport, input and result for each check. For a failed check, add a repair row and repeat the check before releasing that section.

## 1. Quick Budget · 10 sprints · 50 minutes

Work in `src/app/quick-budget/QuickBudgetClient.tsx` and `src/components/quick-budget/StageReachList.tsx`. A live mobile summary, results link, coverage ring and stage calculations already exist. Improve those first.

| ID | One action | Done when |
|---|---|---|
| 01 | Start the local app and open /quick-budget at 390 px. | Record the URL and initial screen or the exact startup blocker. |
| 02 | Enter USD 25,000 and 120 m². Record the selected defaults, total and coverage. | Capture a baseline and note where the summary scrolls away. |
| 03 | Put the move-in estimate first in the existing mobile summary. | Total and coverage are readable at 360 px and match 02. |
| 04 | Test sticky positioning on that summary within its existing parent. | Scroll to roof controls. Keep the change only if the summary stays visible without covering inputs or navigation. |
| 05 | If 04 failed, move the single summary to the shared input container and retest. | The roof and brick controls remain reachable. Only one live region announces the result. |
| 06 | Put optional assumption controls inside a native disclosure with a short summary of current choices. | Closing and reopening preserves values. Leave validation errors reachable. Split summary text into a follow-up if needed. |
| 07 | Strengthen the selected roof option with a checkmark and pressed state. | Keyboard and touch selection agree without relying on colour. |
| 08 | Apply the verified selection treatment to brick choices. | Exactly one brick choice is marked. The estimate still updates. |
| 09 | Make the existing amount needed to finish the next stage easier to scan. | Partial coverage shows the stage name and gap. Full coverage shows the surplus or exact fit. |
| 10 | Replay 02 at 390 px and 1440 px, change the roof and switch back. | Original numbers return. View full results reaches the correct section. Save, Share and Generate BOQ remain reachable. |

**First release candidate** — stop here for review. A user should be able to change a choice and read its impact without losing their place. If sticky positioning fails on short screens, keep the inline summary and results link until a separate layout fix passes.

## 2. Projects dashboard · 5 sprints · 25 minutes

The /dashboard route redirects to /projects. Work in `src/components/projects/list/` and `src/styles/projects-list.css`.

| ID | One action | Done when |
|---|---|---|
| 11 | Inspect empty and populated project lists using local test data. | Identify the active empty state, recent project and available financial fields. |
| 12 | Give the empty state one primary “Start an estimate” action using the current creation route. | One tap opens the existing start options. |
| 13 | Prioritise project name and resume action in ContinuePanel. | A long name wraps without hiding the action. The correct project opens. |
| 14 | Clarify existing PortfolioStrip figures and units. | Portfolio totals are distinguishable from individual project values. Missing spend stays unknown. |
| 15 | Check empty, returning and filtered states at 390 px. | A search with no matches offers a reset and does not imply the user has no projects. |

## 3. Project overview and BOQ · 8 sprints · 40 minutes

Use `src/components/projects/`, especially `views/OverviewView.tsx`, `StageBOQSection.tsx` and `boq/BoqItemRow.tsx`. Check each component is mounted in the target view first.

| ID | One action | Done when |
|---|---|---|
| 16 | Review one local project containing a partial stage and an unpriced item. | Record which totals, editing controls and save states are already visible. |
| 17 | Clarify one overview metric, such as remaining budget versus estimated cost. | The label matches its data source. An overrun reads as an overrun. |
| 18 | Add or clarify the stage progress caption. | It identifies what is measured. Money spent is never labelled construction completed. |
| 19 | Keep the stage subtotal visible in the collapsed header. | Expanding the stage leaves its amount unchanged. |
| 20 | Make the unpriced row action read “Add a price” for editors. | Missing price and a genuine zero remain distinct. Viewers cannot edit. |
| 21 | Improve the existing quantity field’s mobile target and unit label. | A decimal quantity can be entered and cancelled without changing the saved value. |
| 22 | Inspect the existing mobile total and save feedback while editing. | Record any overlap, stale status or hidden total. Add one repair sprint per issue found. |
| 23 | Test a long item name, a seven-digit quantity and an overrun at 360 px. | Values stay legible and row actions remain reachable without page overflow. |

## 4. Estimate creation · 4 sprints · 20 minutes

Use `src/app/boq/new/` and its `components/LiveEstimatePanel.tsx` and `components/ReviewTabs.tsx`.

| ID | One action | Done when |
|---|---|---|
| 24 | Walk the manual creation path and record the first unclear decision. | Capture the screen and the question a new builder must answer. |
| 25 | Rewrite that prompt with a concrete example or unit. | The user can tell what to enter before typing. |
| 26 | Clarify the scope of the live estimate using existing inclusion flags. | Toggling labour changes the label consistently with the total. |
| 27 | Test back, forward and review on a draft. | Entered values survive and the final estimate agrees with the live figure for the same scope. |

## 5. Navigation and visual consistency · 5 sprints · 25 minutes

| ID | One action | Done when |
|---|---|---|
| 28 | Check active links in `src/components/layout/navigation.ts` and the rendered mobile menu. | Projects and Quick Budget each have one clear current destination. |
| 29 | Correct the smallest verified touch target on a changed screen. | The target measures at least 44 × 44 CSS pixels without overlapping adjacent controls. |
| 30 | Align money figures in one changed view using tabular numerals and existing type tokens. | Changing digits no longer shifts aligned columns. |
| 31 | Inspect one loading-to-result transition and eliminate any measured layout jump. | An update keeps focus and respects reduced motion. Skip decorative animation. |
| 32 | Check keyboard focus, contrast and horizontal overflow on the changed mobile summary. | Focus is visible, ordinary text reaches 4.5:1 and the page fits at 360 px. Repeat as separate slots for each other changed view. |

## 6. Optional experiments · 16 sprints · 80 minutes

Ship independently after the core flow works. Use temporary in-page state for comparisons and savings. Clearly label information that resets on reload. Treat persistent tracking, cross-project comparisons and new data sources as separate projects requiring their own breakdown.

| ID | One action | Done when |
|---|---|---|
| 33 | Identify the minimum comparable Quick Budget snapshot fields. | Total, currency, area, labour scope and selected options are accounted for. |
| 34 | Add a local baseline state and a “Keep this estimate” control. | Editing inputs leaves the baseline unchanged. |
| 35 | Show the signed difference from the baseline. | A decrease, increase and no change have distinct text. |
| 36 | Add a clear comparison action. | Clearing leaves the current estimate intact. |
| 37 | Lay out baseline and current totals side by side. | Both totals fit at 390 px or stack with labels. |
| 38 | Identify changed assumptions beside the totals. | A roof-only change names the roof. Different scopes are flagged. |
| 39 | Check baseline behaviour during invalid input and recalculation. | A stale difference is never presented as current. |
| 40 | Highlight the last fully affordable stage in StageReachList. | A partial stage is never shown as fully funded. |
| 41 | Add an explicit next-stage target using the existing gap calculation. | The target agrees with sprint 09 and disappears when fully funded. |
| 42 | Define a temporary “Extra savings beyond this budget” input. | Its label rules out counting money already in the budget twice. |
| 43 | Test the remaining gap calculation with zero, partial and excess savings. | Expected gap is never negative. Invalid input is rejected. |
| 44 | Connect the savings input to the next-stage gap locally. | Savings change the displayed gap without changing the estimate or saved budget. |
| 45 | Trace the source and date of one material rate through to the BOQ row. | Record whether a reliable price date reaches the UI. Stop this feature if unavailable. |
| 46 | Show the verified date in the existing price detail. | A missing date reads “Date unavailable”. Never substitute the project edit date. |
| 47 | Distinguish an entered quote from a sourced rate. | An override cannot inherit the supplier’s date as its own. |
| 48 | Verify sourced, overridden and undated examples on mobile. | The source and date are readable without widening the BOQ table. |

## Verification for each release

Schedule each applicable check below as its own additional five-minute sprint. Record the result against the section. If a runner outlasts the slot, record it as pending and check the result in a later slot.

- Run the relevant unit tests, starting with `npm run test:unit -- src/lib/estimators/stageBudgetEstimator.test.ts` for Quick Budget or `npm run test:unit -- src/lib/projects/budgetMath.test.ts` for project totals.
- Run one relevant browser spec at a time, such as `npm run test:e2e -- tests/boq-wizard.spec.ts` for creation. Use local test accounts and fixtures where required.
- Run `npm run typecheck` and record any pre-existing failures separately.
- Review one changed route at 390 px and 1440 px against its baseline. Check the keyboard, safe area and sticky controls on a physical phone when available. Label simulated checks as simulated.

**Sprint log template** — ID · elapsed time · outcome · evidence · next action if needed.

## Implementation record · 15 December 2026

Changes were grouped by screen. Individual elapsed times were not recorded. This is a record of tested behaviour and limits, not a claim that 48 individual timers were measured.

| Slots | Outcome and evidence |
|---|---|
| 01–10 | Quick Budget now updates immediately, keeps a single summary visible on taller phones, and groups optional assumptions. The USD 25,000 and 120 m² baseline returned USD 28,362 and 88% before and after. Roof changes, restoring defaults, labour selection and results navigation passed in Chromium. |
| 11–15 | Tested first estimate navigation and populated portfolio with local fixtures. Added a linked resume title and an overrun amount. The existing clear-filters action remains. The six-project filter state was not browser-tested. |
| 16–23 | Added a budget balance, purchase-specific progress label, compact stage totals, explicit unpriced action, line cost previews and save feedback. Tested a 1,250,000-unit line, a USD 0.085 rate, keyboard cancellation, decimal save and collapsed totals at 360 px. Project data and writes were simulated. |
| 24–27 | Added a two-storey area example and live labour scope. Updated wizard checks to exercise the current disclosures. Manual and simulated vision review paths passed. Back/forward draft restoration was not independently exercised. |
| 28–32 | Improved navigation state, touch targets and tabular amounts. Removed the artificial loading delay. Checked Chromium layouts at 360, 390 and 1440 px. Physical keyboard overlays, device safe areas and a full contrast audit remain unverified. |
| 33–44 | In-page baseline comparison, changed scope warning, funded-stage marker and additional savings work without changing the original budget. Reload clears both experiments. Eight savings cases passed. |
| 45–48 | The saved BOQ has no per-line source date. The overview compares the stored estimate with proposed weekly market prices and displays the market update date only. No date is assigned to a personal quote. Source history for saved lines would require additional data. |

Verification passed locally with 929 unit tests, type checking, lint on changed TypeScript files and nine Playwright tests across house-budget, project-ui and boq-wizard. No deployment or database migration.

## Follow-up checks · 15 December 2026

- **49–52, public smoke tests.** All seven failures shared one cause. With the public Supabase settings absent, the auth subscription threw before public pages could render. Reproduced on the local server with empty settings. Kept the existing navigation and content assertions. Added a check for uncaught configuration errors and put house budget coverage in the smoke suite.
- **53, accessibility.** Corrected low contrast on pending BOQ badges, deferred stages and chart labels. A local axe-core scan of the main content in Projects, Overview, BOQ and Quick Budget found no remaining WCAG 2.0/2.1 A or AA violations in the four tested states at 360 px. This covers automated rules only.
- **54, keyboard.** At a simulated 360 × 425 viewport the budget summary releases sticky positioning. Actual phone keyboard and safe area checks are still open.
- **55, dashboard.** Checked empty and populated states, a long name and a six-project search returning no matches. Reset restored all six results. The wizard also retained a project name and location selection across Back and Continue.
- **56, pricing.** Corrected the zero-cost case where only deferred exterior work remained. Shared previews describe the selected work and avoid rounding partial funding to 100%. The full BOQ keeps deferred items by design. The estimate now shows that total before saving or downloading. Confirmed reference prices still work when the database is unavailable due to missing configuration.

Local checks passed with 933 unit tests, 20 browser tests with public Supabase settings empty and 21 browser tests with normal settings and synthetic project data. No live customer records were used.
