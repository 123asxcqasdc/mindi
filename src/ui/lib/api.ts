import { invoke } from '@tauri-apps/api/core';

/**
 * Typed wrappers around Tauri commands. The UI never touches the filesystem,
 * processes or the network directly; every privileged action is a backend command.
 */

export interface CmdError {
  code: string;
  message: string;
}

export interface AppInfo {
  name: string;
  version: string;
  os: string;
  arch: string;
  installFormat: 'appimage' | 'deb' | 'windows' | 'unknown' | 'dev';
}

export interface AppPaths {
  dataDir: string;
  configDir: string;
  cacheDir: string;
}

export interface JavaProbe {
  path: string;
  /** Where the candidate came from: MANAGED (installed by MiNdi), PROFILE, JAVA_HOME or PATH. */
  source: string;
  major: number | null;
  rawVersion: string | null;
  error: string | null;
}

export type Channel = 'stable' | 'bleeding-edge';

export interface ReleaseEntry {
  key: string;
  channel: string;
  tag: string;
  label: string;
  publishedAt: string;
  prerelease: boolean;
  jarName: string;
  jarUrl: string;
  size: number;
  sha256: string | null;
}

export interface ReleaseList {
  items: ReleaseEntry[];
  fromCache: boolean;
  error: CmdError | null;
}

export interface InstalledVersion {
  key: string;
  channel: string;
  tag: string;
  label: string;
  sha256: string;
  size: number;
  installedAt: number;
}

export interface Profile {
  id: string;
  name: string;
  versionKey: string | null;
  javaPath: string | null;
  memoryMb: number;
  extraJvmArgs: string[];
}

export interface Store {
  schemaVersion: number;
  activeProfileId: string | null;
  profiles: Profile[];
}

export interface DownloadEvent {
  key: string;
  phase: 'downloading' | 'done' | 'cancelled' | 'failed';
  received: number;
  total: number | null;
  error: CmdError | null;
}

export interface LaunchStarted {
  pid: number;
}

export const api = {
  getAppInfo: () => invoke<AppInfo>('get_app_info'),
  getPaths: () => invoke<AppPaths>('get_paths'),
  detectJava: () => invoke<JavaProbe[]>('detect_java'),
  installJava: () => invoke<JavaProbe>('install_java'),

  listReleases: (channel: Channel, force = false) => invoke<ReleaseList>('list_releases', { channel, force }),
  listInstalled: () => invoke<InstalledVersion[]>('list_installed'),
  installVersion: (key: string) => invoke<InstalledVersion>('install_version', { key }),
  cancelDownload: () => invoke<void>('cancel_download'),
  deleteVersion: (key: string) => invoke<void>('delete_version', { key }),

  listProfiles: () => invoke<Store>('list_profiles'),
  createProfile: (name: string) => invoke<Store>('create_profile', { name }),
  updateProfile: (profile: Profile) => invoke<Store>('update_profile', { profile }),
  deleteProfile: (id: string) => invoke<Store>('delete_profile', { id, confirmed: true }),
  setActiveProfile: (id: string) => invoke<Store>('set_active_profile', { id }),

  launchProfile: (id: string) => invoke<LaunchStarted>('launch_profile', { id }),
  runStatus: (id: string) => invoke<number | null>('run_status', { id }),
  getLogs: () => invoke<string[]>('get_logs'),
  clearLogs: () => invoke<void>('clear_logs'),
};

/** Converts anything thrown by invoke() into a CmdError. */
export function toCmdError(e: unknown): CmdError {
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    const o = e as { code: unknown; message: unknown };
    return { code: String(o.code), message: String(o.message) };
  }
  return { code: 'unknown', message: e instanceof Error ? e.message : String(e) };
}
