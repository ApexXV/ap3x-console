import { button, el } from "../../core/dom";
import { note } from "../../core/detail";
import { clockWithSeconds } from "../../core/format";
import type { ModuleManifest, RunMode } from "../../core/types";
import "./camera.css";

/* A still-frame camera: the frame URL (e.g. go2rtc's /api/frame.jpeg) is reloaded on its own
 * short cycle, independent of the console refresh, with a scan sweep on each new frame.
 * Only the image loads; credentials stay in go2rtc's config on the host. */

type TvCameraId = "x1c" | "h2c" | "p2s" | "h3c";
type TvFocus = TvCameraId | "r1" | "formlabs" | "grid";
interface TvMusic { playing: boolean; volume: number; revision: number }
const TV_FOCUS_URL = "http://100.75.103.34:8792/state";
const TV_FOCUS_VALUES: readonly TvFocus[] = ["grid", "x1c", "h2c", "p2s", "r1", "formlabs", "h3c"];

function tvCameraId(value: unknown): TvCameraId | null {
  return value === "x1c" || value === "h2c" || value === "p2s" || value === "h3c" ? value : null;
}

function tvFocus(value: unknown): TvFocus | null {
  return TV_FOCUS_VALUES.find((candidate) => candidate === value) ?? null;
}

export interface CameraModel {
  url: string; mode: RunMode; everyMs: number; label: string; streamUrl: string | null; liveMinutes: number;
  tvFocusId?: TvCameraId | null;
}

const state = new WeakMap<HTMLElement, { timer: ReturnType<typeof setInterval>; lastGood: number; url: string }>();
/** Last good frame per URL, so the chip the console redraws each refresh reflects the frame loop. */
const lastFrame = new Map<string, { good: number; failed: boolean }>();
const RETAIN_MS = 45_000;

/** "ONLINE" when a frame from this URL loaded within the last 45 s, "WAIT" otherwise (for status tiles). */
export function cameraState(url: string, now = Date.now()): "ONLINE" | "WAIT" {
  const last = lastFrame.get(url);
  return last && !last.failed && now - last.good <= RETAIN_MS ? "ONLINE" : "WAIT";
}

function attach(body: HTMLElement, m: CameraModel, chipHost: () => HTMLElement | null): void {
  const existing = state.get(body);
  if (existing && existing.url === m.url) return;
  if (existing) clearInterval(existing.timer);
  const frame = el("div", "cam-frame");
  const img = el("img");
  img.alt = `${m.label} camera frame`;
  const scan = el("span", "cam-scan");
  const stamp = el("span", "cam-stamp", "--:--:--");
  const empty = el("div", "cam-empty", m.mode === "demo" ? "DEMO · LIVE FRAMES ON THE HOST ONLY" : "WAITING FOR A FRAME");
  frame.append(img, scan, stamp, empty);
  body.replaceChildren(frame);
  // The loop stops by itself once the panel leaves the page (the layout editor rebuilds panels).
  const entry = { timer: setInterval(() => { if (body.isConnected) load(); else { clearInterval(entry.timer); state.delete(body); } }, m.everyMs), lastGood: 0, url: m.url };
  state.set(body, entry);
  const setChip = (label: string, tone: string) => {
    const chip = chipHost();
    if (chip) { chip.textContent = label; chip.dataset.tone = tone; }
  };
  img.onload = () => {
    entry.lastGood = Date.now();
    lastFrame.set(m.url, { good: entry.lastGood, failed: false });
    img.classList.add("is-live");
    empty.hidden = true;
    stamp.textContent = clockWithSeconds(new Date().toISOString());
    scan.classList.remove("run"); void scan.offsetWidth; scan.classList.add("run");
    setChip("LIVE", "good");
  };
  img.onerror = () => {
    const retained = Date.now() - entry.lastGood <= RETAIN_MS;
    lastFrame.set(m.url, { good: entry.lastGood, failed: true });
    img.classList.toggle("is-live", retained);
    empty.hidden = retained;
    setChip(retained ? "RETAINED" : "FRAME OFFLINE", retained ? "warn" : "bad");
  };
  const load = () => {
    // Skip while the panel is hidden (another page of a paged layout); the next tick catches up.
    if (m.mode === "demo" || !body.isConnected || body.offsetParent === null) return;
    img.src = `${m.url}${m.url.includes("?") ? "&" : "?"}v=${Date.now()}`;
  };
  load();
}

/* Live video: go2rtc's own player page in a full-screen layer outside the console's detail view,
 * so console refreshes don't restart the stream. It closes on CLOSE or after `liveMinutes`. */
let live: { layer: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;

export function closeLive(): void {
  if (!live) return;
  clearTimeout(live.timer);
  live.layer.remove();
  live = null;
}

export function openLive(m: CameraModel, host: HTMLElement = document.body): void {
  if (!m.streamUrl) return;
  closeLive();
  const layer = el("div", "cam-live");
  const bar = el("div", "cam-live-bar");
  bar.append(el("b", "", `${m.label.toUpperCase()} · LIVE`), el("span", "", `closes after ${m.liveMinutes} min`), button("CLOSE", "Close the live view", closeLive, "btn cam-live-close"));
  const frame = el("iframe");
  frame.src = m.streamUrl;
  frame.title = `${m.label} live video`;
  frame.allow = "autoplay; fullscreen";
  layer.append(bar, frame);
  host.append(layer);
  live = { layer, timer: setTimeout(closeLive, m.liveMinutes * 60_000) };
}

async function requestTvFocus(next?: TvFocus): Promise<TvFocus> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const options: RequestInit = { cache: "no-store", signal: controller.signal };
  if (next !== undefined) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify({ focus: next });
  }
  try {
    const response = await fetch(TV_FOCUS_URL, options);
    if (!response.ok) throw new Error("TV focus service did not accept the request");
    const payload: unknown = await response.json();
    const value = payload !== null && typeof payload === "object" && "focus" in payload
      ? tvFocus(payload.focus) : null;
    if (!value) throw new Error("TV focus service returned an invalid state");
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

async function requestTvMusic(next?: { playing?: boolean; volume?: number }): Promise<TvMusic> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const options: RequestInit = { cache: "no-store", signal: controller.signal };
  if (next !== undefined) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify({ music: next });
  }
  try {
    const response = await fetch(TV_FOCUS_URL, options);
    if (!response.ok) throw new Error("TV music service did not accept the request");
    const payload: unknown = await response.json();
    if (payload === null || typeof payload !== "object" || !("music" in payload)) throw new Error("TV music state unavailable");
    const music = payload.music;
    if (music === null || typeof music !== "object" || !("playing" in music) || !("volume" in music) || !("revision" in music)
      || typeof music.playing !== "boolean" || typeof music.volume !== "number" || !Number.isFinite(music.volume)
      || music.volume < 0 || music.volume > 1 || typeof music.revision !== "number" || !Number.isSafeInteger(music.revision)
      || music.revision < 0) throw new Error("TV music service returned an invalid state");
    return { playing: music.playing, volume: music.volume, revision: music.revision };
  } finally {
    clearTimeout(timeout);
  }
}

function tvControls(id: TvCameraId, label: string): HTMLElement {
  const controls = el("div", "cam-tv-control");
  const prompt = el("strong", "cam-tv-prompt", `EXPAND ${label.toUpperCase()} ON TV?`);
  const status = el("span", "cam-tv-status", "CHECKING TV");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  let busy = false;
  let revision = 0;
  const updateKnown = (focus: TvFocus) => {
    status.textContent = focus === id ? `${label.toUpperCase()} ON TV`
      : focus === "grid" ? "TV SHOWING GRID" : `${focus.toUpperCase()} ON TV`;
    yes.classList.toggle("is-active", focus === id);
    no.classList.toggle("is-active", focus === "grid");
    yes.setAttribute("aria-pressed", String(focus === id));
    no.setAttribute("aria-pressed", String(focus === "grid"));
  };
  const send = async (next: TvFocus) => {
    if (busy) return;
    revision++;
    busy = true;
    yes.disabled = no.disabled = true;
    status.textContent = "UPDATING TV";
    try {
      const confirmed = await requestTvFocus(next);
      if (confirmed !== next) throw new Error("TV focus service did not confirm the change");
      updateKnown(confirmed);
    } catch {
      status.textContent = "TV CHANGE FAILED · RETRY";
    } finally {
      busy = false;
      yes.disabled = no.disabled = false;
    }
  };
  const yes = button("YES", `Expand ${label} on the TV`, () => { void send(id); }, "btn cam-tv-yes");
  const no = button("NO", "Return the TV to the camera grid", () => { void send("grid"); }, "btn cam-tv-no");
  controls.append(prompt, status, yes, no);
  const initialRevision = revision;
  void requestTvFocus().then((focus) => {
    if (revision === initialRevision) updateKnown(focus);
  }).catch(() => {
    if (revision === initialRevision) status.textContent = "TV STATUS UNAVAILABLE";
  });
  return controls;
}

function tvMusicControls(): HTMLElement {
  const controls = el("div", "cam-music-control");
  const copy = el("div", "cam-music-copy");
  const prompt = el("strong", "cam-music-prompt", "LOFI TOKYO · TV");
  const status = el("span", "cam-music-status", "CHECKING TV MUSIC");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  copy.append(prompt, status);
  let current: TvMusic | null = null;
  let busy = false;
  let revision = 0;
  const refreshDisabled = () => {
    play.disabled = pause.disabled = busy;
    quieter.disabled = busy || current === null || current.volume <= 0;
    louder.disabled = busy || current === null || current.volume >= 1;
  };
  const updateKnown = (music: TvMusic) => {
    current = music;
    const percent = Math.round(music.volume * 100);
    status.textContent = `TV SET TO ${music.playing ? "PLAY" : "PAUSE"} · VOL ${percent}%`;
    play.classList.toggle("is-active", music.playing);
    pause.classList.toggle("is-active", !music.playing);
    play.setAttribute("aria-pressed", String(music.playing));
    pause.setAttribute("aria-pressed", String(!music.playing));
    refreshDisabled();
  };
  const send = async (next: { playing?: boolean; volume?: number }) => {
    if (busy) return;
    revision++;
    busy = true;
    refreshDisabled();
    status.textContent = "UPDATING TV MUSIC";
    try {
      const confirmed = await requestTvMusic(next);
      if ((next.playing !== undefined && confirmed.playing !== next.playing)
        || (next.volume !== undefined && Math.abs(confirmed.volume - next.volume) > 0.001)) {
        throw new Error("TV music service did not confirm the change");
      }
      updateKnown(confirmed);
    } catch {
      status.textContent = "MUSIC CHANGE FAILED · RETRY";
    } finally {
      busy = false;
      refreshDisabled();
    }
  };
  const changeVolume = (step: number) => {
    if (!current) return;
    const percent = Math.max(0, Math.min(100, Math.round(current.volume * 100) + step));
    void send({ volume: percent / 100 });
  };
  const play = button("▶ PLAY", "Start or retry LoFi Tokyo on the TV", () => { void send({ playing: true }); }, "btn cam-music-play");
  const pause = button("❚❚ PAUSE", "Pause LoFi Tokyo on the TV", () => { void send({ playing: false }); }, "btn cam-music-pause");
  const quieter = button("VOL −", "Lower TV music volume by 10 percent", () => changeVolume(-10), "btn cam-music-quieter");
  const louder = button("VOL +", "Raise TV music volume by 10 percent", () => changeVolume(10), "btn cam-music-louder");
  controls.append(copy, play, pause, quieter, louder);
  refreshDisabled();
  const initialRevision = revision;
  void requestTvMusic().then((music) => {
    if (revision === initialRevision) updateKnown(music);
  }).catch(() => {
    if (revision === initialRevision) status.textContent = "TV MUSIC STATUS UNAVAILABLE";
  });
  return controls;
}

export const cameraModule: ModuleManifest<CameraModel, { url: string; refreshSeconds: number; label: string; streamUrl: string; liveMinutes: number; tvFocusId?: string }> = {
  id: "camera",
  title: "CAMERA",
  description: "A camera still frame refreshed every few seconds from a frame URL such as go2rtc's frame.jpeg.",
  version: "1.0.0",
  defaults: { url: "/go2rtc/api/frame.jpeg?src=office_cam_wall", refreshSeconds: 5, label: "Camera", streamUrl: "", liveMinutes: 10 },
  sources: [],

  model: (ctx) => ({
    url: ctx.settings.url, mode: ctx.mode, everyMs: Math.max(2, ctx.settings.refreshSeconds) * 1000, label: ctx.settings.label,
    streamUrl: ctx.settings.streamUrl || null, liveMinutes: Math.min(60, Math.max(1, ctx.settings.liveMinutes || 10)),
    tvFocusId: tvCameraId(ctx.settings.tvFocusId),
  }),

  render(body, m) {
    attach(body, m, () => body.closest(".panel")?.querySelector<HTMLElement>(":scope > header .chip") ?? null);
  },

  chip(m) {
    if (m.mode === "demo") return { label: "DEMO · NO FEED", tone: "info" };
    const last = lastFrame.get(m.url);
    if (!last) return { label: "WAIT", tone: "muted" };
    if (!last.failed) return { label: "LIVE", tone: "good" };
    return Date.now() - last.good <= RETAIN_MS ? { label: "RETAINED", tone: "warn" } : { label: "FRAME OFFLINE", tone: "bad" };
  },

  detail(m) {
    const frame = el("div", "cam-frame is-large");
    const img = el("img", m.mode === "demo" ? "" : "is-live");
    img.alt = `${m.label} camera frame`;
    if (m.mode !== "demo") img.src = `${m.url}${m.url.includes("?") ? "&" : "?"}v=${Date.now()}`;
    frame.append(img);
    const sections = [m.mode === "demo" ? note("Live frames are shown on the host only.") : frame];
    if (m.mode === "live" && (m.streamUrl || m.tvFocusId)) {
      const actions = el("div", "cam-detail-actions");
      if (m.streamUrl) actions.append(button("▶ WATCH LIVE", "Open the live video stream", () => openLive(m), "btn cam-watch"));
      if (m.tvFocusId) actions.append(tvControls(m.tvFocusId, m.label), tvMusicControls());
      sections.push(actions);
    }
    return {
      title: m.label.toUpperCase(), foot: "Still frames and live video come from the host's camera relay; nothing is recorded by the console",
      columns: "minmax(0, 1fr)", rows: sections.length > 1 ? "minmax(0, 1fr) auto" : "minmax(0, 1fr)",
      sections,
    };
  },
};
