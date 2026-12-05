# Testing

## Automated (runs in CI)

```bash
npm run typecheck   # tsc --noEmit, strict mode
npm run test        # vitest unit tests
```

Covered now: release payload parsing and asset selection (fixtures shaped like the GitHub API), trusted-URL filtering, semver precedence, archive entry validation and extraction limits, profile CRUD and JVM-argument rules, config migrations, Java version parsing, launch argv construction, state machines, profile locks, update policy, redaction and i18n key parity.

Network behaviour must use fixtures or a mock server; no test should hit GitHub.

## Not yet covered (required before a release)

| Scenario | Why it matters | Needs |
| --- | --- | --- |
| Clean DEB install on Debian 13, menu launch on KDE/Wayland | Packaging and desktop entry | Debian 13 VM with a desktop |
| AppImage: launch, install game, N → N+1 update, read-only fallback | Updater correctness | Debian 13 VM |
| MSI: clean install, N → N+1 upgrade without duplicate app, uninstall keeps saves | WiX upgrade code | Windows 10/11 x64 runner |
| Real stable download and game start | End-to-end | Network + display |
| Two profiles with separate saves, mods and settings | Data isolation claim | Running game (integration test) |
| Broken / non-JAR import | Import validation | Test fixtures |
| Missing and wrong Java | Error messages | Java 8 / 11 / 17 / 21 |
| Game runs offline after install | Offline mode | Display + no network |
| Interrupted / cancelled download leaves no installed game | Atomic move | Fault injection |
| Backup restore; restore failure keeps the only working copy | Data safety | Filesystem tests |
| Paths with spaces and Cyrillic on both OSes | Path handling | Windows + Linux runners |
| Bad updater signature rejected; unreachable endpoint does not block start | Update security | Test signing key |
| DEB update not overwriting dpkg files from GUI | Package ownership | Debian 13 |
| 1366×768 layout and 150% scaling | UI | Screen capture on a real session |
| Game keeps running after GUI closes (Linux and Windows) | Stated requirement | Real session, measured |
| Idle memory / startup time | Performance claims | Measured on the target hardware, method recorded |

Results of these must be recorded in the PR description with OS, version and method. Do not mark them as passed until they are run.
