import { LauncherError } from './errors';
import { isValidProfileId, profileDataRelPath } from './paths';
import type { Channel } from './releases';

export interface BackupPolicy {
  enabled: boolean;
  /** Back up before launching and after the game exits (never while it runs). */
  beforeLaunch: boolean;
  afterExit: boolean;
  /** Number of ZIP backups kept per profile. */
  keep: number;
}

export interface Profile {
  id: string;
  name: string;
  /** Installed game version tag (e.g. "160.8" or "build 28069"); null = not chosen yet. */
  gameVersion: string | null;
  channel: Channel;
  /** Absolute Java executable, or null for automatic detection. */
  javaPath: string | null;
  memoryMb: number;
  extraJvmArgs: string[];
  backup: BackupPolicy;
}

export const MIN_MEMORY_MB = 512;
export const MAX_MEMORY_MB = 16384;
export const DEFAULT_MEMORY_MB = 1536;
export const MAX_PROFILE_NAME = 64;
export const DEFAULT_BACKUP: BackupPolicy = { enabled: true, beforeLaunch: true, afterExit: true, keep: 5 };

const FORBIDDEN_JVM_PREFIXES = ['-Xmx', '-Xms', '-Dmindustry.data.dir', '-DMINDUSTRY_DATA_DIR'];

export function normalizeProfileName(raw: string): string {
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name.length === 0 || name.length > MAX_PROFILE_NAME) {
    throw new LauncherError('invalid-profile', `Profile name must be 1–${MAX_PROFILE_NAME} characters`);
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new LauncherError('invalid-profile', 'Profile name contains control characters');
  }
  return name;
}

/** Names must be unique case-insensitively within one launcher installation. */
export function assertUniqueName(profiles: readonly Profile[], name: string, exceptId?: string): void {
  const lower = name.toLocaleLowerCase('en-US');
  const clash = profiles.some((p) => p.id !== exceptId && p.name.toLocaleLowerCase('en-US') === lower);
  if (clash) throw new LauncherError('invalid-profile', `A profile named "${name}" already exists`);
}

export function validateMemoryMb(memoryMb: number): number {
  if (!Number.isInteger(memoryMb) || memoryMb < MIN_MEMORY_MB || memoryMb > MAX_MEMORY_MB) {
    throw new LauncherError('invalid-profile', `Memory must be an integer from ${MIN_MEMORY_MB} to ${MAX_MEMORY_MB} MB`);
  }
  return memoryMb;
}

/**
 * Extra JVM arguments are passed as separate argv entries (never through a shell).
 * Arguments that would override launcher-managed settings are rejected.
 */
export function validateJvmArgs(args: readonly string[]): string[] {
  return args.map((arg) => {
    const a = arg.trim();
    if (a.length === 0 || a.length > 256 || !a.startsWith('-')) {
      throw new LauncherError('invalid-jvm-argument', `JVM argument must start with "-": ${JSON.stringify(arg)}`);
    }
    if (/[\u0000-\u001f\u007f]/.test(a)) {
      throw new LauncherError('invalid-jvm-argument', 'JVM argument contains control characters');
    }
    if (FORBIDDEN_JVM_PREFIXES.some((p) => a.startsWith(p))) {
      throw new LauncherError(
        'invalid-jvm-argument',
        `"${a.split('=')[0]}" is managed by the launcher; use the dedicated profile setting`,
      );
    }
    return a;
  });
}

export interface NewProfileInput {
  name: string;
  channel?: Channel;
  gameVersion?: string | null;
  memoryMb?: number;
}

export function createProfile(
  existing: readonly Profile[],
  input: NewProfileInput,
  newId: () => string,
): Profile {
  const name = normalizeProfileName(input.name);
  assertUniqueName(existing, name);
  const id = newId();
  if (!isValidProfileId(id)) throw new LauncherError('invalid-profile', 'Generated id is invalid');
  return {
    id,
    name,
    gameVersion: input.gameVersion ?? null,
    channel: input.channel ?? 'stable',
    javaPath: null,
    memoryMb: validateMemoryMb(input.memoryMb ?? DEFAULT_MEMORY_MB),
    extraJvmArgs: [],
    backup: { ...DEFAULT_BACKUP },
  };
}

export function renameProfile(existing: readonly Profile[], id: string, newName: string): Profile[] {
  const name = normalizeProfileName(newName);
  assertUniqueName(existing, name, id);
  return existing.map((p) => (p.id === id ? { ...p, name } : p));
}

/**
 * Clones settings only. Save data, maps and mods are NOT copied here: the clone
 * gets its own empty data directory, so profiles stay isolated by default.
 */
export function cloneProfile(
  existing: readonly Profile[],
  sourceId: string,
  newName: string,
  newId: () => string,
): Profile {
  const source = findProfile(existing, sourceId);
  const name = normalizeProfileName(newName);
  assertUniqueName(existing, name);
  const id = newId();
  if (!isValidProfileId(id)) throw new LauncherError('invalid-profile', 'Generated id is invalid');
  return { ...source, id, name, extraJvmArgs: [...source.extraJvmArgs], backup: { ...source.backup } };
}

/** Deletion needs explicit confirmation and never removes the last profile. Data removal is a separate, opt-in step. */
export function deleteProfile(
  existing: readonly Profile[],
  id: string,
  opts: { confirmed: boolean },
): Profile[] {
  findProfile(existing, id);
  if (!opts.confirmed) {
    throw new LauncherError('confirmation-required', 'Profile deletion must be confirmed');
  }
  if (existing.length <= 1) {
    throw new LauncherError('invalid-profile', 'The last profile cannot be deleted');
  }
  return existing.filter((p) => p.id !== id);
}

export function findProfile(profiles: readonly Profile[], id: string): Profile {
  const found = profiles.find((p) => p.id === id);
  if (!found) throw new LauncherError('profile-not-found', `Profile ${id} not found`);
  return found;
}

export function profileDataDir(profile: Profile): string {
  return profileDataRelPath(profile.id);
}

export interface MemoryAdvice {
  level: 'ok' | 'warn';
  messages: Array<'high-for-typical-pc' | 'over-half-of-ram' | 'ram-unknown'>;
}

/** Conservative advice only; the launcher never allocates memory on its own. */
export function memoryAdvice(memoryMb: number, totalRamMb: number | null): MemoryAdvice {
  const messages: MemoryAdvice['messages'] = [];
  if (totalRamMb === null) {
    messages.push('ram-unknown');
  } else if (memoryMb > totalRamMb / 2) {
    messages.push('over-half-of-ram');
  }
  if (memoryMb > 4096) messages.push('high-for-typical-pc');
  return { level: messages.length > 0 ? 'warn' : 'ok', messages };
}
