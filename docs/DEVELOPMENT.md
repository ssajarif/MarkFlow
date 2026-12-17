# Development & Deployment Guide

This guide covers setting up, building, linting, testing, and deploying MarkFlow.

---

## 1. Prerequisites

- **Node.js:** **v22** recommended (matches [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)).
- **Package Manager:** `npm` (repository ships with `package-lock.json` used by `npm ci` in CI; `bun.lock` is also present in root).

Verify your local toolchain:
```bash
node -v
npm -v
```

---

## 2. Installation & Local Development

Install dependencies:
```bash
npm install
```

Start the Vite development server on port `3000`:
```bash
npm run dev
```

This runs `vite --port=3000 --host=0.0.0.0`. Access the app locally at `http://localhost:3000` (using `localhost` ensures `window.crypto.subtle` runs in a secure context for workspace encryption).

---

## 3. NPM Scripts (`package.json`)

| Script | Underlying Command | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Start local Vite dev server on port 3000 |
| `npm run build` | `vite build` | Build production static bundle into `dist/` |
| `npm run preview` | `vite preview` | Preview the built `dist/` bundle locally |
| `npm run lint` | `tsc --noEmit` | Run strict TypeScript type-checking across the project |
| `npm test` | `vitest run` | Run all Vitest unit and component tests once |
| `npm run test:watch` | `vitest` | Run Vitest in interactive watch mode |
| `npm run clean` | `rm -rf dist server.js` | Remove build artifacts |

> **Tooling Notes:** `package.json` uses `"name": "markflow"` and `"version": "0.0.0"`. Only `tsc --noEmit` is configured under `"lint"` (there is no ESLint configuration in `package.json`).

---

## 4. Environment Variables & `vite.config.ts`

MarkFlow builds and runs as a purely client-side static application with **zero required `.env` variables**.

- **Variables genuinely used by the application:** None. The codebase under `src/` does not read any `VITE_*` or server-side environment variables, and no `.env` file is required to build, test, or deploy.
- **Development-only settings (`DISABLE_HMR`):** `vite.config.ts` reads `process.env.DISABLE_HMR` in `server.hmr` (`process.env.DISABLE_HMR !== 'true'`) and `server.watch` (`process.env.DISABLE_HMR === 'true' ? null : {}`) so hosted Google AI Studio development environments can disable Hot Module Replacement and file watching.
- **Former template variables removed:** Obsolete AI Studio template placeholders (`GEMINI_API_KEY` and `APP_URL` in `.env.example`) were unused by `vite.config.ts` and MarkFlow's runtime, so `.env.example` has been removed. `vite.config.ts` does not call `loadEnv()` or inject API keys into the bundle.

---

## 5. Build Configuration (`vite.config.ts`)

- **Base Path (`base: './'`):** Relative asset paths allow the built `dist/` bundle to be hosted cleanly under a subpath such as `https://ssajarif.github.io/MarkFlow/` without hardcoded repository path prefixes.
- **Plugins:**
  - `@vitejs/plugin-react`
  - `@tailwindcss/vite` (Tailwind CSS v4)
  - Custom `copy-unbundled-src-assets` `closeBundle` hook: copies any non-`.ts`/`.tsx`/`.css` assets from `src/` into `dist/` if present, keeping build output self-contained.
- **Path Alias:** `@` resolves to the repository root (`path.resolve(import.meta.dirname, '.')`).
- **Fonts & Spreadsheet Engine:**
  - `@fontsource/plus-jakarta-sans` and `@fontsource/jetbrains-mono` are imported directly in `src/index.css` and bundled locally by Vite.
  - `xlsx` (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) is dynamically imported (`await import('xlsx')`) inside `src/utils/importData.ts` and `src/utils/exportData.ts` so it splits cleanly from the main entry chunk.

---

## 6. Deployment (GitHub Pages CI/CD)

Deployment is automated in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) and triggers on:
- Pushes to the **`main`** branch
- Manual **`workflow_dispatch`** runs

Pipeline steps:
1. `actions/checkout@v4`
2. `actions/setup-node@v4` (Node **22**, `cache: "npm"`)
3. `npm ci`
4. `npm test` (fails deployment if any test fails)
5. `npm run lint` (`tsc --noEmit`)
6. `npm run build` (`vite build` → `./dist`)
7. `actions/configure-pages@v5` & `actions/upload-pages-artifact@v3` (`./dist`)
8. `actions/deploy-pages@v4` to the `github-pages` environment.

Live URL: **[https://ssajarif.github.io/MarkFlow/](https://ssajarif.github.io/MarkFlow/)**

---

## 7. Repository Structure Overview

```text
MarkFlow/
├── .github/workflows/deploy.yml   # GitHub Pages CI/CD workflow
├── docs/                          # Project documentation (+ existing RELIABILITY_PLAN.md)
├── index.html                     # HTML entry point & flicker-free theme bootstrap script
├── metadata.json                  # App metadata (MarkFlow)
├── package.json                   # Scripts & dependencies (React 19, Vite 8, Vitest 5, xlsx)
├── tsconfig.json                  # TypeScript configuration
├── vite.config.ts                 # Vite build config (base: './', Tailwind v4, React, DISABLE_HMR)
└── src/
    ├── main.tsx                   # React root mount wrapped in ErrorBoundary
    ├── App.tsx                    # Central workspace, vault, undo/redo & export orchestration
    ├── types.ts                   # Core TypeScript types & schemas
    ├── index.css                  # Tailwind v4 import, CSS theme variables, mobile numpad rules
    ├── components/                # UI views, modals, keypad, and component tests
    └── utils/                     # Pure engines (calc, verification, crypto, storage, import/export, tests)
```
