import { compareSemVer, isPrerelease, parseSemVer } from './semver';

/**
 * Launcher self-update policy, per install format. Mindustry game updates are a
 * separate mechanism (see profiles/versions) and are not handled here.
 */
export type InstallFormat = 'appimage' | 'msi' | 'nsis' | 'deb' | 'dev' | 'unknown';

export type UpdatePolicy =
  | {
      kind: 'signed-self-update';
      /** Tauri updater verifies the Ed25519 signature with the public key embedded in the app. */
      requiresUpdaterSignature: true;
      notes: 'appimage-writable-path-required' | 'installer-may-prompt-uac';
    }
  | {
      kind: 'manual-download';
      /** Shown to the user; the launcher never runs dpkg or apt itself. */
      releasesPage: true;
      instructionKey: 'update-deb-command' | 'update-manual';
    }
  | { kind: 'disabled'; reasonKey: 'dev-build' | 'unknown-format' };

export function updatePolicyFor(format: InstallFormat): UpdatePolicy {
  switch (format) {
    case 'appimage':
      return { kind: 'signed-self-update', requiresUpdaterSignature: true, notes: 'appimage-writable-path-required' };
    case 'msi':
    case 'nsis':
      return { kind: 'signed-self-update', requiresUpdaterSignature: true, notes: 'installer-may-prompt-uac' };
    case 'deb':
      return { kind: 'manual-download', releasesPage: true, instructionKey: 'update-deb-command' };
    case 'unknown':
      return { kind: 'manual-download', releasesPage: true, instructionKey: 'update-manual' };
    case 'dev':
      return { kind: 'disabled', reasonKey: 'dev-build' };
  }
}

export type UpdateCheckResult =
  | { status: 'up-to-date'; current: string; latest: string }
  | { status: 'available'; current: string; latest: string }
  | { status: 'prerelease-skipped'; current: string; latest: string };

/**
 * Compares versions. Prereleases are offered only on the explicit "prerelease" channel.
 */
export function evaluateLauncherUpdate(
  currentVersion: string,
  candidateVersion: string,
  channel: 'stable' | 'prerelease',
): UpdateCheckResult {
  const current = parseSemVer(currentVersion);
  const latest = parseSemVer(candidateVersion);
  if (compareSemVer(latest, current) <= 0) {
    return { status: 'up-to-date', current: currentVersion, latest: candidateVersion };
  }
  if (isPrerelease(latest) && channel !== 'prerelease') {
    return { status: 'prerelease-skipped', current: currentVersion, latest: candidateVersion };
  }
  return { status: 'available', current: currentVersion, latest: candidateVersion };
}

export interface ActivitySnapshot {
  gameRunning: boolean;
  downloading: boolean;
  backingUp: boolean;
  restoring: boolean;
}

/** Installing an update is refused while anything that touches data or the game is active. */
export function canInstallUpdateNow(activity: ActivitySnapshot): { ok: true } | { ok: false; reason: keyof ActivitySnapshot } {
  for (const key of ['gameRunning', 'downloading', 'backingUp', 'restoring'] as const) {
    if (activity[key]) return { ok: false, reason: key };
  }
  return { ok: true };
}
