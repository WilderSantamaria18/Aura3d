import { describe, it, expect, beforeEach } from 'vitest';
import { adGuardService } from '../services/adGuardService';

describe('adGuardService', () => {
  beforeEach(() => {
    adGuardService.resetForTests();
  });

  it('detecta respuestas de Spotify con currently_playing_type === "ad"', () => {
    expect(adGuardService.isAdPayload({ currently_playing_type: 'ad', isAd: true })).toBe(true);
    expect(adGuardService.isAdPayload({ currentlyPlayingType: 'ad' })).toBe(true);
    expect(adGuardService.isAdPayload({ currentlyPlayingType: 'track', spotifyUri: 'spotify:track:123' })).toBe(false);
  });

  it('detecta URIs spotify:ad:* y entradas publicitarias sin falsos positivos en canciones reales', () => {
    expect(adGuardService.isAdTrack({ spotifyUri: 'spotify:ad:xyz987', title: 'Promo' })).toBe(true);
    expect(adGuardService.isAdTrack({ title: 'Advertisement', artist: '' })).toBe(true);
    expect(adGuardService.isAdTrack({ title: 'Anuncio', artist: 'Spotify' })).toBe(true);
    // Canción real titulada "Advertisement" de un artista real no debe bloquearse
    expect(adGuardService.isAdTrack({ spotifyUri: 'spotify:track:real1', title: 'Advertisement', artist: 'Daft Punk' })).toBe(false);
  });

  it('filtra anuncios de la cola y actualiza el contador de bloqueos', () => {
    const input = [
      { id: '1', spotifyUri: 'spotify:track:abc', title: 'Midnight City', artist: 'M83' },
      { id: '2', spotifyUri: 'spotify:ad:promo1', title: 'Sponsored', artist: 'Spotify' },
      { id: '3', spotifyUri: 'spotify:track:def', title: 'Blinding Lights', artist: 'The Weeknd' },
    ];
    const clean = adGuardService.filterCleanTracks(input);
    expect(clean).toHaveLength(2);
    expect(clean.map((t) => t.id)).toEqual(['1', '3']);
    expect(adGuardService.getSnapshot().blockedCount).toBe(1);
  });

  it('gestiona transiciones limpias de pausa publicitaria (enterAdBreak / exitAdBreak)', () => {
    expect(adGuardService.getSnapshot().isAdBreakActive).toBe(false);
    adGuardService.enterAdBreak();
    expect(adGuardService.getSnapshot().isAdBreakActive).toBe(true);
    expect(adGuardService.getSnapshot().blockedCount).toBe(1);
    // Llamadas repetidas durante el mismo anuncio no duplican el contador
    adGuardService.enterAdBreak();
    expect(adGuardService.getSnapshot().blockedCount).toBe(1);
    adGuardService.exitAdBreak();
    expect(adGuardService.getSnapshot().isAdBreakActive).toBe(false);
  });
});
