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

const response = (focus: string): Response =>
  ({ ok: true, json: async () => ({ focus }) }) as Response;

function detail(mode: "live" | "demo" = "live", tvFocusId: string | undefined = "h2c"): HTMLElement {
  const ctx = { now: Date.now(), mode, stageWidth: 800, sources: {}, settings: { ...settings, tvFocusId } };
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
  it("sends YES for the selected camera and NO for the grid while keeping WATCH LIVE", async () => {
    let focus = "grid";
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit): Promise<Response> => {
      if (options?.method === "POST") focus = JSON.parse(String(options.body)).focus as string;
      return response(focus);
    });
    vi.stubGlobal("fetch", fetchMock);
    const root = detail();
    const yes = root.querySelector<HTMLButtonElement>(".cam-tv-yes")!;
    const no = root.querySelector<HTMLButtonElement>(".cam-tv-no")!;
    const status = root.querySelector<HTMLElement>(".cam-tv-status")!;
    expect(root.querySelector(".cam-watch")).not.toBeNull();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SHOWING GRID"));
    expect(no.getAttribute("aria-pressed")).toBe("true");

    yes.click();
    await vi.waitFor(() => expect(status.textContent).toBe("H2C ON TV"));
    expect(yes.getAttribute("aria-pressed")).toBe("true");
    no.click();
    await vi.waitFor(() => expect(status.textContent).toBe("TV SHOWING GRID"));

    const commands = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")
      .map(([, options]) => JSON.parse(String(options?.body)).focus);
    expect(commands).toEqual(["h2c", "grid"]);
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
    expect(detail("demo").querySelector(".cam-tv-control")).toBeNull();
  });
});
