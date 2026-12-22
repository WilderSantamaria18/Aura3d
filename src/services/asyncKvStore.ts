import { openDB, type IDBPDatabase } from 'idb';

const DB_NAME = 'aura3d_kv_v1';
const STORE_NAME = 'kv';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    }).catch(() => {
      dbPromise = null;
      throw new Error('IndexedDB unavailable');
    });
  }
  return dbPromise;
}

/**
 * Persistencia asíncrona en IndexedDB (Fase 16) para payloads grandes
 * (historial, colas, caché de catálogo) sin bloquear el hilo principal.
 */
export const asyncKvStore = {
  async get<T>(key: string): Promise<T | null> {
    try {
      const db = await getDb();
      if (!db) return null;
      const val = await db.get(STORE_NAME, key);
      return (val as T) ?? null;
    } catch {
      return null;
    }
  },
  async set<T>(key: string, value: T): Promise<void> {
    try {
      const db = await getDb();
      if (!db) return;
      await db.put(STORE_NAME, value, key);
    } catch {
      /* degradar limpiamente en modo privado o Node */
    }
  },
  async delete(key: string): Promise<void> {
    try {
      const db = await getDb();
      if (!db) return;
      await db.delete(STORE_NAME, key);
    } catch {
      /* ignorar */
    }
  },
};

// ── Escrituras diferidas (debounced + idle) para evitar bloqueos síncronos ──
interface PendingWrite {
  timer: ReturnType<typeof setTimeout>;
  flush: () => void;
}

const pendingWrites = new Map<string, PendingWrite>();
let unloadBound = false;

function ensureUnloadFlush(): void {
  if (unloadBound || typeof window === 'undefined') return;
  unloadBound = true;
  const flushAll = () => flushPendingWrites();
  window.addEventListener('pagehide', flushAll);
  window.addEventListener('beforeunload', flushAll);
}

export function flushPendingWrites(): void {
  for (const [key, entry] of pendingWrites) {
    clearTimeout(entry.timer);
    pendingWrites.delete(key);
    try {
      entry.flush();
    } catch {
      /* ignorar */
    }
  }
}

export function scheduleDeferredPersist(
  key: string,
  writeFn: () => void,
  delayMs = 500
): void {
  ensureUnloadFlush();
  const prev = pendingWrites.get(key);
  if (prev) clearTimeout(prev.timer);

  const run = () => {
    pendingWrites.delete(key);
    try {
      writeFn();
    } catch {
      /* ignorar */
    }
  };

  const timer = setTimeout(() => {
    const ric =
      typeof window !== 'undefined'
        ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
            .requestIdleCallback
        : undefined;
    if (ric) {
      ric(run, { timeout: 1200 });
    } else {
      run();
    }
  }, delayMs);

  pendingWrites.set(key, { timer, flush: writeFn });
}
