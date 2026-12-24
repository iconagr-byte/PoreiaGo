# Playwright E2E QA crawl

Reusable read-only smoke suite that walks PoreiaGo like a human: public storefront pages, then every Admin sidebar hub, settings tab, and the fiscal provider activation wizard.

The crawl records:

- uncaught JS exceptions (`pageerror`)
- `console.error` messages
- failed API requests (HTTP 4xx/5xx), excluding documented auth gates on signed-out public pages
- blank screens, missing `#root`, and the React error boundary
- unclickable menus, tabs, and the fiscal wizard

Reports land in `e2e-report/` (gitignored): `qa-summary.txt`, `qa-summary.json`, Playwright HTML, and JSON.

## Mocked / CI mode (default)

No Postgres, no live API. Playwright starts the Vite dev server and mocks admin session + API responses.

```bash
npm ci
npx playwright install --with-deps chromium
npm run test:e2e
```

Optional preview server instead of Vite dev:

```bash
E2E_USE_PREVIEW=1 npm run test:e2e
```

## Live read-only QA mode

Point the same suite at production or staging. Credentials are read from the environment only — never commit them.

```bash
E2E_BASE_URL=https://www.poreiago.com npm run test:e2e
```

Admin menu crawl (still read-only — the suite never clicks Save / Delete / Pay):

```bash
E2E_BASE_URL=https://www.achilliotravel.com \
E2E_ADMIN_EMAIL="$E2E_ADMIN_EMAIL" \
E2E_ADMIN_PASSWORD="$E2E_ADMIN_PASSWORD" \
npm run test:e2e
```

Without admin credentials, live mode still crawls public routes and skips the Back Office walk.

## Covered surfaces

**Public:** `/`, `/storefront`, `/grafeia`, signup, login/register/reset, `/my-booking`, `/contact`, `/admin/login`, `/wallet`, `/rent` and rent booking steps, driver, partner, in-bus, seat selection, check-in, itinerary, plus parameterized trip/checkout/ticket/sign URLs.

**Admin sidebar:** Dashboard, Ζωντανός Χάρτης, Email (Mailbox / Ρυθμίσεις Email / Marketing / Αυτοματισμοί), Πρότυπα, Διαχείριση Λεωφορείων, Ενοικιάσεις, Ρυθμίσεις.

**Buses hub:** Εκδρομές, Πελάτες, Στόλος λεωφορείων, Λειτουργίες στόλου, Οδηγοί / App, Chat Οδηγών, Master QR & PWA, Απωλεσθέντα, Κρατήσεις λεωφορείων.

**Fleet ops:** Δείκτες στόλου, Ιστορικό Διαδρομής, Ημερολόγιο, Διαθεσιμότητα, Έγγραφα, Έξοδα στόλου, Ειδοποιήσεις.

**Rent desk:** clients, bookings, paperwork, wizard, vehicles, availability, calendar, inspections, GPS, services, pickups, documents, expenses, notifications, overview, Εμφάνιση /rent, home blocks, plans.

**Settings:** Σχεδιασμός σελίδων (Appearance), Γραφείο, Πληρωμές, Φορολογία, Συμβόλαιο, GDPR, Domain, Χρήστες, Συνδέσεις, Teltonika GPS, Υπενθύμιση εκδρομής, plus platform tabs when the signed-in role can see them (Γραφεία, Κωδικοί, SaaS Infra, Backup, Growth).

**Modal:** Fiscal provider activation wizard (open + close only).
