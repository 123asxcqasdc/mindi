# Third-party notices

## Current dependencies (development only, not shipped)

| Package | Licence | Use |
| --- | --- | --- |
| typescript | Apache-2.0 | typecheck |
| vitest | MIT | tests |
| @types/node | MIT | type definitions |

These are not bundled into any release artefact in the current state.

## Planned runtime dependencies

To be listed here when added: Tauri 2 and its plugins (MIT / Apache-2.0), React (MIT), and Rust crates (checked with `cargo-deny` once the Rust workspace exists).

## Mindustry

Mindustry is developed by Anuken and contributors and is distributed under its own licence (see the upstream repository, https://github.com/Anuken/Mindustry). This project does **not** include Mindustry game files, assets or JARs in the source tree. The launcher downloads official release assets on the user's action.

## Borrowed ideas

No code, text, images or logos from other launchers have been copied. Interface layout ideas are general conventions (news area, install selector, large action button).

## Eclipse Temurin 17 JRE (optional download, not bundled)

- What: OpenJDK 17 runtime (JRE, HotSpot, x86_64) built by Eclipse Adoptium.
- Where: downloaded at the user's request from `github.com/adoptium/temurin17-binaries` releases. It is not included in MiNdi packages.
- Checked: SHA-256 digest from GitHub release metadata (built-in fallback values in `src-tauri/src/runtime.rs`).
- License: GNU General Public License v2 with the Classpath Exception (see the upstream `LICENSE` in the archive). MiNdi itself stays GPL-3.0-only.
