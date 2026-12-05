# Development

## Prerequisites

- Node.js 22 (20+ works) and npm.
- For the planned desktop shell (not yet in the repository): Rust 1.94+ (required by the current Tauri updater plugin), the Linux WebKitGTK packages listed in https://v2.tauri.app/start/prerequisites/ , and on Windows the MSVC build tools, WebView2 and VBSCRIPT for MSI.
- A Java 17+ runtime to run Mindustry manually.

## Commands

```bash
npm ci               # install locked dependencies
npm run typecheck    # strict TypeScript
npm run test         # unit tests
npm run check        # both
```

## Conventions

- Put platform-neutral rules in `src/core/` and cover them in `tests/`.
- Every user-visible string goes into `src/core/i18n.ts` in both `ru` and `en`.
- Errors are `LauncherError` with a stable `code`; the UI maps codes to messages.
- Never build shell command strings. Use argv arrays.
- Never add a dependency without checking its licence and noting it in THIRD_PARTY_NOTICES.md.

## Placeholders to replace

- Repository identifiers: the repository is `123asxcqasdc/mindi`. The product name "Core Launcher" is a working name; packaging identifiers (bundle id, upgrade code) are not yet chosen and must be fixed before the first MSI.
- Release signing public key: to be generated; the placeholder must never be a real private key.
