import { useEffect, useMemo, useState } from 'react';
import { detectLocale, type LanguagePref, type Locale, type MessageKey, type Theme } from '../core';
import { LocaleProvider, useT } from './i18n-context';
import { applyTheme } from './lib/theme';
import { HomeScreen } from './screens/HomeScreen';
import { PlaceholderScreen } from './screens/PlaceholderScreen';
import { SettingsScreen } from './screens/SettingsScreen';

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

/**
 * UI preferences live in localStorage until the backend config module is wired.
 * They hold only the theme and language choice, nothing sensitive.
 */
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
    /* ignore corrupt prefs and fall back to defaults */
  }
  return { theme: 'system', language: 'system' };
}

export function App() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [section, setSection] = useState<Section>('home');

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
}

function Shell({ section, onSection, prefs, onTheme, onLanguage }: ShellProps) {
  const t = useT();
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
        {section === 'home' && <HomeScreen />}
        {section === 'settings' && (
          <SettingsScreen
            theme={prefs.theme}
            language={prefs.language}
            onTheme={onTheme}
            onLanguage={onLanguage}
          />
        )}
        {section === 'versions' && <PlaceholderScreen titleKey="nav.versions" />}
        {section === 'profiles' && <PlaceholderScreen titleKey="nav.profiles" />}
        {section === 'mods' && <PlaceholderScreen titleKey="nav.mods" />}
        {section === 'backups' && <PlaceholderScreen titleKey="nav.backups" />}
        {section === 'logs' && <PlaceholderScreen titleKey="nav.logs" />}
      </main>

      <footer className="playbar">
        <div className="playbar-info">
          <span className="muted">{t('home.profile')}:</span> <strong>{t('home.default-profile')}</strong>
          <span className="sep" aria-hidden="true" />
          <span className="muted">{t('home.version')}:</span> <strong>—</strong>
        </div>
        <button type="button" className="play" disabled title={t('home.play-unavailable')}>
          {t('button.play')}
        </button>
      </footer>
    </div>
  );
}
