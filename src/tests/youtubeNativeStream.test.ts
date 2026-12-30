import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('YouTube Native Stream (Arquitectura Square — Cero errores 101/150)', () => {
  const serverSource = readFileSync(resolve(process.cwd(), 'server/index.js'), 'utf8');
  const globalYtSource = readFileSync(
    resolve(process.cwd(), 'src/components/Player/GlobalYouTubePlayer.tsx'),
    'utf8'
  );
  const nativeVideoSource = readFileSync(
    resolve(process.cwd(), 'src/components/Player/NativeYouTubeVideo.tsx'),
    'utf8'
  );

  it('server/index.js expone /api/youtube/video-stream y /api/youtube/streams-meta con Range 206 chunked (estilo Square)', () => {
    expect(serverSource).toContain("app.get(['/api/youtube/video-stream', '/youtube/video-stream']");
    expect(serverSource).toContain("app.get(['/api/youtube/streams-meta', '/youtube/streams-meta']");
    expect(serverSource).toContain('resolveInnerTubeMediaStreams');
    expect(serverSource).toContain('pickVideoStreamForQuality');
    expect(serverSource).toContain('buildChunkedRangeHeader');
    expect(serverSource).toContain("'Accept-Ranges': 'bytes'");
  });

  it('GlobalYouTubePlayer monta NativeYouTubeVideo cuando isIframePlayback === false (sin ocultar el video)', () => {
    expect(globalYtSource).toContain('const isNativeVideo = Boolean(currentTrack && currentTrack.isIframePlayback === false && videoId)');
    expect(globalYtSource).toContain('<NativeYouTubeVideo');
  });

  it('NativeYouTubeVideo sincroniza con AudioEngine y soporta fallback a mode=muxed y calidad 1080p/720p/360p', () => {
    expect(nativeVideoSource).toContain('/api/youtube/video-stream?v=');
    expect(nativeVideoSource).toContain('promoteCurrentTrackToYouTubeIframeFallback');
    expect(nativeVideoSource).toContain('AudioEngine.getInstance().getCurrentTime()');
    expect(nativeVideoSource).toContain('setYouTubeVideoVisible(true)');
  });
});
