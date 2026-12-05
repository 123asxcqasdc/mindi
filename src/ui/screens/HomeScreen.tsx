import { useEffect, useState } from 'react';
import { useT, useLocale } from '../i18n-context';
import { api, toCmdError, type ReleaseEntry } from '../lib/api';
import { formatDate, fill } from '../lib/format';
import { describeError } from '../lib/errors';
import type { Launcher } from '../lib/useLauncher';

/** Home: latest stable releases from GitHub (or the cached list), with install actions. */
export function HomeScreen({ launcher, onGoto }: { launcher: Launcher; onGoto: (s: 'versions') => void }) {
  const t = useT();
  const locale = useLocale();
  const [items, setItems] = useState<ReleaseEntry[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    api
      .listReleases('stable', false)
      .then((r) => {
        setItems(r.items.slice(0, 5));
        setNote(r.error ? describeError(r.error, locale) : r.fromCache ? t('versions.cached') : null);
      })
      .catch((e: unknown) => {
        setItems([]);
        setNote(describeError(toCmdError(e), locale));
      });
  }, [locale, t]);

  const installedKeys = new Set(launcher.installed.map((v) => v.key));

  return (
    <section className="screen" aria-labelledby="home-title">
      <h1 id="home-title">{t('nav.home')}</h1>
      <div className="card">
        <h2>{t('home.releases')}</h2>
        {note && <p className="muted">{note}</p>}
        {items === null && <p className="muted">{t('status.checking')}</p>}
        {items !== null && items.length === 0 && <p className="muted">{t('versions.none')}</p>}
        {items !== null && items.length > 0 && (
          <ul className="list-plain">
            {items.map((r) => (
              <li key={r.key} className="release-row">
                <span className="mono">{r.label}</span>
                <span className="muted">{formatDate(r.publishedAt, locale)}</span>
                {installedKeys.has(r.key) ? (
                  <span className="badge">{t('versions.installed')}</span>
                ) : (
                  <button type="button" onClick={() => onGoto('versions')}>
                    {t('versions.install')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {launcher.running && (
        <div className="card">
          <p>{fill(t('home.running'), { pid: launcher.running.pid })}</p>
        </div>
      )}
    </section>
  );
}
