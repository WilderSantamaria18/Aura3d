import React from 'react';
import { Sparkles, Check, Zap, Radio, Activity, ArrowRight } from 'lucide-react';
import type { Track } from '../../types/audio';
import { camelotWheelService } from '../../services/camelotWheelService';

interface HarmonicTrackConnectorProps {
  prevTrack: Track;
  nextTrack: Track;
  index: number;
}

export const HarmonicTrackConnector: React.FC<HarmonicTrackConnectorProps> = ({
  prevTrack,
  nextTrack,
}) => {
  const comp = camelotWheelService.getCompatibility(prevTrack, nextTrack);

  const getThemeStyles = () => {
    switch (comp.badgeTheme) {
      case 'emerald':
        return {
          pill: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-200',
          dot: 'bg-emerald-400',
          line: 'from-emerald-500/30 via-emerald-400/20 to-transparent',
        };
      case 'cyan':
        return {
          pill: 'liquify-badge border-white/25 text-white/90',
          dot: 'bg-white/80',
          line: 'from-white/25 via-white/15 to-transparent',
        };
      case 'amber':
        return {
          pill: 'bg-amber-500/12 border-amber-400/30 text-amber-200',
          dot: 'bg-amber-400',
          line: 'from-amber-500/30 via-amber-400/20 to-transparent',
        };
      case 'purple':
        return {
          pill: 'liquify-badge border-white/20 text-white/80',
          dot: 'bg-white/70',
          line: 'from-white/20 via-white/10 to-transparent',
        };
      default:
        return {
          pill: 'liquify-badge border-white/12 text-white/60',
          dot: 'bg-white/40',
          line: 'from-white/10 via-white/5 to-transparent',
        };
    }
  };

  const theme = getThemeStyles();

  const renderIcon = () => {
    switch (comp.icon) {
      case 'sparkles':
        return <Sparkles className="w-3 h-3 text-emerald-300 animate-pulse" />;
      case 'zap':
        return <Zap className="w-3 h-3 text-amber-300" />;
      case 'check':
        return <Check className="w-3 h-3 text-white/85" />;
      case 'radio':
        return <Radio className="w-3 h-3 text-white/75" />;
      default:
        return <Activity className="w-3 h-3 text-white/50" />;
    }
  };

  const bpmDeltaText =
    comp.bpmDelta === 0
      ? '±0'
      : `${comp.bpmB >= comp.bpmA ? '+' : '-'}${comp.bpmDelta}`;

  return (
    <div className="relative flex items-center justify-center my-0.5 group/connector select-none">
      {/* Decorative connecting vertical line */}
      <div className="absolute inset-y-0 left-6 w-[1.5px] bg-gradient-to-b from-white/15 via-white/5 to-white/15 pointer-events-none" />

      {/* Pill Badge (no nested backdrop-blur inside PlaylistSidebar sheet) */}
      <div
        className={`relative z-10 flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono tracking-tight border transition-all duration-200 group-hover/connector:scale-[1.03] cursor-help ${theme.pill}`}
        title={`${comp.badgeLabel} • ${comp.badgeDetail}`}
      >
        <span className="flex items-center">{renderIcon()}</span>

        {/* Harmonic flow label */}
        <span className="font-semibold">{comp.keyA}</span>
        <ArrowRight className="w-2.5 h-2.5 opacity-60" />
        <span className="font-semibold">{comp.keyB}</span>

        {/* BPM delta indicator */}
        <span className="text-white/30">•</span>
        <span className="tabular-nums font-medium text-[10px] opacity-90">
          {bpmDeltaText} BPM
        </span>

        {/* Perfect tag if harmonic score >= 90 */}
        {comp.compatibilityLevel === 'perfect' && (
          <span className="ml-0.5 text-emerald-300 font-bold text-[10px]">✓</span>
        )}
      </div>
    </div>
  );
};

export default HarmonicTrackConnector;
