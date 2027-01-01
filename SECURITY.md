# Security policy

## Supported versions

Only the latest released version receives security fixes. Before the first public release, only `main` is supported.

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability reporting for this repository (Security tab → "Report a vulnerability"). Include the version, OS, install format (DEB / AppImage / MSI / dev build), and steps to reproduce.

## Scope and threat model (summary)

- Game JARs and mods are **third-party code that runs with your user's permissions**. The launcher warns when you import an unknown file, but it is not a sandbox.
- Downloads are accepted only from HTTPS GitHub download hosts (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`).
- Archives are checked for path traversal, absolute paths, symlinks and excessive declared sizes before extraction.
- Launcher self-updates must carry a valid Tauri updater signature. Checksums (SHA256SUMS) do not replace signatures.
- Diagnostic reports are generated locally, redacted for home paths and common token formats, previewed by the user, and never sent automatically.
- The application contains only the public verification key for updates. The private signing key lives in GitHub Actions secrets only.
