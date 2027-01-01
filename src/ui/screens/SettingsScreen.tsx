import { useEffect, useState } from 'react';
import type { LanguagePref, Theme } from '../../core';
import { api, toCmdError, type AppInfo, type AppPaths, type JavaProbe } from '../lib/api';
import { buildDiagnosticsText } from '../lib/diagnostics';
import { useT } from '../i18n-context';

interface Props {
  theme: Theme;
  language: LanguagePref;
  onTheme: (t: Theme) => void;
  onLanguage: (l: LanguagePref) => void;
}

export function SettingsScreen({ theme, language, onTheme, onLanguage }: Props) {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [paths, setPaths] = useState<AppPaths | null>(null);
  const [java, setJava] = useState<JavaProbe[] | null>(null);
  const [javaBusy, setJavaBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    Promise.all([api.getAppInfo(), api.getPaths()])
      .then(([i, p]) => {
        setInfo(i);
        setPaths(p);
      })
      .catch((e) => setError(toCmdError(e).message));
  }, []);

  const searchJava = async () => {
    setJavaBusy(true);
    setError(null);
    try {
      setJava(await api.detectJava());
    } catch (e) {
      setError(toCmdError(e).message);
    } finally {
      setJavaBusy(false);
    }
  };

  const copyReport = async () => {
    if (!info || !paths) return;
    await navigator.clipboard.writeText(buildDiagnosticsText(info, paths, java));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section className="screen" aria-labelledby="settings-title">
      <h1 id="settings-title">{t('nav.settings')}</h1>

      <div className="card">
        <label className="field">
          <span>{t('settings.theme')}</span>
          <select value={theme} onChange={(e) => onTheme(e.target.value as Theme)}>
            <option value="system">{t('settings.theme-system')}</option>
            <option value="light">{t('settings.theme-light')}</option>
            <option value="dark">{t('settings.theme-dark')}</option>
          </select>
        </label>
        <label className="field">
          <span>{t('settings.language')}</span>
          <select value={language} onChange={(e) => onLanguage(e.target.value as LanguagePref)}>
            <option value="system">{t('settings.language-system')}</option>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>

      <h2>{t('settings.diagnostics')}</h2>
      <div className="card">
        {info && (
          <dl className="kv">
            <dt>{t('settings.app-version')}</dt>
            <dd>{info.version}</dd>
            <dt>{t('settings.platform')}</dt>
            <dd>
              {info.os} / {info.arch}
            </dd>
            <dt>{t('settings.install-format')}</dt>
            <dd>{info.installFormat}</dd>
          </dl>
        )}
        {paths && (
          <dl className="kv">
            <dt>{t('settings.data-dir')}</dt>
            <dd className="mono">{paths.dataDir}</dd>
            <dt>{t('settings.config-dir')}</dt>
            <dd className="mono">{paths.configDir}</dd>
            <dt>{t('settings.cache-dir')}</dt>
            <dd className="mono">{paths.cacheDir}</dd>
          </dl>
        )}
      </div>

      <h2>{t('settings.java')}</h2>
      <div className="card">
        <div className="row">
          <button type="button" onClick={searchJava} disabled={javaBusy}>
            {javaBusy ? t('settings.java-searching') : t('button.detect-java')}
          </button>
        </div>
        {java !== null && java.length === 0 && <p>{t('settings.java-none')}</p>}
        {java !== null && java.length > 0 && (
          <ul className="list">
            {java.map((j) => (
              <li key={`${j.source}:${j.path}`}>
                <span className="mono">{j.path}</span>{' '}
                <span className="muted">
                  {j.major !== null ? `Java ${j.major}` : j.error ?? ''} ({j.source})
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="row">
        <button type="button" onClick={copyReport} disabled={!info || !paths}>
          {copied ? t('settings.copied') : t('button.copy-diagnostics')}
        </button>
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
