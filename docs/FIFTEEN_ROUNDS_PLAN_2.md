# ZimEstimate · 15 improvement rounds · Batch 2 · 16 December 2026

## State of the site

- Home leads with budget and plan upload (`src/app/home/page.tsx:85–112`). Plan configuration starts on Full house and disables the choices needed to leave it (`src/lib/vision/types.ts:144–156`, `src/components/vision-takeoff/steps/ConfigurationStep.tsx:188–198`).
- A synthetic USD 1,000 solar case allocated USD 961 and built a USD 2,382.80 BOQ. The two paths use different batteries (`src/lib/quick-projects/solar/allocateBudget.ts:104–138`, `src/components/quick-projects/SolarBudgetExplorer.tsx:456–511`).
- The quote reader can put an unchanged ZWG amount in a USD field. Both clients consume that field (`src/lib/vision/boq-scan.ts:74–75`, `src/app/ai/boq-scanner/page.tsx:80–88`, `src/app/ai/quote-check/QuoteCheckClient.tsx:82–95`).
- Lint and TypeScript passed. Vitest passed 1,100 tests in 117 files. Four tests in one more file skipped without `PLAN_BENCHMARK_DIR` (`src/lib/vision/measuredPlans.test.ts:10–12`).
- Evidence comes from source at `2645c97`, local tests and synthetic calculations in memory. No live data was queried. All browser checks and performance measurements below are pending.

## Build order

Each round fits one Codex sitting followed by a Claude browser review. S is a local fix, M covers one flow and L crosses a calculation or save boundary. Paths below are relative to `src/`. Line numbers refer to the audited revision. Add tests beside the listed files. Run `npm run lint`, `npx tsc --noEmit --incremental false` and `npm run test:unit` after each round. This audit used `--no-cache` for Vitest.

Start browser review at 375 px, then check 360 px and desktop. Use synthetic fixtures and stub uploads, auth, network failures and writes. Inspect outgoing messages without sending them. Check both system themes, navy sheets, 44 × 44 px targets, 12 px minimum text, 16 px touch inputs, keyboard access, bottom clearance and reduced motion. Keep home flat navy with the brick house, no glow or grid. Use one action blue (#1d4ed8) and reserve green, amber and red for real status. Use Phosphor duotone with navy outlines, soft gold fills and pale tiles outside data tables. No line-art illustrations or theme switch.

Keep 230/115 mm walls, footings under all walls, a 100 mm slab, hipped roof by default and trade labour inside stages. Freeze plaster quantities. Use existing rates and mark unpriced work “Add from your quote”. Keep a way forward on every plan failure. Prioritise battery, panels and inverter while respecting explicit choices. Preserve features. No migrations, payment changes, new dependencies or paid services.

### 01 · Let someone price just the stages they need from a plan · M

**Why.** Someone who has already built the walls cannot tap Roofing from the default. The switch exists in the handler, but the button is disabled. Unlocking it also exposes a second trap. Exterior alone with neither extra selected produced zero lines for a 120 m² fixture.

**Files.** `components/vision-takeoff/steps/ConfigurationStep.tsx:73–95,188–198,347–389`, `hooks/useVisionTakeoff.ts:636–641`, `lib/calculations/index.ts:1327–1328,1381–1405` and `components/vision-takeoff/steps/BOQResultsStep.tsx:321–337`. See defaults in `lib/vision/types.ts:144–156,246`.

**Done when** tests take Full house to one stage, add and remove a second, keep at least one and restore Full house. Show the active choices accessibly. If Exterior would be empty, point to boundary wall and paving before generation and let the user select one or change scope. Never add either automatically. Verify lines and trade labour follow scope. Services alone must save `scope: 'entire_house'` with `selected_stages: ['services']` under the current schema.

**Browser check.** Start with a reviewed plan. Price Roofing, go Back, add Services and compare the result and PDF. Check Services alone in the intercepted save. Try empty Exterior, then choose paving and continue.

### 02 · Save the solar equipment the buyer actually chose · L

**Why.** With USD 1,000, Balanced, JA Solar 440 W, Must and BYD, the allocator proposed Svolt. The BOQ charged USD 1,536 for BYD alone. In a USD 5,000 Dyness case, switching off the inverter still added a USD 200 Must unit. Changing priority can also reset hand-picked brands.

**Files.** `components/quick-projects/SolarBudgetExplorer.tsx:408–419,456–540,929–945,1104–1108`, `lib/quick-projects/solar/allocateBudget.ts:104–138,250–255,303–320`, `lib/quick-projects/solar/boq.ts:166–217`, `lib/quick-projects/solar/allocateBudget.test.ts:164–169` and a new `lib/quick-projects/solar/budgetBoq.ts` for the explorer’s conversion to lines.

**Done when** fixture tests compare enabled equipment, brand, size, count, capacity and hardware subtotal across allocation, BOQ and save. Keep the buyer’s choice visible with any shortfall. Offer a cheaper alternative explicitly and apply it only on acceptance. Priority changes preserve manual picks. A disabled part contributes no cost or claimed output, even if a size is retained for re-enabling. Preserve the separate sizing wizard’s defaults. Round 06 covers the installation charge.

**Browser check.** Reproduce both cases. Reject the cheaper battery, then accept it. Change priority, toggle the inverter and compare the visible breakdown with the generated lines and captured save on each path.

### 03 · Stop treating local-currency scans as US dollars · L

**Why.** The scan prompt keeps ZWG figures unchanged in `unitPriceUsd` and supplies a currency tag. The scanner can save those numbers as dollars and Quote Check can compare them with USD market rates. Two items at ZWG 300 can look like USD 600.

**Files.** `lib/vision/boq-scan.ts:74–75,112–135`, `app/api/vision/scan-boq/route.ts:54–60`, `app/ai/boq-scanner/page.tsx:80–88,129–132,184–198,350`, `app/ai/quote-check/QuoteCheckClient.tsx:82–95,116–121` and a new shared client-safe helper `lib/quotes/scanCurrency.ts`.

**Done when** tests feed USD, ZWG, missing and uncertain currency through both clients. Keep original numbers and currency visible for reference. Require explicit USD confirmation for an uncertain or misread label, or let people replace rates in USD. Never guess a conversion. Preserve quantities, label missing rates and subtotal only priced rows. Unconfirmed amounts cannot reach USD totals, comparisons, save requests or restored drafts. Keep genuine USD scans editable.

**Browser check.** Stub the same two-line scan in both tools with each currency. Inspect the comparison and save requests. Replace just one rate and verify the other remains unpriced. Repeat with an old draft missing the tag.

### 04 · Count openings once on a two-storey house budget · M

**Why.** In the basic house calculation, a standard 125 m² double-storey house with seven rooms, 3 m walls and common brick produced nine windows, seven internal doors and two entrance doors. It priced 22 lintels for those 18 openings. Each floor rounds its share and gets entrance doors again.

**Files.** `lib/calculations/index.ts:203–209,235–241,281–300,444–465,1036–1046,1275–1295`, `lib/calculations/index.test.ts:556–568,620–621,648–718` and `lib/estimators/stageBudgetEstimator.ts:96–98`.

**Done when** the basic estimator derives whole-house counts once and distributes integers with the remainder accounted for. Count the two default entrances once. Wall deductions, applicable lintels and joinery use the same opening schedule. Test the 18-opening case, odd and even splits, explicit counts, zero and absent inputs. Preserve the existing full-brick exception, floor geometry, plaster quantities, single-storey results and the separate uploaded-plan upper-floor scaling tests.

**Browser check.** Set the example in House Quick Budget, compare doors, windows and lintels in the breakdown and PDF, then switch to one floor and back. Check the stage totals follow the revised lines.

### 05 · Keep plan results out of an unfinished manual estimate · L

**Why.** Opening plan results writes details into the persisted manual wizard before Save. Its shared checklists also use that store. A previous project’s geotechnical report can then be attached to a new plan, or new details can overwrite an unfinished draft.

**Files.** `components/vision-takeoff/steps/BOQResultsStep.tsx:138–139,167–181,344–347`, `components/vision-takeoff/VisionTakeoffWizard.tsx`, `components/boq/ReviewWorkspace.tsx:45–58`, `app/boq/new/components/PreConstructionChecklist.tsx:6–9`, `app/boq/new/components/CertificateTracker.tsx:8–10`, `store/boqWizardStore.ts:587–621` and `hooks/useVisionTakeoff.ts:365–381`.

**Done when** the plan supplies its own location, checklist, certificates and report state through props or a scoped provider. Keep edits across Back within that plan and clear them for a new one. Test with and without an already hydrated manual draft. Opening, editing and saving plan B leaves draft A’s persisted fields intact. B sends no report ID or date inherited from A. Preserve the deliberate handoff to the manual builder.

**Browser check.** Seed A with a different town, certificate and report. Review B, tick a task, go Back and return. Inspect B’s save, then reopen A after reload. Repeat from a fresh tab.

### 06 · Carry the installer’s exact solar quote into the total · M

**Why.** The explorer promises a fixed quote, then passes an undefined percentage to a builder that defaults to 15% and includes transport in the base. A USD 5,000 Dyness case with USD 250 quoted showed USD 4,617.90 but generated USD 5,023.08, including USD 655.18 labour. The link also rounds the quote.

**Files.** `components/quick-projects/SolarBudgetExplorer.tsx:493–510,1326–1341`, `lib/quick-projects/solar/budgetBoq.ts` from round 02, `lib/quick-projects/solar/boq.ts:246–266`, `lib/quick-projects/solar/allocateBudget.ts:174–184,246–254,369–381` and `lib/quick-projects/solar/explorerUrl.ts:92–94,130–134`.

**Done when** one installation calculation feeds allocation and lines. Charge a fixed quote exactly once, retain cents through link encoding and distinguish a zero quote, a cleared quote and installation switched off. Percentage mode uses enabled eligible equipment, excludes transport and rounds consistently. Test both protection settings, delivery on and off, old links and the USD 250 example. The displayed spend, sum of lines and save agree to the cent.

**Browser check.** Enter 250.75, reopen the copied link, toggle transport and inspect the labour line. Try zero, clear the field and disable installation. Compare each result with the captured BOQ.

### 07 · Retry a house budget save without creating a second project · M

**Why.** The client creates the draft, then writes the BOQ separately. If the second request fails on mobile data, the error acknowledges the draft but the next tap starts another one. The first project ID was available all along.

**Files.** `app/quick-budget/QuickBudgetClient.tsx:378–447,449–468`, `app/quick-budget/houseBudgetPayload.test.ts:24–36` and a new `app/quick-budget/houseBudgetSave.ts`. Use the existing service contracts in `lib/services/projects.ts:72–104,385–391`.

**Done when** a mocked create success and item failure followed by Retry makes one create and two item calls with the same ID. Guard double taps immediately. Bind recovery to the current owner and unchanged estimate for this visit. Edits or a different account must never overwrite that draft. Surface an uncertain create outcome with a way to check Projects if no ID returned. Show success, create the optimistic card and navigate only after both writes succeed.

**Browser check.** Double-tap Save on a slow connection, fail the item call and retry. Count requests and cards. Repeat after changing the area, then simulate losing the create response and check there is no automatic duplicate.

### 08 · Say which brick and cement the plan actually prices · M

**Why.** The form accepts several materials and the PDF can list them all. Pricing takes the first of each. Adding farm brick and 42.5 cement to common brick and 32.5 on a synthetic 120 m² room left the same lines and USD 24,144.24 total. A buyer could order a mixture the BOQ never priced.

**Files.** `components/vision-takeoff/steps/ConfigurationStep.tsx:98–134,227–279`, `components/vision-takeoff/steps/BOQResultsStep.tsx:266–283`, `hooks/useVisionTakeoff.ts:589–606`, `lib/vision/types.ts:115–117`, `lib/calculations/index.ts:28–44,739–740,759,1370` and `lib/pdf-export.ts:681–696`.

**Done when** multi-select still works and each group clearly identifies the choice used for costing. Let people make another selection primary. Keep the primary first in the existing array and preserve the first value of older drafts. Explain what happens when removing it. Label alternatives separately in review and PDF. Test single values, arrays, changing primary and returning to configuration. Compare affected lines with the corresponding single-material estimate. Never invent a mixing ratio.

**Browser check.** Select two bricks and two grades, change each primary and compare the named materials and rates in results and PDF. Go Back, remove one primary and confirm the replacement is visible before recalculation.

### 09 · Restore an editable scanned BOQ after sign-in · L

**Why.** The photo scanner redirects even if storage fails. Any authenticated visit can consume its one pending key. Restoration removes it before validation, sets items but leaves `scan` empty. If saving fails, the review branch requires `scan` and cannot render the rows for retry.

**Files.** `app/ai/boq-scanner/page.tsx:55–68,165–209,219–258,336,420–433` and a new `lib/vision/pendingScanSave.ts`. Use `lib/vision/pendingSave.ts:94–155` as a reference for matching returns.

**Done when** a short-lived, validated draft restores only on the matching return. Put only an opaque identifier in the return URL and keep photos out of storage. Restore name, location, edited rows, review flags and currency decisions from round 03. Blocked storage leaves review usable with a warning before leaving. A failed write retains review and retries the known project ID for the same owner. Clear completed, discarded or expired drafts. Test malformed data, two tabs, unrelated visits, account changes and repeated callbacks.

**Browser check.** Stub a scan, edit it and sign in. Fail the item write and retry without a second scan or project. Open the plain scanner in a second tab and repeat with storage blocked. Verify no stale save fires.

### 10 · Report partial failures when applying new project prices · L

**Why.** The services can resolve with an `error`. The hook waits for promises but ignores those results, updates the displayed total, acknowledges the batch and announces success. A project reopened on another phone can show different costs.

**Files.** `app/projects/[id]/hooks/usePriceUpdates.ts:61–87,122–157`, `components/projects/views/OverviewView.tsx:266–294`, `lib/projects/priceUpdates.ts`, `lib/projects/priceUpdates.test.ts` and the existing read and write helpers in `lib/services/projects.ts:155–170,287–305`.

**Done when** mocked tests cover returned errors, rejected promises, mixed outcomes and a failed total after every line succeeds. Reconcile uncertain writes against saved rows. Show which changes remain, recompute from confirmed lines and let the user retry outstanding writes, including a total alone. Keep failed batches unacknowledged. Guard concurrent taps and late responses after switching projects. Unavailable browser storage must not turn a confirmed write into a failed one.

**Browser check.** Apply three updates with one failure. Compare visible rates against the stubbed saved rows, retry and reopen. Repeat with only the total failing. Check that success appears once and no completed line is submitted twice.

### 11 · Compare like units and show the dates behind market trends · M

**Why.** Market Insights filters today’s price but feeds raw material history into the trend calculation. A USD 10 price on 1 December against USD 5 on 1 September returned +100% even with incompatible units. The window spans 28–120 days. A fixed 30-day label hides that range, and a failed fetch can look like zero sources.

**Files.** `app/market-insights/page.tsx:135–181,246–258,391,415–432`, `lib/pricing/priceTrend.ts:7–49` and `lib/pricing/publishedPrice.ts:15–35`.

**Done when** tests exclude incompatible units, unapproved rows, invalid dates and implausible comparisons. Find the latest eligible earlier observation within the inclusive 28–120 day window without applying today’s 30-day freshness cutoff to history. Show both actual dates including year. Exclude unmatched rows from averages and count distinct eligible recent sources. Distinguish a failed request with retry, a successful empty response and a catalogue fallback. Keep the current publication rules.

**Browser check.** Stub a mismatched recent pair, then add an older compatible row. Check the row, movers, average, dates and source count. Compare an empty response with a failed request and successful retry.

### 12 · Make shared estimates add up for the recipient · M

**Why.** A project message with USD 100 roofing, USD 25.40 in `labor_roofing` and an unpriced service showed USD 125, split the labour into another stage and omitted the missing quote. The public saved-estimate page also rounds a USD 0.045 unit rate to zero beside a USD 45 line for 1,000 units.

**Files.** `lib/projects/shareSummary.ts:23–61`, `lib/projects/shareSummary.test.ts`, `lib/boqPresentation.ts:3–6`, `lib/format.ts:1–18`, `components/projects/ProjectShareSheet.tsx:35`, `components/projects/QuickShareSheet.tsx:36–48`, `app/estimate/[token]/page.tsx:21,74–100,112–124` and `lib/quick-projects/savedEstimate.ts:88–104`. Reuse `lib/quick-projects/engine/boqEngine.ts:179–195`.

**Done when** tests show USD 125.40 as a priced subtotal with a missing-quote count, with trade labour inside Roofing. Preserve meaningful unit precision, stored line totals and cents. Cover empty, unpriced and fully priced lists. For quick estimates preserve their categories, owned and excluded item rules, labour and markup. Label any materials-only preview accurately. Keep private details out of shares and preserve revocation and no-index behaviour.

**Browser check.** Inspect intercepted project and quick-estimate messages. Open a fixture share link on a phone, reconcile unit × quantity, labour, markup and total, then revoke the fixture and check the unavailable page.

### 13 · Load the plan editor and results only when needed · M

**Why.** A first-time visitor opening Upload on mobile data enters a wizard that statically imports the editor, configuration and BOQ review. Those later steps pull in editing and checklist components. The import path is visible in source. The transfer cost still needs measuring.

**Files.** `app/ai/vision-takeoff/page.tsx:3–10`, `components/vision-takeoff/VisionTakeoffWizard.tsx:8–16,55–65,151–173,230–268` and a new `components/vision-takeoff/StepLoadBoundary.tsx`. Trace imports through `components/vision-takeoff/FloorPlanEditor/FloorPlanEditor.tsx:5`, `components/vision-takeoff/steps/BOQResultsStep.tsx:33` and `components/boq/ReviewWorkspace.tsx:5–7`.

**Done when** Upload and its recovery actions stay immediately available. Defer editor, configuration and results using the installed Next.js lazy-loading guide. Reserve space and announce loading for the requested step. Keep wizard state above the loading boundary. Test failed loads, retry, Back and direct return to results after sign-in. A failed download must offer recovery without another analysis request and keep the manual route accessible.

**Browser check.** Compare cold production builds before and after under identical mobile throttling. Record initial compressed JS bytes, requests and time until a file can be chosen. Verify later chunks wait until needed. Block one chunk, retry, then navigate Back and resume a pending save. Check focus and count analysis calls.

### 14 · Match WhatsApp previews to the equipment in the link · M

**Why.** The preview for `mode=borehole&budget=5000&parts=drilling` advertised a solar pump and Class 10 casing. The preview for `mode=solar&budget=5000&parts=battery` included a 3 kVA inverter. Both were reproducible from the summary helper. The outgoing messages also print equipment unconditionally.

**Files.** `lib/og/sharedEstimate.ts:58–96,99–128`, `lib/og/sharedEstimate.test.ts`, `components/quick-projects/SolarBudgetExplorer.tsx:546–574`, `components/quick-projects/BoreholeBudgetExplorer.tsx:271,334–358`, `lib/quick-projects/solar/explorerUrl.ts:136–143` and `lib/quick-projects/borehole/explorerUrl.ts:84–90`. Check consumers `app/quick-budget/page.tsx:37–63` and `app/api/og/estimate/route.tsx:26–30`.

**Done when** the share text, description, card and reopened selections agree for both fixtures, full kits, custom selections and old links without `parts`. Include only purchased equipment. Distinguish storage capacity from a working backup system. Keep budget and allocated spend distinct, show any overrun honestly and avoid promising a complete system for partial work. Cover empty selections and preserve house previews. Keep server-only preview code out of the client.

**Browser check.** Intercept native Share and copy-link fallback. Open each URL, inspect its metadata and load the preview image directly. Check that equipment, spend and scope agree and long labels fit without clipping.

### 15 · Let a phone user pick page 35 without splitting the PDF · M

**Why.** The chooser draws at most 30 thumbnails and tells people with later floor plans to upload a page separately. The reader already accepts a specified page. The chooser also has a 40 px close control and 11 px labels at the default text size.

**Files.** `components/vision-takeoff/PdfPageChooser.tsx:51–52,65–96,104,116`, `lib/vision/pdfThumbnails.ts:5,39`, `lib/vision/analyzePlan.ts:154–177,279–285`, `hooks/useVisionTakeoff.ts:313–325` and `components/vision-takeoff/VisionTakeoffWizard.tsx:137–148,274–280`.

**Done when** the chooser retains the 30-thumbnail limit and accepts a whole page number from 1 through the actual page count, even if thumbnails fail. Test 1, 30, 31, the last page, blank, fractional and out-of-range inputs. Read only the chosen page once. Keep the original file available for another choice, retry or manual entry. Preserve cleanup on dismissal. Use a navy sheet with readable labels, reachable controls and focus return.

**Browser check.** Open a synthetic 40-page file, select 35 with the phone keyboard open and verify the page sent. Try 41, then 40. Repeat with thumbnail rendering blocked, cancel mid-load and reopen. Check a short PDF still supports quick thumbnail selection.

## Needs the owner

- Review supplier matches at `/admin/price-matches`. The 15 December record lists zero confirmed and suggestions for 17 of 30 materials (`docs/RESUME_PLAN.md:37`). Only the owner should approve them.
- Supply at least three Zimbabwean drawings with confirmed dimensions and one hand take-off to check walls, openings and quantities independently (`docs/RESUME_PLAN.md:26–33,38`).
- Arrange a real-phone pass from Facebook and TikTok through upload and review, including the keyboard and bottom safe area. Provide a dedicated authenticated CI test account through CI secrets (`docs/RESUME_PLAN.md:39–40`).
- Decide whether to authorise a database change for duplicate protection when the server creates a project but the phone never receives its ID. The current insert and item save are separate (`src/lib/services/projects.ts:49–65,94–104,385–391`). Rounds 07 and 09 can reuse a known ID only.

## Progress · 17 December 2026

All 15 rounds were built by Codex (GPT-6.3-Astra), reviewed by Claude, and pushed to `unified`.

| Round | Claude's change on review | Commit | Browser check |
|---|---|---|---|
| 01 Stage scope from a plan | None | `24e91df` | Roofing only works; exterior needs an extra; Roofing + Services $7,946.28 |
| 02 Solar keeps chosen equipment | An unpicked default battery the budget cannot buy switches to the one that fits | `1d555fa` | $1,000 default includes 2.56 kWh; picked BYD kept with Switch offer; BOQ $836 hardware |
| 03 ZWG scans not treated as USD | None | `b181272` | ZWG 300 kept as reference; one $10.25 rate gives USD 20.50; unconfirmed line not compared |
| 04 Two-storey openings counted once | None (old/new compare: single storey, plans and plaster unchanged) | `c41e3ba` | 125 m² two-storey: 18 lintels; structure $8,958 |
| 05 Plan results out of the manual draft | Another file keeps the typed name and location | `4b55c77` | Draft A byte-identical after a plan's results and a ticked checklist |
| 06 Installer's exact solar quote | Labour percent shown without float noise (7%, not 7.000000000000001%) | `4dba959` | $250.75 quote from a link: one install line; page and BOQ $4,618.65 |
| 07 House budget save retry | None | `6f6f0ee` | Signed-out save carries inputs; signed-in retry in unit tests only |
| 08 Primary brick and cement shown | None (15 material combinations price identically) | `efddab6` | Farm Brick primary at 375 px; summary lists priced vs alternatives |
| 09 Scanned BOQ after sign-in | None | `c566c21` | Link holds only an ID; draft keeps name and rate, no photo; signed-in return in unit tests only |
| 10 Price-update partial failures | Ignore stays available during a retry | `b165cc1` | Unit tests only (signed-in page) |
| 11 Market trend units and dates | Unitless scraped prices compare with each other | `09f12a0` | Same coverage as live (113 of 144, 1 source); dates show the year |
| 12 Shared estimates add up | None | `9402c0b` | Unit tests only (signed-in share sheets) |
| 13 Lazy-load plan editor and results | None | `e7a5566` | Every step loads, heading focused, one analysis, Back works |
| 14 Previews match equipment | None | `f4c610d` | Battery-only $4,740 / 30.72 kWh; drilling-only $850 / 40 m in text, description and image |
| 15 PDF page past 30 | None | `49566ab` | 40-page PDF: blank, 0, 1.5, 41 refused; page 35 read once; navy sheet, 44 px controls |

Final checks: lint, type check, 1,264 unit tests and the production build pass.
