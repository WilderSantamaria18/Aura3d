import React, { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  appUpdaterService,
  formatTargetPlatformLabel,
  parseReleaseNotes,
} from '../../services/appUpdaterService';
import { getAppBuildDate, isDesktopApp } from '../../services/desktopBridge';

interface UpdateSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * UpdateSheetModal — Hoja Liquid Glass de actualizaciones OTA (inspirada en Square UpdateSheet.kt).
 * Soporta descarga diferencial nativa en Desktop (electron-updater) y GitHub Releases en Web/PWA.
 */
export const UpdateSheetModal: React.FC<UpdateSheetModalProps> = ({ isOpen, onClose }) => {
  const snap = useSyncExternalStore(
    appUpdaterService.subscribe,
    appUpdaterService.getSnapshot,
    appUpdaterService.getSnapshot
  );
  const desktop = isDesktopApp();
  const buildDate = getAppBuildDate();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Actualizaciones de Aura3D"
      className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/55 pointer-events-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] ios-glass-sheet rounded-[28px] p-5 space-y-4 border border-white/[0.14] text-white"
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-white/85 shrink-0" />
              <h2 className="font-aesthetic text-[17px] text-white leading-tight">
                Actualizaciones de Aura3D
              </h2>
            </div>
            <p className="font-mono tabular-nums text-[11px] text-white/55 mt-1">
              v{snap.currentVersion}
              {buildDate ? ` · ${buildDate}` : ''} · {formatTargetPlatformLabel(snap.targetOs)}
              {desktop ? ' · Desktop' : ' · Web'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar actualizaciones"
            className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector de canal (Estable vs Beta) */}
        <div className="liquify-card rounded-[18px] p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-white">Canal de actualizaciones</div>
            <p className="font-editorial-serif italic text-[12px] text-white/60">
              {snap.channel === 'beta'
                ? 'Recibe funciones nuevas antes de lanzamiento'
                : 'Solo versiones estables verificadas'}
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] shrink-0">
            {(['stable', 'beta'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => appUpdaterService.setChannel(ch)}
                aria-pressed={snap.channel === ch}
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                  snap.channel === ch ? 'ios-pill-active' : 'text-white/70 hover:text-white'
                }`}
              >
                {ch === 'stable' ? 'Estable' : 'Beta'}
              </button>
            ))}
          </div>
        </div>

        {/* Estado actual */}
        <div className="liquify-card rounded-[20px] p-4 space-y-3">
          {snap.status === 'checking' && (
            <div className="flex items-center gap-2.5 text-xs text-white/80">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Consultando GitHub Releases…</span>
            </div>
          )}

          {snap.status === 'up_to_date' && (
            <div className="flex items-center gap-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Tienes la última versión instalada (v{snap.currentVersion}).</span>
            </div>
          )}

          {snap.status === 'idle' && (
            <p className="font-editorial-serif italic text-[13px] text-white/65 leading-relaxed">
              Las actualizaciones se entregan de forma diferencial desde GitHub Releases sin borrar
              tus playlists, favoritos ni sesiones guardadas.
            </p>
          )}

          {(snap.status === 'available' ||
            snap.status === 'downloading' ||
            snap.status === 'ready_to_install') && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-aesthetic text-sm text-white block">
                    Nueva versión v{snap.latestVersion}
                  </span>
                  {snap.assetName && (
                    <span className="font-mono text-[10px] text-white/50 truncate block">
                      {snap.assetName}
                    </span>
                  )}
                </div>
                {snap.sizeBytes > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-white/60 shrink-0">
                    {formatMb(snap.sizeBytes)}
                  </span>
                )}
              </div>

              {(() => {
                const parsed = parseReleaseNotes(snap.releaseNotes, snap.latestVersion);
                return (
                  <div className="max-h-40 overflow-y-auto liquid-glass-scrollbar rounded-2xl ios-glass-tile p-3 space-y-2">
                    <p className="text-[10.5px] font-semibold text-white/85">
                      Qué mejoras trae esta versión
                    </p>
                    <ul className="space-y-1.5 text-[11.5px] text-white/78 leading-relaxed">
                      {parsed.items.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-1.5 w-1.5 h-1.5 rounded-full bg-white/65 shrink-0"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}

              {snap.status === 'downloading' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/75">
                    <span>
                      Descargando actualización…
                      {snap.bytesPerSecond > 0
                        ? ` (${(snap.bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s)`
                        : ''}
                    </span>
                    <span>{snap.progressPercent}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/[0.10] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-200"
                      style={{ width: `${Math.max(4, snap.progressPercent)}%` }}
                    />
                  </div>
                </div>
              )}

              {snap.status === 'ready_to_install' && (
                <div className="flex items-center gap-2 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Descarga completada. Reinicia para aplicar v{snap.latestVersion}.</span>
                </div>
              )}
            </div>
          )}

          {snap.status === 'failed' && (
            <p className="text-xs text-rose-300 leading-relaxed">
              {snap.errorMessage || 'No se pudo comprobar actualizaciones en este momento.'}
            </p>
          )}
        </div>

        {/* Botones de acción */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={snap.status === 'checking' || snap.status === 'downloading'}
            onClick={() => void appUpdaterService.checkForUpdates()}
            className="h-9 px-4 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/90 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${snap.status === 'checking' ? 'animate-spin' : ''}`} />
            <span>Buscar</span>
          </button>

          {snap.status === 'available' && snap.alternateDownloadUrl && snap.alternateAssetLabel && (
            <button
              type="button"
              onClick={() => void appUpdaterService.openManualDownload(snap.alternateDownloadUrl)}
              className="h-9 px-3.5 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/85 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              title={`Descargar paquete alternativo (${snap.alternateAssetLabel}) para ${formatTargetPlatformLabel(snap.targetOs)}`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{snap.alternateAssetLabel}</span>
            </button>
          )}

          {(snap.status === 'available' || snap.status === 'failed') && desktop && (
            <button
              type="button"
              onClick={() => void appUpdaterService.openManualDownload()}
              className="h-9 px-3.5 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/85 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </button>
          )}

          {snap.status === 'available' && (
            <button
              type="button"
              onClick={() => void appUpdaterService.downloadUpdate()}
              className="h-9 px-4 rounded-full ios-pill-active text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {desktop ? <Download className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
              <span>{desktop ? 'Descargar actualización' : 'Descargar instalador'}</span>
            </button>
          )}

          {snap.status === 'ready_to_install' && (
            <button
              type="button"
              onClick={() => void appUpdaterService.installAndRestart()}
              className="h-9 px-4 rounded-full ios-pill-active text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Reiniciar e instalar</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
