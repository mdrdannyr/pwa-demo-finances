# PWA Demo - Finances

An installable, offline-capable PWA that turns one Google Sheet into a net-worth dashboard and a monthly expense drill-down. Repository: [`mdrdannyr/pwa-demo-finances`](https://github.com/mdrdannyr/pwa-demo-finances).

## Features

- Google sign-in with a single popup that requests profile and per-file `drive.file` access only
- Google Picker to choose the spreadsheet; only that spreadsheet is read
- Net-worth summary from multiple balance tabs, with a drill-down into the accounts behind each total
- Max and Cal CSV report upload, normalized into one transaction format with automatic categorisation
- Monthly expense drill-down by category and individual transaction
- Responsive layout: sidebar on desktop; floating frosted bottom nav on phones
- Light and dark themes, installable manifest, service-worker app shell
- Version display (`commit SHA · cache version`) at the bottom of Settings

## Run locally

Service workers need `http://localhost` or HTTPS:

    python3 -m http.server 8000

Then open http://localhost:8000.

## Google setup

1. In Google Cloud Console, enable the **Google Sheets API** and **Google Drive API**.
2. Create an **OAuth client ID** (Web application) and add authorized JavaScript origins:
   - `https://mdrdannyr.github.io`
   - `http://localhost:8000` (and `http://localhost` for local testing)
3. Put the client ID in `config.js` as `googleClientId`.
4. Create an API key, restrict it to your HTTP referrers and the **Google Picker API**, and put it in `config.js` as `googleDriveApiKey`.
5. The app requests `openid email profile` plus `https://www.googleapis.com/auth/drive.file` only. The Sheets API supports `drive.file`, so Google Picker grants access to the single spreadsheet you choose. The consent screen will say: "See, edit, create, and delete only the specific Google Drive files you use with this app." No broad Sheets scope is requested.

## Spreadsheet layout

The app looks for these tabs (case-insensitive, with the aliases listed in `config.js`):

| Group | Accepted tab names |
| --- | --- |
| Current account | `Current Account`, `Current Accounts`, `Current` |
| Savings | `Savings`, `Savings Accounts` |
| Investments | `Investments`, `Investment` |
| Pension | `Pensions`, `Pension` |

Each balance tab should have a name column and a balance/value/amount column, for example:

| Account | Balance |
| --- | --- |
| Current | 1,250.00 |

The app sums the balance column. If no balance column is found, it sums numeric cells in the rows. Missing tabs are shown as `—` rather than breaking the dashboard.

Transactions are appended to a `Transactions` tab with these columns, created automatically if missing:

| Date | Description | Amount | Category | Source |
| --- | --- | --- | --- | --- |

Spend is stored as a negative amount; credits and refunds are positive.

## Card report formats

Formats are assumed for now and can be refined once real samples are available:

- **Max** — `Date`, `Description`, `Amount`, optional `Type` (Debit/Credit). Positive amounts without a type are treated as spend and stored negative.
- **Cal** — `Date`, `Merchant`, and either `Debit`/`Credit` columns or an `Amount` column. Optional `Category` is used if it matches a known category.

Dates support ISO (`YYYY-MM-DD`), UK (`DD/MM/YYYY`), US fallback, and Sheets serial numbers. Delimiters `,`, `;`, and tab are detected, and quoted fields are handled.

## Categories

Categories and merchant keywords live in `categories.js`. To change automatic categorisation, edit the `keywords` arrays; anything unmatched becomes `Other`.

## Versioning

`version.js` holds `APP_VERSION` (commit SHA) and `APP_CACHE_VERSION` (service-worker cache number). `tools/stamp-version.sh` refreshes the SHA from git. Bump `APP_CACHE_VERSION` when app files change so devices pick up the new build.

## Limitations

- Assumed report columns and keyword categorisation need real samples to fine-tune.
- The app reads the whole balance/transaction ranges (`A:Z`) rather than an entire unlimited sheet.
- Tokens are kept in memory only; Google will ask for consent again after its session expires.
- The spreadsheet is plain Google Sheets data with your Google account's access controls.
