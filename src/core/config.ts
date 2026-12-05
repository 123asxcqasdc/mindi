import { LauncherError } from './errors';
import { validateJvmArgs, validateMemoryMb, normalizeProfileName, DEFAULT_BACKUP, type Profile } from './profiles';
import { isValidProfileId } from './paths';

export const CURRENT_CONFIG_VERSION = 1;

export type Theme = 'system' | 'light' | 'dark';
export type LanguagePref = 'system' | 'ru' | 'en';

export interface LauncherSettings {
  theme: Theme;
  language: LanguagePref;
  updates: {
    /** Only checks and notifies; never installs without consent. */
    autoCheck: boolean;
    /** "prerelease" must be chosen explicitly. */
    channel: 'stable' | 'prerelease';
  };
  /** When true, closing the window leaves a running game alone. */
  keepGameRunningOnClose: boolean;
}

export interface LauncherConfig {
  schemaVersion: number;
  settings: LauncherSettings;
  profiles: Profile[];
  activeProfileId: string | null;
}

export const DEFAULT_SETTINGS: LauncherSettings = {
  theme: 'system',
  language: 'system',
  updates: { autoCheck: true, channel: 'stable' },
  keepGameRunningOnClose: true,
};

export function emptyConfig(): LauncherConfig {
  return {
    schemaVersion: CURRENT_CONFIG_VERSION,
    settings: structuredClone(DEFAULT_SETTINGS),
    profiles: [],
    activeProfileId: null,
  };
}

/** A migration takes the raw object of version N and returns version N+1. */
export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** Registry of migrations keyed by the version they upgrade FROM. Empty until v2 exists. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export interface MigrationResult {
  config: LauncherConfig;
  /** Version the file was written with; the caller must back the file up before saving the migrated config. */
  migratedFrom: number | null;
}

export function migrateConfig(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  currentVersion: number = CURRENT_CONFIG_VERSION,
): MigrationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new LauncherError('invalid-config', 'Config root must be an object');
  }
  let obj = raw as Record<string, unknown>;
  const version = obj.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new LauncherError('invalid-config', 'Config schemaVersion is missing or invalid');
  }
  if (version > currentVersion) {
    throw new LauncherError('invalid-config', 'Config was written by a newer launcher version');
  }
  const from = version;
  let v = version;
  while (v < currentVersion) {
    const step = migrations[v];
    if (!step) throw new LauncherError('invalid-config', `No migration from config version ${v}`);
    obj = step(obj);
    v += 1;
    obj = { ...obj, schemaVersion: v };
  }
  return {
    config: validateConfig(obj),
    migratedFrom: from < currentVersion ? from : null,
  };
}

/** Validates and normalises a config object. Unknown keys are dropped. */
export function validateConfig(raw: Record<string, unknown>): LauncherConfig {
  const settings = mergeSettings(raw.settings);
  const profilesRaw = Array.isArray(raw.profiles) ? raw.profiles : [];
  const profiles: Profile[] = [];
  const ids = new Set<string>();
  for (const p of profilesRaw) {
    const profile = validateStoredProfile(p);
    if (ids.has(profile.id)) throw new LauncherError('invalid-config', 'Duplicate profile id');
    ids.add(profile.id);
    profiles.push(profile);
  }
  const active = typeof raw.activeProfileId === 'string' && ids.has(raw.activeProfileId) ? raw.activeProfileId : null;
  return { schemaVersion: CURRENT_CONFIG_VERSION, settings, profiles, activeProfileId: active };
}

function mergeSettings(raw: unknown): LauncherSettings {
  const s = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const u = (typeof s.updates === 'object' && s.updates !== null ? s.updates : {}) as Record<string, unknown>;
  const theme: Theme = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system';
  const language: LanguagePref = s.language === 'ru' || s.language === 'en' ? s.language : 'system';
  return {
    theme,
    language,
    updates: {
      autoCheck: typeof u.autoCheck === 'boolean' ? u.autoCheck : DEFAULT_SETTINGS.updates.autoCheck,
      channel: u.channel === 'prerelease' ? 'prerelease' : 'stable',
    },
    keepGameRunningOnClose:
      typeof s.keepGameRunningOnClose === 'boolean' ? s.keepGameRunningOnClose : DEFAULT_SETTINGS.keepGameRunningOnClose,
  };
}

function validateStoredProfile(raw: unknown): Profile {
  if (typeof raw !== 'object' || raw === null) throw new LauncherError('invalid-config', 'Profile must be an object');
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || !isValidProfileId(p.id)) throw new LauncherError('invalid-config', 'Profile id is invalid');
  if (typeof p.name !== 'string') throw new LauncherError('invalid-config', 'Profile name is invalid');
  const backupRaw = (typeof p.backup === 'object' && p.backup !== null ? p.backup : {}) as Record<string, unknown>;
  const keep = typeof backupRaw.keep === 'number' && Number.isInteger(backupRaw.keep) ? Math.min(Math.max(backupRaw.keep, 1), 50) : DEFAULT_BACKUP.keep;
  const javaPath = typeof p.javaPath === 'string' && p.javaPath.length > 0 ? p.javaPath : null;
  return {
    id: p.id,
    name: normalizeProfileName(p.name),
    gameVersion: typeof p.gameVersion === 'string' ? p.gameVersion : null,
    channel: p.channel === 'bleeding-edge' ? 'bleeding-edge' : 'stable',
    javaPath,
    memoryMb: validateMemoryMb(typeof p.memoryMb === 'number' ? p.memoryMb : 1536),
    extraJvmArgs: validateJvmArgs(Array.isArray(p.extraJvmArgs) ? p.extraJvmArgs.filter((x): x is string => typeof x === 'string') : []),
    backup: {
      enabled: typeof backupRaw.enabled === 'boolean' ? backupRaw.enabled : DEFAULT_BACKUP.enabled,
      beforeLaunch: typeof backupRaw.beforeLaunch === 'boolean' ? backupRaw.beforeLaunch : DEFAULT_BACKUP.beforeLaunch,
      afterExit: typeof backupRaw.afterExit === 'boolean' ? backupRaw.afterExit : DEFAULT_BACKUP.afterExit,
      keep,
    },
  };
}
