# BARQ Shell & Core Services (`app/core/`, `app/index.html`, `app/app.js`)

Owner: **A01 (Shell)**

## Architecture

The shell turns all 11 modules into one cohesive, bilingual, offline-first electronics observatory without any external dependencies or build step.

### Core Modules
- `app/core/bus.js`: Synchronous event bus (`on`, `once`, `off`, `emit`, `clear`, `listenerCount`, wildcard `'*'`) with snapshot iteration and listener error isolation.
- `app/core/store.js`: Key-level reactive state store (`get`, `set`, `patch`, `sub`, `snapshot`) holding `selection`, `view`, `sim`, `lang`, `theme`, `symbols`, `panels`, and `tool`.
- `app/core/i18n.js`: Bilingual Arabic/English localization (`register`, `t`, `pick`, `set`, `toggle`, `on`, `lang`, `dir`), automatic `navigator.language` detection, persisted `barq.lang`, RTL/LTR `<html dir>` synchronization, and `lang:changed` events.
- `app/core/strings.js`: Shell UI strings under namespace `'shell'`.
- `app/core/commands.js`: Command registry (`register`, `run`, `list`, `search`), keyboard shortcut matcher (including `Mod+...` and layout-independent `code` fallback for Arabic keyboards), and `Mod+K` Command Palette with Arabic/English fuzzy search.
- `app/core/persist.js`: Debounced IndexedDB (`barq-db`) autosave + recent documents, File System Access API open/save `.barq` with Blob fallback, SPICE import modal (`model/spice.js`), share link modal (`model/share.js`), Examples Gallery modal (`examples/index.json`), and URL boot restoration (`?example=`, `#share=`).
- `app/core/settings.js`: Persisted preferences (`barq.settings`) and bilingual Settings modal.
- `app/core/onboarding.js`: Three-step quiet bilingual coach marks over the real UI (Place a Part, Draw a Wire, Press Play).
- `app/core/shell.css`: Horizon topbar (with compact phone `⋯` overflow menu below 720 px), responsive desktop/tablet/phone layout (bottom sheets on phone), non-mirrored schematic stage (`dir="ltr"`), and modal/gallery styles using `app/ui/theme.css` + `app/ui/kit.css`.

### PWA & Offline
- `app/manifest.webmanifest`: Standalone web app manifest using `app/ui/logo.svg`.
- `app/sw.js`: Service Worker using versioned `barq-cache-v3` (cleans only `barq-cache-*` caches on activate), network-first for `index.html`/navigation and code/data modules, and cache-first with background refresh for vendored `.woff2` fonts.

### URL Overrides (CONTRACT §99 Addendum A1)
- `?lang=ar|en` — overrides active UI language
- `?theme=night|day` — overrides theme
- `?example=<slug>` — loads `app/examples/<slug>.barq` on startup
- `?lab=<id>` — skips auto-onboarding so guided labs open unobstructed
- `?onboarding=0|1` — suppresses or forces the welcome tour
- `?nosw=1` — skips service worker registration

### Tests & Harness
- Unit tests: `node --test 'app/core/test/**/*.test.mjs'` (and UI kit/site tests: `node --test 'app/ui/test/**/*.test.mjs'`)
- Dev harness: `/app/dev/shell.html` (mounts the shell with local stub modules)
