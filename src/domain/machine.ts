// @ts-expect-error Node tests load TS directly and require explicit extensions
import { t } from "./i18n.ts";

export type MachineSwap = "off" | "zram" | "zswap";
export type MachineMemory = "auto" | number;

export interface MachineSettings {
  cpus: number;
  memoryMiB: MachineMemory;
  worker: boolean;
  jit: boolean;
  verbose: boolean;
  autoUpdate: boolean;
  swap: MachineSwap;
  cmdline: string;
}

export const DEFAULT_MACHINE_SETTINGS: MachineSettings = {
  cpus: 4,
  memoryMiB: "auto",
  worker: true,
  jit: true,
  verbose: false,
  autoUpdate: false,
  swap: "off",
  cmdline: "console=hvc0 rdinit=/init",
};

export const MACHINE_MEMORY_STOPS_MIB = [64, 128, 256, 512, 1024, 2048, 4096] as const;

function normalizeAutoMemoryMiB(autoMiB: number): number {
  return Number.isFinite(autoMiB) && autoMiB > 0 ? Math.round(autoMiB) : 2048;
}

function normalizeMemory(value: unknown): MachineMemory {
  if (value === "auto") return "auto";
  if (typeof value === "number" && (MACHINE_MEMORY_STOPS_MIB as readonly number[]).includes(value)) return value;
  return "auto";
}

export function normalizeMachineSettings(value: unknown): MachineSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_MACHINE_SETTINGS };
  const raw = value as Record<string, unknown>;
  const cpus =
    typeof raw.cpus === "number" && Number.isFinite(raw.cpus)
      ? Math.min(8, Math.max(1, Math.round(raw.cpus)))
      : DEFAULT_MACHINE_SETTINGS.cpus;
  const cmdline =
    typeof raw.cmdline === "string"
      ? raw.cmdline.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
      : "";
  return {
    cpus,
    memoryMiB: normalizeMemory(raw.memoryMiB),
    worker: true,
    jit: typeof raw.jit === "boolean" ? raw.jit : DEFAULT_MACHINE_SETTINGS.jit,
    verbose: typeof raw.verbose === "boolean" ? raw.verbose : DEFAULT_MACHINE_SETTINGS.verbose,
    autoUpdate: typeof raw.autoUpdate === "boolean" ? raw.autoUpdate : DEFAULT_MACHINE_SETTINGS.autoUpdate,
    swap: raw.swap === "off" || raw.swap === "zram" || raw.swap === "zswap" ? raw.swap : DEFAULT_MACHINE_SETTINGS.swap,
    cmdline: cmdline || DEFAULT_MACHINE_SETTINGS.cmdline,
  };
}

export function resolveMemoryMiB(settings: Pick<MachineSettings, "memoryMiB">, autoMiB: number): number {
  return settings.memoryMiB === "auto" ? normalizeAutoMemoryMiB(autoMiB) : settings.memoryMiB;
}

export function memoryStops(autoMiB: number): number[] {
  const stops: number[] = [...MACHINE_MEMORY_STOPS_MIB];
  const auto = normalizeAutoMemoryMiB(autoMiB);
  if (!stops.includes(auto)) {
    stops.push(auto);
    stops.sort((a, b) => a - b);
  }
  return stops;
}

export function formatMemoryMiB(miB: number): string {
  return miB >= 1024 && miB % 1024 === 0 ? `${miB / 1024}G` : `${miB}`;
}

export function memorySettingLabel(settings: Pick<MachineSettings, "memoryMiB">, autoMiB: number): string {
  if (settings.memoryMiB !== "auto") return formatMemoryMiB(settings.memoryMiB);
  const resolved = normalizeAutoMemoryMiB(autoMiB);
  const label = resolved >= 1024 && resolved % 1024 === 0 ? `${resolved / 1024} GiB` : `${resolved} MiB`;
  return t("machine.autoMemory", { label });
}
