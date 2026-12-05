# Architecture

## Stack and why

- **Tauri 2** — native window with the system WebView; much smaller than bundling Chromium (Electron). Memory use must be measured, not assumed (see [testing.md](testing.md)).
- **Rust** (backend) — filesystem, processes, downloads, GitHub API, archives, backups, updater integration.
- **TypeScript + React + Vite** (frontend) — UI only. It sends typed commands and receives events; it never gets a generic shell or arbitrary file access.

## Current state of the code

Only the platform-neutral part exists:

```
src/core/       pure TS logic (no Node, no Tauri) — the rules the backend must match
tests/          unit tests and fixtures
```

The Rust backend (`src-tauri/`) is intentionally absent. The sandbox used for this iteration has no Rust toolchain, no Java runtime and no WebKitGTK, so nothing in the Tauri layer has been compiled. The TypeScript core is designed so that the Rust modules can mirror it one-to-one.

## Backend module map (planned)

| Module | Responsibility | Core counterpart (today) |
| --- | --- | --- |
| `config` | versioned JSON config, migrations with backup | `src/core/config.ts` |
| `profiles` | profile CRUD, locks | `profiles.ts`, `tasks.ts` (ProfileLocks) |
| `versions` | release source adapters, cache, ETag | `releases.ts` |
| `downloads` | temp file, progress, cancel, verification, atomic move | `tasks.ts` (download FSM) |
| `java` | discovery, `java -version` parsing, requirement checks | `java.ts` |
| `launch` | argv builder, child process, PID, exit handling | `launch.ts` |
| `backups` | ZIP backups with manifest, retention, restore with safety copy | `paths.ts` (archive limits) |
| `mods` | import ZIP/JAR, list, delete | `paths.ts` |
| `logs` | stdout/stderr ring buffer, rotation, report export | `diagnostics.ts` |
| `updates` | launcher update policy per install format | `updates.ts` |

## Game data isolation

Mindustry reads its data directory from the `mindustry.data.dir` system property, or from the `MINDUSTRY_DATA_DIR` environment variable when the property is absent. Upstream code (`core/src/mindustry/ClientLauncher.java`, `setup()`) calls `Core.settings.setDataDirectory(...)` with that value, and `Vars` derives `saves/`, `maps/`, `mods/`, `schematics/` and `settings` paths from `settings.getDataDirectory()`.

The launcher uses `-Dmindustry.data.dir=<absolute profile data dir>` as one argv element. This is verified against v160.8 source. **Whether every derived path is created after that property is applied has not yet been proven by running the game** — `Vars.loadSettings()` is invoked through the `Loadable` mechanism, so the ordering needs an integration test (see testing.md). Until that test passes, profile isolation is a claim to verify, not a guarantee.

## Java

Verified: `Anuken/Mindustry` v160.8 `build.gradle` sets `sourceCompatibility`/`targetCompatibility` to Java 17. The launcher therefore requires Java 17+ for the v160.x line. Other lines are listed as "unknown requirement" and the user is warned; the code does not guess.

## Game-process lifecycle

The game is a separate child process started from an argv array (no shell). The launcher keeps the PID and the exit status. Whether the game survives closing the GUI is a per-platform behaviour that must be tested (`keepGameRunningOnClose` only expresses the user's choice; the process must be detached on purpose).

## Primary references

- Tauri updater plugin: https://v2.tauri.app/plugin/updater/ (formats, signing, static JSON, `installMode` on Windows).
- Tauri prerequisites (Linux: `libwebkit2gtk-4.1-dev`; Windows: WebView2, VBSCRIPT for MSI): https://v2.tauri.app/start/prerequisites/
- Mindustry source at tag v160.8: https://github.com/Anuken/Mindustry/tree/v160.8 (`ClientLauncher.java`, `Vars.java`, `build.gradle`).
- GitHub release assets for v160.8 and BE build 28069: https://api.github.com/repos/Anuken/Mindustry/releases and https://api.github.com/repos/Anuken/MindustryBuilds/releases.
