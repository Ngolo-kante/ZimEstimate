# Price Scraping Pipeline (Weekly)

This pipeline collects Zimbabwe construction material prices from classifieds/supplier sites,
normalizes them, and writes both raw observations and weekly averages to Supabase.

## How It Works

1. Load sources from `scripts/pricing/sources.json` (or fall back to Supabase `price_sources`).
2. Scrape each source and extract material name, price, unit, location, supplier, and URL.
3. Normalize material names to canonical `material_key` values.
4. Convert currencies using the latest exchange rate (if available).
5. Insert raw observations into `price_observations`.
6. Compute weekly aggregates and upsert into `price_weekly`.

## Environment Variables

- `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL` (required)
- `SUPABASE_SERVICE_ROLE_KEY` (required for write)
- `PRICE_SOURCES_FILE` (optional) - default: `scripts/pricing/sources.json`
- `SCRAPE_OUTPUT_DIR` (optional) - default: `output/prices`
- `DRY_RUN` (optional) - set to `1` to skip Supabase writes

## Run Locally

```bash
npm run scrape:prices
```

## Notes

- Add source selectors in `scripts/pricing/sources.json`.
- Expand `scripts/pricing/material-aliases.json` as you see new names in the wild.
- Prices are stored as raw observations and weekly aggregates to support the
  "average market price" disclaimer in the UI.

## Supplier prices from Facebook posts (saved by hand)

`scripts/pricing/facebook_prices.py` picks material prices out of building-supplier
Facebook posts: product, size or spec, price, currency (USD or ZiG), unit, post
date and page. It suggests the matching catalog item, including each water tank
type and size (`tank-<vertical|slimline|underground|cone-bottom>-<litres>`).

It does **not** visit Facebook. Facebook's terms forbid automated scraping, and
running a scraper while logged in risks the account being banned, so the posts
are collected by hand. It never writes to the database or changes a price.

### 1. Save the posts

Make a folder outside the repo, for example `~/Documents/ZimEstimate/inbox/facebook/`.
For each supplier page, open it in your browser and do one of these:

- **Copy the text** of the price posts into a `.txt` file, one file per page.
  Put `---` on its own line between posts. Above each post you can add
  `Page:`, `Date:` and `URL:` lines (copy the date shown on the post and the
  post's link from its timestamp). Without `Page:`, the file name is used.

  ```text
  Page: Example Hardware Harare
  Date: 1 Dec 2026
  URL: https://www.facebook.com/…/posts/…

  Slimline tank 1000L - $165
  Cement 32.5 ZiG 330 per bag
  ---
  Date: 3 Dec 2026
  PPC Cement 42.5R
  Price: $13.50 per bag
  ```

- **Save the page** with File → Save Page As (`.html`). Posts are split at
  Facebook's article blocks; their dates are read if they show as a date
  ("7 December 2026"), not as "2 h".
- **A JSON list** of `{"page", "date", "url", "text"}` objects also works,
  for example text copied from a supplier's WhatsApp catalogue.

### 2. Run it

```bash
python3 scripts/pricing/facebook_prices.py ~/Documents/ZimEstimate/inbox/facebook
```

Python 3.9 or newer; no packages to install. `--out DIR` changes the output
folder (default `output/prices/`, which git ignores). It writes:

- `facebook-candidates.json` / `.csv`: every price found, with the suggested
  `material_id`, a confidence, and notes such as "post date unknown",
  "tank type not stated: assumed vertical" or "price range … lower figure kept".
- `facebook-pending-matches.csv`: the USD rows in the columns of the
  `pending_matches` table. ZiG rows stay in the candidates file only, because
  that table has no currency column.

### 3. Review

Read the candidates file first. To queue them for review, import
`facebook-pending-matches.csv` into the `pending_matches` table (Supabase →
Table editor → Insert → Import data from CSV), then confirm, remap or reject
each row on **Admin → Scraper review**. Nothing becomes a price until you
confirm it there. Unmatched rows have an empty `suggested_material_code`;
choose the material when you review them.

### Tests

```bash
python3 -m unittest discover -s scripts/pricing -p 'test_*.py'
```

The sample posts in `scripts/pricing/fixtures/facebook/` are made up for the
test; they are not real suppliers or prices.
