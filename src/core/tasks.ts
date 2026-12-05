import { LauncherError } from './errors';

/** Finite state machines for launch and download flows. Pure: the Rust side emits the events. */

export type LaunchState =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  | { kind: 'running'; pid: number; startedAt: string }
  | { kind: 'exited'; code: number | null }
  | { kind: 'failed'; error: LauncherError };

export type LaunchEvent =
  | { type: 'prepare' }
  | { type: 'spawned'; pid: number; startedAt: string }
  | { type: 'exited'; code: number | null }
  | { type: 'failed'; error: LauncherError }
  | { type: 'reset' };

export function launchReducer(state: LaunchState, event: LaunchEvent): LaunchState {
  switch (event.type) {
    case 'prepare':
      if (state.kind === 'running' || state.kind === 'preparing') return state;
      return { kind: 'preparing' };
    case 'spawned':
      return state.kind === 'preparing' ? { kind: 'running', pid: event.pid, startedAt: event.startedAt } : state;
    case 'exited':
      return state.kind === 'running' ? { kind: 'exited', code: event.code } : state;
    case 'failed':
      return { kind: 'failed', error: event.error };
    case 'reset':
      return state.kind === 'running' || state.kind === 'preparing' ? state : { kind: 'idle' };
  }
}

export type DownloadState =
  | { kind: 'idle' }
  | { kind: 'downloading'; received: number; total: number | null }
  | { kind: 'verifying' }
  | { kind: 'installing' }
  | { kind: 'done' }
  | { kind: 'cancelled' }
  | { kind: 'failed'; error: LauncherError };

export type DownloadEvent =
  | { type: 'start' }
  | { type: 'progress'; received: number; total: number | null }
  | { type: 'verify' }
  | { type: 'install' }
  | { type: 'done' }
  | { type: 'cancel' }
  | { type: 'fail'; error: LauncherError }
  | { type: 'reset' };

export function downloadReducer(state: DownloadState, event: DownloadEvent): DownloadState {
  const active = state.kind === 'downloading' || state.kind === 'verifying' || state.kind === 'installing';
  switch (event.type) {
    case 'start':
      return active ? state : { kind: 'downloading', received: 0, total: null };
    case 'progress':
      return state.kind === 'downloading' ? { kind: 'downloading', received: event.received, total: event.total } : state;
    case 'verify':
      return state.kind === 'downloading' ? { kind: 'verifying' } : state;
    case 'install':
      return state.kind === 'verifying' ? { kind: 'installing' } : state;
    case 'done':
      return state.kind === 'installing' ? { kind: 'done' } : state;
    case 'cancel':
      return active ? { kind: 'cancelled' } : state;
    case 'fail':
      return active ? { kind: 'failed', error: event.error } : state;
    case 'reset':
      return active ? state : { kind: 'idle' };
  }
}

/** Ensures one running game per profile and one install/backup per profile at a time. */
export class ProfileLocks {
  private readonly held = new Map<string, string>();

  acquire(profileId: string, owner: string): () => void {
    const current = this.held.get(profileId);
    if (current !== undefined) {
      throw new LauncherError('profile-busy', `Profile is busy (${current})`);
    }
    this.held.set(profileId, owner);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.held.get(profileId) === owner) this.held.delete(profileId);
    };
  }

  isBusy(profileId: string): boolean {
    return this.held.has(profileId);
  }
}
