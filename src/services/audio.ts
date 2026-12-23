import { SOUND_FORMAT_S16_LE, SOUND_FORMAT_U8, type AudioOut, type AudioOutOptions, type SoundSink } from "unkernel";
import { DEFAULT_AUDIO_SETTINGS, normalizeAudioSettings, scalePcm, type AudioSettings } from "../domain/audio";

const STORAGE_KEY = "webterm.audio";

export interface AudioBootOptions extends AudioOutOptions {
  volume?: number;
}

export function loadAudioSettings(): AudioSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return normalizeAudioSettings(saved ? JSON.parse(saved) : null);
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAudioSettings(settings)));
  } catch {}
}

export function createVolumeSink(audio: AudioOut, volume: { value: number }): SoundSink {
  return {
    rate: audio.rate,
    onState: (state, event) => audio.onState?.(state, event),
    onChunk: (chunk) => {
      const format = chunk.format.format;
      const encoding = format === SOUND_FORMAT_U8 ? "u8" : format === SOUND_FORMAT_S16_LE ? "s16le" : null;
      if (encoding) scalePcm(chunk.data, encoding, volume.value);
      return audio.onChunk?.(chunk);
    },
  };
}
