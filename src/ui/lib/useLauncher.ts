import { useCallback, useEffect, useRef, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api, toCmdError, type CmdError, type DownloadEvent, type InstalledVersion, type JavaProbe, type Profile, type ReleaseEntry, type Store } from './api';

export interface DownloadState {
  key: string;
  received: number;
  total: number | null;
  speed: number;
}

export interface RunningState {
  profileId: string;
  pid: number;
}

/**
 * Holds the launcher state shared by screens: profiles, installed versions, download progress,
 * the running game and the last error. Every mutation goes through a backend command.
 */
export function useLauncher() {
  const [store, setStore] = useState<Store | null>(null);
  const [installed, setInstalled] = useState<InstalledVersion[]>([]);
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [error, setError] = useState<CmdError | null>(null);
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<ReleaseEntry | null>(null);
  const [latestNote, setLatestNote] = useState<CmdError | null>(null);
  const [latestFromCache, setLatestFromCache] = useState(false);
  const [checking, setChecking] = useState(false);
  const [java, setJava] = useState<JavaProbe[] | null>(null);
  const lastSample = useRef<{ t: number; received: number } | null>(null);

  const reload = useCallback(async () => {
    const [s, i] = await Promise.all([api.listProfiles(), api.listInstalled()]);
    setStore(s);
    setInstalled(i);
  }, []);

  useEffect(() => {
    reload().catch((e: unknown) => setError(toCmdError(e)));
  }, [reload]);

  /** Loads the latest stable release (GitHub releases/latest). Cached for 15 minutes unless forced. */
  const checkLatest = useCallback(async (force: boolean) => {
    setChecking(true);
    try {
      const r = await api.listReleases('stable', force);
      setLatest(r.items.find((i) => !i.prerelease) ?? null);
      setLatestNote(r.error);
      setLatestFromCache(r.fromCache);
    } catch (e) {
      setLatest(null);
      setLatestNote(toCmdError(e));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkLatest(false);
  }, [checkLatest]);

  const refreshJava = useCallback(async () => {
    try {
      setJava(await api.detectJava());
    } catch {
      setJava([]);
    }
  }, []);

  useEffect(() => {
    void refreshJava();
  }, [refreshJava]);

  // Download progress comes from backend events. Speed is derived from the time between events.
  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | undefined;
    listen<DownloadEvent>('download-progress', (ev) => {
      const p = ev.payload;
      if (p.phase === 'downloading') {
        const now = Date.now();
        const prev = lastSample.current;
        let speed = 0;
        if (prev && now > prev.t) speed = ((p.received - prev.received) * 1000) / (now - prev.t);
        lastSample.current = { t: now, received: p.received };
        setDownload({ key: p.key, received: p.received, total: p.total, speed });
        return;
      }
      lastSample.current = null;
      setDownload(null);
      if (p.phase === 'done') {
        reload().catch((e: unknown) => setError(toCmdError(e)));
      }
      if (p.phase === 'failed' && p.error) setError(p.error);
    }).then((f) => {
      if (active) unlisten = f;
      else f();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [reload]);

  // While a game runs, check its status every few seconds so the UI knows when it has exited.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      api
        .runStatus(running.profileId)
        .then((pid) => {
          if (pid === null) setRunning(null);
        })
        .catch(() => setRunning(null));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [running]);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toCmdError(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const install = (key: string) =>
    run(async () => {
      setDownload({ key, received: 0, total: null, speed: 0 });
      lastSample.current = null;
      try {
        await api.installVersion(key);
      } finally {
        setDownload(null);
        await reload();
      }
    });

  const cancelDownload = () => run(() => api.cancelDownload());

  /** Downloads the managed Java 17 runtime (progress uses the shared download event). */
  const installJava = () =>
    run(async () => {
      setDownload({ key: 'java-17', received: 0, total: null, speed: 0 });
      lastSample.current = null;
      try {
        await api.installJava();
      } finally {
        setDownload(null);
        await refreshJava();
      }
    });

  /**
   * Makes the active profile use the latest stable release: downloads it if needed, points the
   * profile at it and removes the previous version when no profile uses it any more.
   */
  const updateToLatest = () =>
    run(async () => {
      if (!latest || !store) throw new Error('no release');
      const profile = store.profiles.find((p) => p.id === store.activeProfileId) ?? store.profiles[0];
      if (!profile) throw new Error('no profile');
      const oldKey = profile.versionKey;
      if (!installed.some((v) => v.key === latest.key)) {
        setDownload({ key: latest.key, received: 0, total: null, speed: 0 });
        lastSample.current = null;
        try {
          await api.installVersion(latest.key);
        } finally {
          setDownload(null);
        }
      }
      setStore(await api.updateProfile({ ...profile, versionKey: latest.key }));
      if (oldKey && oldKey !== latest.key) {
        try {
          await api.deleteVersion(oldKey);
        } catch {
          /* still used by another profile: keep it */
        }
      }
      await reload();
    });

  const deleteVersion = (key: string) =>
    run(async () => {
      await api.deleteVersion(key);
      await reload();
    });

  const launch = (profileId: string) =>
    run(async () => {
      const started = await api.launchProfile(profileId);
      setRunning({ profileId, pid: started.pid });
    });

  const saveProfile = (profile: Profile) =>
    run(async () => {
      setStore(await api.updateProfile(profile));
    });

  const createProfile = (name: string) =>
    run(async () => {
      setStore(await api.createProfile(name));
    });

  const deleteProfile = (id: string) =>
    run(async () => {
      setStore(await api.deleteProfile(id));
    });

  const setActive = (id: string) =>
    run(async () => {
      setStore(await api.setActiveProfile(id));
    });

  const clearError = () => setError(null);

  return {
    store,
    installed,
    download,
    running,
    error,
    busy,
    latest,
    latestNote,
    latestFromCache,
    checking,
    checkLatest,
    updateToLatest,
    java,
    refreshJava,
    installJava,
    clearError,
    install,
    cancelDownload,
    deleteVersion,
    launch,
    saveProfile,
    createProfile,
    deleteProfile,
    setActive,
  };
}

export type Launcher = ReturnType<typeof useLauncher>;
