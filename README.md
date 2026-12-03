# Package Optimizer

Live site: https://delphinemaryj.github.io/Package-Optimizer-/

Four tabs:

- **Package finder**: search a test, parameter or package (HbA1c, TSH, GTT). See every package that includes it, with all parameters. Add more tests and the **Best plan** panel finds the cheapest way to cover them: one package, a package plus add-on tests, or the tests on their own. Filter by gender and show partial matches.
- **Test lookup**: type any test, short name or parameter (TFT, CBC, Ferritin) to see its price, TAT, fasting, sample type, aliases and parameters, and how many packages include it. Includes tests that aren't in any package, such as Procalcitonin.
- **Browse packages**: search or pick a group (Men, Women, Full body, Senior citizen, Kids, Diabetes, Allergy and more), then "Check tests against this package" or "+ Compare".
- **Compare packages**: pick 2 or 3 packages to see price, MRP, savings, TAT, tests, parameters and price per parameter side by side, every test in each, and the parameters only one package has.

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
