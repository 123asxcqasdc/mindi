# Development

## Prerequisites

- Node.js 22 and npm.
- Desktop app: Rust stable (1.94+ is needed once the updater plugin is added), and on Debian/Ubuntu:
  ```bash
  sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```
  On Windows: MSVC build tools, WebView2 runtime, and VBSCRIPT enabled for MSI builds (https://v2.tauri.app/start/prerequisites/).
- A Java 17+ runtime to run Mindustry manually.

The sandbox used to write this code had no Rust and no WebKitGTK, so Rust was checked only in CI.

## Commands

```bash
npm ci                 # install locked dependencies
npm run typecheck      # strict TypeScript (web and core)
npm run test           # Vitest unit tests (web and core)
npm run build          # Vite production build into dist/
npm run dev            # tauri dev: opens the desktop window (needs Rust + WebKitGTK)
npm run tauri build -- --bundles deb   # unsigned .deb under src-tauri/target/release/bundle/deb
cd src-tauri && cargo test    # Rust unit tests (run npm run build first)
```

`Cargo.lock` is not committed yet. The `desktop` CI job uploads it as the `cargo-lock` artifact; commit it once reviewed so later builds are reproducible.

## Conventions

- Put platform-neutral rules in `src/core/` and cover them in `tests/`.
- Every user-visible string goes into `src/core/i18n.ts` in both `ru` and `en`.
- Errors are `LauncherError` with a stable `code`; the UI maps codes to messages.
- Never build shell command strings. Use argv arrays.
- Never add a dependency without checking its licence and noting it in THIRD_PARTY_NOTICES.md.

## Identifiers

- Product name: MiNdi. Bundle identifier: `io.github.123asxcqasdc.mindi` (chosen by the developer; change before the first public installer, because it determines the app data folder and the MSI upgrade identity).

## Placeholders to replace

- Repository identifiers: the repository is `123asxcqasdc/mindi`. The product name "MiNdi" is a working name; packaging identifiers (bundle id, upgrade code) are not yet chosen and must be fixed before the first MSI.
- Release signing public key: to be generated; the placeholder must never be a real private key.
