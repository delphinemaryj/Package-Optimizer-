# Package Optimizer

Search a lab test (or a single parameter like TSH) and see every Orange Health package in Delhi NCR that includes it, with price, discount and the full list of tests and parameters. Add several tests to find the cheapest package that covers all of them, compared with booking the tests on their own.

## How it works

- `scripts/fetch-data.mjs` calls the same Orange Health API URL (`query=a&city_code=del&limit=1000`) and writes a compact `data/packages.json`.
- The GitHub Actions workflow runs that script, then publishes `index.html`, `app.js`, `style.css` and the data to GitHub Pages. It runs on every push to `main`, daily at 6:00 AM IST, and on demand from the Actions tab ("Run workflow").
- The site first calls the API live from the browser (`query=a&city_code=del&limit=1000`). If the browser blocks that call (CORS) or the API is down, it falls back to the snapshot saved by the workflow. The footer says which one you are seeing.
- A package counts as covering a test if it includes that test, or if it contains every parameter of that test (so TSH is covered by a Thyroid Profile).
- Selections are kept in the URL, so a search can be shared as a link.

## One-time setup

In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.

## Run locally

    node scripts/fetch-data.mjs     # Node 18+, writes data/packages.json
    python3 -m http.server 8000     # then open http://localhost:8000

Set `CITY_CODE` to fetch another city, for example `CITY_CODE=blr node scripts/fetch-data.mjs`.
