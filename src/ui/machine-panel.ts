import {
  formatMemoryMiB,
  memoryStops,
  normalizeMachineSettings,
  type MachineSettings,
  type MachineSwap,
} from "../domain/machine";
import { bindDialog, createDialogHeader } from "./dialog";
import { segmentedField, switchField } from "./form";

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
const SWAP_OPTIONS: readonly (readonly [MachineSwap, string])[] = [
  ["off", "关闭"],
  ["zram", "zram"],
  ["zswap", "zswap + 磁盘"],
];

export function cpuLimitLabel(reason: string): string {
  switch (reason) {
    case "not-isolated":
      return "页面未启用跨源隔离（COOP/COEP）";
    case "not-worker":
      return "CPU 线程需要 Worker 模式";
    case "module-not-smp":
    case "kernel-not-smp":
      return "内核不支持 SMP";
    case "unsupported":
      return "浏览器不支持启动 CPU 线程";
    case "max":
      return "已达到内核对 CPU 的限制";
    default:
      return "未知原因";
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

  const cpuField = segmentedField(
    "CPU 数量",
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
    "内存",
    stops.map((stop) => ({ label: formatMemoryMiB(stop) })),
    memoryIndex,
  );

  const jit = switchField("JIT 编译器", current.jit);
  const verbose = switchField("详细启动日志", current.verbose);
  const autoUpdate = switchField("自动更新内核和镜像", current.autoUpdate);

  const swapIndex = Math.max(
    0,
    SWAP_OPTIONS.findIndex(([value]) => value === current.swap),
  );
  const swapField = segmentedField(
    "交换空间",
    SWAP_OPTIONS.map(([, label]) => ({ label })),
    swapIndex,
  );

  const cmdlineField = document.createElement("label");
  cmdlineField.className = "fm-field";
  const cmdlineName = document.createElement("span");
  cmdlineName.textContent = "内核命令行";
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
  save.textContent = "重启内核";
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
    cpuHint.textContent = options.cpuBlocker
      ? "多 CPU 需要跨源隔离页面（COOP same-origin 和 COEP require-corp，通过 HTTPS 或 localhost 访问），否则会回退为 1 个 CPU。"
      : "";
  };

  const syncMemory = (): void => {
    const index =
      current.memoryMiB === "auto" ? stops.indexOf(autoMiB) : stops.indexOf(current.memoryMiB);
    const safeIndex = index >= 0 ? index : stops.indexOf(autoMiB);
    memoryField.setValue(safeIndex);
  };

  const syncRuntime = (): void => {
    const runtime = options.runtime();
    if (!runtime) {
      runtimeEl.textContent = "未运行";
      cpuLimitEl.hidden = true;
      cpuLimitEl.textContent = "";
      return;
    }
    runtimeEl.textContent = `运行中：${runtime.cpus} 个 CPU，${runtime.memoryMiB} MiB；命令行：${runtime.cmdline}`;
    const limit = runtime.cpuLimit;
    if (limit && limit.requested > runtime.cpus) {
      cpuLimitEl.hidden = false;
      cpuLimitEl.textContent = `CPU 被限制为 ${runtime.cpus}（请求 ${limit.requested}）：${cpuLimitLabel(limit.reason)}`;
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
  form.append(createDialogHeader("机器配置", "修改立即保存到当前浏览器，重启内核后生效。"), body, actions);

  dialog.replaceChildren(form);
  bindDialog(dialog);
  return {
    open: () => {
      syncRuntime();
      dialog.showModal();
    },
    refresh: syncRuntime,
  };
}
