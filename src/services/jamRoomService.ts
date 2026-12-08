import type { Socket } from 'socket.io-client';
import { usePlayerStore } from '../stores/playerStore';

export interface JamSyncState {
  youtubeId?: string;
  spotifyUri?: string;
  title: string;
  artist: string;
  coverUrl?: string;
  currentTime: number;
  isPlaying: boolean;
  updatedAt?: number;
}

export interface JamRoomSnapshot {
  connected: boolean;
  code: string | null;
  isHost: boolean;
  membersCount: number;
  error: string | null;
}

let socket: Socket | null = null;
let snapshot: JamRoomSnapshot = {
  connected: false,
  code: null,
  isHost: false,
  membersCount: 0,
  error: null,
};
let storeUnsub: (() => void) | null = null;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let lastBroadcastKey = '';
let applyingRemote = false;

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}

function getBackendUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
}

async function ensureSocket(): Promise<Socket> {
  if (socket && socket.connected) return socket;
  if (!socket) {
    const { io } = await import('socket.io-client');
    socket = io(getBackendUrl(), {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });
    socket.on('jam:members', (data: { code: string; membersCount: number; hostId: string }) => {
      if (snapshot.code !== data.code) return;
      snapshot = {
        ...snapshot,
        membersCount: data.membersCount,
        isHost: socket?.id === data.hostId,
      };
      notify();
    });
    socket.on('jam:state', (state: JamSyncState) => {
      applyRemoteState(state);
    });
    socket.on('disconnect', () => {
      snapshot = { ...snapshot, connected: false };
      notify();
    });
  }
  return socket;
}

function buildLocalState(): JamSyncState | null {
  const st = usePlayerStore.getState();
  const t = st.currentTrack;
  if (!t) return null;
  return {
    youtubeId: t.youtubeId,
    spotifyUri: t.spotifyUri,
    title: t.title,
    artist: t.artist,
    coverUrl: t.coverUrl,
    currentTime: st.currentTime || 0,
    isPlaying: st.isPlaying,
  };
}

function applyRemoteState(state: JamSyncState | null) {
  if (!state) return;
  applyingRemote = true;
  try {
    const st = usePlayerStore.getState();
    const cur = st.currentTrack;
    const elapsedSec = state.updatedAt && state.isPlaying ? Math.max(0, (Date.now() - state.updatedAt) / 1000) : 0;
    const targetSec = Math.max(0, (state.currentTime || 0) + elapsedSec);

    if (state.youtubeId && cur?.youtubeId !== state.youtubeId) {
      window.dispatchEvent(
        new CustomEvent('aura:jam-load-youtube', {
          detail: {
            youtubeId: state.youtubeId,
            title: state.title,
            artist: state.artist,
            thumbnail: state.coverUrl,
            startSec: targetSec,
          },
        })
      );
    } else if (Math.abs((st.currentTime || 0) - targetSec) > 2.2) {
      st.setCurrentTime(targetSec);
      window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: targetSec } }));
    }

    if (st.isPlaying !== state.isPlaying) {
      st.setIsPlaying(state.isPlaying);
      if (!state.isPlaying) {
        window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
      }
    }
  } finally {
    window.setTimeout(() => {
      applyingRemote = false;
    }, 350);
  }
}

function startHostBroadcast() {
  stopHostBroadcast();
  const push = (force = false) => {
    if (applyingRemote || !snapshot.code || !socket?.connected) return;
    const payload = buildLocalState();
    if (!payload) return;
    const key = `${payload.youtubeId || payload.spotifyUri || payload.title}|${payload.isPlaying}|${Math.floor(payload.currentTime / 3)}`;
    if (!force && key === lastBroadcastKey) return;
    lastBroadcastKey = key;
    socket.emit('jam:sync', payload);
  };

  storeUnsub = usePlayerStore.subscribe(() => {
    if (snapshot.isHost) push(false);
  });
  syncTimer = setInterval(() => {
    if (snapshot.isHost) push(true);
  }, 4000);
}

function stopHostBroadcast() {
  if (storeUnsub) {
    storeUnsub();
    storeUnsub = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  lastBroadcastKey = '';
}

export const jamRoomService = {
  getSnapshot(): JamRoomSnapshot {
    return { ...snapshot };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async createRoom(): Promise<JamRoomSnapshot> {
    const s = await ensureSocket();
    return new Promise((resolve) => {
      const initial = buildLocalState();
      s.emit(
        'jam:create',
        initial,
        (res: { ok: boolean; code?: string; membersCount?: number; error?: string }) => {
          if (res?.ok && res.code) {
            snapshot = {
              connected: true,
              code: res.code,
              isHost: true,
              membersCount: res.membersCount || 1,
              error: null,
            };
            startHostBroadcast();
          } else {
            snapshot = { ...snapshot, error: res?.error || 'No se pudo crear la sala' };
          }
          notify();
          resolve(this.getSnapshot());
        }
      );
    });
  },

  async joinRoom(code: string): Promise<JamRoomSnapshot> {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      snapshot = { ...snapshot, error: 'Ingresa un código de sala' };
      notify();
      return this.getSnapshot();
    }
    const s = await ensureSocket();
    return new Promise((resolve) => {
      s.emit(
        'jam:join',
        clean,
        (res: {
          ok: boolean;
          code?: string;
          isHost?: boolean;
          membersCount?: number;
          state?: JamSyncState | null;
          error?: string;
        }) => {
          if (res?.ok && res.code) {
            snapshot = {
              connected: true,
              code: res.code,
              isHost: Boolean(res.isHost),
              membersCount: res.membersCount || 1,
              error: null,
            };
            startHostBroadcast();
            if (res.state) applyRemoteState(res.state);
          } else {
            snapshot = { ...snapshot, error: res?.error || 'Sala no encontrada' };
          }
          notify();
          resolve(this.getSnapshot());
        }
      );
    });
  },

  leaveRoom(): void {
    stopHostBroadcast();
    if (socket?.connected) {
      socket.emit('jam:leave');
    }
    snapshot = {
      connected: false,
      code: null,
      isHost: false,
      membersCount: 0,
      error: null,
    };
    notify();
  },
};
