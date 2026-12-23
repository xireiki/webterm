export interface AudioSettings {
  volume: number;
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = { volume: 1, muted: false };

export function clampVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_AUDIO_SETTINGS.volume;
  return Math.min(1, Math.max(0, value));
}

export function normalizeAudioSettings(value: unknown): AudioSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_AUDIO_SETTINGS };
  const raw = value as Record<string, unknown>;
  return {
    volume: raw.volume === undefined ? DEFAULT_AUDIO_SETTINGS.volume : clampVolume(raw.volume),
    muted: raw.muted === true,
  };
}

export type PcmEncoding = "u8" | "s16le";

export function scalePcm(data: Uint8Array, encoding: PcmEncoding, volume: number): void {
  const gain = clampVolume(volume);
  if (gain === 1 || !data.length) return;
  if (gain === 0) {
    data.fill(encoding === "u8" ? 128 : 0);
    return;
  }
  if (encoding === "s16le") {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i + 1 < data.byteLength; i += 2) {
      const scaled = Math.round(view.getInt16(i, true) * gain);
      view.setInt16(i, scaled > 32767 ? 32767 : scaled < -32768 ? -32768 : scaled, true);
    }
    return;
  }
  for (let i = 0; i < data.length; i++) {
    const scaled = Math.round((data[i] - 128) * gain + 128);
    data[i] = scaled < 0 ? 0 : scaled > 255 ? 255 : scaled;
  }
}
