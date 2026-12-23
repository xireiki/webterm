import { DEFAULT_MACHINE_SETTINGS, normalizeMachineSettings, type MachineSettings } from "../domain/machine";

const STORAGE_KEY = "webterm.machine";

export function loadMachineSettings(): MachineSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return normalizeMachineSettings(saved ? JSON.parse(saved) : null);
  } catch {
    return { ...DEFAULT_MACHINE_SETTINGS };
  }
}

export function saveMachineSettings(settings: MachineSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeMachineSettings(settings)));
  } catch {}
}
