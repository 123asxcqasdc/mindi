# Core Launcher (working name)

An independent, open-source desktop launcher for [Mindustry](https://github.com/Anuken/Mindustry).
It is not affiliated with the Mindustry project and does not reuse the names, logos or designs of other launchers.

> **Status: early development.** This repository currently contains the tested
> core logic (release parsing, profile/config model, safe archive paths, Java
> checks, launch-plan builder, state machines, update policy, redaction and
> i18n). The Tauri desktop shell, React UI and release pipeline are **not yet
> implemented**. See [Status](#status) below.

## Goals

- Stable Mindustry releases from `Anuken/Mindustry` by default; Bleeding Edge from `Anuken/MindustryBuilds` as an explicit channel.
- Isolated profiles: each profile has its own data directory (saves, maps, mods, settings).
- Safe downloads (temporary file, verification, atomic move), safe archive handling, ZIP backups.
- Launcher self-update where the install format supports it: see [docs/update-matrix.md](docs/update-matrix.md).
- Works without an account. No telemetry. Downloads only from GitHub release hosts.

Target platforms: Debian 13 x86_64 (KDE Plasma 6 / Wayland) and Windows 10/11 x64. ARM, macOS and other Linux distributions are not promised for the first release.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/core/` | Pure TypeScript core logic shared by the future UI and tests. No Node or Tauri APIs. |
| `tests/` | Vitest unit tests; `tests/fixtures/` holds release payloads shaped like GitHub API responses. |
| `docs/` | Architecture, development, testing, release and update documentation. |
| `.github/workflows/ci.yml` | Typecheck and tests on Linux. |
| `LICENSE` | GNU GPL v3.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependency notes). |

## Quick start (development)

Requires Node.js 20+ (CI uses 22).

```bash
npm ci
npm run check      # typecheck + unit tests
```

See [docs/development.md](docs/development.md) and [docs/testing.md](docs/testing.md).

## Status

| Area | State |
| --- | --- |
| Release adapters (stable + BE), trusted-URL filtering, asset selection | Implemented, unit-tested with fixtures |
| Semver, archive path safety, extraction limits | Implemented, unit-tested |
| Profiles (create/rename/clone/delete), JVM-arg validation, memory advice | Implemented, unit-tested |
| Config versioning and migrations (registry is empty; v1 only) | Implemented, unit-tested |
| Java detection parsing and version checks (17+ for verified v160.x) | Implemented, unit-tested |
| Launch plan (argv array, `-Dmindustry.data.dir`) | Implemented, unit-tested. **Not yet verified by running the game.** |
| Download/launch state machines, profile locks | Implemented, unit-tested. Not connected to real I/O. |
| Launcher update policy and redaction | Implemented, unit-tested |
| Tauri 2 shell, Rust backend (fs, processes, HTTP, zip) | **Not started** — needs a Rust toolchain and WebKitGTK; see docs/architecture.md |
| React UI (home, versions, profiles, mods, backups, logs, settings) | **Not started** |
| DEB / AppImage / MSI packaging, signed updater artifacts, release workflow | **Not started** |

## Licence

GNU General Public License v3.0 only (`GPL-3.0-only`). See [LICENSE](LICENSE).
Mindustry itself is licensed separately by its authors; this launcher downloads the game from official releases and does not redistribute it.
