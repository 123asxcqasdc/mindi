# Releasing

**Status: not implemented yet.** The release workflow is not in the repository. This document describes the intended process so it can be reviewed.

## Intended flow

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
