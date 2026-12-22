import { describe, it, expect, vi } from 'vitest';
import { BoundedLruCache, purgeAllBoundedCaches } from '../utils/boundedLruCache';

describe('Fase 15: BoundedLruCache', () => {
  it('desaloja la entrada menos usada recientemente al superar maxEntries', () => {
    const cache = new BoundedLruCache<string, number>({ maxEntries: 3 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    // Acceder a 'a' la promueve; 'b' pasa a ser la más antigua
    expect(cache.get('a')).toBe(1);
    cache.set('d', 4);

    expect(cache.has('b')).toBe(false);
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.get('d')).toBe(4);
    expect(cache.size).toBe(3);
  });

  it('expira entradas según TTL y soporta purga global de memoria', () => {
    vi.useFakeTimers();
    try {
      const cache = new BoundedLruCache<string, string>({ maxEntries: 5, ttlMs: 1000 });
      cache.set('k1', 'v1');
      expect(cache.get('k1')).toBe('v1');

      vi.advanceTimersByTime(1500);
      expect(cache.get('k1')).toBeUndefined();

      cache.set('k2', 'v2');
      expect(cache.size).toBe(1);
      purgeAllBoundedCaches();
      expect(cache.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
