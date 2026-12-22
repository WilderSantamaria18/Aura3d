/**
 * audioOutputDeviceService — Selector real de dispositivo de salida de audio (setSinkId)
 * inspirado en `tryliner/desktop/src/features/player/engine/audioOutput.ts`.
 *
 * Permite enrutar Auralis directamente a Auriculares Bluetooth, DAC USB, Altavoces o HDMI
 * con detección en caliente (`devicechange`) y limpieza de prefijos localizados del SO.
 */

import { AudioEngine } from './audioEngine';

export const SYSTEM_DEFAULT_DEVICE_ID = 'default';
const STORAGE_KEY = 'aura3d_audio_output_device_id';

export interface HardwareAudioOutputDevice {
  deviceId: string;
  groupId: string;
  label: string;
  isSystemDefault: boolean;
}

export interface AudioOutputDeviceSnapshot {
  selectedDeviceId: string;
  defaultDeviceLabel: string | null;
  devices: HardwareAudioOutputDevice[];
  supported: boolean;
}

const DEFAULT_PREFIX_RE =
  /^(?:default|predeterminado|standard|par défaut|predefinito|padrão|по умолчанию|domyślne|varsayılan)\s*[-–—:]\s*/iu;

export function stripDefaultPrefix(label: string): string {
  return (label || '').replace(DEFAULT_PREFIX_RE, '').trim();
}

function normalizeLabel(label: string): string {
  return stripDefaultPrefix(label).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildAudioOutputSnapshot(
  rawDevices: ReadonlyArray<Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'groupId' | 'label'>>,
  selectedDeviceId: string = SYSTEM_DEFAULT_DEVICE_ID,
  supported = true
): AudioOutputDeviceSnapshot {
  const outputs = rawDevices.filter((d) => d.kind === 'audiooutput');
  const defaultEntry = outputs.find(
    (d) => d.deviceId === SYSTEM_DEFAULT_DEVICE_ID || d.deviceId === ''
  );

  const defaultDeviceLabel = defaultEntry?.label
    ? stripDefaultPrefix(defaultEntry.label) || null
    : null;
  const defaultGroupId = defaultEntry?.groupId || '';
  const defaultNormLabel = defaultDeviceLabel ? normalizeLabel(defaultDeviceLabel) : '';

  const seen = new Set<string>();
  const devices: HardwareAudioOutputDevice[] = [];
  let unnamed = 0;

  for (const device of outputs) {
    if (
      !device.deviceId ||
      device.deviceId === SYSTEM_DEFAULT_DEVICE_ID ||
      device.deviceId === 'communications'
    ) {
      continue;
    }
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);

    const rawLabel = (device.label || '').trim();
    const label = rawLabel || `Salida de audio ${++unnamed}`;
    const matchesGroup = Boolean(defaultGroupId && device.groupId === defaultGroupId);
    const matchesLabel = Boolean(
      defaultNormLabel && rawLabel && normalizeLabel(rawLabel) === defaultNormLabel
    );

    devices.push({
      deviceId: device.deviceId,
      groupId: device.groupId || '',
      label,
      isSystemDefault: matchesGroup || matchesLabel,
    });
  }

  return {
    selectedDeviceId: selectedDeviceId || SYSTEM_DEFAULT_DEVICE_ID,
    defaultDeviceLabel,
    devices,
    supported,
  };
}

class AudioOutputDeviceService {
  private selectedId: string = SYSTEM_DEFAULT_DEVICE_ID;
  private snapshot: AudioOutputDeviceSnapshot;
  private listeners = new Set<() => void>();
  private deviceChangeBound = false;

  constructor() {
    this.selectedId = this.loadSavedId();
    const supported = this.checkSupported();
    this.snapshot = {
      selectedDeviceId: this.selectedId,
      defaultDeviceLabel: null,
      devices: [],
      supported,
    };
  }

  private loadSavedId(): string {
    try {
      return localStorage.getItem(STORAGE_KEY) || SYSTEM_DEFAULT_DEVICE_ID;
    } catch {
      return SYSTEM_DEFAULT_DEVICE_ID;
    }
  }

  private saveId(id: string): void {
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* ignorar */
    }
  }

  private checkSupported(): boolean {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return false;
    }
    if (typeof HTMLMediaElement !== 'undefined') {
      return typeof (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function';
    }
    return false;
  }

  public getSnapshot(): AudioOutputDeviceSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.ensureDeviceChangeListener();
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  private ensureDeviceChangeListener(): void {
    if (this.deviceChangeBound) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    this.deviceChangeBound = true;
    navigator.mediaDevices.addEventListener('devicechange', () => {
      void this.refresh();
    });
  }

  public async refresh(): Promise<AudioOutputDeviceSnapshot> {
    const supported = this.checkSupported();
    if (!supported || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      this.snapshot = {
        selectedDeviceId: this.selectedId,
        defaultDeviceLabel: null,
        devices: [],
        supported: false,
      };
      this.emit();
      return this.snapshot;
    }
    try {
      const raw = await navigator.mediaDevices.enumerateDevices();
      this.snapshot = buildAudioOutputSnapshot(raw, this.selectedId, true);
      // Si el dispositivo elegido fue desconectado, volver al predeterminado del sistema
      if (
        this.selectedId !== SYSTEM_DEFAULT_DEVICE_ID &&
        !this.snapshot.devices.some((d) => d.deviceId === this.selectedId)
      ) {
        this.selectedId = SYSTEM_DEFAULT_DEVICE_ID;
        this.saveId(this.selectedId);
        this.snapshot = { ...this.snapshot, selectedDeviceId: SYSTEM_DEFAULT_DEVICE_ID };
        void AudioEngine.getInstance().setOutputDevice(SYSTEM_DEFAULT_DEVICE_ID);
      }
    } catch {
      /* entorno sin permisos de enumeración */
    }
    this.emit();
    return this.snapshot;
  }

  public async selectDevice(deviceId: string): Promise<boolean> {
    const target = deviceId || SYSTEM_DEFAULT_DEVICE_ID;
    const ok = await AudioEngine.getInstance().setOutputDevice(target);
    if (ok || target === SYSTEM_DEFAULT_DEVICE_ID) {
      this.selectedId = target;
      this.saveId(target);
      this.snapshot = { ...this.snapshot, selectedDeviceId: target };
      this.emit();
      return true;
    }
    return false;
  }
}

export const audioOutputDeviceService = new AudioOutputDeviceService();
