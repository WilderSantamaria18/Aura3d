import { describe, it, expect, beforeEach, vi } from 'vitest';
import { catalogCacheService } from '../services/catalogCacheService';

describe('catalogCacheService', () => {
  beforeEach(() => {
    catalogCacheService.clear();
    vi.useRealTimers();
  });

  it('almacena y devuelve valores vigentes y expira automáticamente tras TTL', () => {
    vi.useFakeTimers();
    catalogCacheService.set('spotify:album:123', [{ id: 't1' }], 5000);
    expect(catalogCacheService.get<{ id: string }[]>('spotify:album:123')).toEqual([{ id: 't1' }]);

    vi.advanceTimersByTime(5001);
    expect(catalogCacheService.get('spotify:album:123')).toBeNull();
  });

  it('invalida entradas por prefijo sin afectar otros namespaces', () => {
    catalogCacheService.set('spotify:playlist:a', [1]);
    catalogCacheService.set('spotify:playlist:b', [2]);
    catalogCacheService.set('discover:moods:chill', [3]);

    catalogCacheService.invalidatePrefix('spotify:playlist:');
    expect(catalogCacheService.get('spotify:playlist:a')).toBeNull();
    expect(catalogCacheService.get('spotify:playlist:b')).toBeNull();
    expect(catalogCacheService.get('discover:moods:chill')).toEqual([3]);
  });

  it('respeta el límite LRU y limpia entradas expiradas con prune()', () => {
    vi.useFakeTimers();
    catalogCacheService.set('k1', 'v1', 2000);
    catalogCacheService.set('k2', 'v2', 10000);
    vi.advanceTimersByTime(2500);

    const removed = catalogCacheService.prune();
    expect(removed).toBe(1);
    expect(catalogCacheService.get('k1')).toBeNull();
    expect(catalogCacheService.get('k2')).toBe('v2');
  });
});
