import { describe, it, expect, vi } from 'vitest';
import { scheduleDeferredPersist, flushPendingWrites } from '../services/asyncKvStore';

describe('Fase 16: scheduleDeferredPersist & flushPendingWrites', () => {
  it('agrupa múltiples escrituras rápidas en una sola operación', () => {
    vi.useFakeTimers();
    try {
      const writeSpy = vi.fn();
      scheduleDeferredPersist('test_key', () => writeSpy(1), 500);
      scheduleDeferredPersist('test_key', () => writeSpy(2), 500);
      scheduleDeferredPersist('test_key', () => writeSpy(3), 500);

      expect(writeSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(550);
      expect(writeSpy).toHaveBeenCalledTimes(1);
      expect(writeSpy).toHaveBeenCalledWith(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('vacía escrituras pendientes de inmediato en flushPendingWrites (pagehide)', () => {
    vi.useFakeTimers();
    try {
      const writeSpy = vi.fn();
      scheduleDeferredPersist('flush_key', () => writeSpy('saved'), 2000);
      expect(writeSpy).not.toHaveBeenCalled();

      flushPendingWrites();
      expect(writeSpy).toHaveBeenCalledTimes(1);
      expect(writeSpy).toHaveBeenCalledWith('saved');
    } finally {
      vi.useRealTimers();
    }
  });
});
