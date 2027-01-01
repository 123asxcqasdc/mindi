import { useEffect, useMemo, useState } from 'react';
import { detectLocale, type LanguagePref, type Locale, type MessageKey, type Theme } from '../core';
import { LocaleProvider, useLocale, useT } from './i18n-context';
import { applyTheme } from './lib/theme';
import { describeError } from './lib/errors';
import { formatMB, formatSpeed, fill } from './lib/format';
import { useLauncher, type Launcher } from './lib/useLauncher';
import { HomeScreen } from './screens/HomeScreen';
import { ProfilesScreen } from './screens/ProfilesScreen';
import { LogsScreen } from './screens/LogsScreen';
import { SettingsScreen } from './screens/SettingsScreen';

type Section = 'home' | 'profiles' | 'logs' | 'settings';

const NAV: Array<{ id: Section; key: MessageKey }> = [
  { id: 'home', key: 'nav.home' },
  { id: 'profiles', key: 'nav.profiles' },
  { id: 'logs', key: 'nav.logs' },
  { id: 'settings', key: 'nav.settings' },
];

const PREFS_KEY = 'mindi.ui-prefs.v1';

interface Prefs {
  theme: Theme;
  language: LanguagePref;
}

/** Theme and language only. These are not sensitive and are kept in localStorage. */
function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Prefs>;
      return {
        theme: p.theme === 'light' || p.theme === 'dark' ? p.theme : 'system',
        language: p.language === 'ru' || p.language === 'en' ? p.language : 'system',
      };
    }
  } catch {
    /* ignore corrupt prefs */
  }
  return { theme: 'system', language: 'system' };
}

export function App() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [section, setSection] = useState<Section>('home');
  const launcher = useLauncher();

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    applyTheme(prefs.theme);
    if (prefs.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [prefs]);

  const locale: Locale = useMemo(
    () => (prefs.language === 'system' ? detectLocale(navigator.languages) : prefs.language),
    [prefs.language],
  );

  return (
    <LocaleProvider locale={locale}>
      <Shell
        section={section}
        onSection={setSection}
        prefs={prefs}
        onTheme={(theme) => setPrefs((p) => ({ ...p, theme }))}
        onLanguage={(language) => setPrefs((p) => ({ ...p, language }))}
        launcher={launcher}
      />
    </LocaleProvider>
  );
}

interface ShellProps {
  section: Section;
  onSection: (s: Section) => void;
  prefs: Prefs;
  onTheme: (t: Theme) => void;
  onLanguage: (l: LanguagePref) => void;
  launcher: Launcher;
}

function Shell({ section, onSection, prefs, onTheme, onLanguage, launcher }: ShellProps) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="app">
      <header className="titlebar">
        <span className="brand">{t('app.name')}</span>
        <nav aria-label="Main">
          <ul className="nav">
            {NAV.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === section ? 'nav-item active' : 'nav-item'}
                  aria-current={item.id === section ? 'page' : undefined}
                  onClick={() => onSection(item.id)}
                >
                  {t(item.key)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="content">
        {section === 'home' && <HomeScreen launcher={launcher} />}
        {section === 'profiles' && <ProfilesScreen launcher={launcher} />}
        {section === 'logs' && <LogsScreen />}
        {section === 'settings' && (
          <SettingsScreen theme={prefs.theme} language={prefs.language} onTheme={onTheme} onLanguage={onLanguage} />
        )}
      </main>

      <PlayBar launcher={launcher} locale={locale} />
    </div>
  );
}

/**
 * Bottom bar: one main action for the active profile.
 * - no installed game yet -> download the latest stable release and play it;
 * - game installed -> Play; a newer stable release gets a separate "update" button.
 */
function PlayBar({ launcher, locale }: { launcher: Launcher; locale: Locale }) {
  const t = useT();
  const store = launcher.store;
  const profile = store?.profiles.find((p) => p.id === store.activeProfileId) ?? store?.profiles[0] ?? null;
  const installedActive = profile?.versionKey ? launcher.installed.find((v) => v.key === profile.versionKey) ?? null : null;
  const latest = launcher.latest;
  const dl = launcher.download;
  const isRunning = launcher.running !== null && profile !== null && launcher.running.profileId === profile.id;
  const otherRunning = launcher.running !== null && !isRunning;
  const updateAvailable = !!latest && !!profile && profile.versionKey !== latest.key && !!latest.sha256;

  let primary: { label: string; disabled: boolean; onClick: () => void };
  if (!profile) {
    primary = { label: t('button.play'), disabled: true, onClick: () => undefined };
  } else if (dl) {
    primary = { label: t('status.downloading'), disabled: true, onClick: () => undefined };
  } else if (isRunning) {
    primary = { label: t('status.running'), disabled: true, onClick: () => undefined };
  } else if (installedActive) {
    primary = {
      label: t('button.play'),
      disabled: launcher.busy || otherRunning,
      onClick: () => void launcher.launch(profile.id),
    };
  } else {
    primary = {
      label: latest ? fill(t('home.download-play'), { version: latest.label }) : t('status.checking'),
      disabled: !latest || !latest.sha256 || launcher.busy || otherRunning,
      onClick: () => void launcher.updateToLatest(),
    };
  }

  return (
    <footer className="playbar">
      <div className="playbar-info">
        <span className="muted">{t('home.profile')}:</span> <strong>{profile?.name ?? '—'}</strong>
        <span className="sep" aria-hidden="true" />
        <span className="muted">{t('home.version')}:</span>{' '}
        <strong>{installedActive ? installedActive.label : latest ? latest.label : '—'}</strong>
        {dl && (
          <>
            <span className="sep" aria-hidden="true" />
            <progress value={dl.received} max={dl.total ?? undefined} />
            <span className="muted small">
              {formatMB(dl.received)}
              {dl.total ? ` / ${formatMB(dl.total)}` : ''} · {formatSpeed(dl.speed)}
            </span>
            <button type="button" onClick={() => void launcher.cancelDownload()}>
              {t('home.cancel')}
            </button>
          </>
        )}
        {launcher.error && (
          <span className="error small" role="alert">
            {describeError(launcher.error, locale)}{' '}
            <button type="button" onClick={launcher.clearError}>
              ×
            </button>
          </span>
        )}
      </div>
      <div className="row">
        {updateAvailable && !dl && !isRunning && installedActive && (
          <button type="button" disabled={launcher.busy || otherRunning} onClick={() => void launcher.updateToLatest()}>
            {fill(t('home.update-to'), { version: latest!.label })}
          </button>
        )}
        <button type="button" className="play" disabled={primary.disabled} onClick={primary.onClick}>
          {primary.label}
        </button>
      </div>
    </footer>
  );
}
