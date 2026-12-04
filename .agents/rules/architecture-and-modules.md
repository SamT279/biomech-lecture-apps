---
description: Zero-build ES module architecture, static hosting, Blackboard iframe compatibility, CSV parsing, and math verification rules.
---

# Architecture & Module Authoring Rules

## 1. Zero-Build, Zero-CDN Static Architecture
- Pure **HTML + CSS + Vanilla ES Modules** (`<script type="module">`). No build step is required to deploy to GitHub Pages or any static server.
- **Zero external CDN dependencies** (no external fonts, chart libraries, or icon CDNs). All JS, CSS, QR generation, and sample data are self-hosted in `shared/`.
- Use **strictly relative paths** (`../../shared/...`, `./...`) everywhere so the suite works identically at a GitHub Pages subpath (`/biomech-lecture-apps/`), custom domain, or local static server.

## 2. Standard Directory Layout
- `index.html` + `modules.json`: Suite Launcher. Adding a new module means creating `apps/<slug>/` and adding one entry to `modules.json`.
- `shared/css/`: `tokens.css` and `base.css` shared by the Launcher and every app.
- `shared/js/`: Reusable UI and plotting utilities (`app-shell.js`, `chart-canvas.js`, `csv-parser.js`, `qr.js`, and later `diagram-canvas.js`).
- `shared/js/math/`: Pure ES module physics and DSP functions with **zero DOM dependencies** so they can be imported directly by Node unit tests.
- `shared/data/`: Realistic, anonymised sample CSV datasets (including Kistler BioWare / MARS format).
- `apps/<slug>/`: Self-contained app folder (`index.html`, `<slug>-app.js`, optional `<slug>-app.css`).
- `tests/`: Unit tests runnable via `node --test` validating biomechanical accuracy, edge cases, and parsers.

## 3. Shared App Shell & URL State
Every app must initialise `initAppShell(...)` from `shared/js/app-shell.js`, supporting standard URL query parameters:
- `?level=core|advanced` — sets initial Core/Advanced depth.
- `?mode=projector` — starts directly in Projector Mode.
- `?embed=1` — compact Blackboard iframe layout (also auto-enabled when `window.self !== window.top`).
- `?preset=<id>` — loads a specific lecture preset directly (useful for linking specific slides via QR code).

## 4. Client-Side CSV Handling
- Any CSV upload/drop feature must process files **100% locally in the browser** via `FileReader` / `file.text()`. Never send student data over the network.
- Always use `shared/js/csv-parser.js` so both generic 2-column (`time, Fz`) files and **Kistler BioWare / MARS** multi-line metadata exports work consistently across modules.

## 5. Verification Before Completing Any Module
- Every new mathematical model or parser in `shared/js/math/` or `shared/js/csv-parser.js` must have automated unit tests in `tests/` passing under `node --test`.
- Verify every module renders cleanly with zero console errors at desktop (`1280px+`), mobile (`390px`), Projector Mode, and Blackboard embed (`?embed=1`).
