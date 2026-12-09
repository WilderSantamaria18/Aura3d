import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Sliders,
  RotateCcw,
  Volume2,
  VolumeX,
  Save,
  Trash2,
  Sparkles,
  MicOff,
  FastForward,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { StorageService } from '../../services/storageService';
import { AudioEngine } from '../../services/audioEngine';
import {
  audioOutputProfiles,
  type CustomEqPreset,
} from '../../services/audioOutputProfiles';
import { skipSilenceService } from '../../services/skipSilenceService';
import {
  effectPresetsService,
  matchesEffectPreset,
  type DspEffectPreset,
} from '../../services/effectPresetsService';
import type { LoudnessNormMode } from '../../services/loudnessNormalizationService';
import { useShallow } from 'zustand/react/shallow';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { LoudnessMeterCard } from './LoudnessMeterCard';
import type { ReverbPreset, MasteringLimiterPreset } from '../../types/audio';

interface EQPreset {
  id: string;
  name: string;
  tag: string;
  gains: number[];
}

const MASTERING_PRESETS: { id: MasteringLimiterPreset; label: string; desc: string }[] = [
  { id: 'off', label: 'Bypass', desc: 'Sin compresión' },
  { id: 'smart_loudness', label: 'Nivelador AGC', desc: 'RMS balanceado sin saltos' },
  { id: 'punchy_club', label: 'Club Punch', desc: 'Pegada dinámica y graves definidos' },
  { id: 'warm_tape', label: 'Warm Tape', desc: 'Calor analógico y saturación sutil' },
  { id: 'vocal_clarity', label: 'Vocal Clarity', desc: 'Presencia acústica y voces claras' },
];

const REVERB_SPACES: { id: ReverbPreset; label: string; desc: string }[] = [
  { id: 'off', label: 'Directo', desc: 'Bypass / Sin espacio' },
  { id: 'studio', label: 'Studio Booth', desc: 'Acústica seca y controlada' },
  { id: 'club', label: 'Jazz Club', desc: 'Calidez y rebotes de madera' },
  { id: 'concert', label: 'Concert Hall', desc: 'Amplitud sinfónica' },
  { id: 'cathedral', label: 'Cathedral / Void', desc: 'Caída etérea monumental' },
];

const EQ_PRESETS: EQPreset[] = [
  {
    id: 'flat',
    name: 'Plano / Neutral',
    tag: 'STUDIO',
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'bass',
    name: 'Bass Boost / 808',
    tag: 'GRAVES',
    gains: [9, 7.5, 5, 2.5, 0, 0, 0, 1, 2, 2.5],
  },
  {
    id: 'club',
    name: 'Club / EDM / Rave',
    tag: 'DANCE',
    gains: [6.5, 5.5, 3, 0, -1.5, 2, 4.5, 6, 7, 7.5],
  },
  {
    id: 'hiphop',
    name: 'Hip Hop & Trap',
    tag: 'URBANO',
    gains: [8, 6.5, 4, 1, -1, 1, 3, 4.5, 5.5, 6],
  },
  {
    id: 'rock',
    name: 'Rock / Metal',
    tag: 'ENERGÍA',
    gains: [5, 3.5, 1, -1, -2, 1, 3.5, 5, 6, 6],
  },
  {
    id: 'pop',
    name: 'Pop / Acústico',
    tag: 'CLARO',
    gains: [-1.5, 1.5, 4, 4.5, 3, 0, 2, 4, 4.5, 4.5],
  },
  {
    id: 'vocal',
    name: 'Voces & Presencia',
    tag: 'VOCAL',
    gains: [-3, -2, 0, 3.5, 6, 6, 4.5, 2, 0.5, -1],
  },
  {
    id: 'treble',
    name: 'Treble Boost / Aire',
    tag: 'BRILLO',
    gains: [-2, -1, 0, 0, 1, 2.5, 5, 7.5, 9, 10],
  },
  {
    id: 'lofi',
    name: 'Lofi / Warm Vinyl',
    tag: 'VINTAGE',
    gains: [3, 4, 2, 0, -1, -2, -3, -4.5, -6, -8],
  },
  {
    id: 'jazz',
    name: 'Jazz & Cálido',
    tag: 'SUAVE',
    gains: [4, 3, 1.5, 2, -1.5, -1.5, 0, 2, 3.5, 4],
  },
  {
    id: 'gaming',
    name: 'Gaming & Pasos',
    tag: 'ESPACIAL',
    gains: [-3, -2, -1, 1, 3.5, 5, 6, 4.5, 3, 2],
  },
  {
    id: 'synthwave',
    name: 'Synthwave / Retro',
    tag: 'CYBER',
    gains: [6, 5, 2.5, 0, -1.5, 2, 4.5, 6, 7, 7.5],
  },
];

const BAND_CATEGORIES = [
  { id: 0, tag: 'SUB', color: '#a855f7' },
  { id: 1, tag: 'SUB', color: '#8b5cf6' },
  { id: 2, tag: 'BASS', color: '#06b6d4' },
  { id: 3, tag: 'BASS', color: '#0ea5e9' },
  { id: 4, tag: 'MID', color: '#10b981' },
  { id: 5, tag: 'MID', color: '#22c55e' },
  { id: 6, tag: 'MID', color: '#eab308' },
  { id: 7, tag: 'HIGH', color: '#f97316' },
  { id: 8, tag: 'HIGH', color: '#f43f5e' },
  { id: 9, tag: 'AIR', color: '#38bdf8' },
];

const NOTE_HINTS = [
  'Sub C1',
  'Punch C2',
  'Warmth B2',
  'Body B3',
  'Mid B4',
  'Vocal B5',
  'Attack B6',
  'Def B7',
  'Bright B8',
  'Air B9',
];

export const EqualizerModal: React.FC = () => {
  const isEqualizerOpen = usePlayerStore((s) => s.isEqualizerOpen);
  if (!isEqualizerOpen) return null;
  return <EqualizerModalContent />;
};

const EqualizerModalContent: React.FC = () => {
  const {
    isEqualizerOpen,
    setEqualizerOpen,
    eqBands,
    setEqBandGain,
    isLucid,
    lucidTheme,
    lucidPrimaryColor,
    reverbPreset,
    setReverbPreset,
    isCrossfadeActive,
    toggleCrossfade,
    masteringPreset,
    setMasteringPreset,
    isLoudnessNormalizationActive,
    toggleLoudnessNormalization,
    is8DAudioActive,
    toggle8DAudio,
    eightDSpeed,
    set8DSpeed,
    vocalMode,
    setVocalMode,
    currentTrack,
    queue,
    queueIndex,
    nextTrack,
  } = usePlayerStore(
    useShallow((s) => ({
      isEqualizerOpen: s.isEqualizerOpen,
      setEqualizerOpen: s.setEqualizerOpen,
      eqBands: s.eqBands,
      setEqBandGain: s.setEqBandGain,
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      lucidPrimaryColor: s.lucidPrimaryColor,
      reverbPreset: s.reverbPreset,
      setReverbPreset: s.setReverbPreset,
      isCrossfadeActive: s.isCrossfadeActive,
      toggleCrossfade: s.toggleCrossfade,
      masteringPreset: s.masteringPreset,
      setMasteringPreset: s.setMasteringPreset,
      isLoudnessNormalizationActive: s.isLoudnessNormalizationActive,
      toggleLoudnessNormalization: s.toggleLoudnessNormalization,
      is8DAudioActive: s.is8DAudioActive,
      toggle8DAudio: s.toggle8DAudio,
      eightDSpeed: s.eightDSpeed,
      set8DSpeed: s.set8DSpeed,
      vocalMode: s.vocalMode,
      setVocalMode: s.setVocalMode,
      currentTrack: s.currentTrack,
      queue: s.queue,
      queueIndex: s.queueIndex,
      nextTrack: s.nextTrack,
    }))
  );

  const [djCrossfader, setDjCrossfader] = useState<number>(0);
  const deckBTrack =
    queue.length > 0 && queueIndex >= 0 && queueIndex + 1 < queue.length
      ? queue[queueIndex + 1]
      : null;

  const handleDjCrossfadeSlide = (val: number) => {
    setDjCrossfader(val);
    const factor = Math.cos((val / 100) * (Math.PI / 2));
    AudioEngine.getInstance().setCrossfadePreviewGain(factor);
    window.dispatchEvent(new CustomEvent('aura:dj-crossfader-gain', { detail: { factor } }));
  };

  const commitDjTransitionToDeckB = () => {
    if (!deckBTrack) {
      handleDjCrossfadeSlide(0);
      return;
    }
    if (!isCrossfadeActive) toggleCrossfade();
    nextTrack();
    setDjCrossfader(0);
    AudioEngine.getInstance().fadeInFromSilence(2.6);
  };

  const [activePresetId, setActivePresetId] = useState<string>(() => StorageService.getActiveEqPresetId());
  const [isBypassed, setIsBypassed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'eq' | 'fx'>('eq');
  const [customPresets, setCustomPresets] = useState<CustomEqPreset[]>(() => audioOutputProfiles.getState().customPresets);
  const [newPresetName, setNewPresetName] = useState<string>('');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [preservePitch, setPreservePitch] = useState<boolean>(true);
  const [activeFxPreset, setActiveFxPreset] = useState<'normal' | 'slowed' | 'nightcore' | 'vaporwave'>('normal');
  const [skipSilenceEnabled, setSkipSilenceEnabled] = useState<boolean>(() => skipSilenceService.isEnabled());
  const [customFxPresets, setCustomFxPresets] = useState<DspEffectPreset[]>(() =>
    effectPresetsService.getCustom()
  );
  const [newFxPresetName, setNewFxPresetName] = useState<string>('');
  const previousGainsRef = useRef<number[]>(eqBands.map((b) => b.gain));
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const u1 = skipSilenceService.subscribe(() => {
      setSkipSilenceEnabled(skipSilenceService.isEnabled());
    });
    const u2 = effectPresetsService.subscribe(() => {
      setCustomFxPresets(effectPresetsService.getCustom());
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  const applySquareFxPreset = (preset: 'normal' | 'slowed' | 'nightcore' | 'vaporwave') => {
    setActiveFxPreset(preset);
    const engine = AudioEngine.getInstance();
    if (preset === 'normal') {
      setPlaybackSpeed(1.0);
      setPreservePitch(true);
      engine.setSpeedAndPitch(1.0, true);
      setReverbPreset('off');
    } else if (preset === 'slowed') {
      setPlaybackSpeed(0.84);
      setPreservePitch(false);
      engine.setSpeedAndPitch(0.84, false);
      setReverbPreset('cathedral');
    } else if (preset === 'nightcore') {
      setPlaybackSpeed(1.22);
      setPreservePitch(false);
      engine.setSpeedAndPitch(1.22, false);
      setReverbPreset('off');
    } else if (preset === 'vaporwave') {
      setPlaybackSpeed(0.78);
      setPreservePitch(false);
      engine.setSpeedAndPitch(0.78, false);
      setReverbPreset('concert');
    }
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setPlaybackSpeed(nextSpeed);
    setActiveFxPreset(nextSpeed === 1 ? 'normal' : activeFxPreset);
    AudioEngine.getInstance().setSpeedAndPitch(nextSpeed, preservePitch);
  };

  const handleTogglePreservePitch = () => {
    const next = !preservePitch;
    setPreservePitch(next);
    AudioEngine.getInstance().setSpeedAndPitch(playbackSpeed, next);
  };

  useEffect(() => {
    if (isBypassed) return;
    const activeOut = audioOutputProfiles.getState().activeOutput;
    audioOutputProfiles.saveOutputEq(
      activeOut,
      eqBands.map((b) => b.gain)
    );
  }, [eqBands, isBypassed]);

  const handleSaveCustomPreset = () => {
    const clean = newPresetName.trim();
    if (!clean) return;
    const nextList = audioOutputProfiles.addCustomPreset(
      clean,
      eqBands.map((b) => b.gain)
    );
    setCustomPresets(nextList);
    setNewPresetName('');
    if (nextList[0]) {
      setActivePresetId(nextList[0].id);
      StorageService.saveActiveEqPresetId(nextList[0].id);
    }
  };

  const handleApplyCustomPreset = (preset: CustomEqPreset) => {
    if (isBypassed) setIsBypassed(false);
    setActivePresetId(preset.id);
    StorageService.saveActiveEqPresetId(preset.id);
    eqBands.forEach((band, idx) => {
      setEqBandGain(band.id, preset.gains[idx] ?? 0);
    });
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets(audioOutputProfiles.removeCustomPreset(id));
  };

  const activeColor = isLucid ? (lucidPrimaryColor || lucidTheme.primary || '#00e5ff') : '#ffffff';

  const handleApplyPreset = (preset: EQPreset) => {
    if (isBypassed) setIsBypassed(false);
    setActivePresetId(preset.id);
    StorageService.saveActiveEqPresetId(preset.id);
    eqBands.forEach((band, idx) => {
      setEqBandGain(band.id, preset.gains[idx] ?? 0);
    });
  };

  const handleReset = () => {
    if (isBypassed) setIsBypassed(false);
    setActivePresetId('flat');
    StorageService.saveActiveEqPresetId('flat');
    eqBands.forEach((band) => {
      setEqBandGain(band.id, 0);
    });
  };

  const handleToggleBypass = () => {
    if (!isBypassed) {
      previousGainsRef.current = eqBands.map((b) => b.gain);
      eqBands.forEach((b) => setEqBandGain(b.id, 0));
      setIsBypassed(true);
    } else {
      eqBands.forEach((b, idx) => {
        setEqBandGain(b.id, previousGainsRef.current[idx] ?? 0);
      });
      setIsBypassed(false);
    }
  };

  // ── FabFilter Pro-Q Style Interactive Graph with Live FFT Spectrum & Draggable Nodes ──
  const [hoveredBandIdx, setHoveredBandIdx] = useState<number | null>(null);
  const [draggingBandIdx, setDraggingBandIdx] = useState<number | null>(null);
  const [tooltipInfo, setTooltipInfo] = useState<{ x: number; y: number; text: string } | null>(null);

  // Continuous animation loop for real-time FFT spectrum background
  useEffect(() => {
    let animId: number;

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) {
        animId = requestAnimationFrame(render);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = canvas.parentElement?.clientWidth || 600;
      const H = 145;

      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const marginL = 38;
      const availW = W - marginL - 16;

      // 1. Grid & dB Reference Lines (+12, +6, 0, -6, -12)
      const dbSteps = [12, 6, 0, -6, -12];
      dbSteps.forEach((db) => {
        const y = H / 2 - (db / 12) * (H * 0.40);
        ctx.strokeStyle = db === 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = db === 0 ? 1.2 : 0.8;
        ctx.setLineDash(db === 0 ? [] : [2, 4]);

        ctx.beginPath();
        ctx.moveTo(marginL, y);
        ctx.lineTo(W - 12, y);
        ctx.stroke();

        ctx.fillStyle = db === 0 ? 'rgba(255, 255, 255, 0.65)' : 'rgba(255, 255, 255, 0.35)';
        ctx.font = '8px monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, marginL - 6, y);
      });
      ctx.setLineDash([]);

      // 2. Frequency Gridlines and Reference Labels at bottom
      eqBands.forEach((band, idx) => {
        const x = marginL + (idx / (eqBands.length - 1)) * availW;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(x, 8);
        ctx.lineTo(x, H - 18);
        ctx.stroke();

        ctx.fillStyle = hoveredBandIdx === idx || draggingBandIdx === idx ? '#ffffff' : 'rgba(255, 255, 255, 0.38)';
        ctx.font = "8px 'JetBrains Mono', monospace";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(band.label, x, H - 3);
      });
      ctx.setLineDash([]);

      // 3. Real-time RTA FFT Spectrum (Analyzer Background)
      const freqData = AudioEngine.getInstance().getFrequencyData();
      if (freqData && freqData.raw && freqData.raw.length > 0) {
        const raw = freqData.raw;
        const binCount = Math.min(64, raw.length);
        const specWidth = availW / binCount;

        const specGrad = ctx.createLinearGradient(0, H - 16, 0, 0);
        if (isLucid) {
          specGrad.addColorStop(0, `${activeColor}04`);
          specGrad.addColorStop(0.7, `${activeColor}18`);
          specGrad.addColorStop(1, `${activeColor}30`);
        } else {
          specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.02)');
          specGrad.addColorStop(0.7, 'rgba(0, 240, 255, 0.10)');
          specGrad.addColorStop(1, 'rgba(0, 240, 255, 0.22)');
        }

        ctx.fillStyle = specGrad;
        ctx.beginPath();
        ctx.moveTo(marginL, H - 16);

        for (let i = 0; i < binCount; i++) {
          const val = raw[Math.floor((i / binCount) * (raw.length * 0.7))] / 255;
          const barX = marginL + i * specWidth;
          const barY = H - 16 - val * (H * 0.70);
          ctx.lineTo(barX, barY);
        }
        ctx.lineTo(marginL + availW, H - 16);
        ctx.closePath();
        ctx.fill();
      }

      // 4. Spline points for the 10 bands
      const points: { x: number; y: number; gain: number; bandIdx: number }[] = [];
      eqBands.forEach((band, idx) => {
        const x = marginL + (idx / (eqBands.length - 1)) * availW;
        const gain = isBypassed ? 0 : band.gain;
        const y = H / 2 - (gain / 12) * (H * 0.40);
        points.push({ x, y, gain, bandIdx: idx });
      });

      if (points.length >= 2) {
        // Volumetric gradient area under Bézier curve
        const fillGrad = ctx.createLinearGradient(0, 0, 0, H);
        if (isLucid) {
          fillGrad.addColorStop(0, `${activeColor}30`);
          fillGrad.addColorStop(0.5, `${activeColor}10`);
          fillGrad.addColorStop(1, 'transparent');
        } else {
          fillGrad.addColorStop(0, 'rgba(0, 240, 255, 0.25)');
          fillGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.07)');
          fillGrad.addColorStop(1, 'transparent');
        }

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 0; i < points.length - 1; i++) {
          const p0 = points[i === 0 ? 0 : i - 1];
          const p1 = points[i];
          const p2 = points[i + 1];
          const p3 = points[i + 2 >= points.length ? points.length - 1 : i + 2];

          const cp1x = p1.x + (p2.x - p0.x) / 6;
          const cp1y = p1.y + (p2.y - p0.y) / 6;
          const cp2x = p2.x - (p3.x - p1.x) / 6;
          const cp2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
        ctx.lineTo(points[points.length - 1].x, H / 2);
        ctx.lineTo(points[0].x, H / 2);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // ── Pass 1: Luminous Neon Bloom Halo ──
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 0; i < points.length - 1; i++) {
          const p0 = points[i === 0 ? 0 : i - 1];
          const p1 = points[i];
          const p2 = points[i + 1];
          const p3 = points[i + 2 >= points.length ? points.length - 1 : i + 2];

          const cp1x = p1.x + (p2.x - p0.x) / 6;
          const cp1y = p1.y + (p2.y - p0.y) / 6;
          const cp2x = p2.x - (p3.x - p1.x) / 6;
          const cp2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
        ctx.shadowColor = isLucid ? activeColor : '#00e5ff';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = isLucid ? activeColor : '#00e5ff';
        ctx.lineWidth = 3.6;
        ctx.stroke();
        ctx.restore();

        // ── Pass 2: Laser Core Line ──
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 0; i < points.length - 1; i++) {
          const p0 = points[i === 0 ? 0 : i - 1];
          const p1 = points[i];
          const p2 = points[i + 1];
          const p3 = points[i + 2 >= points.length ? points.length - 1 : i + 2];

          const cp1x = p1.x + (p2.x - p0.x) / 6;
          const cp1y = p1.y + (p2.y - p0.y) / 6;
          const cp2x = p2.x - (p3.x - p1.x) / 6;
          const cp2y = p2.y - (p3.y - p1.y) / 6;
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
        }
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();

        // 5. Interactive Chromatic Nodes for each band
        points.forEach((p, idx) => {
          const isTargeted = hoveredBandIdx === idx || draggingBandIdx === idx;
          const cat = BAND_CATEGORIES[idx] || { color: '#00f0ff' };
          const isAtZero = Math.abs(p.gain) < 0.25;

          // Outer halo / magnetic snap ring
          if (isTargeted || isAtZero) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, isTargeted ? 9 : 6, 0, Math.PI * 2);
            ctx.fillStyle = isAtZero ? 'rgba(52, 199, 89, 0.25)' : `${cat.color}35`;
            ctx.fill();
            if (isTargeted) {
              ctx.strokeStyle = isAtZero ? '#34c759' : cat.color;
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }

          // Node pip
          ctx.beginPath();
          ctx.arc(p.x, p.y, isTargeted ? 5.2 : 3.8, 0, Math.PI * 2);
          ctx.fillStyle = isTargeted ? '#ffffff' : cat.color;
          ctx.fill();
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        });
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [eqBands, isLucid, activeColor, isBypassed, hoveredBandIdx, draggingBandIdx, activeTab]);

  // Pointer Drag Handlers on Canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || isBypassed) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const marginL = 38;
    const availW = rect.width - marginL - 16;

    let closestIdx = -1;
    let minDist = 22;

    eqBands.forEach((band, idx) => {
      const bx = marginL + (idx / (eqBands.length - 1)) * availW;
      const by = rect.height / 2 - (band.gain / 12) * (rect.height * 0.42);
      const dist = Math.hypot(x - bx, y - by);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = idx;
      }
    });

    if (closestIdx !== -1) {
      setDraggingBandIdx(closestIdx);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const marginL = 38;
    const availW = rect.width - marginL - 16;

    if (draggingBandIdx !== null) {
      // Soporte para trazo libre / pintura de curvas cruzando bandas
      const targetBandIdx = Math.max(
        0,
        Math.min(eqBands.length - 1, Math.round(((x - marginL) / availW) * (eqBands.length - 1)))
      );
      const H = rect.height;
      const normY = (H / 2 - y) / (H * 0.40);
      let newGain = Math.min(12, Math.max(-12, Math.round(normY * 12 * 2) / 2));
      // Snap magnético al cruzar el umbral de 0dB
      if (Math.abs(normY * 12) < 0.38) {
        newGain = 0;
      }
      const band = eqBands[targetBandIdx];
      if (band) {
        setEqBandGain(band.id, newGain);
        setActivePresetId('custom');
        StorageService.saveActiveEqPresetId('custom');
        const noteHint = NOTE_HINTS[targetBandIdx] || '';
        setTooltipInfo({
          x: marginL + (targetBandIdx / (eqBands.length - 1)) * availW,
          y: Math.max(10, y - 28),
          text: `${band.label} (${noteHint}): ${newGain > 0 ? '+' : ''}${newGain.toFixed(1)} dB`,
        });
      }
      return;
    }

    // Hover detection
    let closestIdx: number | null = null;
    let minDist = 20;

    eqBands.forEach((band, idx) => {
      const bx = marginL + (idx / (eqBands.length - 1)) * availW;
      const by = rect.height / 2 - (band.gain / 12) * (rect.height * 0.42);
      const dist = Math.hypot(x - bx, y - by);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = idx;
      }
    });

    setHoveredBandIdx(closestIdx);
    if (closestIdx !== null) {
      const band = eqBands[closestIdx];
      const noteHint = NOTE_HINTS[closestIdx] || '';
      setTooltipInfo({
        x,
        y: Math.max(10, y - 28),
        text: `${band.label} (${noteHint}): ${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`,
      });
    } else {
      setTooltipInfo(null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingBandIdx !== null) {
      setDraggingBandIdx(null);
      setTooltipInfo(null);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // pointer capture fallback
      }
    }
  };

  const handleCanvasDoubleClick = (_e: React.MouseEvent<HTMLCanvasElement>) => {
    if (hoveredBandIdx !== null) {
      const band = eqBands[hoveredBandIdx];
      if (band) {
        setEqBandGain(band.id, 0);
      }
    }
  };


  const [loudnessNormMode, setLoudnessNormMode] = useState<LoudnessNormMode>(() =>
    AudioEngine.getInstance().getLoudnessNormMode()
  );
  const [karaokeDial, setKaraokeDial] = useState<number>(() =>
    Math.round(AudioEngine.getInstance().getVocalSuppression() * 100)
  );
  const [reverbMixPct, setReverbMixPct] = useState<number>(() =>
    Math.round(AudioEngine.getInstance().getReverbMix() * 100)
  );
  const loudnessStats = AudioEngine.getInstance().getLoudnessStats();

  const handleLoudnessNormChange = (mode: LoudnessNormMode) => {
    setLoudnessNormMode(mode);
    AudioEngine.getInstance().setLoudnessNormMode(mode);
  };

  const handleKaraokeDialChange = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setKaraokeDial(clamped);
    AudioEngine.getInstance().setVocalSuppression(clamped / 100);
    if (clamped === 0 && vocalMode === 'karaoke') {
      setVocalMode('off');
    } else if (clamped > 4 && vocalMode !== 'karaoke') {
      setVocalMode('karaoke');
    }
  };

  const handleReverbMixChange = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setReverbMixPct(clamped);
    if (reverbPreset === 'off' && clamped > 0) {
      setReverbPreset('studio');
    }
    AudioEngine.getInstance().setReverbMix(clamped / 100);
  };

  const isExternalRemoteSource = Boolean(
    currentTrack &&
      (currentTrack.sourceType === 'spotify' ||
        (currentTrack.sourceType === 'youtube' && currentTrack.isIframePlayback))
  );

  if (!isEqualizerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 pointer-events-auto select-none font-display animate-aura-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setEqualizerOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="eq-dialog-title"
    >
      <div
        className="w-full max-w-[680px] ios-glass-chrome liquify-refract rounded-t-[28px] sm:rounded-[28px] relative flex flex-col max-h-[88dvh] sm:max-h-[86vh] overflow-hidden animate-aura-modal shadow-[0_32px_84px_-12px_rgba(0,0,0,0.88)]"
        style={{
          fontFeatureSettings: "'ss01', 'cv01'",
          borderColor: isLucid ? `${activeColor}45` : 'rgba(255, 255, 255, 0.16)',
        }}
      >
        {/* Brillo especular superior Liquid Glass */}
        <div
          className="absolute top-0 inset-x-10 h-px pointer-events-none"
          style={{
            background: isLucid
              ? `linear-gradient(to right, transparent, ${activeColor}99, transparent)`
              : 'linear-gradient(to right, transparent, rgba(255,255,255,0.45), transparent)',
          }}
        />

        {/* ── Header compacto y consistente con el resto de Aura3D ── */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-full bg-white/[0.07] border border-white/[0.12] flex items-center justify-center shrink-0"
                style={{ color: activeColor }}
              >
                <Sliders className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="eq-dialog-title" className="font-aesthetic text-white text-[17px] leading-tight truncate">
                  Ecualizador y Efectos
                </h2>
                <p className="font-editorial-serif italic text-[13.5px] text-white/60 truncate">
                  {isBypassed ? 'Modo Bypass (0 dB)' : '10 bandas DSP · Efectos y Crossfader DJ'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleToggleBypass}
                aria-pressed={isBypassed}
                className={`h-8 px-3 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border transition-all cursor-pointer ${
                  isBypassed
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/35'
                    : 'bg-white/[0.07] text-white/90 border-white/[0.12] hover:bg-white/[0.14]'
                }`}
              >
                {isBypassed ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{isBypassed ? 'Bypass' : 'Activo'}</span>
              </button>

              <button
                type="button"
                onClick={() => setEqualizerOpen(false)}
                className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.12] text-white/75 hover:text-white hover:bg-white/[0.14] flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Cerrar ecualizador"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2 Pestañas puras de audio */}
          <IOSSegmentedControl
            options={[
              { id: 'eq', label: 'Ecualizador' },
              { id: 'fx', label: 'Efectos' },
            ]}
            value={activeTab}
            onChange={setActiveTab}
            layoutId="eq-main-tabs"
            ariaLabel="Secciones del ecualizador"
            className="w-full"
          />
        </div>

        {/* ── Contenido de la pestaña activa ── */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 liquid-glass-scrollbar">
          {/* Indicador claro de alcance DSP según la fuente activa (visible en EQ y Efectos) */}
          {isExternalRemoteSource && (
            <div className="rounded-[18px] bg-white/[0.04] border border-white/[0.09] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-white/90">
                  {currentTrack?.sourceType === 'spotify'
                    ? 'Reproduciendo mediante Spotify Connect'
                    : 'Reproduciendo en reproductor oficial de YouTube'}
                </p>
                <p className="font-editorial-serif italic text-[12.5px] text-white/60 mt-0.5">
                  El EQ de 10 bandas, Reverb, Karaoke y Normalización LUFS se aplican al audio local, radio y streams directos Web Audio.
                </p>
              </div>
              <span className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/[0.1] text-white/75 shrink-0">
                {currentTrack?.sourceType === 'spotify' ? 'REMOTE' : 'IFRAME'}
              </span>
            </div>
          )}

          {/* ── TAB 1: ECUALIZADOR (Curva + Presets + 10 Faders limpios) ── */}
          {activeTab === 'eq' && (
            <>
              {/* Curva interactiva limpia */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-2.5 relative overflow-hidden">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  onDoubleClick={handleCanvasDoubleClick}
                  className="w-full block rounded-[14px] cursor-crosshair touch-none select-none"
                  aria-label="Gráfica interactiva de ecualización"
                />
                {tooltipInfo && (
                  <div
                    className="absolute pointer-events-none px-2.5 py-1 rounded-full bg-black/90 border border-white/20 text-[10px] font-mono shadow-xl -translate-x-1/2 z-20 whitespace-nowrap"
                    style={{ left: `${tooltipInfo.x}px`, top: `${tooltipInfo.y}px`, color: activeColor }}
                  >
                    {tooltipInfo.text}
                  </div>
                )}
              </div>

              {/* Presets rápidos en fila compacta + Reset */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-white/75">Presets</span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 text-[11px] text-white/60 hover:text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset 0 dB
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {EQ_PRESETS.slice(0, 8).map((preset) => {
                    const selected = activePresetId === preset.id && !isBypassed;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className={`h-8 px-3 rounded-full text-[11px] font-medium transition-all cursor-pointer border ${
                          selected
                            ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                            : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11] hover:text-white'
                        }`}
                      >
                        {preset.name.split('/')[0].trim()}
                      </button>
                    );
                  })}

                  {customPresets.map((preset) => {
                    const selected = activePresetId === preset.id && !isBypassed;
                    return (
                      <div
                        key={preset.id}
                        className={`inline-flex items-center gap-1 h-8 pl-3 pr-1.5 rounded-full text-[11px] border transition-all ${
                          selected
                            ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                            : 'bg-white/[0.06] text-white/80 border-white/[0.12]'
                        }`}
                      >
                        <button type="button" onClick={() => handleApplyCustomPreset(preset)} className="cursor-pointer">
                          {preset.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomPreset(preset.id)}
                          className="p-0.5 rounded-full opacity-60 hover:opacity-100 cursor-pointer"
                          aria-label={`Eliminar preset ${preset.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 10 Faders verticales limpios (sin ruido de botones +/-) */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-3">
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-y-3 divide-x divide-white/[0.05]">
                  {eqBands.map((band, idx) => {
                    const cat = BAND_CATEGORIES[idx] || { color: activeColor };
                    return (
                      <div key={band.id} className="flex flex-col items-center px-1">
                        <span className="text-[10px] font-mono tabular-nums text-white/85">
                          {band.gain > 0 ? `+${band.gain.toFixed(0)}` : band.gain.toFixed(0)}
                        </span>

                        <div className="h-28 flex items-center justify-center my-1.5 relative w-full">
                          <div className="absolute w-1.5 h-24 rounded-full bg-white/[0.08] overflow-hidden pointer-events-none">
                            <div
                              className="absolute w-full rounded-full transition-all duration-150"
                              style={{
                                top: band.gain >= 0 ? `${50 - (band.gain / 12) * 50}%` : '50%',
                                bottom: band.gain < 0 ? `${50 - (Math.abs(band.gain) / 12) * 50}%` : '50%',
                                height: `${(Math.abs(band.gain) / 12) * 50}%`,
                                background:
                                  band.gain > 0
                                    ? `linear-gradient(to top, ${cat.color || activeColor}, #ffffff)`
                                    : `linear-gradient(to bottom, ${cat.color || activeColor}99, rgba(59,130,246,0.8))`,
                              }}
                            />
                          </div>
                          <div className="absolute w-3.5 h-px bg-white/30 pointer-events-none" />
                          <input
                            type="range"
                            min="-12"
                            max="12"
                            step="0.5"
                            value={band.gain}
                            disabled={isBypassed}
                            aria-label={`Banda ${band.label}`}
                            onChange={(e) => {
                              setEqBandGain(band.id, parseFloat(e.target.value));
                              setActivePresetId('custom');
                              StorageService.saveActiveEqPresetId('custom');
                            }}
                            onDoubleClick={() => {
                              setEqBandGain(band.id, 0);
                              setActivePresetId('custom');
                              StorageService.saveActiveEqPresetId('custom');
                            }}
                            className="w-24 h-1.5 bg-transparent rounded-full appearance-none cursor-pointer -rotate-90 origin-center z-10 disabled:opacity-30"
                            style={{ accentColor: activeColor }}
                          />
                        </div>

                        <span className="text-[9.5px] font-mono text-white/55">{band.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Guardar curva como preset propio */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveCustomPreset();
                  }}
                  placeholder="Guardar curva actual como preset..."
                  maxLength={24}
                  className="flex-1 h-9 rounded-full bg-white/[0.05] border border-white/[0.10] px-3.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomPreset}
                  disabled={!newPresetName.trim()}
                  className="h-9 px-4 rounded-full bg-white/[0.10] hover:bg-white/[0.18] border border-white/[0.14] text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Guardar
                </button>
              </div>
            </>
          )}

          {/* ── TAB 2: EFECTOS (Slowed+Reverb, Speed/Pitch, Karaoke, 8D, Reverb, Mastering) ── */}
          {activeTab === 'fx' && (
            <div className="space-y-4">
              {/* Efectos 1-Clic estilo Square */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Sparkles className="w-3.5 h-3.5" style={{ color: activeColor }} />
                    Estilo Rápido y Velocidad
                  </span>
                  <button
                    type="button"
                    onClick={handleTogglePreservePitch}
                    className={`h-7 px-3 rounded-full text-[10.5px] font-medium border transition-all cursor-pointer ${
                      preservePitch
                        ? 'ios-pill-active border-transparent font-bold'
                        : 'bg-white/[0.06] text-white/70 border-white/[0.12]'
                    }`}
                  >
                    {preservePitch ? 'Tono fijo' : 'Tono libre (Pitch)'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([
                    ['normal', 'Normal'],
                    ['slowed', 'Slowed + Reverb'],
                    ['nightcore', 'Nightcore'],
                    ['vaporwave', 'Vaporwave'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applySquareFxPreset(id)}
                      className={`h-9 rounded-full text-xs font-medium transition-all cursor-pointer border ${
                        activeFxPreset === id
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-[11px] text-white/65">
                    <span>Velocidad</span>
                    <span className="font-mono text-white">{playbackSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.75}
                    step={0.01}
                    value={playbackSpeed}
                    onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                    aria-label="Velocidad de reproducción"
                    className="w-full h-1.5 cursor-pointer"
                  />
                </div>

                {/* Presets de Efectos DSP guardados por el usuario (estilo Square EffectPresets) */}
                {customFxPresets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/[0.06]">
                    {customFxPresets.map((fx) => {
                      const isMatched = matchesEffectPreset(fx, {
                        speed: playbackSpeed,
                        preservePitch,
                        reverbMix: reverbMixPct,
                        karaokeDial,
                      });
                      return (
                        <div
                          key={fx.id}
                          className={`inline-flex items-center rounded-full border text-[11px] transition-all ${
                            isMatched
                              ? 'ios-pill-active border-transparent font-bold'
                              : 'bg-white/[0.05] text-white/80 border-white/[0.10]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setPlaybackSpeed(fx.speed);
                              setPreservePitch(fx.preservePitch);
                              AudioEngine.getInstance().setSpeedAndPitch(fx.speed, fx.preservePitch);
                              handleReverbMixChange(fx.reverbMix);
                              handleKaraokeDialChange(fx.karaokeDial);
                            }}
                            className="h-7 pl-3 pr-2 cursor-pointer"
                          >
                            {fx.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => effectPresetsService.delete(fx.id)}
                            aria-label={`Eliminar preset ${fx.name}`}
                            className="h-7 pr-2.5 pl-1 opacity-65 hover:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newFxPresetName}
                    onChange={(e) => setNewFxPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newFxPresetName.trim()) {
                        effectPresetsService.save({
                          name: newFxPresetName,
                          speed: playbackSpeed,
                          preservePitch,
                          reverbMix: reverbMixPct,
                          karaokeDial,
                        });
                        setNewFxPresetName('');
                      }
                    }}
                    placeholder="Guardar efecto (velocidad + tono + reverb)..."
                    maxLength={28}
                    className="flex-1 h-8 rounded-full bg-white/[0.05] border border-white/[0.10] px-3 text-[11px] text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="button"
                    disabled={!newFxPresetName.trim()}
                    onClick={() => {
                      if (!newFxPresetName.trim()) return;
                      effectPresetsService.save({
                        name: newFxPresetName,
                        speed: playbackSpeed,
                        preservePitch,
                        reverbMix: reverbMixPct,
                        karaokeDial,
                      });
                      setNewFxPresetName('');
                    }}
                    className="h-8 px-3 rounded-full ios-glass-tile text-[11px] font-semibold text-white inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer ios-press"
                  >
                    <Save className="w-3 h-3" />
                    Guardar
                  </button>
                </div>
              </div>

              {/* Interruptores rápidos (Karaoke, 8D, Crossfade, Saltar silencios, Nivelador) */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 space-y-3">
                <span className="text-xs font-semibold text-white block">Modos de Audio</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setVocalMode(vocalMode === 'karaoke' ? 'off' : 'karaoke')}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-all cursor-pointer ${
                      vocalMode === 'karaoke'
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    <MicOff className="w-3.5 h-3.5" />
                    Karaoke
                  </button>
                  <button
                    type="button"
                    onClick={() => setVocalMode(vocalMode === 'acappella' ? 'off' : 'acappella')}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                      vocalMode === 'acappella'
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Solo Voz
                  </button>
                  <button
                    type="button"
                    onClick={toggle8DAudio}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                      is8DAudioActive
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Audio 8D
                  </button>
                  <button
                    type="button"
                    onClick={toggleCrossfade}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                      isCrossfadeActive
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Crossfade
                  </button>
                  <button
                    type="button"
                    onClick={() => skipSilenceService.toggle()}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-all cursor-pointer ${
                      skipSilenceEnabled
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    Saltar silencios
                  </button>
                  <button
                    type="button"
                    onClick={toggleLoudnessNormalization}
                    className={`h-9 px-3.5 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                      isLoudnessNormalizationActive
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Nivelador AGC
                  </button>
                </div>

                <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-white/65">
                    <span>Dial Karaoke (reducción vocal continua)</span>
                    <span className="font-mono tabular-nums text-white">{karaokeDial}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={karaokeDial}
                    onChange={(e) => handleKaraokeDialChange(Number(e.target.value))}
                    aria-label="Nivel continuo de reducción vocal Karaoke"
                    className="w-full h-1.5 cursor-pointer"
                  />
                </div>

                {is8DAudioActive && (
                  <div className="pt-2 border-t border-white/[0.06] space-y-1">
                    <div className="flex justify-between text-[11px] text-white/65">
                      <span>Velocidad orbital 8D</span>
                      <span className="font-mono text-white">{(eightDSpeed * 100).toFixed(0)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="0.60"
                      step="0.01"
                      value={eightDSpeed}
                      onChange={(e) => set8DSpeed(parseFloat(e.target.value))}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Crossfader Manual de DJ (Deck A ↔ Deck B) */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">Crossfader Manual de DJ (Deck A ↔ Deck B)</span>
                  <button
                    type="button"
                    disabled={!deckBTrack}
                    onClick={commitDjTransitionToDeckB}
                    className="h-7 px-3 rounded-full ios-pill-active text-[#05080f] text-[10.5px] font-bold disabled:opacity-35 cursor-pointer"
                  >
                    Mezclar → B
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.09] px-3 py-2 min-w-0">
                    <span className="text-[9px] font-mono uppercase tracking-wider text-white/55">Deck A · Sonando</span>
                    <p className="text-white font-semibold truncate mt-0.5">
                      {currentTrack?.title || 'Sin pista'}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.09] px-3 py-2 min-w-0 text-right">
                    <span className="text-[9px] font-mono uppercase tracking-wider text-white/55">Deck B · Siguiente</span>
                    <p className="text-white font-semibold truncate mt-0.5">
                      {deckBTrack?.title || 'Fin de cola'}
                    </p>
                  </div>
                </div>

                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={djCrossfader}
                    disabled={!deckBTrack}
                    onChange={(e) => handleDjCrossfadeSlide(Number(e.target.value))}
                    onPointerUp={() => {
                      if (djCrossfader >= 85) {
                        commitDjTransitionToDeckB();
                      }
                    }}
                    aria-label="Crossfader manual Deck A a Deck B"
                    className="w-full h-1.5 cursor-pointer disabled:opacity-35"
                  />
                  <div className="flex justify-between text-[9.5px] font-mono text-white/45">
                    <span>DECK A ({100 - djCrossfader}%)</span>
                    <span>Desliza hasta el final para mezclar con fade-in</span>
                    <span>DECK B ({djCrossfader}%)</span>
                  </div>
                </div>
              </div>

              {/* Espacio Reverb + Mastering en pills limpias */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-3.5 space-y-2.5">
                  <span className="text-xs font-semibold text-white block">Acústica Reverb</span>
                  <div className="flex flex-wrap gap-1.5">
                    {REVERB_SPACES.map((space) => (
                      <button
                        key={space.id}
                        type="button"
                        onClick={() => {
                          setReverbPreset(space.id);
                          setReverbMixPct(
                            space.id === 'off'
                              ? 0
                              : space.id === 'studio'
                                ? 28
                                : space.id === 'club'
                                  ? 46
                                  : space.id === 'concert'
                                    ? 62
                                    : 78
                          );
                        }}
                        className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                          reverbPreset === space.id
                            ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                            : 'bg-white/[0.05] text-white/70 border-white/[0.09] hover:bg-white/[0.11]'
                        }`}
                      >
                        {space.label}
                      </button>
                    ))}
                  </div>
                  {reverbPreset !== 'off' && (
                    <div className="pt-1.5 border-t border-white/[0.06] space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-white/60">
                        <span>Mezcla Wet / Dry</span>
                        <span className="font-mono tabular-nums text-white">{reverbMixPct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={2}
                        value={reverbMixPct}
                        onChange={(e) => handleReverbMixChange(Number(e.target.value))}
                        aria-label="Mezcla Wet/Dry de Reverb"
                        className="w-full h-1.5 cursor-pointer"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-3.5 space-y-2.5">
                  <span className="text-xs font-semibold text-white block">Limitador Master</span>
                  <div className="flex flex-wrap gap-1.5">
                    {MASTERING_PRESETS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMasteringPreset(m.id)}
                        className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                          masteringPreset === m.id
                            ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                            : 'bg-white/[0.05] text-white/70 border-white/[0.09] hover:bg-white/[0.11]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Normalización Perceptual EBU R128 / LUFS por pista (estilo Square) */}
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-white block">
                      Normalización LUFS (EBU R128)
                    </span>
                    <span className="font-editorial-serif italic text-[12.5px] text-white/60">
                      Iguala el volumen percibido entre canciones locales y caché offline
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-white/75 shrink-0">
                    {loudnessStats.measuredLufs != null
                      ? `${loudnessStats.measuredLufs.toFixed(1)} LUFS · ${loudnessStats.appliedGainDb >= 0 ? '+' : ''}${loudnessStats.appliedGainDb.toFixed(1)} dB`
                      : loudnessNormMode === 'off'
                        ? 'Bypass'
                        : loudnessNormMode === 'quiet'
                          ? '−16 LUFS'
                          : loudnessNormMode === 'loud'
                            ? '−11 LUFS'
                            : '−14 LUFS'}
                  </span>
                </div>
                <IOSSegmentedControl
                  options={[
                    { id: 'off', label: 'Off' },
                    { id: 'quiet', label: 'Suave −16' },
                    { id: 'normal', label: 'Normal −14' },
                    { id: 'loud', label: 'Fuerte −11' },
                  ]}
                  value={loudnessNormMode}
                  onChange={(v) => handleLoudnessNormChange(v as LoudnessNormMode)}
                  layoutId="eq-loudness-norm-mode"
                  ariaLabel="Nivel de normalización LUFS"
                />
              </div>

              {/* Medidor ReplayGain / LUFS en tiempo real + AutoMix DJ */}
              <LoudnessMeterCard
                isNormalized={isLoudnessNormalizationActive}
                onToggleNormalize={toggleLoudnessNormalization}
                currentTrack={currentTrack}
                nextTrack={queue[queueIndex + 1] ?? null}
              />
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

export default EqualizerModal;
