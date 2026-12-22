/**
 * BoundedLruCache — Caché LRU acotada con TTL opcional y purga automática (Fase 15).
 * Garantiza un techo predecible de RAM en sesiones prolongadas y responde al evento
 * global `aura:purge-memory-caches`.
 */

const registeredCaches = new Set<{ clear: () => void }>();
let purgeListenerBound = false;

function ensureGlobalPurgeListener(): void {
  if (purgeListenerBound || typeof window === 'undefined') return;
  purgeListenerBound = true;
  window.addEventListener('aura:purge-memory-caches', () => {
    purgeAllBoundedCaches();
  });
}

export function purgeAllBoundedCaches(): number {
  let count = 0;
  for (const cache of registeredCaches) {
    try {
      cache.clear();
      count += 1;
    } catch {
      /* ignorar */
    }
  }
  return count;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export class BoundedLruCache<K, V> {
  private readonly store = new Map<K, CacheEntry<V>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;

  constructor(options: { maxEntries: number; ttlMs?: number; purgeable?: boolean }) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.defaultTtlMs = Math.max(0, options.ttlMs ?? 0);
    if (options.purgeable !== false) {
      registeredCaches.add(this);
      ensureGlobalPurgeListener();
    }
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Promover a más reciente (orden LRU de Map)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs?: number): void {
    const effectiveTtl = ttlMs ?? this.defaultTtlMs;
    const expiresAt = effectiveTtl > 0 ? Date.now() + effectiveTtl : 0;
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
