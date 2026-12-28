import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, HardDrive, Info, Music, Play, Trash2 } from 'lucide-react';
import { useMochyStore } from './mochyStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import {
  offlineAudioCache,
  type OfflineTrackMeta,
} from '../../services/offlineAudioCache';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyDownloadsPage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/downloads.rs`:
 *  - Muestra espacio usado en caché offline (IndexedDB), listado de pistas guardadas,
 *    reproducción instantánea sin conexión, detalles de canción y borrado individual o total.
 */
export const MochyDownloadsPage: React.FC = React.memo(() => {
  const setSongDetailsTrack = useMochyStore((s) => s.setSongDetailsTrack);
  const { loadFile } = useAudioPlayerActions();

  const [items, setItems] = useState<OfflineTrackMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await offlineAudioCache.listTracks();
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    return offlineAudioCache.subscribe(() => {
      void reload();
    });
  }, [reload]);

  const totalBytes = useMemo(
    () => items.reduce((acc, it) => acc + (it.sizeBytes || 0), 0),
    [items]
  );

  // Referencia visual de 500 MB para la barra de ocupación
  const usagePct = Math.min(100, Math.round((totalBytes / (500 * 1024 * 1024)) * 100));

  const handlePlayOffline = async (meta: OfflineTrackMeta) => {
    const rec = await offlineAudioCache.getTrackFile(meta.id);
    if (!rec) return;
    await loadFile(rec.file);
  };

  const handleRemove = async (id: string) => {
    await offlineAudioCache.removeTrack(id);
  };

  const handleClearAll = async () => {
    if (clearing || items.length === 0) return;
    setClearing(true);
    try {
      await offlineAudioCache.clearAll();
    } finally {
      setClearing(false);
    }
  };

  const toTrack = (m: OfflineTrackMeta): Track => ({
    id: m.id,
    title: m.title,
    artist: m.artist,
    album: m.album,
    duration: m.duration,
    coverUrl: m.coverUrl,
    sourceType: 'local',
    youtubeId: m.id.startsWith('yt_') ? m.id.slice(3) : undefined,
    addedAt: m.savedAt,
  });

  return (
    <div className="w-full min-h-full px-[24px] py-[20px] space-y-[20px] select-none">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.035em] text-white">Descargas</h1>
          <p className="text-[12.5px] text-white/55 mt-[2px]">
            Audio guardado localmente para reproducción sin conexión
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            disabled={clearing}
            onClick={() => void handleClearAll()}
            className="lg-surface h-[34px] px-[14px] rounded-full hover:bg-rose-500/15 hover:text-rose-200 text-white/75 text-[12.5px] font-semibold inline-flex items-center gap-[6px] transition-colors cursor-pointer disabled:opacity-45"
          >
            <Trash2 className="w-[14px] h-[14px]" />
            <span>{clearing ? 'Limpiando...' : 'Vaciar caché'}</span>
          </button>
        )}
      </div>

      {/* Tarjeta de almacenamiento */}
      <div className="lg-surface rounded-[14px] p-[16px] flex flex-col gap-[10px]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-[10px]">
            <div className="w-[34px] h-[34px] rounded-[9px] bg-white/[0.07] flex items-center justify-center text-white/80">
              <HardDrive className="w-[16px] h-[16px]" />
            </div>
            <div>
              <p className="text-[13.5px] font-semibold text-white">Almacenamiento offline</p>
              <p className="text-[11.5px] text-white/55 font-mono tabular-nums">
                {items.length} {items.length === 1 ? 'pista' : 'pistas'} · {fmtBytes(totalBytes)}
              </p>
            </div>
          </div>
          <span className="text-[11.5px] font-mono tabular-nums text-white/45">
            {usagePct}% de 500 MB
          </span>
        </div>

        <div className="w-full h-[5px] rounded-full bg-white/[0.08] overflow-hidden">
          <div
            style={{ width: `${Math.max(items.length > 0 ? 2 : 0, usagePct)}%` }}
            className="h-full rounded-full bg-white/80 transition-[width] duration-300"
          />
        </div>
      </div>

      {/* Listado de pistas descargadas */}
      {loading ? (
        <div className="py-12 text-center text-[13px] text-white/50">Cargando descargas...</div>
      ) : items.length === 0 ? (
        <div className="lg-surface py-[56px] px-[20px] rounded-[14px] flex flex-col items-center justify-center text-center">
          <Download className="w-9 h-9 text-white/38 mb-3" />
          <p className="text-[14.5px] font-semibold text-white">No hay canciones descargadas</p>
          <p className="text-[12.5px] text-white/50 mt-1 max-w-[360px]">
            Abre el menú de cualquier canción y elige «Detalles de la canción → Guardar offline» para escucharla sin internet.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-[2px]">
          {items.map((item) => (
            <div
              key={item.id}
              className="mochy-track-row group px-[8px] flex items-center gap-[10px]"
            >
              <button
                type="button"
                onClick={() => void handlePlayOffline(item)}
                className="min-w-0 flex-1 flex items-center gap-[10px] text-left cursor-pointer"
              >
                <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                  {item.coverUrl ? (
                    <img
                      src={optimizeThumbnailUrl(item.coverUrl, 100)}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-4 h-4 text-white/40" />
                  )}
                  <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Play className="w-[14px] h-[14px] text-white fill-white" />
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-white truncate">{item.title}</p>
                  <p className="text-[11.5px] text-white/55 truncate">
                    {item.artist}
                    {item.album ? ` · ${item.album}` : ''}
                  </p>
                </div>
              </button>

              <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-white/40">
                {fmtBytes(item.sizeBytes)}
              </span>
              <span className="font-mono text-[11.5px] tabular-nums text-white/45 w-[40px] text-right">
                {fmtDur(item.duration)}
              </span>

              <button
                type="button"
                onClick={() => setSongDetailsTrack(toTrack(item))}
                aria-label={`Detalles de ${item.title}`}
                title="Detalles"
                className="w-[28px] h-[28px] rounded-[7px] flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.1] cursor-pointer"
              >
                <Info className="w-[13.5px] h-[13.5px]" />
              </button>

              <button
                type="button"
                onClick={() => void handleRemove(item.id)}
                aria-label={`Eliminar ${item.title}`}
                title="Eliminar descarga"
                className="w-[28px] h-[28px] rounded-[7px] flex items-center justify-center text-white/45 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-[13.5px] h-[13.5px]" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

MochyDownloadsPage.displayName = 'MochyDownloadsPage';
export default MochyDownloadsPage;
