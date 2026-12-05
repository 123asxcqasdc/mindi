import { useEffect, useMemo, useState } from 'react';
import { detectLocale, type LanguagePref, type Locale, type MessageKey, type Theme } from '../core';
import { LocaleProvider, useLocale, useT } from './i18n-context';
import { applyTheme } from './lib/theme';
import { describeError } from './lib/errors';
import { formatMB, formatSpeed, fill } from './lib/format';
import { useLauncher, type Launcher } from './lib/useLauncher';
import { HomeScreen } from './screens/HomeScreen';
import { VersionsScreen } from './screens/VersionsScreen';
import { ProfilesScreen } from './screens/ProfilesScreen';
import { LogsScreen } from './screens/LogsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { PlaceholderScreen } from './screens/PlaceholderScreen';

type Section = 'home' | 'versions' | 'profiles' | 'mods' | 'backups' | 'logs' | 'settings';

const NAV: Array<{ id: Section; key: MessageKey }> = [
  { id: 'home', key: 'nav.home' },
  { id: 'versions', key: 'nav.versions' },
  { id: 'profiles', key: 'nav.profiles' },
  { id: 'mods', key: 'nav.mods' },
  { id: 'backups', key: 'nav.backups' },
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
        {section === 'home' && <HomeScreen launcher={launcher} onGoto={onSection} />}
        {section === 'versions' && <VersionsScreen launcher={launcher} />}
        {section === 'profiles' && <ProfilesScreen launcher={launcher} />}
        {section === 'logs' && <LogsScreen />}
        {section === 'settings' && (
          <SettingsScreen theme={prefs.theme} language={prefs.language} onTheme={onTheme} onLanguage={onLanguage} />
        )}
        {section === 'mods' && <PlaceholderScreen titleKey="nav.mods" />}
        {section === 'backups' && <PlaceholderScreen titleKey="nav.backups" />}
      </main>

      <PlayBar launcher={launcher} onGoto={onSection} locale={locale} />
    </div>
  );
}

function PlayBar({ launcher, onGoto, locale }: { launcher: Launcher; onGoto: (s: Section) => void; locale: Locale }) {
  const t = useT();
  const store = launcher.store;
  const profile = store?.profiles.find((p) => p.id === store.activeProfileId) ?? store?.profiles[0] ?? null;
  const version = profile?.versionKey ? launcher.installed.find((v) => v.key === profile.versionKey) ?? null : null;
  const dl = launcher.download;
  const isRunning = launcher.running !== null && profile !== null && launcher.running.profileId === profile.id;
  const otherRunning = launcher.running !== null && !isRunning;

  let action: { label: string; disabled: boolean; onClick: () => void; title?: string };
  if (dl && profile && dl.key === profile.versionKey) {
    action = { label: t('status.downloading'), disabled: true, onClick: () => undefined };
  } else if (isRunning) {
    action = { label: t('status.running'), disabled: true, onClick: () => undefined };
  } else if (!profile) {
    action = { label: t('button.play'), disabled: true, onClick: () => undefined };
  } else if (!profile.versionKey) {
    action = { label: t('home.choose-version'), disabled: false, onClick: () => onGoto('profiles'), title: t('home.play-unavailable') };
  } else if (!version) {
    action = {
      label: fill(t('home.install-version'), { version: profile.versionKey }),
      disabled: launcher.busy || otherRunning,
      onClick: () => void launcher.install(profile.versionKey!),
    };
  } else {
    action = {
      label: t('button.play'),
      disabled: launcher.busy || otherRunning,
      onClick: () => void launcher.launch(profile.id),
      title: otherRunning ? t('status.running') : undefined,
    };
  }

  return (
    <footer className="playbar">
      <div className="playbar-info">
        <span className="muted">{t('home.profile')}:</span>{' '}
        <strong>{profile?.name ?? '—'}</strong>
        <span className="sep" aria-hidden="true" />
        <span className="muted">{t('home.version')}:</span>{' '}
        <strong>{version ? version.label : profile?.versionKey ?? '—'}</strong>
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
      <button type="button" className="play" disabled={action.disabled} onClick={action.onClick} title={action.title}>
        {action.label}
      </button>
    </footer>
  );
}

