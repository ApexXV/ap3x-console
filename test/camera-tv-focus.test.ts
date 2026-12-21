import { afterEach, describe, expect, it, vi } from "vitest";
import { cameraModule } from "../src/modules/camera";

const settings = {
  url: "/go2rtc/api/frame.jpeg?src=lab_h2c",
  refreshSeconds: 3,
  label: "H2C",
  streamUrl: "/go2rtc/stream.html?src=lab_h2c&mode=mse",
  liveMinutes: 10,
  tvFocusId: "h2c",
};

const response = (focus: string, music = { playing: true, volume: 0.1, revision: 0 }): Response =>
  ({ ok: true, json: async () => ({ focus, music }) }) as Response;

function detail(mode: "live" | "demo" = "live", tvFocusId: string | undefined = "h2c", label = "H2C"): HTMLElement {
  const ctx = { now: Date.now(), mode, stageWidth: 800, sources: {}, settings: { ...settings, tvFocusId, label } };
  const model = cameraModule.model(ctx);
  const view = cameraModule.detail!(model, ctx, { state: {}, rebuild() {} });
  const root = document.createElement("div");
  root.append(...view.sections);
  document.body.append(root);
  return root;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("LabTouch camera TV control", () => {
  it.each([["h2c", "H2C"], ["h3c", "H3C"]] as const)("sends YES for %s and NO for the grid while keeping WATCH LIVE", async (cameraId, label) => {
    let focus = "grid";
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit): Promise<Response> => {
      if (options?.method === "POST") focus = JSON.parse(String(options.body)).focus as string;
      return response(focus);
    });
    vi.stubGlobal("fetch", fetchMock);
    const root = detail("live", cameraId, label);
    const yes = root.querySelector<HTMLButtonElement>(".cam-tv-yes")!;
    const no = root.querySelector<HTMLButtonElement>(".cam-tv-no")!;
    const status = root.querySelector<HTMLElement>(".cam-tv-status")!;
    expect(root.querySelector(".cam-watch")).not.toBeNull();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SHOWING GRID"));
    expect(no.getAttribute("aria-pressed")).toBe("true");

    yes.click();
    await vi.waitFor(() => expect(status.textContent).toBe(`${label} ON TV`));
    expect(yes.getAttribute("aria-pressed")).toBe("true");
    no.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SHOWING GRID"));

    const commands = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")
      .map(([, options]) => JSON.parse(String(options?.body)).focus);
    expect(commands).toEqual([cameraId, "grid"]);
    expect(fetchMock.mock.calls.every(([url]) => String(url) === "http://100.75.103.34:8792/state")).toBe(true);
  });

  it("reports a failed command and allows a deliberate retry", async () => {
    let fail = true;
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit): Promise<Response> => {
      if (options?.method === "POST" && fail) {
        fail = false;
        return { ok: false } as Response;
      }
      return response(options?.method === "POST" ? "h2c" : "grid");
    });
    vi.stubGlobal("fetch", fetchMock);
    const root = detail();
    const yes = root.querySelector<HTMLButtonElement>(".cam-tv-yes")!;
    const status = root.querySelector<HTMLElement>(".cam-tv-status")!;
    await vi.waitFor(() => expect(status.textContent).toBe("TV SHOWING GRID"));

    yes.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV CHANGE FAILED · RETRY"));
    expect(yes.disabled).toBe(false);
    yes.click();
    await vi.waitFor(() => expect(status.textContent).toBe("H2C ON TV"));
  });

  it("keeps controls off unlinked cameras and demo layouts", () => {
    expect(detail("live", "r1").querySelector(".cam-tv-control")).toBeNull();
    expect(document.querySelector(".cam-music-control")).toBeNull();
    expect(detail("demo").querySelector(".cam-tv-control")).toBeNull();
    expect(document.querySelector(".cam-music-control")).toBeNull();
  });

  it("starts, pauses, and adjusts TV music from LabTouch with confirmed state", async () => {
    let music = { playing: true, volume: 0.1, revision: 0 };
    const commands: unknown[] = [];
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit): Promise<Response> => {
      if (options?.method === "POST") {
        const command = JSON.parse(String(options.body)) as { music?: { playing?: boolean; volume?: number } };
        if (command.music) {
          commands.push(command);
          music = { ...music, ...command.music, revision: music.revision + 1 };
        }
      }
      return response("grid", music);
    });
    vi.stubGlobal("fetch", fetchMock);
    const root = detail();
    const status = root.querySelector<HTMLElement>(".cam-music-status")!;
    const play = root.querySelector<HTMLButtonElement>(".cam-music-play")!;
    const pause = root.querySelector<HTMLButtonElement>(".cam-music-pause")!;
    const quieter = root.querySelector<HTMLButtonElement>(".cam-music-quieter")!;
    const louder = root.querySelector<HTMLButtonElement>(".cam-music-louder")!;
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PLAY · VOL 10%"));
    expect(play.getAttribute("aria-pressed")).toBe("true");

    pause.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PAUSE · VOL 10%"));
    expect(pause.getAttribute("aria-pressed")).toBe("true");
    play.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PLAY · VOL 10%"));
    louder.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PLAY · VOL 20%"));
    quieter.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PLAY · VOL 10%"));

    expect(commands).toEqual([
      { music: { playing: false } }, { music: { playing: true } },
      { music: { volume: 0.2 } }, { music: { volume: 0.1 } },
    ]);
    expect(fetchMock.mock.calls.every(([url]) => String(url) === "http://100.75.103.34:8792/state")).toBe(true);
  });

  it("shows TV music command failure and retries only when tapped again", async () => {
    let fail = true;
    let music = { playing: true, volume: 0.1, revision: 0 };
    let posts = 0;
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit): Promise<Response> => {
      if (options?.method === "POST" && JSON.parse(String(options.body)).music) {
        posts++;
        if (fail) { fail = false; return { ok: false } as Response; }
        music = { ...music, playing: false, revision: music.revision + 1 };
      }
      return response("grid", music);
    });
    vi.stubGlobal("fetch", fetchMock);
    const root = detail();
    const status = root.querySelector<HTMLElement>(".cam-music-status")!;
    const pause = root.querySelector<HTMLButtonElement>(".cam-music-pause")!;
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PLAY · VOL 10%"));
    pause.click();
    await vi.waitFor(() => expect(status.textContent).toBe("MUSIC CHANGE FAILED · RETRY"));
    expect(posts).toBe(1);
    expect(pause.disabled).toBe(false);
    pause.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SET TO PAUSE · VOL 10%"));
    expect(posts).toBe(2);
  });
});
