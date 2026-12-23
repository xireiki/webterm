export interface DeviceSettings {
  display: boolean;
  gl: boolean;
  vk: boolean;
  sound: boolean;
  microphone: boolean;
  camera: boolean;
}

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  display: true,
  gl: true,
  vk: true,
  sound: true,
  microphone: true,
  camera: true,
};

const KEYS: readonly (keyof DeviceSettings)[] = ["display", "gl", "vk", "sound", "microphone", "camera"];

export function normalizeDeviceSettings(value: unknown): DeviceSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_DEVICE_SETTINGS };
  const raw = value as Record<string, unknown>;
  const out = { ...DEFAULT_DEVICE_SETTINGS };
  for (const key of KEYS) {
    if (typeof raw[key] === "boolean") out[key] = raw[key];
  }
  return out;
}
