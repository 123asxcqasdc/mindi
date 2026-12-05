# Releasing

## What exists now

`.github/workflows/release.yml` makes a **pre-release containing only a source archive and `SHA256SUMS`**. It does not produce installers, updater artifacts or a `latest.json` manifest; those belong to the future Tauri build.

How to trigger it:

1. Set the version in `release/VERSION` and `package.json` (they must match).
2. Push to any branch. The workflow runs on pushes that change `release/VERSION`.
3. `verify` checks: the version format, match with `package.json`, that the tag does not exist yet, then `npm run check`.
4. `publish` creates a draft release at the pushed commit, uploads the assets, downloads them again and runs `sha256sum -c`, and only then marks the release as published pre-release.

Manual runs (`workflow_dispatch`) appear in the Actions UI only after the workflow file is on the default branch.

Verification of the v0.1.0 run: the workflow succeeded and the release at `v0.1.0` is a published pre-release with the two assets above. The v0.1.0 assets were named `core-launcher-0.1.0-source.tar.gz` and `SHA256SUMS` (the product was called Core Launcher at that time). The step's log text could not be read from the sandbox, so the successful outcome is inferred from the job status and the `set -e` ordering, not from the log lines.

## Target flow for the real launcher (not yet implemented)

1. Bump the version in `package.json` and the Tauri/Rust version files (they must match; a check job will fail otherwise).
2. Tag `vX.Y.Z` and push. The release workflow runs only for tags.
3. Build jobs (Linux: DEB + AppImage; Windows: MSI) upload artifacts plus `.sig` files. They do not write the manifest.
4. A single manifest job builds `latest.json` and `SHA256SUMS` from the artifacts and their signatures.
5. Create a **draft** GitHub release with all assets; verify the assets and manifest (download, verify signature, check URLs).
6. Publish only after step 5 passes.

If the updater private key secret is missing, the workflow must stop with a clear error or leave a draft. It must never publish an update without a signature.

## Secrets and variables (to configure)

| Name | Kind | Purpose |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Secret | Updater private key (content or path) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret | Password for that key, if set |
| `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` | Secret | Authenticode, optional, not yet used |

Production secrets must be available only to the release workflow on protected tags, never to pull requests from forks.

## Key management

- Generate the key with `npm run tauri signer generate -- -w ~/.tauri/core-launcher.key` (the Tauri CLI is not yet a dependency).
- Store the private key only in the secret store and a password manager. Losing it means existing installs cannot receive updates.
- Rotating the key requires shipping a release signed with the new key that is accepted by the **old** installs. Plan this before the first public release, because old installs only trust the key embedded in them.

## Trial release

Run the full release pipeline on a test repository with a throwaway key first. Record the result in the release notes of the test repo, not the main one.

## Repository placeholders

Replace `OWNER/REPO` in any updater endpoint with the real repository before release. Currently the repository is `123asxcqasdc/mindi`.
