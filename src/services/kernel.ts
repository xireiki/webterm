import {
  autoMemoryMiB,
  ConsoleRouter,
  createAudioIn,
  createAudioOut,
  createCamera,
  createKernel,
  loadTailscale,
  type AudioIn,
  type AudioOut,
  type AudioOutState,
  type BootProgress,
  type Camera,
  type CpuLimit,
  type DisplayFrame,
  type DistroSource,
  type Evdev,
  type ExecOptions,
  type ExecResult,
  type ExitResult,
  type FsSource,
  type HostCommand,
  type InputState,
  type InstanceStats,
  type KernelHandle,
  type Mount,
  type MountOptions,
  type Pty,
  type PtyOptions,
  type Subprocess,
  type TailscaleEvent,
  type TailscaleSpec,
  type Usb,
} from "unkernel";
import { clampVolume } from "../domain/audio";
import { DEFAULT_DEVICE_SETTINGS, type DeviceSettings } from "../domain/devices";
import { t } from "../domain/i18n";
import { DEFAULT_MACHINE_SETTINGS, normalizeMachineSettings, resolveMemoryMiB, type MachineSettings } from "../domain/machine";
import { createVolumeSink, type AudioBootOptions } from "./audio";
import { resetAllDataDisks, type DataDiskBackend } from "./data-disk";
import {
  invalidateDistroCache,
  invalidateKernelCache,
  openCachedDistro,
  openCachedKernel,
  refreshDistroCache,
  refreshKernelCache,
} from "./distro-cache";
export type { AudioIn, AudioInState, AudioOutState, BootProgress, Camera, CameraState, InputState, Pty } from "unkernel";
export type { DeviceSettings } from "../domain/devices";

interface InputHolder {
  state: InputState;
  listener: ((state: InputState) => void) | null;
}

const RELEASE_REPO = "pithings/unkernel";
const DEFAULT_GH_PROXY = "https://gh-proxy.org/";
const GH_PROXY = (import.meta.env.VITE_GH_PROXY || DEFAULT_GH_PROXY).replace(/\/+$/, "") + "/";
const RELEASE_TAG = import.meta.env.VITE_UNKERNEL_RELEASE_TAG || "";
const DISPLAY_SIZE = { width: 1280, height: 720 };
export const GUEST_USER = "term";

async function resolveReleaseTag(): Promise<string> {
  const api = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
  let lastError: unknown;
  for (const url of [`${GH_PROXY}${api}`, api]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`failed to resolve latest unkernel release (${res.status})`);
      const { tag_name } = (await res.json()) as { tag_name?: unknown };
      if (typeof tag_name !== "string" || !tag_name) throw new Error("latest unkernel release has no tag");
      return tag_name;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("failed to resolve latest unkernel release");
}

interface ReleaseInfo {
  tag: string;
  url: string;
  kernelUrl: string;
}

async function resolveDistro(): Promise<ReleaseInfo> {
  const tag = RELEASE_TAG || (await resolveReleaseTag());
  const base = `${GH_PROXY}https://github.com/${RELEASE_REPO}/releases/download/${encodeURIComponent(tag)}`;
  return {
    tag,
    url: `${base}/alpine.erofs`,
    kernelUrl: `${base}/unkernel.wasm`,
  };
}

export interface TailscaleBoot {
  spec: TailscaleSpec;
  onEvent: (event: TailscaleEvent) => void;
  onUnavailable?: (reason: string) => void;
}

export class KernelSession {
  private constructor(
    private readonly kernel: KernelHandle,
    public readonly audio: AudioOut,
    private readonly volumeRef: { value: number },
    public readonly audioIn: AudioIn | undefined,
    public readonly camera: Camera | undefined,
    private readonly input: InputHolder,
    private readonly deviceListeners: Set<() => void>,
    public guestUser?: string,
  ) {}

  get volume(): number {
    return this.volumeRef.value;
  }

  set volume(value: number) {
    this.volumeRef.value = clampVolume(value);
  }

  get cpus(): number {
    return this.kernel.stats().cpus;
  }

  get stats(): InstanceStats {
    return this.kernel.stats();
  }

  get displayMode(): { width: number; height: number } | null {
    return this.kernel.display?.mode ?? null;
  }

  async cpuTimes(): Promise<{ total: number; idle: number }[] | null> {
    try {
      const res = await this.exec("cat", ["/proc/stat"], { user: "root" });
      if (res.exitCode !== 0) return null;
      const times: { total: number; idle: number }[] = [];
      for (const line of res.stdout.split("\n")) {
        if (!/^cpu\d+\s/.test(line)) continue;
        const parts = line
          .trim()
          .split(/\s+/)
          .slice(1)
          .map(Number);
        if (parts.length < 4) continue;
        const idle = (parts[3] || 0) + (parts[4] || 0);
        const total = parts
          .slice(0, 8)
          .reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
        times.push({ total, idle });
      }
      return times.length ? times : null;
    } catch {
      return null;
    }
  }

  async memoryUsage(): Promise<{
    usedMiB: number;
    totalMiB: number;
    availableMiB: number;
    cachedMiB: number;
    freeMiB: number;
  } | null> {
    try {
      const res = await this.exec("cat", ["/proc/meminfo"], { user: "root" });
      if (res.exitCode !== 0) return null;
      const values = new Map<string, number>();
      for (const line of res.stdout.split("\n")) {
        const m = /^(\w+):\s+(\d+)\s+kB/.exec(line);
        if (m) values.set(m[1], Number(m[2]));
      }
      const total = values.get("MemTotal");
      if (!total) return null;
      const free = values.get("MemFree") ?? 0;
      const cached =
        (values.get("Buffers") ?? 0) + (values.get("Cached") ?? 0) + (values.get("SReclaimable") ?? 0);
      const available = values.get("MemAvailable") ?? free + cached;
      const toMiB = (kb: number): number => Math.round(kb / 1024);
      return {
        usedMiB: toMiB(Math.max(0, total - available)),
        totalMiB: toMiB(total),
        availableMiB: toMiB(available),
        cachedMiB: toMiB(cached),
        freeMiB: toMiB(free),
      };
    } catch {
      return null;
    }
  }

  get cpuLimit(): CpuLimit | undefined {
    return this.kernel.stats().cpuLimit;
  }

  get memoryMiB(): number {
    return this.kernel.memoryMiB;
  }

  get cmdline(): string {
    return this.kernel.cmdline;
  }

  static async boot(
    servers: string[],
    onProgress: (p: BootProgress) => void,
    tailscale?: TailscaleBoot,
    audioOptions?: AudioBootOptions,
    devices: DeviceSettings = DEFAULT_DEVICE_SETTINGS,
    machine: MachineSettings = DEFAULT_MACHINE_SETTINGS,
    onKernelLog?: (line: string) => void,
    dataDiskBackend: DataDiskBackend = "idb",
  ): Promise<KernelSession> {
    const settings = normalizeMachineSettings(machine);
    const memoryMiB = resolveMemoryMiB(settings, autoMemoryMiB().mib);
    const swapOptions =
      settings.swap === "zram" ? { zram: true } : settings.swap === "zswap" ? { zswap: Math.min(memoryMiB, 1024) } : {};
    const consoleRouter = settings.verbose
      ? new ConsoleRouter({ onKernelLine: (line) => onKernelLog?.(line) })
      : undefined;
    let spec = tailscale?.spec;
    if (spec) {
      try {
        await loadTailscale();
      } catch (err) {
        spec = undefined;
        tailscale?.onUnavailable?.(err instanceof Error ? err.message : String(err));
      }
    }
    const { volume: initialVolume, ...audioOutOptions } = audioOptions ?? {};
    const audio = createAudioOut(audioOutOptions);
    const volume = { value: clampVolume(initialVolume ?? 1) };
    const sound = createVolumeSink(audio, volume);
    const deviceListeners = new Set<() => void>();
    const notifyDevices = (): void => {
      for (const listener of deviceListeners) listener();
    };
    const audioIn = devices.microphone ? createAudioIn({ onChange: notifyDevices }) : undefined;
    const camera = devices.camera ? createCamera({ onChange: notifyDevices }) : undefined;
    const input: InputHolder = {
      state: { keyboard: false, mouse: false, tablet: false },
      listener: null,
    };
    const start = (distro: DistroSource, cachedKernel?: Uint8Array) =>
      createKernel({
        worker: true,
        distro,
        ...(cachedKernel ? { kernel: cachedKernel } : {}),
        cpus: settings.cpus,
        memoryMiB,
        jit: settings.jit,
        cmdline: settings.cmdline,
        ...swapOptions,
        ...(consoleRouter ? { onOutput: (bytes: Uint8Array) => consoleRouter.write(bytes) } : {}),
        disks: [{ kind: "data", template: "bundled", backend: dataDiskBackend }],
        net: {
          kind: "net",
          backend: { kind: "wisp", servers },
          ...(spec ? { tailscale: spec } : {}),
        },
        ...(spec && tailscale ? { onTailscale: tailscale.onEvent } : {}),
        sound: devices.sound ? sound : undefined,
        soundIn: audioIn,
        camera,
        usb: true,
        display: devices.display ? DISPLAY_SIZE : undefined,
        onInput: (state) => {
          input.state = state;
          input.listener?.(state);
        },
        gl: devices.gl,
        gpu: true,
        vk: devices.vk,
        va: true,
        onProgress,
      });
    let cachedKernel: Uint8Array | undefined;
    const startWithKernel = async (distro: DistroSource) => {
      if (!cachedKernel) return start(distro);
      try {
        return await start(distro, cachedKernel);
      } catch (err) {
        cachedKernel = undefined;
        console.warn("[webterm] failed to boot from cached kernel, retrying with bundled kernel:", err);
        await invalidateKernelCache();
        return start(distro);
      }
    };
    const startCached = async (cached: NonNullable<Awaited<ReturnType<typeof openCachedDistro>>>) => {
      const url = URL.createObjectURL(cached.file);
      try {
        const kernel = await startWithKernel({ kind: "http", url, readOnly: true });
        void kernel.exited.finally(() => URL.revokeObjectURL(url));
        return kernel;
      } catch (err) {
        URL.revokeObjectURL(url);
        throw err;
      }
    };
    try {
      cachedKernel = (await openCachedKernel())?.bytes;
      const cached = await openCachedDistro();
      let latest: ReleaseInfo | undefined;
      let kernel;
      if (cached) {
        try {
          kernel = await startCached(cached);
        } catch (err) {
          console.warn("[webterm] failed to boot from cached distro image, retrying from network:", err);
          await invalidateDistroCache();
          latest = await resolveDistro();
          kernel = await startWithKernel(latest.url);
        }
      } else {
        latest = await resolveDistro();
        kernel = await startWithKernel(latest.url);
      }
      const session = new KernelSession(kernel, audio, volume, audioIn, camera, input, deviceListeners);
      await session.ensureGuestUser();
      if (settings.autoUpdate) {
        const release = latest ? Promise.resolve(latest) : resolveDistro();
        void refreshDistroCache(() => release).catch((err) => {
          console.warn("[webterm] distro cache update failed:", err);
        });
        void refreshKernelCache(() => release.then(({ tag, kernelUrl }) => ({ tag, url: kernelUrl }))).catch((err) => {
          console.warn("[webterm] kernel cache update failed:", err);
        });
      }
      return session;
    } catch (err) {
      await Promise.allSettled([audio.close(), audioIn?.close(), camera?.close()]);
      throw err;
    }
  }

  get exited(): Promise<ExitResult> {
    return this.kernel.exited;
  }

  get usb(): Usb | undefined {
    return this.kernel.usb;
  }

  get evdev(): Evdev | undefined {
    return this.kernel.evdev;
  }

  get inputState(): InputState {
    return this.input.state;
  }

  onInput(listener: (state: InputState) => void): () => void {
    this.input.listener = listener;
    return () => {
      if (this.input.listener === listener) this.input.listener = null;
    };
  }

  onDeviceChange(listener: () => void): () => void {
    this.deviceListeners.add(listener);
    return () => this.deviceListeners.delete(listener);
  }

  displaySize(): { width: number; height: number } | null {
    const scanout = this.kernel.gl?.gpu?.scanout;
    if (scanout) return { width: scanout.width, height: scanout.height };
    const mode = this.kernel.display?.mode;
    return mode ? { width: mode.width, height: mode.height } : null;
  }

  drawDisplay(ctx: CanvasRenderingContext2D): boolean | null {
    return this.kernel.gl?.gpu?.drawFrame(ctx) ?? null;
  }

  displayFrame(out?: Uint8ClampedArray): DisplayFrame | null {
    return this.kernel.frame(out);
  }

  displayFrameSeq(): number | null {
    const kernel = this.kernel as KernelHandle & { frameSeq?: unknown };
    return typeof kernel.frameSeq === "number" ? kernel.frameSeq : null;
  }

  requestDisplayFrame(): void {
    const kernel = this.kernel as KernelHandle & { requestFrame?: () => void };
    if (typeof kernel.requestFrame === "function") kernel.requestFrame();
  }

  exec(file: string, args: readonly string[], opts?: ExecOptions & { encoding?: "utf8" }): Promise<ExecResult<string>>;
  exec(file: string, args: readonly string[], opts: ExecOptions & { encoding: "buffer" }): Promise<ExecResult<Uint8Array>>;
  exec(file: string, args: readonly string[], opts: ExecOptions = {}): Promise<ExecResult<string | Uint8Array>> {
    if (opts.encoding === "buffer") return this.kernel.exec(file, args, { ...opts, encoding: "buffer" });
    return this.kernel.exec(file, args, { ...opts, encoding: "utf8" });
  }

  spawnPipes(file: string, args: readonly string[], opts: { user?: string } = {}): Promise<Subprocess> {
    return this.kernel.spawn(file, args, { pty: false, user: opts.user });
  }

  mount(path: string, fs: FsSource, opts?: MountOptions): Promise<Mount> {
    return this.kernel.mount(path, fs, opts);
  }

  addCommand(name: string, handler: HostCommand, opts?: { timeout?: number }): Promise<void> {
    return this.kernel.addCommand(name, handler, opts);
  }

  spawnShell(opts: PtyOptions): Promise<Pty> {
    return this.kernel.spawn(undefined, undefined, opts);
  }

  sync(): Promise<boolean> {
    return this.kernel.sync();
  }

  async stop(): Promise<void> {
    await this.kernel.stop();
    await Promise.all([this.audio.close(), this.audioIn?.close(), this.camera?.close()]);
  }

  async stopAndResetData(): Promise<void> {
    await this.kernel.stop();
    await Promise.all([this.audio.close(), this.audioIn?.close(), this.camera?.close()]);
    await resetAllDataDisks();
  }

  async exportDataDisk(): Promise<{ size: number; blocks: number; parts: BlobPart[] }> {
    const kernel = this.kernel as typeof this.kernel & {
      exportDisk?: (index: number) => Promise<{ size: number; blocks: number; parts: BlobPart[] }>;
    };
    if (!kernel.exportDisk) throw new Error(t("kernel.exportUnsupported"));
    return kernel.exportDisk(0);
  }

  // The image ships the account as "user"; rename it once on this browser's data disk.
  private async ensureGuestUser(): Promise<void> {
    const U = GUEST_USER;
    const script = `
if [ -e /etc/.term ]; then exit 0; fi
set -e
[ -u /bin/busybox ] || chmod u+s /bin/busybox
if ! id ${U} >/dev/null 2>&1; then
  if ! id user >/dev/null 2>&1; then exit 3; fi
  sed -i 's|^user:x:1000:1000::/home/user:|${U}:x:1000:1000::/home/${U}:|' /etc/passwd
  sed -i 's|^user:|${U}:|' /etc/shadow
  sed -i 's/^user:/${U}:/; s/:user$/:${U}/; s/,user$/,${U}/; s/,user,/,${U},/' /etc/group
  sed -i 's/ user$/ ${U}/' /etc/doas.d/kw-user.conf
  mv /home/user /home/${U}
fi
printf 'root:${U}\\n${U}:${U}\\n' | chpasswd
touch /etc/.term
`;
    try {
      const res = await this.exec("sh", ["-c", script], { user: "root" });
      if (res.exitCode === 0) this.guestUser = U;
      else console.warn(`[webterm] could not rename guest user to ${U} (exit ${res.exitCode}): ${res.stderr.trim()}`);
    } catch (err) {
      console.warn(`[webterm] could not rename guest user to ${U}:`, err);
    }
  }
}
