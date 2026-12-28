import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  audioEngine: {
    setBandGain: vi.fn(),
  },
}));

const memStorage = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStorage.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStorage.delete(k);
      },
      clear: () => {
        memStorage.clear();
      },
    },
    configurable: true,
  });
}
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: globalThis,
    configurable: true,
  });
}

import { shouldScrobbleTrack, scrobbleService } from '../services/scrobbleService';
import { localProfilesService } from '../services/localProfilesService';
import { useMochyStore } from '../components/Mochy/mochyStore';

describe('Mochy 8-Block Features', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Scrobble threshold logic (Block 6)', () => {
    it('does not scrobble tracks shorter than 30 seconds', () => {
      expect(shouldScrobbleTrack(25, 29)).toBe(false);
      expect(shouldScrobbleTrack(29, 29)).toBe(false);
    });

    it('scrobbles once currentTime reaches 50% of track duration', () => {
      expect(shouldScrobbleTrack(89, 180)).toBe(false);
      expect(shouldScrobbleTrack(90, 180)).toBe(true);
    });

    it('caps scrobble threshold at 240 seconds for long tracks', () => {
      expect(shouldScrobbleTrack(239, 900)).toBe(false);
      expect(shouldScrobbleTrack(240, 900)).toBe(true);
    });

    it('persists ListenBrainz and Discord RPC preferences', () => {
      scrobbleService.updatePrefs({
        discordRpcEnabled: false,
        listenBrainzEnabled: true,
        listenBrainzToken: 'lb-test-token',
      });
      const prefs = scrobbleService.getPrefs();
      expect(prefs.discordRpcEnabled).toBe(false);
      expect(prefs.listenBrainzEnabled).toBe(true);
      expect(prefs.listenBrainzToken).toBe('lb-test-token');
    });
  });

  describe('Local profiles service (Block 6)', () => {
    it('starts with the default profile and supports create/switch/remove', () => {
      const initial = localProfilesService.list();
      expect(initial.length).toBe(1);
      expect(initial[0].id).toBe('default');

      const created = localProfilesService.create('Estudio Noche', '#60a5fa');
      expect(localProfilesService.list().length).toBe(2);
      expect(localProfilesService.getActiveId()).toBe(created.id);

      expect(localProfilesService.setActive('default')).toBe(true);
      expect(localProfilesService.getActiveId()).toBe('default');

      // Default profile cannot be deleted
      expect(localProfilesService.remove('default')).toBe(false);
      expect(localProfilesService.remove(created.id)).toBe(true);
      expect(localProfilesService.list().length).toBe(1);
    });
  });

  describe('Mochy store theme, lyrics & home modules (Blocks 1 & 7)', () => {
    it('toggles lyrics romanization, translation, and target language', () => {
      const store = useMochyStore.getState();
      store.setLyricsRomanize(true);
      store.setLyricsTranslate(true);
      store.setLyricsTargetLang('en');
      const next = useMochyStore.getState();
      expect(next.lyricsRomanize).toBe(true);
      expect(next.lyricsTranslate).toBe(true);
      expect(next.lyricsTargetLang).toBe('en');
    });

    it('toggles custom accent, compact density, and home hidden sections', () => {
      const store = useMochyStore.getState();
      store.setAccentMode('custom');
      store.setCustomAccentHex('#34d399');
      store.setCompactDensity(true);
      store.toggleHomeSectionHidden('moods');

      let next = useMochyStore.getState();
      expect(next.accentMode).toBe('custom');
      expect(next.customAccentHex).toBe('#34d399');
      expect(next.compactDensity).toBe(true);
      expect(next.homeHiddenSections).toContain('moods');

      store.resetAppearanceDefaults();
      next = useMochyStore.getState();
      expect(next.accentMode).toBe('album');
      expect(next.compactDensity).toBe(false);
      expect(next.homeHiddenSections).toEqual([]);
    });
  });
});
