/**
 * SingleflightLruCache — Caché LRU acotada con TTL + deduplicación de peticiones
 * concurrentes (singleflight) para evitar llamadas duplicadas a YouTube/Spotify/iTunes.
 */
export class SingleflightLruCache {
  constructor({ maxEntries = 200, ttlMs = 5 * 60 * 1000 } = {}) {
    this.maxEntries = Math.max(1, maxEntries);
    this.ttlMs = Math.max(0, ttlMs);
    this.store = new Map();
    this.inFlight = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, {
      value,
      expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
    });
  }

  async getOrFetch(key, fetcher, ttlMs = this.ttlMs) {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const promise = Promise.resolve()
      .then(() => fetcher())
      .then((val) => {
        if (val !== undefined && val !== null) {
          this.set(key, val, ttlMs);
        }
        return val;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  clear() {
    this.store.clear();
  }

  get size() {
    return this.store.size;
  }
}
