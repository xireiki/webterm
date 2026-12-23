import {
  createAudioOut,
  createKernel,
  loadTailscale,
  resetDataDisk,
  type AudioOut,
  type AudioOutState,
  type BlockDevice,
  type BootProgress,
  type DisplayFrame,
  type ExecOptions,
  type ExecResult,
  type ExitResult,
  type KernelHandle,
  type Pty,
  type PtyOptions,
  type Subprocess,
  type TailscaleEvent,
  type TailscaleSpec,
  type Usb,
} from "unkernel";
import { clampVolume } from "../domain/audio";
import { createVolumeSink, type AudioBootOptions } from "./audio";
import { invalidateDistroCache, openCachedDistro, refreshDistroCache } from "./distro-cache";
export type { AudioOutState, BootProgress, Pty };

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

async function resolveDistro(): Promise<{ tag: string; url: string }> {
  const tag = RELEASE_TAG || (await resolveReleaseTag());
  return {
    tag,
    url: `${GH_PROXY}https://github.com/${RELEASE_REPO}/releases/download/${encodeURIComponent(tag)}/alpine.erofs`,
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
    public guestUser?: string,
  ) {}

  get volume(): number {
    return this.volumeRef.value;
  }

  set volume(value: number) {
    this.volumeRef.value = clampVolume(value);
  }

  static async boot(
    servers: string[],
    onProgress: (p: BootProgress) => void,
    tailscale?: TailscaleBoot,
    audioOptions?: AudioBootOptions,
  ): Promise<KernelSession> {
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
    const start = (distro: string | BlockDevice) =>
      createKernel({
        distro,
        disks: [{ kind: "data", template: "bundled" }],
        net: {
          kind: "net",
          backend: { kind: "wisp", servers },
          ...(spec ? { tailscale: spec } : {}),
        },
        ...(spec && tailscale ? { onTailscale: tailscale.onEvent } : {}),
        sound,
        usb: true,
        display: DISPLAY_SIZE,
        gl: true,
        gpu: true,
        va: true,
        onProgress,
      });
    try {
      const cached = await openCachedDistro();
      let latest: { tag: string; url: string } | undefined;
      let kernel;
      if (cached) {
        try {
          kernel = await start(cached.disk);
        } catch (err) {
          console.warn("[webterm] failed to boot from cached distro image, retrying from network:", err);
          await invalidateDistroCache();
          latest = await resolveDistro();
          kernel = await start(latest.url);
        }
      } else {
        latest = await resolveDistro();
        kernel = await start(latest.url);
      }
      const session = new KernelSession(kernel, audio, volume);
      await session.ensureGuestUser();
      void refreshDistroCache(resolveDistro, latest).catch((err) => {
        console.warn("[webterm] distro cache update failed:", err);
      });
      return session;
    } catch (err) {
      await audio.close();
      throw err;
    }
  }

  get exited(): Promise<ExitResult> {
    return this.kernel.exited;
  }

  get usb(): Usb | undefined {
    return this.kernel.usb;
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

  displayFrame(): DisplayFrame | null {
    return this.kernel.frame();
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

  spawnShell(opts: PtyOptions): Promise<Pty> {
    return this.kernel.spawn(undefined, undefined, opts);
  }

  sync(): Promise<boolean> {
    return this.kernel.sync();
  }

  async stop(): Promise<void> {
    await this.kernel.stop();
    await this.audio.close();
  }

  async stopAndResetData(): Promise<void> {
    await this.kernel.stop();
    await this.audio.close();
    await resetDataDisk();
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
