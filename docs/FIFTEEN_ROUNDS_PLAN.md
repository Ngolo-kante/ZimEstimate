# ZimEstimate · 15 improvement rounds · 16 December 2026

## State of the site

- The home page puts the budget check and plan upload within reach (`src/app/home/page.tsx:85–112`). Both paths can change the meaning of a number before someone shares it.
- Home strips decimal points (`src/components/home/HeroBudgetWidget.tsx:245`). Plan results report room area even when the calculation uses a larger footprint and another floor (`src/hooks/useVisionTakeoff.ts:703`, `src/lib/calculations/index.ts:1301–1306`).
- The December work already covers live budget feedback, comparisons, deferred work, stored estimates versus market updates and PDF page selection (`docs/UI_UX_FIVE_MINUTE_SPRINTS.md:120–136`, `docs/RESUME_PLAN.md:17–18`).
- The 15 December audit recorded zero confirmed collector mappings. Treat the catalogue as a reference until new observations are verified (`docs/RESUME_PLAN.md:37`). No live data was queried here.
- Local checks passed with `npm run lint`, `npx tsc --noEmit --incremental false` and `npm run test:unit -- --no-cache`. Vitest passed 972 tests in 107 files. Four drawing tests in one file skipped without `PLAN_BENCHMARK_DIR` (`src/lib/vision/measuredPlans.test.ts:10–12`).
- This was a source and test audit. All browser checks below are pending. Bundle savings, rendered sizes and real phone behaviour remain unmeasured.

## Build order

Each round is one Codex sitting followed by a Claude browser review. S is a local change, M covers one flow, and L crosses a calculation or persistence boundary. Paths below start at `src/` unless marked otherwise. Line references point to the audited version. For each round run lint, type checking and the relevant unit tests. Use synthetic data and stub uploads, authentication and writes for review. Start at 375 px, check 360 px and desktop, and record actual results.

Keep device light and dark modes, navy sheets, flat navy home with its brick house, one action blue (#1d4ed8) and the DESIGN.md status scheme. Use Phosphor duotone on pale tiles with navy outlines and soft gold fills, outside data tables. No line art, glow or grid. Check 44 px targets, 12 px minimum text, 16 px touch inputs, reduced motion and bottom bar clearance.

Keep 230/115 mm walls, footings under all walls, the 100 mm slab, hipped roof default and trade labour within stages. Leave plaster quantities untouched. Use existing prices only. Mark missing rates “Add from your quote”. Preserve features and use existing dependencies, storage and services. No migrations, payment changes or paid additions.

### 01 · Keep pasted budgets at their actual value · M

**Why.** A visitor pasting `$500.25` from a message gets `50025` on home. The same digit stripping occurs in three other controls. The house calculator already accepts cents.

**Files.** `components/home/HeroBudgetWidget.tsx:205–246,388`, `components/quick-projects/SolarBudgetExplorer.tsx:254,790`, `components/quick-projects/BoreholeBudgetExplorer.tsx:106,488` and `components/quick-projects/BudgetFitExplorer.tsx:76,123–124`. Add a small parser and tests in `lib/estimators/`.

**Done when** parsing tests cover currency marks, thousands separators, cents, negatives, mixed text and oversized values. Keep the editable string separate from the amount. Home passes 500.25 unchanged. Where a tool requires whole dollars, ask for a whole amount before calculating. No silent truncation or sign reversal.

**Browser check.** Paste `$1,250.50`, edit the middle, clear, then try a preset. Follow Customize and compare the exact amount. Repeat on each affected tab and check invalid input cannot produce a saveable result.

### 02 · Carry the priced floor area and USD total into plan results · M

**Why.** The editor needs the room sum. Results reuse it as the floor area on screen, in the PDF and on WhatsApp. The message also prints a legacy ZWG conversion despite the USD display policy.

**Files.** `hooks/useVisionTakeoff.ts:626–630,651–664,703`, `components/vision-takeoff/VisionTakeoffWizard.tsx:238–264`, `components/vision-takeoff/steps/BOQResultsStep.tsx:158,237–269,411,427`. Reuse `lib/calculations/index.ts:1250–1260` and `components/ui/CurrencyToggle.tsx:7–15`.

**Done when** a pure test with 90 m² of rooms, 110 m² confirmed ground area and 70 m² upstairs returns 180 m² gross. Label rooms and each floor separately. Cover one storey, missing upper size and a cleared confirmation. Preserve the basis through sign-in. Keep all quantities and legacy storage fields unchanged.

**Browser check.** Review the fixture, go Back, change the upper size and return. Compare the header, downloaded PDF and intercepted WhatsApp text. All give the revised area and the same USD estimate. Do not send the message.

### 03 · Save the house budget and the actual scope · M

**Why.** Save puts the rounded budget in prose and stores only affordable stages, even though it writes all selected BOQ lines. The project card reads that subset as scope. Budget reads a different field that already exists.

**Files.** `app/quick-budget/QuickBudgetClient.tsx:217–223,368–405,512–529`, `lib/services/projects.ts:49–89`, `lib/database.types.ts:309–316` (reference), `lib/projects/projectList.ts:150–155`, `components/ui/BudgetPlanner.tsx:223`. Add a save-payload test.

**Done when** the create payload carries the exact available USD budget in `budget_target_usd`, excluding experimental savings. Derive scope from included stages, separating services from finishing in storage. Follow the full-house convention in `hooks/useProjectAutoSave.ts:159–180`. Use the same scope label in the PDF. Preserve deferred extras in the full BOQ and keep built or skipped stages out.

**Browser check.** Save a partially funded house with foundations done and exterior skipped. Inspect the stubbed request, reopen Projects and Budget, then download. Compare stage names, target and full BOQ total independently. Repeat with the full house.

### 04 · Catch oversized plan uploads before spending mobile data · M

**Why.** The picker accepts 10 MB. The reader budgets 4,200,000 bytes for the upload but only shrinks the preview. A large single PDF or a failed extraction can still send the original. The instructions also say only page one is checked.

**Files.** `components/vision-takeoff/steps/UploadStep.tsx:22–43,121,141`, `lib/vision/analyzePlan.ts:82–102,152–166,200,246–285`, `lib/vision/analyzePlan.test.ts`, `lib/vision/planFailure.ts:14–22`.

**Done when** the final check counts file, image, encoded text and multipart overhead. Keep small extracted pages from large documents. If the selected page cannot fit, use the existing `too_large` recovery before posting. Preserve printed dimensions and never silently substitute a different page. Explain automatic page choice and how to change it.

**Browser check.** Intercept requests for a small PDF, a large set with a small page two, and a 6 MB single sheet. Verify page choice, no oversized POST, retained file, smaller-file retry and manual entry. Test cancellation and preparation timeout.

### 05 · Let people price their own contingency on a phone · M

**Why.** “AI Allowance” inserts a fixed USD 150 into any eligible stage and calls it a recommendation. Desktop has a rate input. The phone card prints the rate as text. A user cannot correct that allowance there.

**Files.** `app/boq/new/components/BOQTable.tsx:155–171,471–490,538–584,732–738`, `store/boqWizardStore.ts:408–418`, `app/boq/new/utils/liveEstimator.ts:450–481`, `tests/boq-wizard.spec.ts` at repo root.

**Done when** Add contingency retains the shortcut and starts with an empty quote field. An unpriced line carries “Add from your quote” and contributes no money. Give phone users the same rate editing as desktop for allowances and materials. Keep fee and trade rules intact. Distinguish an outstanding quote from an explicit entered amount.

**Browser check.** Add an allowance, cancel, add again and enter a decimal quote. Check the section and overall totals, navigate back and return, then inspect the saved payload. No invented USD 150 or AI attribution appears.

### 06 · Resume an interrupted plan save only for the intended visit · L

**Why.** A failed local storage write still sends the person to sign in. Any later signed-in visit can consume the single pending record. It is deleted before validation or save success. A retry after project creation can create a second draft.

**Files.** `components/vision-takeoff/VisionTakeoffWizard.tsx:84–111`, `components/vision-takeoff/steps/BOQResultsStep.tsx:276–345,385–417,691–703`, a tested helper in `lib/vision/`. Reuse `lib/authRedirect.ts`.

**Done when** a short-lived identifier ties a validated draft to the return link. Keep plan data out of URLs. Auto-resume once on a matching return. An unrelated visit never writes. Keep results open with a recovery message if storage fails. Retain a recoverable draft through failure and reuse a known created project ID on retry for the same account. Clear on success, discard or expiry.

**Browser check.** Stub blocked storage, malformed data, abandoned sign-in and a failed item write after successful creation. Retry and refresh. Verify one project, the edited lines and area, no second scan and no unrelated automatic save.

### 07 · Restore fencing and paving choices after sign-in · S

**Why.** These two tabs keep their own budget and variant. Their signed-out Save passes only the mode. A person pricing a brick wall can come back to the default precast option.

**Files.** `components/quick-projects/BudgetFitExplorer.tsx:54–100,258–266`, `app/quick-budget/QuickBudgetClient.tsx:546–560,632–639`, `lib/quick-projects/budgetFitConfigs.ts:15–65`.

**Done when** the redirect round-trips the active tab’s actual budget and allowed variant. Recompute quantity and total from those inputs. Ignore unknown variants. Await Save, guard double taps and preserve inputs on failure.

**Browser check.** Start signed out on each tab, change the budget and choose a non-default finish. Return through mocked login. Compare quantity, unit and total, then tap Save twice rapidly and verify one request.

### 08 · Keep marketplace prices attached to the selected material · S

**Why.** Batch prices guard against late responses. Detail requests do not. Tapping a similar product can put the first item’s rate, date and chart under the second item’s name.

**Files.** `app/marketplace/page.tsx:119–148,328–368,484–491`, `lib/services/prices.ts:130–154` (response shape), a focused browser spec under repo-root `tests/`.

**Done when** details render only for the active ID. Invalidate stale responses on switch or dismissal. Show the matching batch reference while loading where available. Distinguish unavailable prices from failed requests, provide retry, and always end loading.

**Browser check.** Delay product A, open B, resolve B then A. Check the name, unit, amount, source, date and trend stay on B. Close during a request, reopen and simulate rejection.

### 09 · Base funding claims on priced work · L

**Why.** The house estimator can fill missing stage costs with weights or USD 18/m² and substitute 35% labour when no positive trade total exists. These are fallback paths, with no evidence they fire on the standard build. Separately, a zero-cost exterior can become the last stage reached even when the wall and paving are deferred. The shared card can then promise the full build.

**Files.** `lib/estimators/stageBudgetEstimator.ts:173–186,235–251,282–290` and its tests, `components/quick-budget/StageReachList.tsx:62–82`, `app/quick-budget/QuickBudgetClient.tsx:328–335,441–448,692–700`, `components/home/HeroBudgetWidget.tsx:233–241`, `lib/og/sharedEstimate.ts:161–196` and its tests. Update the old full-build wording expectation in `lib/og/sharedEstimate.test.ts:90–93`.

**Done when** stage totals use generated material and trade lines only. Test a missing rate, a stage with no priced lines and a genuinely deferred stage separately. Flag outstanding quotes by name, show the priced subtotal and qualify coverage. Keep the existing deferred-only arithmetic and full BOQ inclusion. Use the last positive funded stage for display. Say “move-in costs covered” when extras remain. Reserve full-build claims for complete scope.

**Browser check.** Try a high budget with default extras, then include the wall and paving. Compare the stage marker, share text and preview image each time. With a synthetic missing rate, verify “Add from your quote” and no claim of complete funding. Recheck the existing 99% and deferred-only cases.

### 10 · Print unit rates that explain the PDF totals · M

**Why.** Both BOQ exporters round USD rates to cents and print numeric zeros for missing rates. A rural farm brick at USD 0.045 can print as USD 0.05 next to USD 45 for 1,000. The screen formatter already keeps the precision.

**Files.** `lib/pdf-export.ts:144–149,396–407,707–718`, `lib/format.ts:3–6,13–18`, `lib/pricing/locationPrices.ts:22` (fixture). Add tests for the shared PDF row formatter.

**Done when** both tables use the same unit-rate formatter, keep money totals in cents and preserve stage labour and calculation notes. Positive quantities missing a rate show “Add from your quote” and a subtotal marked as excluding those lines. Distinguish a zero quantity or an excluded line. Do not change the underlying rates.

**Browser check.** Download a saved project PDF and a fresh estimate. Verify 1,000 × USD 0.045 = USD 45.00 and 1,250,000 × USD 0.085 = USD 106,250.00. Inspect a long unpriced line at a page break.

### 11 · Show the check date and source of each rate · M

**Why.** Lintels have a 6 November check date. Some surfaces substitute 11 October. Quote Check uses the first verified line’s date for the whole result, and the plan review can call an automatically applied rural rate an edit.

**Files.** `lib/pricing/verifiedPrices.ts:29,124–128,319–330`, `lib/calculations/index.ts:1387` (delivered rates), `lib/quotes/marketCheck.ts:62–93`, `app/ai/quote-check/QuoteCheckClient.tsx:272–281`, `app/ai/quote-check/page.tsx:6`, `lib/explain/lineFacts.ts:117–122`, `components/vision-takeoff/steps/BOQResultsStep.tsx:94–104`.

**Done when** readers use the existing item date with its catalogue fallback. Quote comparisons show each basis and date, including the year, and identify widened single-price ranges as estimates. Distinguish a delivered allowance, catalogue reference and user-entered rate. Avoid assigning a supplier date to an override based on near-equal prices. Use “Date unavailable” when necessary. Keep verdict maths and saved data unchanged.

**Browser check.** Mix a November lintel, October listing, older reference and unmatched line in a stubbed quote. Compare the same lintel in plan review and line explanation. Check rural sand, then edit its rate and inspect the attribution.

### 12 · Load other budget tools when selected · M

**Why.** The house entry imports solar, borehole, fencing and paving before the tab branch. Solar and borehole also import their catalogues and BOQ editor. The import graph makes this a candidate for reducing first-load data on ad visits.

**Files.** `app/quick-budget/QuickBudgetClient.tsx:23–26,619–640`, `components/quick-projects/SolarBudgetExplorer.tsx:41–66`, `components/quick-projects/BoreholeBudgetExplorer.tsx:34–61`, `lib/quick-projects/budgetFitConfigs.ts:1–4`. Put the fit configuration imports inside the deferred component boundary.

**Done when** the house form remains immediately usable. Load non-house client components on demand with an accessible, size-stable loading state and a retry path. Preserve direct mode links, sign-in restoration and on-demand PDF export. Record production JS transfer bytes before and after under identical cold-cache conditions.

**Browser check.** Throttle a cold house visit and inspect Network. Verify smaller initial JS and no explorer-only chunks before selection. Open all four deep links, block one chunk, retry and switch back. Check for lost values or a stuck loader.

### 13 · Give public entry pages their own search and share previews · M

**Why.** The root redirects to home but both are in the sitemap. The estimate chooser, plain budget page and plan upload are missing. A bare budget visit inherits the generic site card and the layout advertises real-time pricing.

**Files.** `app/page.tsx:4`, `app/sitemap.ts:6–26`, `app/layout.tsx:73–110`, `app/estimate/page.tsx:27–30`, `app/quick-budget/page.tsx:28–46`, `app/ai/vision-takeoff/page.tsx:1–10` and a new server layout there. Check `app/estimate/[token]/page.tsx:25–36` for privacy.

**Done when** the sitemap lists the final home URL once and the three public entry URLs, without fabricated modification dates or personal query strings. Each has a distinct Zimbabwe-specific title, description, canonical and social URL. Describe reference pricing accurately. Preserve estimate-specific cards and images for shared queries, with a clean canonical for the calculator. Keep token pages out of search.

**Browser check.** Inspect rendered metadata and sitemap XML for the three routes, a tracked ad URL, a populated budget link and a synthetic shared token. Verify absolute image URLs load, previews agree with their destinations and the token retains noindex.

### 14 · Make plan-result edits easy to tap and dismiss · M

**Why.** The uploaded-plan results have their own phone styles. Labels are declared at 0.65 rem, edit actions at 36 px and remove at 40 px. The sign-in prompt is a custom overlay with a slide animation. The previous workspace checks do not establish its rendered behaviour.

**Files.** `components/vision-takeoff/steps/BOQResultsStep.tsx:554–637,678–709,1091–1119,1240–1273`. Reuse `components/shadcn/drawer.tsx` and `components/shadcn/dialog.tsx`.

**Done when** edit, confirm, cancel and remove targets measure at least 44 × 44 px, labels meet the text floor and each input has a material-specific accessible name. Allow sub-cent rates. Use the existing navy phone sheet with a labelled title, focus containment, Escape, focus return and reduced motion. Preserve the interrupted-save behaviour.

**Browser check.** Edit a long material and a four-decimal price at 360 px in both system themes. Check computed sizes, zoom, keyboard navigation and bottom clearance. Dismiss Save with Escape and a swipe. Confirm edits survive and no save starts on dismissal.

### 15 · Lock down the money maths shared by quick projects · S

**Why.** One function prices the editor, saved work, shared page and PDF. The existing saved-estimate tests exercise a materials helper. A search of the unit suite found no direct calls to `priceQuickEstimate`. Its labour base, optional lines and markup interact.

**Files.** Add `lib/quick-projects/engine/boqEngine.test.ts` beside `lib/quick-projects/engine/boqEngine.ts:112–195`. Compare `lib/quick-projects/savedEstimate.test.ts:1–10`, `components/quick-projects/QuickBOQTable.tsx:124–126`, `lib/services/savedWork.ts:74`, `app/estimate/[token]/page.tsx:75–100` and `lib/pdf-export.ts:551–569`. Keep this round test-only.

**Done when** table-driven tests independently calculate expected amounts. With USD 100 required, USD 20 optional included, 10% labour on required materials and 5% markup, expect USD 120 materials, USD 10 labour, USD 6.50 markup and USD 136.50 total. Cover owned and excluded rows, zero markup, disabled labour, worker-days, fractional rates and empty input. Sum quoted lines to the total at displayed precision and check repeat calls never duplicate labour or markup.

**Browser check.** Use the same synthetic quote in the editor, saved card, recipient page and PDF. Compare the final total and separately labelled materials subtotal. Report any discrepancy with its failing fixture.

## Needs the owner

- Review supplier matches at `/admin/price-matches` and confirm units and specifications. The 15 December record had suggestions for 17 of 30 materials. Only the owner should approve them (`docs/RESUME_PLAN.md:37`).
- Supply or confirm three dimensioned Zimbabwean drawings and one hand take-off for independent checks of rooms, walls, openings and quantities (`docs/RESUME_PLAN.md:26–33`).
- Arrange a physical phone pass from an ad browser through upload, keyboard editing and save, and provide a dedicated authenticated CI account (`docs/RESUME_PLAN.md:39–40`).
- Decide whether saved BOQ lines need permanent source and quote history. That requires additional stored data (`docs/UI_UX_FIVE_MINUTE_SPRINTS.md:126`).

## Progress · 16 December 2026

| Round | Built by | Commit | Browser check |
|---|---|---|---|
| Home: flat hero, whole start-card text | Claude | `c2527b8` | Grid gone, four descriptions fit at 375 px |
| 01 Budgets keep their value | Codex (Astra) + Claude fix for "500." | `0ee4c80` | $500.25 kept; −$500 refused; solar asks for whole dollars |
| 02 Priced floor area on plan results | Codex (Astra) | `2d0485f` | 90 + 70 m² → 160 m² on screen and in WhatsApp text |
| 03 Exact budget and chosen stages saved | Codex (Astra) + Claude card fix | `c84d5d8` | Payload tested with a mocked database; no signed-in save |
| 04 Oversized uploads caught before sending | Codex (Astra) + Claude fallback fix | `004bb60` | 6 MB sheet: no request, recovery shown |
| 05 Contingency is your own quote | Codex (Astra) | `ad670ab` | 8/8 boq-wizard browser tests |
| 06 Resume an interrupted plan save | Codex (Astra) + Claude fix for unmeasured rooms | `aa63bdd` | Blocked storage keeps results open; link carries only an ID; signed-in return tested in unit tests only |
| 07 Fencing/paving choices after sign-in | Claude | `72ae22c` | Brick wall, $1,250.50, 19 m restored |
| 08 Marketplace prices stay on the open product | Claude | `afe606f` | New spec fails on old code, passes on new |
| 09 Funding claims on priced work | Codex (Astra) | `dcbe450` | Totals unchanged; marker stops at Interior when extras deferred; full-build wording only with all extras |
| 10 PDF unit rates | Claude | `edd6e9b` | Text read back from both PDFs |
| 11 Rate dates and sources | Codex (Astra) + Claude "Edited or saved rate" fix | `9ccf8e4` | Lintel 6 Nov, rural sand delivered, edit shows user-entered rate |
| 12 Load other budget tabs when opened | Claude | `1a0b39e` | 260.3 → 205.2 KB gzip; all tabs load |
| 13 Search and share details | Claude | `6fee1e6` | Titles, canonicals, sitemap checked |
| 14 Plan-result edits on a phone | Codex (Astra) | `70ef091` | 44 px targets, 12 px labels at 360 px; $0.0085 rate; sheet closes by Escape and swipe |
| 15 Quick-project money maths tests | Claude | `4f6a43f` | Test-only |
