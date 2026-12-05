import { describe, expect, it } from 'vitest';
import {
  buildLaunchPlan,
  checkJava,
  formatCommandForDisplay,
  javaRequirementForStable,
  parseJavaVersionOutput,
  LauncherError,
} from '../src/core';

describe('java version detection', () => {
  it('parses modern and legacy version strings from `java -version`', () => {
    expect(parseJavaVersionOutput('openjdk version "17.0.9" 2023-10-17\n').major).toBe(17);
    expect(parseJavaVersionOutput('java version "1.8.0_392"').major).toBe(8);
    expect(parseJavaVersionOutput('openjdk version "21.0.2-ea" 2024').major).toBe(21);
  });

  it('throws for unreadable output', () => {
    expect(() => parseJavaVersionOutput('command not found')).toThrow(LauncherError);
  });
});

describe('java requirements', () => {
  it('requires Java 17 for the verified v160.x line', () => {
    const req = javaRequirementForStable('160.8');
    expect(req?.minMajor).toBe(17);
    expect(req?.verifiedAgainst).toContain('v160.8');
    expect(checkJava(11, req)).toEqual({ status: 'too-old', detected: 11, required: 17 });
    expect(checkJava(17, req).status).toBe('ok');
  });

  it('does not invent a requirement for unverified versions', () => {
    expect(javaRequirementForStable('126.2')).toBeNull();
    expect(checkJava(21, null).status).toBe('unknown-requirement');
  });
});

describe('launch plan', () => {
  const base = {
    profile: { memoryMb: 1536, extraJvmArgs: ['-XX:+UseSerialGC'] },
    javaPath: '/usr/lib/jvm/java-17/bin/java',
    gameJarPath: '/home/user/.local/share/core-launcher/versions/160.8/Mindustry.jar',
    workDirAbs: '/home/user/.local/share/core-launcher/work',
  };

  it('uses an argv array and passes the data dir as a single argument', () => {
    const plan = buildLaunchPlan({
      ...base,
      dataDirAbs: '/home/user/Игры/Mindustry Profiles/профиль 1/data',
    });
    expect(plan.program).toBe(base.javaPath);
    expect(plan.args).toEqual([
      '-Xmx1536m',
      '-XX:+UseSerialGC',
      '-Dmindustry.data.dir=/home/user/Игры/Mindustry Profiles/профиль 1/data',
      '-jar',
      base.gameJarPath,
    ]);
    expect(plan.cwd).toBe(base.workDirAbs);
  });

  it('refuses relative paths', () => {
    expect(() => buildLaunchPlan({ ...base, dataDirAbs: 'data', workDirAbs: base.workDirAbs })).toThrow(/absolute/);
  });

  it('shows a quoted, redacted, home-relative command for diagnostics', () => {
    const plan = buildLaunchPlan({
      ...base,
      profile: { memoryMb: 1024, extraJvmArgs: ['-Dtoken=abc123'] },
      dataDirAbs: '/home/user/My Data/data',
    });
    const text = formatCommandForDisplay(plan, ['/home/user']);
    expect(text).toContain('"-Dmindustry.data.dir=~/My Data/data"');
    expect(text).toContain('-Dtoken=<redacted>');
    expect(text).not.toContain('abc123');
    expect(text).not.toContain('/home/user');
  });
});
