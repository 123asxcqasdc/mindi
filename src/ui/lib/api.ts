import { invoke } from '@tauri-apps/api/core';

/**
 * Typed wrappers around Tauri commands. The UI never touches the filesystem,
 * processes or the network directly; every privileged action is a backend command.
 */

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
  source: 'JAVA_HOME' | 'PATH';
  major: number | null;
  rawVersion: string | null;
  error: string | null;
}

export const api = {
  getAppInfo: () => invoke<AppInfo>('get_app_info'),
  getPaths: () => invoke<AppPaths>('get_paths'),
  detectJava: () => invoke<JavaProbe[]>('detect_java'),
};

/** Maps backend errors (strings or structured objects) to a stable message key. */
export function errorText(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  return 'backend-error';
}
