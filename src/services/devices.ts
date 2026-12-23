import { DEFAULT_DEVICE_SETTINGS, normalizeDeviceSettings, type DeviceSettings } from "../domain/devices";

const STORAGE_KEY = "webterm.devices";

export function loadDeviceSettings(): DeviceSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return normalizeDeviceSettings(saved ? JSON.parse(saved) : null);
  } catch {
    return { ...DEFAULT_DEVICE_SETTINGS };
  }
}

export function saveDeviceSettings(settings: DeviceSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeDeviceSettings(settings)));
  } catch {}
}
