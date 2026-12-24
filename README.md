# PoreiaGo

Travel operations platform (storefront, Back Office, Wallet, Rent, Driver).

## Playwright E2E QA crawl

Mocked / CI (no database):

```bash
npm ci
npx playwright install --with-deps chromium
npm run test:e2e
```

Live read-only crawl (credentials from env only):

```bash
E2E_BASE_URL=https://www.poreiago.com npm run test:e2e
E2E_BASE_URL=https://www.achilliotravel.com E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm run test:e2e
```

See [docs/E2E-QA.md](docs/E2E-QA.md) for covered menus and report output.

## React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
