import {
  formatMemoryMiB,
  memorySettingLabel,
  memoryStops,
  normalizeMachineSettings,
  type MachineSettings,
  type MachineSwap,
} from "../domain/machine";
import { bindDialog, createDialogHeader } from "./dialog";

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

const CPU_SUGGESTED = 4;
const CPU_MIN = 1;
const CPU_MAX = 8;

function cpuLabel(cpus: number): string {
  if (cpus === CPU_SUGGESTED) return "4 个 CPU（建议）";
  return cpus === 1 ? "1 个 CPU" : `${cpus} 个 CPU`;
}

function cpuLimitLabel(reason: string): string {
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

function rangeProgress(input: HTMLInputElement, ratio: number): void {
  input.style.setProperty("--machine-range", `${Math.min(1, Math.max(0, ratio)) * 100}%`);
}

function checkboxField(label: string, checked: boolean): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(input, span);
  return { wrap, input };
}

export function initMachinePanel(options: MachinePanelOptions): MachinePanelController {
  const dialog = document.querySelector<HTMLDialogElement>("#machine-op");
  if (!dialog) return { open: () => {}, refresh: () => {} };

  const current = normalizeMachineSettings(options.settings);
  const autoMiB =
    Number.isFinite(options.autoMemoryMiB) && options.autoMemoryMiB > 0 ? Math.round(options.autoMemoryMiB) : 2048;
  if (current.memoryMiB === autoMiB) current.memoryMiB = "auto";
  const stops = memoryStops(autoMiB);

  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "保存在当前浏览器，保存后重新加载页面并重启内核。";

  const cpuField = document.createElement("label");
  cpuField.className = "fm-field";
  const cpuName = document.createElement("span");
  cpuName.textContent = "CPU 数量";
  const cpuRow = document.createElement("div");
  cpuRow.className = "machine-range-row";
  const cpuInput = document.createElement("input");
  cpuInput.type = "range";
  cpuInput.min = String(CPU_MIN);
  cpuInput.max = String(CPU_MAX);
  cpuInput.step = "1";
  const cpuOutput = document.createElement("output");
  cpuRow.append(cpuInput, cpuOutput);
  cpuField.append(cpuName, cpuRow);

  const cpuHint = document.createElement("p");
  cpuHint.className = "fm-hint machine-warning";

  const worker = checkboxField("Worker 线程", current.worker);
  const workerNote = document.createElement("p");
  workerNote.className = "fm-hint machine-note";
  workerNote.textContent = "多 CPU 时始终开启";

  const memoryField = document.createElement("label");
  memoryField.className = "fm-field";
  const memoryName = document.createElement("span");
  memoryName.textContent = "内存";
  const memoryRow = document.createElement("div");
  memoryRow.className = "machine-range-row";
  const memoryInput = document.createElement("input");
  memoryInput.type = "range";
  memoryInput.min = "0";
  memoryInput.max = String(stops.length - 1);
  memoryInput.step = "1";
  const memoryOutput = document.createElement("output");
  memoryRow.append(memoryInput, memoryOutput);
  const memoryTicks = document.createElement("div");
  memoryTicks.className = "machine-ticks";
  for (const stop of stops) {
    const tick = document.createElement("span");
    tick.textContent = formatMemoryMiB(stop);
    memoryTicks.append(tick);
  }
  memoryField.append(memoryName, memoryRow, memoryTicks);

  const jit = checkboxField("JIT 编译器", current.jit);
  const verbose = checkboxField("详细启动日志", current.verbose);

  const swapField = document.createElement("label");
  swapField.className = "fm-field";
  const swapName = document.createElement("span");
  swapName.textContent = "交换空间";
  const swapInput = document.createElement("select");
  for (const [value, label] of [
    ["off", "关闭"],
    ["zram", "zram"],
    ["zswap", "zswap + 磁盘"],
  ] as const) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    swapInput.append(option);
  }
  swapInput.value = current.swap;
  swapField.append(swapName, swapInput);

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
  save.textContent = "保存并重启";
  save.addEventListener("click", () => {
    current.worker = worker.input.checked;
    current.jit = jit.input.checked;
    current.verbose = verbose.input.checked;
    current.swap = swapInput.value as MachineSwap;
    current.cmdline = cmdlineInput.value;
    options.onSave(normalizeMachineSettings(current));
    location.reload();
  });
  actions.append(save);

  const syncCpu = (): void => {
    cpuInput.value = String(current.cpus);
    cpuOutput.textContent = cpuLabel(current.cpus);
    rangeProgress(cpuInput, (current.cpus - CPU_MIN) / (CPU_MAX - CPU_MIN));
    cpuHint.hidden = current.cpus <= 1 || !options.cpuBlocker;
    cpuHint.textContent = options.cpuBlocker
      ? "多 CPU 需要跨源隔离页面（COOP same-origin 和 COEP require-corp，通过 HTTPS 或 localhost 访问），否则会回退为 1 个 CPU。"
      : "";
  };

  const syncWorker = (): void => {
    const forced = current.cpus > 1;
    if (forced) current.worker = true;
    worker.input.checked = current.worker;
    worker.input.disabled = forced;
    worker.wrap.classList.toggle("disabled", forced);
    workerNote.hidden = !forced;
  };

  const syncMemory = (): void => {
    const index =
      current.memoryMiB === "auto" ? stops.indexOf(autoMiB) : stops.indexOf(current.memoryMiB);
    const safeIndex = index >= 0 ? index : stops.indexOf(autoMiB);
    memoryInput.value = String(safeIndex);
    memoryOutput.textContent = memorySettingLabel(current, autoMiB);
    rangeProgress(memoryInput, stops.length > 1 ? safeIndex / (stops.length - 1) : 0);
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

  cpuInput.addEventListener("input", () => {
    current.cpus = Number(cpuInput.value);
    if (current.cpus > 1) current.worker = true;
    syncCpu();
    syncWorker();
  });
  worker.input.addEventListener("change", () => {
    if (current.cpus === 1) current.worker = worker.input.checked;
    syncWorker();
  });
  memoryInput.addEventListener("input", () => {
    const stop = stops[Number(memoryInput.value)];
    current.memoryMiB = stop === autoMiB ? "auto" : stop;
    syncMemory();
  });

  syncCpu();
  syncWorker();
  syncMemory();
  syncRuntime();

  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(
    hint,
    cpuField,
    cpuHint,
    worker.wrap,
    workerNote,
    memoryField,
    jit.wrap,
    verbose.wrap,
    swapField,
    cmdlineField,
    runtimeEl,
    cpuLimitEl,
  );

  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(createDialogHeader("机器配置"), body, actions);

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
