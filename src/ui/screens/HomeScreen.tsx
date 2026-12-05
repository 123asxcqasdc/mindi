import { useT, useLocale } from '../i18n-context';
import { describeError } from '../lib/errors';
import { formatDate, formatMB, fill } from '../lib/format';
import type { Launcher } from '../lib/useLauncher';

/** Home: the latest stable Mindustry release and one action that installs it for the active profile. */
export function HomeScreen({ launcher }: { launcher: Launcher }) {
  const t = useT();
  const locale = useLocale();
  const { latest, latestNote, checking, store, installed, download, busy, running } = launcher;
  const profile = store?.profiles.find((p) => p.id === store.activeProfileId) ?? null;
  const isLatestInstalled = !!latest && installed.some((v) => v.key === latest.key);
  const usesLatest = !!latest && profile?.versionKey === latest.key;
  const downloading = download !== null;

  let note: string | null = null;
  if (latestNote) note = describeError(latestNote, locale);
  else if (latest === null && !checking) note = t('versions.none');
  else if (latest && launcher.latestFromCache) note = t('versions.cached');

  return (
    <section className="screen" aria-labelledby="home-title">
      <h1 id="home-title">{t('nav.home')}</h1>
      <div className="card">
        <h2>{t('home.latest')}</h2>
        {checking && latest === null && <p className="muted">{t('status.checking')}</p>}
        {latest && (
          <>
            <div className="release-card">
              <div>
                <strong className="mono">{latest.label}</strong>{' '}
                <span className="muted">{formatDate(latest.publishedAt, locale)}</span>
                <div className="muted small">
                  {latest.jarName} · {formatMB(latest.size)}
                </div>
              </div>
              <div>
                {usesLatest && isLatestInstalled ? (
                  <span className="badge">{t('home.in-use')}</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy || downloading || running !== null || !profile || !latest.sha256}
                    onClick={() => void launcher.updateToLatest()}
                  >
                    {fill(isLatestInstalled ? t('home.switch-to') : t('home.download'), { version: latest.label })}
                  </button>
                )}
              </div>
            </div>
            {!latest.sha256 && <p role="alert" className="error">{t('error.no-checksum')}</p>}
          </>
        )}
        {note && <p className="muted">{note}</p>}
        <div className="row">
          <button type="button" onClick={() => void launcher.checkLatest(true)} disabled={checking || downloading}>
            {t('home.check')}
          </button>
        </div>
      </div>
      {launcher.error && (
        <p role="alert" className="error">
          {describeError(launcher.error, locale)}
        </p>
      )}
      {running && (
        <div className="card">
          <p>{fill(t('home.running'), { pid: running.pid })}</p>
        </div>
      )}
    </section>
  );
}
