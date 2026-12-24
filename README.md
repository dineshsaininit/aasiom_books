# Aasiom Books

**India release candidate** — [Deployment and release checks](ops/RELEASE.md). Use compose.release.yml for private rehearsal. This guide supersedes the older deployment notes below. Integration tests require a disposable loopback TEST_DATABASE_URL ending in _test and reset its public schema.

A personal accounting suite (Zoho Books Premium style, plus extras) — **Node/Express API + PostgreSQL + vanilla-JS client**.
Multi-user, multi-workspace, real double-entry ledger, server-side persistence.

## Run it

```bash
npm install
npm start            # http://localhost:3000
npm run dev          # auto-restart on change
npm test             # API, ledger and production front-end tests (needs TEST_DATABASE_URL, see above)
```
Requires **Node 22+** and **PostgreSQL 17** (set `DATABASE_URL`; the schema is applied automatically on start).
Create your account on the first screen. After you've signed up, set `ALLOW_REGISTRATION=false` to close sign-ups.
Config lives in env vars — see [.env.example](.env.example). `npm start` and `npm run dev` read a local `.env` file when there is one. For Docker use `docker-compose.yml` (local) or `compose.release.yml` (server).

## Speed, 3D and the installable app

* **One request each for script and style.** With `NODE_ENV=production` the server joins the files listed in `client/index.html` into one hashed script and one hashed stylesheet, compresses them and lets browsers keep them. There is no build step. Development serves the separate files. To add a script, add a `<script defer>` line to `client/index.html`.
* **Installable on PC and phone.** `client/manifest.webmanifest` and `client/sw.js` make the site installable (Chrome or Edge on a computer or Android, Safari's Add to Home Screen on iPhone). This needs HTTPS. Only the app's own files are cached. Books, accounts and attachments are never stored by the service worker, so signing in and working need a connection.
* **Updates.** After a deployment, open apps show "A new version of Books is ready" and change only when the person chooses.
* **3D brand mark.** `client/js/ui/knot.js` draws the AASIOM knot in plain WebGL, without a 3D library. It stops when idle, hidden or off screen, and shows a still picture with reduced motion, data saver or no WebGL. Charts stay flat on purpose, because 3D charts misstate amounts.
* **App lock.** With a PIN set, the app locks on reload and after five minutes in the background. The PIN hides the screen on a shared device. It is not a replacement for signing out.

## Folder structure

```
aasiom-books/
├─ package.json  Dockerfile  .env.example
├─ server/                       ← backend
│  ├─ src/
│  │  ├─ index.js                 process entry: listen, background recurring job, graceful shutdown
│  │  ├─ app.js                   composition root (db → repositories → services → routes)
│  │  ├─ config.js                env config, auto-generated JWT secret
│  │  ├─ db/                      connection + migrations (PRAGMA user_version) + repositories (all SQL)
│  │  ├─ services/                auth · workspace (sync, CRUD, import/export) · recurring engine
│  │  ├─ routes/                  REST router
│  │  ├─ middleware/              auth, rate-limit, security headers, error handler
│  │  ├─ validators/              per-collection record validation
│  │  └─ utils/                   HttpError, date helpers
│  ├─ tests/api.test.js          integration tests (real HTTP, in-memory DB)
│  └─ data/                       dev JWT secret (git-ignored)
└─ client/                       ← frontend (static, served by Express)
   ├─ index.html
   ├─ css/styles.css              design system, themes, animations
   └─ js/
      ├─ api/        client.js (fetch + token) · auth-screen.js
      ├─ core/       engine.js (utils, chart of accounts, ledger, reports math) · store.js (state + delta sync) · demo.js
      ├─ ui/         ui.js (icons, drawers, forms, charts) · attach.js (file attachments)
      ├─ pages/      operations.js  dashboard, list engine + Zoho-style empty states, items, expenses, payment drawer
      │              documents.js   quotes · sales orders · invoices · delivery challans · credit notes · purchase orders · bills · vendor credits
      │              contacts.js    customer/vendor form (tabs: details, address, contact persons, custom fields, tags, remarks), list, profile
      │              importer.js    CSV / Google Contacts CSV / vCard import wizard (customers, vendors, items, expenses)
      │              modules.js     price lists · inventory adjustments · payments received/made · recurring invoices/expenses/bills ·
      │                             documents library · transaction locking · custom fields & reporting tags
      │              finance.js     banking, journals, projects, reports, budgets, goals, insights, workspaces, settings
      └─ app.js      shell: router, collapsible Zoho-style sidebar, command palette, lock screen, boot
```

## How it works
* **Auth** — email + password (scrypt hashes), 30-day JWT bearer token, login rate-limiting.
* **Data model** — `users` → `workspaces` (separate books per business/project) → `records` (16 whitelisted collections stored as JSON, indexed by workspace + collection).
* **Sync** — the UI works on an in-memory copy for instant feedback; every change is diffed and pushed as an **atomic delta** to `POST /api/workspaces/:id/sync` (all-or-nothing transaction, server-side validation). The top-bar chip shows Saved / Saving / Offline, and retries with back-off.
* **Server jobs** — recurring invoices/expenses are generated on the server (at sign-in and every 6 h), so they appear even if the app was closed.
* **Multi-device** — returning to the tab pulls fresh server state when nothing is unsaved.
* **Isolation** — every workspace and record is scoped to its owner; cross-user access returns 404 (covered by tests).

## API (all under `/api`, JSON, `Authorization: Bearer <token>` except auth)
| | |
|---|---|
| `POST /auth/register` · `POST /auth/login` | → `{ user, token }` |
| `GET /auth/me` · `PATCH /auth/account` | profile / change name or password |
| `GET /bootstrap` | user + all workspaces with data (runs due recurring first) |
| `GET/POST /workspaces` · `GET/PATCH/DELETE /workspaces/:id` | workspace CRUD (last workspace can't be deleted) |
| `POST /workspaces/:id/sync` | `{ workspace?, upserts:{col:[rec]}, deletes:{col:[id]} }` atomic delta |
| `GET/POST /workspaces/:id/:collection` · `GET/PUT/DELETE …/:rid` | plain REST CRUD on any collection |
| `POST /workspaces/:id/run-recurring` | run due recurring profiles now |
| `GET /export` · `POST /import` | full JSON backup / restore (as new workspaces; attached files are not included) |
| `GET/POST /workspaces/:id/files` · `GET/DELETE …/files/:fid` · `GET …/files/usage` | attachments & document library (10 files × 10 MB per record, base64 upload) |

Collections: `contacts items quotes salesorders invoices challans creditnotes purchaseorders bills vendorcredits expenses payments banks txns journals projects time budgets recurring goals coa pricelists adjustments`.

## Features
Dashboard · customers/vendors · quotes → invoices · bills · expenses · payments · recurring · inventory & COGS · banking & reconciliation ·
projects, timer & timesheets · manual journals · chart of accounts · multi-currency · 14 reports (P&L, Balance Sheet, Cash Flow, Trial Balance,
General Ledger, AR/AP aging, sales/expense breakdowns, tax summary, inventory valuation, project profitability) · print/PDF · CSV export.
**Extras:** Smart Insights (health score, cash forecast, net worth, spend-spike alerts, subscription burn, tax planner) · goals · budgets ·
multiple workspaces · Ctrl+K command palette · themes · PIN lock · backup/restore.

## Zoho-parity checklist
Sidebar and modules mirror Zoho Books: **Items** (items, price lists, inventory adjustments) · **Sales** (customers, quotes, sales orders, invoices, recurring invoices, delivery challans, payments received, credit notes) ·
**Purchases** (vendors, expenses, recurring expenses, purchase orders, bills, recurring bills, payments made, vendor credits) · Time tracking · Banking · **Accountant** (manual journals, chart of accounts, transaction locking) · Reports · Documents.
Customer/vendor form: business/individual, salutation + names, display-name suggestions, phone with country codes, language, GST treatment, **GSTIN validation that auto-fills PAN & place of supply**, tax preference, currency, opening balance (becomes a real settle-able entry), payment terms (incl. end-of-month), price list, address (billing/shipping + copy), contact persons, custom fields, reporting tags, remarks, file attachments.
Conversions: quote → sales order/invoice · sales order → invoice/challan · challan → invoice · PO → bill. Credit notes/vendor credits can be applied to invoices/bills or refunded; returned goods restore stock.

## Notes / limits
* Reports and the ledger are computed in the browser from your synced data (fast, and exactly what the server stores). The server validates structure and enforces ownership, but doesn't recompute accounting totals.
* Not implemented (needs third-party services or large subsystems): live Google OAuth sync (use the Google CSV export instead), pulling details from the GST portal (GSTIN is validated locally), e-invoicing / e-way bills, payment gateways, bank-feed connections, a customer portal, e-mail sending from the server, `.xlsx` import (save as CSV), multi-user roles inside one workspace, and bulk row actions.
* Single-node design (in-memory rate limiter). Put it behind HTTPS (e.g. a reverse proxy) when exposing it to the internet.
