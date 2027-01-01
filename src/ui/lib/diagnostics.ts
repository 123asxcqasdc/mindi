import { buildReportPreview, type ReportSection } from '../../core';
import type { AppInfo, AppPaths, JavaProbe } from './api';

/** Derives home directories from known paths so they can be replaced with "~" in reports. */
export function homeDirsFrom(paths: AppPaths): string[] {
  const homes = new Set<string>();
  for (const p of [paths.dataDir, paths.configDir, paths.cacheDir]) {
    const unix = /^(\/home\/[^/]+|\/Users\/[^/]+)/.exec(p);
    const win = /^([A-Za-z]:\\Users\\[^\\]+)/.exec(p);
    if (unix) homes.add(unix[1]!);
    if (win) homes.add(win[1]!);
  }
  return [...homes];
}

/** Builds a redacted, local-only text report. Nothing is sent anywhere. */
export function buildDiagnosticsText(info: AppInfo, paths: AppPaths, java: JavaProbe[] | null): string {
  const sections: ReportSection[] = [
    {
      title: 'Application',
      body: [
        `name: ${info.name}`,
        `version: ${info.version}`,
        `os: ${info.os} (${info.arch})`,
        `install format: ${info.installFormat}`,
      ].join('\n'),
    },
    {
      title: 'Paths',
      body: [`data: ${paths.dataDir}`, `config: ${paths.configDir}`, `cache: ${paths.cacheDir}`].join('\n'),
    },
    {
      title: 'Java',
      body:
        java === null
          ? 'not searched'
          : java.length === 0
            ? 'none found'
            : java
                .map((j) => `${j.source}: ${j.path} -> ${j.major ?? 'unknown'}${j.error ? ` (${j.error})` : ''}`)
                .join('\n'),
    },
  ];
  return buildReportPreview(sections, { homeDirs: homeDirsFrom(paths) }).text;
}
