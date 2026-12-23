import type { InstanceStats } from "unkernel";
import { bindDialog, createDialogHeader } from "./dialog";
import { cpuLimitLabel } from "./machine-panel";

export interface MachineStatus {
  stats: InstanceStats;
  memoryMiB: number;
  cmdline: string;
  displayMode: { width: number; height: number } | null;
  audioState: string;
  audioMuted: boolean;
}

export interface MemoryUsage {
  usedMiB: number;
  totalMiB: number;
  availableMiB: number;
  cachedMiB: number;
  freeMiB: number;
}

export interface StatusPanelOptions {
  status: () => MachineStatus | null;
  memoryUsage: () => Promise<MemoryUsage | null>;
  cpuTimes: () => Promise<{ total: number; idle: number }[] | null>;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} 小时 ${m} 分 ${s} 秒`;
  if (m) return `${m} 分 ${s} 秒`;
  return `${s} 秒`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function formatRate(value: number, unit = "/s"): string {
  if (!Number.isFinite(value) || value <= 0) return `0${unit}`;
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)}${unit}`;
}

function formatByteRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B/s";
  return `${formatBytes(value)}/s`;
}

const ICONS = {
  cpu: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1"/><path d="M6.5 1.5v2.5M9.5 1.5v2.5M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5"/></svg>',
  memory: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="3.5" width="13" height="9" rx="1"/><path d="M4 6.5h2M7.5 6.5h2M11 6.5h1M4 9.5h8"/></svg>',
  disk: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="1"/><path d="M4.5 1.5v4h7v-4M4.5 14.5v-5h7v5"/></svg>',
  network: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 1.8 2.8 3.8 2.8 6S10 12.2 8 14M8 2c-2 1.8-2.8 3.8-2.8 6S6 12.2 8 14"/></svg>',
  jit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z"/></svg>',
  devices: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="9" rx="1"/><path d="M5.5 14h5M8 11.5V14"/></svg>',
  system: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.5"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"/></svg>',
};

const SVG_NS = "http://www.w3.org/2000/svg";
const CHART_WINDOW_MS = 60_000;

interface Card {
  el: HTMLElement;
  badge: HTMLElement;
  value: HTMLElement;
  bar: HTMLElement;
  metrics: HTMLElement;
}

interface ChartSeries {
  line: SVGPathElement;
  area: SVGPathElement;
  samples: { time: number; value: number }[];
}

interface Chart {
  series: ChartSeries[];
}

export function openStatusDialog(options: StatusPanelOptions): void {
  const dialog = document.querySelector<HTMLDialogElement>("#status-op")!;
  if (dialog.open) return;

  const body = document.createElement("div");
  body.className = "fm-form-fields";
  const grid = document.createElement("div");
  grid.className = "status-grid";
  body.append(grid);

  const createCard = (title: string, icon: string, full = false): Card => {
    const el = document.createElement("section");
    el.className = full ? "status-card full" : "status-card";
    const head = document.createElement("div");
    head.className = "status-card-head";
    const iconEl = document.createElement("span");
    iconEl.className = "status-card-icon";
    iconEl.innerHTML = icon;
    const titleEl = document.createElement("span");
    titleEl.className = "status-card-title";
    titleEl.textContent = title;
    const badge = document.createElement("span");
    badge.className = "status-card-badge";
    head.append(iconEl, titleEl, badge);
    const value = document.createElement("div");
    value.className = "status-card-value";
    const bar = document.createElement("span");
    const barWrap = document.createElement("div");
    barWrap.className = "status-bar";
    barWrap.append(bar);
    const metrics = document.createElement("div");
    metrics.className = "status-metrics";
    el.append(head, value, barWrap, metrics);
    grid.append(el);
    return { el, badge, value, bar, metrics };
  };

  const makeChart = (label: string, seriesCount = 1): { el: SVGSVGElement; chart: Chart } => {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "status-chart");
    svg.setAttribute("viewBox", "0 0 100 30");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
    const gridPath = document.createElementNS(SVG_NS, "path");
    gridPath.setAttribute("class", "status-chart-grid");
    gridPath.setAttribute("d", "M0 7.5H100 M0 15H100 M0 22.5H100");
    const series: ChartSeries[] = [];
    for (let i = 0; i < seriesCount; i++) {
      const area = document.createElementNS(SVG_NS, "path");
      area.setAttribute("class", i === 0 ? "status-chart-area" : "status-chart-area tx");
      const line = document.createElementNS(SVG_NS, "path");
      line.setAttribute("class", i === 0 ? "status-chart-line" : "status-chart-line tx");
      series.push({ line, area, samples: [] });
    }
    svg.append(gridPath);
    for (const item of series) svg.append(item.area);
    for (const item of series) svg.append(item.line);
    return { el: svg, chart: { series } };
  };

  const createChart = (card: Card, label: string, seriesCount = 1): Chart => {
    const { el, chart } = makeChart(label, seriesCount);
    card.el.insertBefore(el, card.metrics);
    card.el.classList.add("has-chart");
    return chart;
  };

  const drawChart = (chart: Chart, now: number, fixedMax = 0): void => {
    let max = fixedMax;
    for (const item of chart.series) {
      while (item.samples.length && item.samples[0].time < now - CHART_WINDOW_MS) item.samples.shift();
      if (!fixedMax) {
        for (const sample of item.samples) max = Math.max(max, sample.value);
      }
    }
    if (max <= 0) max = 1;
    for (const item of chart.series) {
      if (!item.samples.length) {
        item.line.setAttribute("d", "");
        item.area.setAttribute("d", "");
        continue;
      }
      const points = item.samples.map((sample) => [
        Math.min(100, Math.max(0, 100 - ((now - sample.time) / CHART_WINDOW_MS) * 100)),
        30 - (Math.min(max, Math.max(0, sample.value)) / max) * 30,
      ]);
      const line = points
        .map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`)
        .join(" ");
      item.line.setAttribute("d", line);
      const first = points[0];
      const last = points[points.length - 1];
      item.area.setAttribute(
        "d",
        `${line} L${last[0].toFixed(2)} 30 L${first[0].toFixed(2)} 30 Z`,
      );
    }
  };

  const pushSample = (item: ChartSeries, value: number, time: number): void => {
    item.samples.push({ time, value });
  };

  const addMetric = (card: Card, label: string): HTMLElement => {
    const item = document.createElement("div");
    item.className = "status-metric";
    const name = document.createElement("span");
    name.className = "status-metric-label";
    name.textContent = label;
    const value = document.createElement("span");
    value.className = "status-metric-value";
    item.append(name, value);
    card.metrics.append(item);
    return value;
  };

  const setBar = (card: Card, percent: number): void => {
    card.bar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  };

  const cpuCard = createCard("CPU", ICONS.cpu, true);
  const cpuChartParts = makeChart("最近 60 秒 CPU 活动率");
  const cpuChart = cpuChartParts.chart;
  cpuCard.el.insertBefore(cpuChartParts.el, cpuCard.metrics);
  cpuCard.el.classList.add("has-chart");
  const coreGrid = document.createElement("div");
  coreGrid.className = "status-core-grid";
  coreGrid.hidden = true;
  cpuCard.el.insertBefore(coreGrid, cpuCard.metrics);
  const cpuUsage = addMetric(cpuCard, "利用率");
  const cpuCount = addMetric(cpuCard, "逻辑处理器");
  const cpuSwitch = addMetric(cpuCard, "调度切换");
  const cpuIdle = addMetric(cpuCard, "空闲等待");
  const cpuYield = addMetric(cpuCard, "主动让出");
  const cpuLimit = addMetric(cpuCard, "限制原因");

  const jitCard = createCard("JIT", ICONS.jit);
  const jitChart = createChart(jitCard, "最近 60 秒 JIT 块占用率");
  const jitCompiled = addMetric(jitCard, "编译速率");
  const jitTotal = addMetric(jitCard, "累计编译");
  const jitFailed = addMetric(jitCard, "编译失败");
  const jitTime = addMetric(jitCard, "编译耗时");
  const jitBytes = addMetric(jitCard, "代码大小");
  const jitRetained = addMetric(jitCard, "未回收块");

  const memoryCard = createCard("内存", ICONS.memory);
  const memoryChart = createChart(memoryCard, "最近 60 秒内存使用量");
  const memoryTotal = addMetric(memoryCard, "已使用");
  const memoryAvailable = addMetric(memoryCard, "可用");
  const memoryCached = addMetric(memoryCard, "缓存");
  const memoryFree = addMetric(memoryCard, "空闲");

  const diskCard = createCard("存储", ICONS.disk);
  const diskChart = createChart(diskCard, "最近 60 秒存储读写速率", 2);
  const diskRead = addMetric(diskCard, "读取速率");
  const diskWrite = addMetric(diskCard, "写入速率");
  const diskTotalRead = addMetric(diskCard, "累计读取");
  const diskTotalWrite = addMetric(diskCard, "累计写入");
  const diskOps = addMetric(diskCard, "操作速率");

  const netCard = createCard("网络", ICONS.network);
  const netChart = createChart(netCard, "最近 60 秒网络收包发包速率", 2);
  const netRx = addMetric(netCard, "收包速率");
  const netTx = addMetric(netCard, "发包速率");
  const netTcp = addMetric(netCard, "TCP 连接");
  const netUdp = addMetric(netCard, "UDP 流");
  const netDns = addMetric(netCard, "DNS 查询");

  const devicesCard = createCard("外设", ICONS.devices);
  const devicesChart = createChart(devicesCard, "最近 60 秒外设输入活动");
  const devDisplay = addMetric(devicesCard, "显示输出");
  const devInput = addMetric(devicesCard, "输入事件");
  const devInputRate = addMetric(devicesCard, "输入速率");
  const devAudio = addMetric(devicesCard, "音频");
  const devMic = addMetric(devicesCard, "麦克风");
  const devCamera = addMetric(devicesCard, "摄像头");
  const devUsb = addMetric(devicesCard, "USB 设备");
  const devUsbRate = addMetric(devicesCard, "USB 流量");

  const systemCard = createCard("系统", ICONS.system);
  const sysState = addMetric(systemCard, "运行状态");
  const sysUptime = addMetric(systemCard, "运行时间");
  const sysCmdline = addMetric(systemCard, "内核命令行");
  const sysCompile = addMetric(systemCard, "下载与编译");

  let prev: { time: number; stats: InstanceStats } | null = null;
  let memoryUsage: MemoryUsage | null = null;
  let memoryLoading = false;
  let memoryAttempted = false;
  let memoryFetchedAt = 0;
  let prevCpuTimes: { total: number; idle: number }[] | null = null;
  let coreCharts: Chart[] = [];
  let corePercentages: number[] = [];
  let cpuPercent: number | null = null;
  let cpuTimesLoading = false;
  let cpuTimesAttempted = false;
  let cpuTimesFetchedAt = 0;
  let lastStatus: MachineStatus | null = null;

  const ensureCoreCharts = (count: number): void => {
    if (coreCharts.length === count) return;
    coreGrid.replaceChildren();
    coreCharts = [];
    for (let i = 0; i < count; i++) {
      const cell = document.createElement("div");
      cell.className = "status-core";
      const label = document.createElement("span");
      label.className = "status-core-label";
      label.textContent = `CPU ${i}`;
      const { el, chart } = makeChart(`CPU ${i} 最近 60 秒利用率`);
      cell.append(label, el);
      coreGrid.append(cell);
      coreCharts.push(chart);
    }
    coreGrid.hidden = count === 0;
    cpuChartParts.el.style.display = count ? "none" : "";
  };

  const refreshCpuTimes = (): void => {
    const now = performance.now();
    if (cpuTimesLoading || now - cpuTimesFetchedAt < 1000) return;
    cpuTimesFetchedAt = now;
    cpuTimesLoading = true;
    void options
      .cpuTimes()
      .then((times) => {
        if (!times) return;
        const old = prevCpuTimes;
        prevCpuTimes = times;
        if (!old || old.length !== times.length) return;
        let totalDelta = 0;
        let idleDelta = 0;
        corePercentages = times.map((current, index) => {
          const previous = old[index];
          const dt = current.total - previous.total;
          const di = current.idle - previous.idle;
          totalDelta += Math.max(0, dt);
          idleDelta += Math.max(0, di);
          return dt > 0 ? Math.min(100, Math.max(0, ((dt - di) / dt) * 100)) : 0;
        });
        cpuPercent = totalDelta > 0 ? Math.min(100, Math.max(0, ((totalDelta - idleDelta) / totalDelta) * 100)) : 0;
        ensureCoreCharts(corePercentages.length);
        const time = performance.now();
        corePercentages.forEach((percent, index) => {
          const chart = coreCharts[index];
          if (chart) {
            pushSample(chart.series[0], percent, time);
            drawChart(chart, time, 100);
          }
        });
      })
      .catch(() => {})
      .finally(() => {
        cpuTimesLoading = false;
        cpuTimesAttempted = true;
      });
  };

  const updateMemoryCard = (status: MachineStatus | null): void => {
    if (!status) {
      memoryCard.badge.textContent = "未运行";
      memoryCard.value.textContent = "-";
      setBar(memoryCard, 0);
      memoryTotal.textContent = "-";
      memoryAvailable.textContent = "-";
      memoryCached.textContent = "-";
      memoryFree.textContent = "-";
      return;
    }
    if (memoryUsage) {
      const percent =
        memoryUsage.totalMiB > 0 ? (memoryUsage.usedMiB / memoryUsage.totalMiB) * 100 : 0;
      memoryCard.badge.textContent = `${Math.round(percent)}% 已使用`;
      memoryCard.value.textContent = `${memoryUsage.usedMiB} MiB`;
      setBar(memoryCard, percent);
      memoryTotal.textContent = `${memoryUsage.usedMiB} MiB / ${memoryUsage.totalMiB} MiB`;
      memoryAvailable.textContent = `${memoryUsage.availableMiB} MiB`;
      memoryCached.textContent = `${memoryUsage.cachedMiB} MiB`;
      memoryFree.textContent = `${memoryUsage.freeMiB} MiB`;
    } else if (memoryAttempted) {
      memoryCard.badge.textContent = "未知";
      memoryCard.value.textContent = `${status.memoryMiB} MiB`;
      setBar(memoryCard, 0);
      memoryTotal.textContent = "-";
      memoryAvailable.textContent = "-";
      memoryCached.textContent = "-";
      memoryFree.textContent = "-";
    } else {
      memoryCard.badge.textContent = "读取中";
      memoryCard.value.textContent = "…";
      setBar(memoryCard, 0);
      memoryTotal.textContent = "-";
      memoryAvailable.textContent = "-";
      memoryCached.textContent = "-";
      memoryFree.textContent = "-";
    }
    drawChart(memoryChart, performance.now(), 100);
    const now = performance.now();
    if (!memoryLoading && now - memoryFetchedAt >= 1000) {
      memoryFetchedAt = now;
      memoryLoading = true;
      void options
        .memoryUsage()
        .then((usage) => {
          if (usage) {
            memoryUsage = usage;
            const percent =
              usage.totalMiB > 0 ? (usage.usedMiB / usage.totalMiB) * 100 : 0;
            pushSample(memoryChart.series[0], percent, performance.now());
            drawChart(memoryChart, performance.now(), 100);
          }
        })
        .catch(() => {})
        .finally(() => {
          memoryLoading = false;
          memoryAttempted = true;
          if (lastStatus) updateMemoryCard(lastStatus);
        });
    }
  };

  const render = (): void => {
    const now = performance.now();
    const status = options.status();
    lastStatus = status;
    if (!status) {
      prev = null;
      memoryUsage = null;
      memoryAttempted = false;
      prevCpuTimes = null;
      corePercentages = [];
      cpuPercent = null;
      cpuTimesAttempted = false;
      for (const chart of [cpuChart, memoryChart, diskChart, netChart, jitChart, devicesChart]) {
        for (const item of chart.series) item.samples.length = 0;
      }
      for (const chart of coreCharts) {
        for (const item of chart.series) item.samples.length = 0;
      }
      for (const card of [cpuCard, memoryCard, diskCard, netCard, jitCard, devicesCard, systemCard]) {
        card.value.textContent = "未运行";
        card.badge.textContent = "-";
        setBar(card, 0);
      }
      for (const chart of [cpuChart, memoryChart, diskChart, netChart, jitChart, devicesChart]) {
        drawChart(chart, now);
      }
      for (const chart of coreCharts) drawChart(chart, now);
      return;
    }
    const stats = status.stats;
    const old = prev?.stats;
    const dt = prev ? Math.max(0, (now - prev.time) / 1000) : 0;
    const rate = (current: number, previous: number | undefined): number =>
      dt > 0 && previous !== undefined ? Math.max(0, current - previous) / dt : 0;
    const block = stats.block;
    const net = stats.net;
    const jit = stats.jit;
    const dSwitches = rate(stats.switches, old?.switches);
    const dIdles = rate(stats.idles, old?.idles);
    const dYields = rate(stats.yields, old?.yields);
    const activity = dYields + dIdles > 0 ? (dYields / (dYields + dIdles)) * 100 : 0;
    prev = { time: now, stats };

    const cpuDisplayPercent = cpuPercent ?? activity;
    cpuCard.badge.textContent = `${Math.round(cpuDisplayPercent)}% 利用率`;
    cpuCard.value.textContent = stats.cpuLimit
      ? `${stats.cpus} 核（请求 ${stats.cpuLimit.requested}）`
      : `${stats.cpus} 核`;
    setBar(cpuCard, cpuDisplayPercent);
    cpuUsage.textContent = `${Math.round(cpuDisplayPercent)}%`;
    cpuCount.textContent = String(stats.cpus);
    cpuSwitch.textContent = formatRate(dSwitches);
    cpuIdle.textContent = formatRate(dIdles);
    cpuYield.textContent = formatRate(dYields);
    cpuLimit.textContent = stats.cpuLimit ? cpuLimitLabel(stats.cpuLimit.reason) : "无";
    pushSample(cpuChart.series[0], activity, now);
    if (corePercentages.length && coreCharts.length === corePercentages.length) {
      for (let i = 0; i < coreCharts.length; i++) {
        // 每核曲线在异步采样时更新，这里只推进时间窗口。
        drawChart(coreCharts[i], now, 100);
      }
    }
    refreshCpuTimes();

    updateMemoryCard(status);

    const readRate = rate(block.bytesRead, old?.block.bytesRead);
    const writeRate = rate(block.bytesWritten, old?.block.bytesWritten);
    const opsRate = rate(block.reads, old?.block.reads) + rate(block.writes, old?.block.writes);
    const ioTotal = readRate + writeRate;
    diskCard.badge.textContent = formatByteRate(ioTotal);
    diskCard.value.textContent = `${formatByteRate(readRate)} 读 / ${formatByteRate(writeRate)} 写`;
    setBar(diskCard, ioTotal > 0 ? (readRate / ioTotal) * 100 : 0);
    diskRead.textContent = formatByteRate(readRate);
    diskWrite.textContent = formatByteRate(writeRate);
    diskTotalRead.textContent = formatBytes(block.bytesRead);
    diskTotalWrite.textContent = formatBytes(block.bytesWritten);
    diskOps.textContent = formatRate(opsRate);
    pushSample(diskChart.series[0], readRate, now);
    pushSample(diskChart.series[1], writeRate, now);

    if (net) {
      const rxRate = rate(net.rx, old?.net?.rx);
      const txRate = rate(net.tx, old?.net?.tx);
      netCard.badge.textContent = formatRate(rxRate + txRate);
      netCard.value.textContent = `${formatRate(rxRate)} 收 / ${formatRate(txRate)} 发`;
      setBar(netCard, rxRate + txRate > 0 ? (rxRate / (rxRate + txRate)) * 100 : 0);
      netRx.textContent = formatRate(rxRate);
      netTx.textContent = formatRate(txRate);
      netTcp.textContent = String(net.tcpOpened);
      netUdp.textContent = String(net.udpOpened);
      netDns.textContent = String(net.dns);
      pushSample(netChart.series[0], rxRate, now);
      pushSample(netChart.series[1], txRate, now);
    } else {
      netCard.badge.textContent = "未启用";
      netCard.value.textContent = "-";
      setBar(netCard, 0);
      netRx.textContent = "-";
      netTx.textContent = "-";
      netTcp.textContent = "-";
      netUdp.textContent = "-";
      netDns.textContent = "-";
      pushSample(netChart.series[0], 0, now);
      pushSample(netChart.series[1], 0, now);
    }

    const jitCapacity = Math.max(jit.maxLive, jit.live);
    const jitPercent = jitCapacity > 0 ? (jit.live / jitCapacity) * 100 : 0;
    jitCard.badge.textContent = jit.enabled ? (jit.requested ? "运行中" : "待机") : "未启用";
    jitCard.value.textContent = `${jit.live} / ${jit.maxLive || "-"} 块`;
    setBar(jitCard, jitPercent);
    jitCompiled.textContent = formatRate(rate(jit.compiled, old?.jit.compiled));
    jitTotal.textContent = String(jit.compiled);
    jitFailed.textContent = String(jit.failed);
    jitTime.textContent = `${jit.compileMs.toFixed(1)} ms`;
    jitBytes.textContent = formatBytes(jit.bytes);
    jitRetained.textContent = jit.retained < 0 ? "未知" : String(jit.retained);
    pushSample(jitChart.series[0], jitPercent, now);

    const display = status.displayMode;
    const inputRate = rate(stats.evdev?.delivered ?? 0, old?.evdev?.delivered);
    const usbRate =
      rate(stats.usb?.bytesIn ?? 0, old?.usb?.bytesIn) +
      rate(stats.usb?.bytesOut ?? 0, old?.usb?.bytesOut);
    devicesCard.badge.textContent = display ? `${display.width}×${display.height}` : "无显示输出";
    devicesCard.value.textContent = `输入 ${formatRate(inputRate)}`;
    setBar(devicesCard, 0);
    devDisplay.textContent = display ? `${display.width}×${display.height}` : "无输出";
    devInput.textContent = stats.evdev ? `${stats.evdev.delivered} 事件 / 丢失 ${stats.evdev.dropped}` : "未启用";
    devInputRate.textContent = formatRate(inputRate);
    devAudio.textContent = `${status.audioState}${status.audioMuted ? "（静音）" : ""}${stats.sound ? ` / ${stats.sound.frames} 帧` : ""}`;
    devMic.textContent = stats.soundIn ? `${stats.soundIn.frames} 帧` : "未启用";
    devCamera.textContent = stats.camera ? `${stats.camera.frames} 帧` : "未启用";
    devUsb.textContent = stats.usb ? `${stats.usb.attached} / ${stats.usb.ports} 端口` : "未启用";
    devUsbRate.textContent = formatByteRate(usbRate);
    pushSample(devicesChart.series[0], inputRate, now);

    sysState.textContent = "运行中";
    sysUptime.textContent = formatDuration(stats.uptimeMs);
    sysCmdline.textContent = status.cmdline || "-";
    sysCompile.textContent = `${stats.compileMs} ms`;

    drawChart(cpuChart, now, 100);
    drawChart(diskChart, now);
    drawChart(netChart, now);
    drawChart(jitChart, now, 100);
    drawChart(devicesChart, now);
  };

  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(createDialogHeader("机器状态"), body);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  let timer: number | undefined;
  dialog.addEventListener(
    "close",
    () => {
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    },
    { once: true },
  );
  render();
  timer = window.setInterval(render, 1000);
  dialog.showModal();
}
