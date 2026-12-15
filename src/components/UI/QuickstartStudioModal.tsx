import React, { useState, useEffect } from 'react';
import { Sparkles, AlignLeft, Droplets, ArrowRight, ListMusic, Radio, Command } from 'lucide-react';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';
import { usePlayerStore } from '../../stores/playerStore';

const STAGE_CHOICES = [
  {
    id: 'blob' as const,
    name: 'Rainbow Void',
    desc: 'Núcleo circular reactivo con geometría paramétrica',
    icon: Sparkles,
  },
  {
    id: 'lyrics_stage' as const,
    name: 'Letras Líquidas',
    desc: 'Escenario editorial de letras sincronizadas en pantalla completa',
    icon: AlignLeft,
  },
  {
    id: 'liquid_glass' as const,
    name: 'Cristal Líquido',
    desc: 'Portada en vidrio óptico con aro espectral',
    icon: Droplets,
  },
];

export const QuickstartStudioModal: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const setVisualizerMode = usePlayerStore((s) => s.setVisualizerMode);
  const currentVisualizer = usePlayerStore((s) => s.visualizerMode);
  const setSidebarOpen = usePlayerStore((s) => s.setSidebarOpen);

  useEffect(() => {
    const hasSeenOnboarding = localStorage.getItem('aura3d_studio_onboarded_v1');
    if (!hasSeenOnboarding) {
      const timer = setTimeout(() => setIsOpen(true), 900);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleComplete = (openLibrary = false) => {
    localStorage.setItem('aura3d_studio_onboarded_v1', 'true');
    setIsOpen(false);
    if (openLibrary) setSidebarOpen(true);
  };

  if (!isOpen) return null;

  return (
    <StudioModal
      isOpen={isOpen}
      onClose={() => handleComplete(false)}
      title="Aura3D Studio"
      subtitle="Elige tu escenario inicial y empieza a escuchar"
      maxWidth="lg"
    >
      <div className="space-y-5 text-white">
        {/* Selector directo de escenario */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
            Escenario visual
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {STAGE_CHOICES.map((stage) => {
              const Icon = stage.icon;
              const selected = currentVisualizer === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setVisualizerMode(stage.id)}
                  className={`p-3 rounded-2xl text-left flex flex-col gap-2 transition-all cursor-pointer ios-press ${
                    selected
                      ? 'ios-pill-active'
                      : 'ios-glass-tile text-white/85 hover:text-white'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      selected ? 'bg-[#05080f]/10 text-[#05080f]' : 'bg-white/[0.08] text-white/85'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-aesthetic text-[13.5px] font-bold leading-tight">
                      {stage.name}
                    </div>
                    <p
                      className={`text-[11px] leading-snug mt-0.5 ${
                        selected ? 'text-[#05080f]/70' : 'text-white/50'
                      }`}
                    >
                      {stage.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tres referencias prácticas en filas limpias (sin tarjetas anidadas) */}
        <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
          <div className="py-2.5 flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2.5 text-white/85">
              <ListMusic className="w-4 h-4 text-white/60 shrink-0" />
              <span>Arrastra archivos FLAC, WAV o MP3 en cualquier punto</span>
            </span>
            <kbd className="font-mono text-[10.5px] text-white/55 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] shrink-0">
              B
            </kbd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2.5 text-white/85">
              <Radio className="w-4 h-4 text-white/60 shrink-0" />
              <span>Conecta tu cuenta de Spotify o YouTube y Sala Jam desde Fuentes</span>
            </span>
            <kbd className="font-mono text-[10.5px] text-white/55 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] shrink-0">
              C
            </kbd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2.5 text-white/85">
              <Command className="w-4 h-4 text-white/60 shrink-0" />
              <span>Abre la paleta rápida de comandos y controles DSP</span>
            </span>
            <kbd className="font-mono text-[10.5px] text-white/55 px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] shrink-0">
              ⌘K
            </kbd>
          </div>
        </div>

        {/* Acciones */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <StudioButton variant="secondary" size="sm" onClick={() => handleComplete(true)}>
            Abrir biblioteca
          </StudioButton>
          <StudioButton
            variant="primary"
            size="md"
            onClick={() => handleComplete(false)}
            icon={<ArrowRight className="w-4 h-4" />}
          >
            Entrar al estudio
          </StudioButton>
        </div>
      </div>
    </StudioModal>
  );
};

export default QuickstartStudioModal;
