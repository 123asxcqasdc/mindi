# Update matrix

Two separate mechanisms exist. Do not mix them:

1. **Launcher self-update** — replaces Core Launcher itself.
2. **Game update** — downloads a Mindustry release into a profile. This is an ordinary install action, not an updater.

## Launcher self-update by install format

| Format | Mechanism | Signature | Status |
| --- | --- | --- | --- |
| AppImage (x86_64) | Tauri updater: `.AppImage` + `.AppImage.sig` (v2 `createUpdaterArtifacts: true`) | Tauri Ed25519 signature | Planned. Needs a writable AppImage path; `extract-and-run` and read-only locations fall back to manual download. |
| MSI (x64) | Tauri updater: `.msi` + `.msi.sig` (signature file next to the MSI) | Tauri Ed25519 signature | Planned. Runs an installer; may show UAC for per-machine installs. |
| NSIS `.exe` | Tauri updater: `-setup.exe` + `.sig` | Tauri Ed25519 signature | Not in scope for the first release; MSI is the required Windows artifact. |
| DEB (amd64) | **No self-update.** Checks the GitHub release and offers the new `.deb` plus the command `sudo apt install ./<file>.deb`. | Not applicable to the updater; the file is not overwritten by the app. | Planned. dpkg-owned files are never replaced by the GUI. |
| dev build / unknown | Disabled or manual | — | — |

Sources: Tauri updater plugin documentation, https://v2.tauri.app/plugin/updater/ — the plugin documents AppImage, MSI and NSIS artifacts and does not list DEB as an updater target. Re-check the docs before implementing.

## Signatures

- Tauri updater signature: required, verified with the public key embedded in the app. HTTPS and `SHA256SUMS` do not replace it.
- Authenticode (Windows code signing): separate, needs a certificate. Not provided by this repository; without it SmartScreen will warn.
- APT repository signing (GPG): separate, only if an APT repository is ever published. Out of scope.

## Manifest

The static `latest.json` must follow the Tauri static format (`version`, `platforms.<os>-<arch>.url`, `platforms.<os>-<arch>.signature`, optional `notes`, `pub_date`). The signature field holds the **content** of the `.sig` file. Every URL must point to an asset that exists in the same release. Only the final manifest job writes `latest.json`.

## Failure handling

| Situation | Behaviour |
| --- | --- |
| Network unavailable | Launcher starts and plays normally; update check reports "could not check". |
| Endpoint returns error or invalid JSON | Shown as a non-blocking message; no install. |
| Signature invalid | Rejected; installed app untouched. |
| Asset missing / disk full / no write permission | Stops before replacing the installed file. |
| Game running, downloading, backing up or restoring | Install is refused; the UI offers to postpone (`canInstallUpdateNow`). |

## Recovery (no automatic rollback is promised)

- AppImage: keep the previous `.AppImage` (the updater replaces the file in place; keep a copy if you need it). To recover, download the previous release asset and run `chmod +x`.
- MSI: uninstall via Settings → Apps and install the previous MSI. Saves live in the profile data directory and are not removed by uninstall.
- DEB: `sudo apt install ./core-launcher_<previous>_amd64.deb` (downgrade) after removing the current package if needed.
