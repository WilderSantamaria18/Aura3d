import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Cierre suave del reproductor con video encendido (sin pantalla oscura)', () => {
  const fullPlayerSrc = readFileSync(
    resolve(process.cwd(), 'src/components/Mochy/MochyFullPlayer.tsx'),
    'utf8'
  );
  const nativeVideoSrc = readFileSync(
    resolve(process.cwd(), 'src/components/Player/NativeYouTubeVideo.tsx'),
    'utf8'
  );
  const globalYtSrc = readFileSync(
    resolve(process.cwd(), 'src/components/Player/GlobalYouTubePlayer.tsx'),
    'utf8'
  );

  it('MochyFullPlayer usa AnimatePresence mode="wait", onExitComplete y exit GPU suave (0.24s)', () => {
    expect(fullPlayerSrc).toContain('<AnimatePresence mode="wait" initial={false} onExitComplete={handleExitComplete}>');
    expect(fullPlayerSrc).toContain('key="mochy-full-player-stage"');
    expect(fullPlayerSrc).toContain('duration: 0.24, ease: FULL_CLOSE_EASE');
    expect(fullPlayerSrc).toContain('[0.22, 1, 0.36, 1]');
    expect(fullPlayerSrc).toContain('y: 18');
    expect(fullPlayerSrc).not.toContain('mochy-fp-enter fixed inset-0 z-[60]');
    expect(fullPlayerSrc).toContain('duration-[150ms]');
    expect(fullPlayerSrc).toContain('forceHideYouTubeVideoPortal()');
  });

  it('NativeYouTubeVideo pausa sin desmontar src en medio del frame y aplica fade-out de 150ms', () => {
    expect(nativeVideoSrc).toContain('isExiting = false');
    expect(nativeVideoSrc).toContain('duration-[150ms]');
    expect(nativeVideoSrc).toContain('setYouTubeVideoVisible(false)');
    expect(nativeVideoSrc).toContain('positionClock.syncSeconds');
  });

  it('GlobalYouTubePlayer exporta forceHideYouTubeVideoPortal y oculta el portal al instante al salir', () => {
    expect(globalYtSrc).toContain('export function forceHideYouTubeVideoPortal(): void');
    expect(globalYtSrc).toContain('isExiting?: boolean');
    expect(globalYtSrc).toContain('activeHolders.clear()');
  });
});
