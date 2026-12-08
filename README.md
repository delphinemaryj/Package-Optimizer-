# Package Optimizer

Live site: https://delphinemaryj.github.io/Package-Optimizer-/

Four tabs:

- **Smart Plan**: search a test, parameter or package (HbA1c, TSH, GTT). See every package that includes it, with all parameters. Add more tests and the **Best plan** panel finds the cheapest way to cover them: one package, a package plus add-on tests, or the tests on their own. Filter by gender and show partial matches.
- **Test Explorer**: type any test, short name or parameter (TFT, CBC, Ferritin) to see its price, TAT, fasting, sample type, aliases and parameters, and how many packages include it. Includes tests that aren't in any package, such as Procalcitonin.
- **All Packages**: search and sort every package, then "Check tests against this package" or "+ Compare".
- **Side-by-Side**: pick 2 or 3 packages to see price, MRP, savings, TAT, tests, parameters and price per parameter side by side, and every test in each.

**Patient 1 / 2 / 3** (bar at the top, stays visible while scrolling): one slot per open chat. Paste the patient's contact number into a slot and everything you do (Smart Plan tests, cart, city) belongs to that patient only. Tap a slot, or press Alt+1 / Alt+2 / Alt+3, to switch. **Copy reply** copies a ready-to-paste chat message with names, parameter count, price and report time (from the cart, or the Smart Plan best plan if the cart is empty). **Clear** empties the slot when the chat closes (Undo for a few seconds). Numbers stay only in that browser and are wiped by Clear or after 12 hours without changes; they are never sent anywhere.

Cities: Bangalore (`blr`), Mumbai (`mum`), Hyderabad (`hyd`), Pune (`pnq`), NCR (`del`).

## How it works

- The page calls the Orange Health aggregated search API (`query=a&city_code=<city>&limit=1000`) live. That returns the full package and test catalogue for a city. If the browser can't reach it, the page uses the snapshot in `data/packages-<city>.json`.
- `scripts/fetch-data.mjs` writes those snapshots. The GitHub Actions workflow runs it on every push to `main`, daily at 6:00 AM IST, and on demand ("Run workflow"), then publishes to GitHub Pages.
- A package includes a test when it lists the test, or has every parameter of that test. Some but not all parameters counts as partial.
- TAT = lab TAT + pickup (logistics) TAT, both from the API. Shown in hours up to 48, in days after that, with the report date when the API gives one.
- Best plan = the lowest of (package price + price of tests it doesn't fully cover) across packages, compared with booking the tests on their own.

## One-time setup

Settings → Pages → Source: **GitHub Actions**.

## Run locally

    node scripts/fetch-data.mjs     # Node 18+, writes data/
    python3 -m http.server 8000     # open http://localhost:8000

## IS Compass (training hub)

Live at https://delphinemaryj.github.io/Package-Optimizer-/compass/ and linked from the Package Optimizer tabs.

- **Trainer view:** Team Dashboard (audit % by month, who needs attention), NHT Planner (22-day plan with real dates and today's session), OJT & Certification (certification calculator and concurrency rules), Chat → Call Screening (mock call scorecard), Audit Tracker (scores, retrainings, refreshers), SOPs, Documents.
- **Agent view:** pick your name to see My Scorecard (overall and monthly audit %, retrainings this week and month, refreshers attended), My Training Path, Move to IS Call (eligibility from your own scores), SOPs, Documents.
- Training content (NHT days, OJT, certification, quality targets) is from the Inside Sales NHT Training Programme, in `compass/content.js`. SOP steps there are sample text until the SOP sheets are added.
- Document links: `compass/data/links.json`.
- Tracker data: `compass/data/tracker.json` (sample until the sheet is connected). To feed it from the audit tracker Google Sheet, publish its Agents, Audits and Sessions tabs as CSV and add the links as repository variables `COMPASS_AGENTS_CSV`, `COMPASS_AUDITS_CSV` and `COMPASS_SESSIONS_CSV` (Settings → Secrets and variables → Actions → Variables). The daily workflow then refreshes it. Column names are listed at the top of `scripts/fetch-compass.mjs`.
