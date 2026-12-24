import { t, type MessageKey } from "../domain/i18n";
import {
  formatMemoryMiB,
  memoryStops,
  normalizeMachineSettings,
  type MachineSettings,
  type MachineSwap,
} from "../domain/machine";
import { bindDialog, createDialogHeader } from "./dialog";
import { segmentedField, switchField } from "./form";
import { onLocaleChange } from "./i18n";

export interface MachineRuntime {
  cpus: number;
  cpuLimit?: { requested: number; reason: string };
  memoryMiB: number;
  cmdline: string;
}

export interface MachinePanelOptions {
  settings: MachineSettings;
  autoMemoryMiB: number;
  cpuBlocker?: string;
  runtime: () => MachineRuntime | null;
  onSave: (settings: MachineSettings) => void;
}

export interface MachinePanelController {
  open(): void;
  refresh(): void;
}

const CPU_MIN = 1;
const CPU_MAX = 8;
const SWAP_OPTIONS: readonly (readonly [MachineSwap, MessageKey])[] = [
  ["off", "machine.swap.off"],
  ["zram", "machine.swap.zram"],
  ["zswap", "machine.swap.zswap"],
];

export function cpuLimitLabel(reason: string): string {
  switch (reason) {
    case "not-isolated":
      return t("machine.cpuLimit.notIsolated");
    case "not-worker":
      return t("machine.cpuLimit.notWorker");
    case "module-not-smp":
    case "kernel-not-smp":
      return t("machine.cpuLimit.notSmp");
    case "unsupported":
      return t("machine.cpuLimit.unsupported");
    case "max":
      return t("machine.cpuLimit.max");
    default:
      return t("machine.cpuLimit.unknown");
  }
}

export function initMachinePanel(options: MachinePanelOptions): MachinePanelController {
  const dialog = document.querySelector<HTMLDialogElement>("#machine-op");
  if (!dialog) return { open: () => {}, refresh: () => {} };

  const current = normalizeMachineSettings(options.settings);
  const autoMiB =
    Number.isFinite(options.autoMemoryMiB) && options.autoMemoryMiB > 0 ? Math.round(options.autoMemoryMiB) : 2048;
  if (current.memoryMiB === autoMiB) current.memoryMiB = "auto";
  const stops = memoryStops(autoMiB);
  bindDialog(dialog);

  let syncRuntime = (): void => {};

  const build = (): void => {
    const cpuField = segmentedField(
      t("machine.cpus"),
      Array.from({ length: CPU_MAX - CPU_MIN + 1 }, (_, i) => ({ label: String(CPU_MIN + i) })),
      current.cpus - CPU_MIN,
    );

    const cpuHint = document.createElement("p");
    cpuHint.className = "fm-hint machine-warning";

    const memoryIndex = (() => {
      const index =
        current.memoryMiB === "auto" ? stops.indexOf(autoMiB) : stops.indexOf(current.memoryMiB);
      return index >= 0 ? index : stops.indexOf(autoMiB);
    })();
    const memoryField = segmentedField(
      t("machine.memory"),
      stops.map((stop) => ({ label: formatMemoryMiB(stop) })),
      memoryIndex,
    );

    const jit = switchField(t("machine.jit"), current.jit);
    const verbose = switchField(t("machine.verbose"), current.verbose);
    const autoUpdate = switchField(t("machine.autoUpdate"), current.autoUpdate);

    const swapIndex = Math.max(
      0,
      SWAP_OPTIONS.findIndex(([value]) => value === current.swap),
    );
    const swapField = segmentedField(
      t("machine.swap"),
      SWAP_OPTIONS.map(([, labelKey]) => ({ label: t(labelKey) })),
      swapIndex,
    );

    const cmdlineField = document.createElement("label");
    cmdlineField.className = "fm-field";
    const cmdlineName = document.createElement("span");
    cmdlineName.textContent = t("machine.cmdline");
    const cmdlineInput = document.createElement("input");
    cmdlineInput.type = "text";
    cmdlineInput.spellcheck = false;
    cmdlineInput.autocomplete = "off";
    cmdlineInput.value = current.cmdline;
    cmdlineField.append(cmdlineName, cmdlineInput);

    const persist = (): void => {
      options.onSave(normalizeMachineSettings(current));
    };
    cmdlineInput.addEventListener("input", () => {
      current.cmdline = cmdlineInput.value;
      persist();
    });
    jit.input.addEventListener("change", () => {
      current.jit = jit.input.checked;
      persist();
    });
    verbose.input.addEventListener("change", () => {
      current.verbose = verbose.input.checked;
      persist();
    });
    autoUpdate.input.addEventListener("change", () => {
      current.autoUpdate = autoUpdate.input.checked;
      persist();
    });
    swapField.control.addEventListener("change", () => {
      const selected = SWAP_OPTIONS[swapField.value()];
      if (!selected) return;
      current.swap = selected[0];
      persist();
    });

    const runtimeEl = document.createElement("p");
    runtimeEl.className = "fm-hint machine-runtime";
    const cpuLimitEl = document.createElement("p");
    cpuLimitEl.className = "fm-hint machine-warning";
    cpuLimitEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "fm-form-actions";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "primary";
    save.textContent = t("machine.restart");
    save.addEventListener("click", () => {
      current.jit = jit.input.checked;
      current.verbose = verbose.input.checked;
      current.autoUpdate = autoUpdate.input.checked;
      current.swap = SWAP_OPTIONS[swapField.value()][0];
      current.cmdline = cmdlineInput.value;
      persist();
      location.reload();
    });
    actions.append(save);

    const syncCpu = (): void => {
      cpuField.setValue(current.cpus - CPU_MIN);
      cpuHint.hidden = current.cpus <= 1 || !options.cpuBlocker;
      cpuHint.textContent = options.cpuBlocker ? t("machine.cpuHint") : "";
    };

    const syncMemory = (): void => {
      const index =
        current.memoryMiB === "auto" ? stops.indexOf(autoMiB) : stops.indexOf(current.memoryMiB);
      const safeIndex = index >= 0 ? index : stops.indexOf(autoMiB);
      memoryField.setValue(safeIndex);
    };

    syncRuntime = (): void => {
      const runtime = options.runtime();
      if (!runtime) {
        runtimeEl.textContent = t("machine.notRunning");
        cpuLimitEl.hidden = true;
        cpuLimitEl.textContent = "";
        return;
      }
      runtimeEl.textContent = t("machine.runtime", {
        cpus: runtime.cpus,
        memory: runtime.memoryMiB,
        cmdline: runtime.cmdline,
      });
      const limit = runtime.cpuLimit;
      if (limit && limit.requested > runtime.cpus) {
        cpuLimitEl.hidden = false;
        cpuLimitEl.textContent = t("machine.cpuLimited", {
          cpus: runtime.cpus,
          requested: limit.requested,
          reason: cpuLimitLabel(limit.reason),
        });
      } else {
        cpuLimitEl.hidden = true;
        cpuLimitEl.textContent = "";
      }
    };

    cpuField.control.addEventListener("change", () => {
      current.cpus = cpuField.value() + CPU_MIN;
      syncCpu();
      persist();
    });
    memoryField.control.addEventListener("change", () => {
      const stop = stops[memoryField.value()];
      current.memoryMiB = stop === autoMiB ? "auto" : stop;
      syncMemory();
      persist();
    });

    syncCpu();
    syncMemory();
    syncRuntime();

    const body = document.createElement("div");
    body.className = "fm-form-fields";
    body.append(
      cpuField.wrap,
      cpuHint,
      memoryField.wrap,
      jit.wrap,
      verbose.wrap,
      autoUpdate.wrap,
      swapField.wrap,
      cmdlineField,
      runtimeEl,
      cpuLimitEl,
    );

    const form = document.createElement("div");
    form.className = "fm-form";
    form.append(createDialogHeader(t("common.machineConfig"), t("machine.hint")), body, actions);
    dialog.replaceChildren(form);
  };

  build();
  onLocaleChange(build);
  return {
    open: () => {
      syncRuntime();
      dialog.showModal();
    },
    refresh: syncRuntime,
  };
}
