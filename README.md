# Package Optimizer

Search a lab test (or a single parameter like TSH) and see every Orange Health package in your city that includes it, with price, discount, report TAT and the full list of tests and parameters.

Features:
- **Individual tests**: all tests the API lists (563 in Delhi), including ones not in any package such as Procalcitonin, with price, report time and parameters. Browse them in the Individual tests tab.
- **Best combination**: when no package covers everything, it finds the cheapest package plus the missing tests booked individually.
- **City dropdown**: every city the API returns packages for. The choice is remembered.
- **Package suggestions**: lowest price, best value (₹ per parameter), fastest report, worth-the-upgrade and most comprehensive, filtered to packages that cover your selected tests.
- **Report TAT** on every package and test, plus a "Fastest report" sort.
- **Compare**: tick up to 4 packages to see price, TAT, parameters, fasting and every included test side by side.
- Add several tests to find the cheapest package that covers all of them, compared with booking the tests on their own.

## How it works

- `scripts/fetch-data.mjs` calls the same Orange Health API URL (`query=a&city_code=<city>&limit=1000`) for a list of known city codes, keeps the ones that return packages, and writes `data/cities.json` plus `data/packages-<city>.json`. Add a city code to `CITY_CANDIDATES` in that script if one is missing.
- The GitHub Actions workflow runs that script, then publishes `index.html`, `app.js`, `style.css` and the data to GitHub Pages. It runs on every push to `main`, daily at 6:00 AM IST, and on demand from the Actions tab ("Run workflow").
- The site first calls the API live from the browser for the chosen city. If the browser blocks that call (CORS) or the API is down, it falls back to the snapshot saved by the workflow. The footer says which one you are seeing.
- A package counts as covering a test if it includes that test, or if it contains every parameter of that test (so TSH is covered by a Thyroid Profile).
- Selections are kept in the URL, so a search can be shared as a link.

## One-time setup

In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.

## Run locally

    node scripts/fetch-data.mjs     # Node 18+, writes data/packages.json
    python3 -m http.server 8000     # then open http://localhost:8000

Set `CITY_CODE` to fetch only some cities, for example `CITY_CODE=del,blr node scripts/fetch-data.mjs`.
