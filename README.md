# MiNdi

An independent, open-source desktop launcher for [Mindustry](https://github.com/Anuken/Mindustry). The name is MiNdi; "Core Launcher" was an earlier working title.
It is not affiliated with the Mindustry project and does not reuse the names, logos or designs of other launchers.

> **Status: early development.** The repository has the tested core logic
> (`src/core`), a Tauri 2 desktop shell with a React UI (`src/ui`, `src-tauri`),
> and CI that compiles the shell and builds an unsigned `.deb`. Most features
> behind the UI are not implemented yet. See [Status](#status) below.

## Goals

- Stable Mindustry releases from `Anuken/Mindustry` by default; Bleeding Edge from `Anuken/MindustryBuilds` as an explicit channel.
- Isolated profiles: each profile has its own data directory (saves, maps, mods, settings). Mods are managed inside the game.
- One action downloads the latest stable Mindustry release (GitHub `releases/latest`) and plays it. No version picker. Downloads use a temporary file, SHA-256 verification and an atomic move.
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

Requires Node.js 22 and, for the desktop app, Rust stable plus the Linux WebKitGTK packages in docs/development.md.

```bash
npm ci
npm run check      # typecheck + web tests + web build
npm run dev        # desktop app in development mode (needs Rust)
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
| Tauri 2 shell: window, native title bar, strict CSP, minimal capability | Implemented; compiled and unit-tested in CI (`desktop` job). Not yet run interactively. |
| Backend commands: app info, data/config/cache paths, Java detection | Implemented; Java parsing and install-format rules are unit-tested in Rust. |
| React UI: navigation, Home (honest empty state), Settings (theme, language, diagnostics, Java search), copy redacted diagnostics | Implemented. Other sections show a "coming soon" screen. Play is disabled until a game version is installed. |
| Latest-release download, profiles, launch, logs | **Implemented, not verified in GUI** |
| Backups, local mods import | **Removed from scope** (mods are managed in the game) |
| `.deb` build (unsigned, CI artifact only) | Implemented in CI (`bundle-linux`). Not yet installed or tested on Debian 13. |
| AppImage, MSI, signed updater artifacts, `latest.json` | **Not started** |
| Release workflow | Only a pre-release with the source archive (see docs/releasing.md) |

## Licence

GNU General Public License v3.0 only (`GPL-3.0-only`). See [LICENSE](LICENSE).
Mindustry itself is licensed separately by its authors; this launcher downloads the game from official releases and does not redistribute it.
