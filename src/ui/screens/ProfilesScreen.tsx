import { useEffect, useState } from 'react';
import { useT, useLocale } from '../i18n-context';
import { normalizeProfileName, validateJvmArgs, validateMemoryMb, LauncherError } from '../../core';
import type { Profile } from '../lib/api';
import { describeError } from '../lib/errors';
import type { Launcher } from '../lib/useLauncher';

interface Draft {
  name: string;
  versionKey: string;
  javaPath: string;
  memoryMb: string;
  jvm: string;
}

function toDraft(p: Profile): Draft {
  return {
    name: p.name,
    versionKey: p.versionKey ?? '',
    javaPath: p.javaPath ?? '',
    memoryMb: String(p.memoryMb),
    jvm: p.extraJvmArgs.join('\n'),
  };
}

/** Validates the draft with the same core rules the backend uses, and returns a Profile or an error text. */
function fromDraft(base: Profile, d: Draft): { profile?: Profile; error?: string } {
  try {
    const name = normalizeProfileName(d.name);
    const memory = Number(d.memoryMb);
    validateMemoryMb(memory);
    const jvm = validateJvmArgs(d.jvm.split('\n').map((s) => s.trim()).filter((s) => s.length > 0));
    const java = d.javaPath.trim();
    return {
      profile: {
        ...base,
        name,
        memoryMb: memory,
        extraJvmArgs: jvm,
        versionKey: d.versionKey || null,
        javaPath: java.length > 0 ? java : null,
      },
    };
  } catch (e) {
    return { error: e instanceof LauncherError ? e.message : String(e) };
  }
}

export function ProfilesScreen({ launcher }: { launcher: Launcher }) {
  const t = useT();
  const locale = useLocale();
  const store = launcher.store;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newName, setNewName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selected = store?.profiles.find((p) => p.id === (selectedId ?? store.activeProfileId)) ?? null;

  useEffect(() => {
    setDraft(selected ? toDraft(selected) : null);
    setConfirmDelete(false);
    setFormError(null);
    // Reset the form only when the selected profile changes, not on every store update.
  }, [selected?.id]);

  if (!store || !selected || !draft) {
    return (
      <section className="screen">
        <h1>{t('profiles.title')}</h1>
        <p className="muted">{t('status.checking')}</p>
      </section>
    );
  }

  const installed = launcher.installed;
  const memoryHigh = Number(draft.memoryMb) > 4096;

  const save = () => {
    const result = fromDraft(selected, draft);
    if (!result.profile) {
      setFormError(result.error ?? '');
      return;
    }
    setFormError(null);
    void launcher.saveProfile(result.profile);
  };

  return (
    <section className="screen" aria-labelledby="profiles-title">
      <h1 id="profiles-title">{t('profiles.title')}</h1>
      <div className="two-col">
        <div className="card">
          <ul className="list-plain">
            {store.profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={p.id === selected.id ? 'list-button active' : 'list-button'}
                  onClick={() => setSelectedId(p.id)}
                >
                  {p.name}
                  {p.id === store.activeProfileId && <span className="badge">{t('profiles.active')}</span>}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (newName.trim()) {
                void launcher.createProfile(newName);
                setNewName('');
              }
            }}
          >
            <label className="stack">
              <span>{t('profiles.new')}</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} />
            </label>
            <button type="submit" disabled={launcher.busy || !newName.trim()}>
              {t('profiles.create')}
            </button>
          </form>
        </div>

        <div className="card">
          <div className="stack">
            <label className="stack">
              <span>{t('profiles.name')}</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} />
            </label>
            <label className="stack">
              <span>{t('profiles.version')}</span>
              <select value={draft.versionKey} onChange={(e) => setDraft({ ...draft, versionKey: e.target.value })}>
                <option value="">{t('profiles.version-none')}</option>
                {installed.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="stack">
              <span>{t('profiles.memory')}</span>
              <input type="number" min={512} max={16384} step={128} value={draft.memoryMb} onChange={(e) => setDraft({ ...draft, memoryMb: e.target.value })} />
              {memoryHigh && <span className="warn-text">{t('profiles.memory-warn')}</span>}
            </label>
            <label className="stack">
              <span>{t('profiles.java')}</span>
              <input className="mono" value={draft.javaPath} onChange={(e) => setDraft({ ...draft, javaPath: e.target.value })} />
            </label>
            <label className="stack">
              <span>{t('profiles.jvm')}</span>
              <textarea className="mono" rows={3} value={draft.jvm} onChange={(e) => setDraft({ ...draft, jvm: e.target.value })} />
            </label>
            <p className="muted small">
              {t('profiles.data-dir')}: <span className="mono">profiles/{selected.id}/data</span>
            </p>
            {formError && (
              <p role="alert" className="error">
                {formError}
              </p>
            )}
            {launcher.error && (
              <p role="alert" className="error">
                {describeError(launcher.error, locale)}
              </p>
            )}
            <div className="row">
              <button type="button" onClick={save} disabled={launcher.busy}>
                {t('profiles.save')}
              </button>
              {store.activeProfileId !== selected.id && (
                <button type="button" onClick={() => void launcher.setActive(selected.id)} disabled={launcher.busy}>
                  {t('profiles.active')}
                </button>
              )}
            </div>
            <div className="row">
              {!confirmDelete ? (
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={store.profiles.length <= 1 || launcher.busy}>
                  {t('profiles.delete')}
                </button>
              ) : (
                <button type="button" className="danger" onClick={() => void launcher.deleteProfile(selected.id)}>
                  {t('profiles.delete-confirm')}
                </button>
              )}
            </div>
            <p className="muted small">{t('profiles.delete-note')}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

