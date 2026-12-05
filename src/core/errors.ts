/**
 * Structured errors. The UI maps `code` to a localized message; `message`
 * is an English developer string and must not contain secrets.
 */
export type LauncherErrorCode =
  | 'invalid-version'
  | 'invalid-release'
  | 'asset-missing'
  | 'asset-ambiguous'
  | 'untrusted-url'
  | 'unsafe-archive-entry'
  | 'archive-limit-exceeded'
  | 'invalid-profile'
  | 'profile-not-found'
  | 'profile-busy'
  | 'confirmation-required'
  | 'java-missing'
  | 'java-too-old'
  | 'java-unknown-version'
  | 'invalid-jvm-argument'
  | 'invalid-config';

export class LauncherError extends Error {
  readonly code: LauncherErrorCode;

  constructor(code: LauncherErrorCode, message: string) {
    super(message);
    this.name = 'LauncherError';
    this.code = code;
  }
}
