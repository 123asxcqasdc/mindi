import { useT, useLocale } from '../i18n-context';
import { describeError } from '../lib/errors';
import { formatDate, formatMB, formatSpeed, fill } from '../lib/format';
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
      <JavaCard launcher={launcher} />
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

/** Shows whether a Java 17+ runtime is available. If not, offers the managed download with progress. */
function JavaCard({ launcher }: { launcher: Launcher }) {
  const t = useT();
  const locale = useLocale();
  const { java, download, busy, running } = launcher;
  const found = java?.find((p) => p.major !== null && p.major >= 17) ?? null;
  const installing = download?.key === 'java-17';
  const otherDownload = download !== null && !installing;

  return (
    <div className="card">
      <h2>{t('java.title')}</h2>
      {java === null && <p className="muted">{t('java.checking')}</p>}
      {java !== null && found && (
        <p>
          {fill(t('java.found'), { version: found.major ?? 0 })}{' '}
          <span className="muted small mono">{found.path}</span>
        </p>
      )}
      {java !== null && !found && (
        <>
          <p>{t('java.missing')}</p>
          <p className="muted small">{t('java.source')}</p>
          {installing && download ? (
            <div className="progress-wrap">
              <progress value={download.received} max={download.total ?? undefined} />
              <span className="muted small">
                {formatMB(download.received)}
                {download.total ? ` / ${formatMB(download.total)}` : ''} · {formatSpeed(download.speed)}
              </span>
              <button type="button" onClick={() => void launcher.cancelDownload()}>
                {t('home.cancel')}
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy || otherDownload || running !== null} onClick={() => void launcher.installJava()}>
              {t('java.install')}
            </button>
          )}
        </>
      )}
      <div className="row">
        <button type="button" onClick={() => void launcher.refreshJava()} disabled={installing}>
          {t('java.recheck')}
        </button>
      </div>
    </div>
  );
}
