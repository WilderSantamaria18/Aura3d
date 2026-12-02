import React, { useState, useEffect, useRef } from 'react';
import { UploadCloud, Disc3 } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';

interface UniversalDropZoneProps {
  onFilesDropped: (files: File[]) => void;
}

export const UniversalDropZone: React.FC<UniversalDropZoneProps> = ({ onFilesDropped }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [draggedCount, setDraggedCount] = useState<number>(1);
  const dragCounterRef = useRef(0);

  const setAutoNotification = usePlayerStore((s) => s.setAutoNotification);

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current += 1;

      if (e.dataTransfer?.items) {
        // Count audio items if possible
        const count = Array.from(e.dataTransfer.items).filter(
          (item) => item.kind === 'file'
        ).length;
        if (count > 0) {
          setDraggedCount(count);
        }
      }

      setIsDragging(true);
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current -= 1;
      if (dragCounterRef.current <= 0) {
        dragCounterRef.current = 0;
        setIsDragging(false);
      }
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);

      if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;

      const droppedFiles = Array.from(e.dataTransfer.files);
      const lrcFile = droppedFiles.find((file) => /\.lrc$/i.test(file.name));
      const validMediaFiles = droppedFiles.filter((file) => {
        return (
          file.type.startsWith('audio/') ||
          file.type.startsWith('video/') ||
          /\.(mp3|wav|ogg|flac|m4a|aac|opus|weba|wma|mp4|webm|mov)$/i.test(file.name)
        );
      });

      if (lrcFile) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
          const cur = usePlayerStore.getState().currentTrack;
          if (text && cur) {
            usePlayerStore.setState({ currentTrack: { ...cur, lrcContent: text } });
            setAutoNotification({
              id: Date.now(),
              type: 'success',
              message: `Letra cargada: ${lrcFile.name}`,
            });
          }
        };
        reader.readAsText(lrcFile);
      }

      if (validMediaFiles.length > 0) {
        onFilesDropped(validMediaFiles);
        setAutoNotification({
          id: Date.now(),
          type: 'success',
          message:
            validMediaFiles.length === 1
              ? `Pista cargada: ${validMediaFiles[0].name.replace(/\.[^/.]+$/, '')}`
              : `${validMediaFiles.length} archivos añadidos a la cola`,
        });
      } else if (!lrcFile) {
        setAutoNotification({
          id: Date.now(),
          type: 'warning',
          message: 'Formato no reconocido. Usa MP3, WAV, FLAC, OGG, M4A, MP4 o .LRC.',
        });
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onFilesDropped, setAutoNotification]);

  if (!isDragging) return null;

  return (
    <div className="fixed inset-0 z-[999] pointer-events-none flex items-center justify-center p-6 md:p-12 bg-black/75 animate-aura-backdrop">
      {/* Outer Optical Glass Drop Card */}
      <div className="relative w-full max-w-xl aspect-[16/10] sm:aspect-[16/9] rounded-[32px] glassify-surface border border-dashed border-white/35 flex flex-col items-center justify-center p-8 text-center animate-aura-modal">
        {/* Animated Central Icon */}
        <div className="relative mb-5 flex items-center justify-center">
          <div className="w-18 h-18 rounded-2xl liquify-card flex items-center justify-center text-white">
            {draggedCount > 1 ? (
              <Disc3 className="w-9 h-9 animate-spin motion-reduce:animate-none" style={{ animationDuration: '3s' }} />
            ) : (
              <UploadCloud className="w-9 h-9" />
            )}
          </div>
        </div>

        {/* Dynamic Editorial Title */}
        <h2 className="font-aesthetic text-2xl sm:text-3xl font-bold text-white tracking-tight">
          {draggedCount > 1
            ? `Suelta ${draggedCount} archivos aquí`
            : 'Suelta tu música, vídeo o .LRC'}
        </h2>

        <p className="font-editorial-serif italic text-white/65 text-base sm:text-lg mt-1.5 max-w-md">
          Reproducción directa con análisis de espectro y sincronización de letras.
        </p>

        {/* Supported Format Pills */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-5">
          {['MP3', 'WAV', 'FLAC', 'OGG', 'M4A', 'MP4', '.LRC'].map((fmt) => (
            <span
              key={fmt}
              className="liquify-badge px-2.5 py-0.5 rounded-full text-[10px] font-mono font-medium tracking-wider text-white/85"
            >
              {fmt}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export default UniversalDropZone;
