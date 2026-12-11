import { describe, expect, it } from "vitest";
import command57 from "../layouts/command-57.json";
import command1080 from "../layouts/command-1080.json";
import { SourceHub } from "../src/core/sources";
import { homeModule } from "../src/modules/home";
import { dryingTileLine, labModule, parseLab } from "../src/modules/lab";

const NOW = Date.parse("2026-12-11T20:30:00Z");
const feed = {
  schema_version: "AP3X-PRINTERS-1", generated_at: new Date(NOW).toISOString(),
  devices: [
    { key: "blackbox", name: "BLACKBOX", model: "Bambu Lab X1 Carbon", kind: "fdm", state: "error" },
    { key: "h2c", name: "H2C", model: "Bambu Lab H2C", kind: "fdm", state: "error", error: "Printer error",
      drying: [{ unit_id: 128, unit: "AMS HT-A", state: "drying", remaining_s: 171780,
        total_s: 172800, material: "TPU", target_c: 65 }] },
    { key: "p2s", name: "P2S", model: "Bambu Lab P2S", kind: "fdm", state: "finished", drying: [] },
  ],
};

function context(stageWidth: number) {
  const hub = new SourceHub(async () => null, () => NOW);
  for (const source of labModule.sources) hub.register(source);
  return { now: NOW, mode: "live" as const, stageWidth, settings: {}, sources: hub.fromPayloads({ printers: feed }) };
}

describe("AMS drying on Command 57", () => {
  it("distinguishes active, known none, and unavailable telemetry", () => {
    const devices = parseLab(feed, NOW).devices;
    expect(devices[0]?.drying).toBeNull();
    expect(devices[1]?.drying).toEqual([{
      unitId: 128, unit: "AMS HT-A", remaining: 171780, total: 172800, material: "TPU", targetC: 65,
    }]);
    expect(devices[2]?.drying).toEqual([]);
    expect(dryingTileLine(devices[1]!)).toBe("AMS HT-A · DRYING · 47H 43M LEFT");
    expect(dryingTileLine(devices[0]!)).toBeNull();
    expect(dryingTileLine(devices[2]!)).toBeNull();
  });

  it("renders the active unit and its cycle on full and 1080 layouts without hiding printer state", () => {
    for (const [layout, width] of [[command57, 7680], [command1080, 3200]] as const) {
      expect(JSON.stringify(layout)).toContain('"module":"lab-printers"');
      const ctx = context(width), model = labModule.model(ctx);
      const body = document.createElement("div");
      labModule.render(body, model, ctx);
      expect(body.querySelectorAll(".lab-tile")).toHaveLength(3);
      expect(body.querySelectorAll(".lab-drying-line")).toHaveLength(1);
      expect(body.textContent).toContain("Printer error");
      expect(body.textContent).toContain("AMS HT-A · DRYING · 47H 43M LEFT");

      const detail = labModule.detail!(model, ctx, { state: {}, rebuild() {} });
      const text = detail.sections.map((section) => section.textContent).join(" ");
      expect(text).toContain("AMS HT-A");
      expect(text).toContain("47H 43M LEFT");
      expect(text).toContain("48H CYCLE");
      expect(text).toContain("TPU");
      expect(text).toContain("65°C TARGET");
      expect(text).toContain("NO ACTIVE DRYERS");
      expect(text).toContain("STATUS UNAVAILABLE");
    }
  });

  it("shows every active dryer and labels a configured cycle when remaining time is unknown", () => {
    const payload = { ...feed, devices: [{ ...feed.devices[1], drying: [
      { unit_id: 128, unit: "AMS HT-A", state: "drying", remaining_s: null, total_s: 172800 },
      { unit_id: 129, unit: "AMS HT-B", state: "drying", remaining_s: 3600, total_s: 7200 },
    ] }] };
    const device = parseLab(payload, NOW).devices[0]!;
    expect(dryingTileLine(device)).toBe("AMS HT-A · DRYING · 48H CYCLE · +1 MORE");
    expect(device.drying).toHaveLength(2);
  });

  it("reports AMS drying instead of all idle while preserving printer error precedence", () => {
    const idleFeed = { ...feed, devices: feed.devices.map((device) => ({ ...device, state: "idle", error: null })) };
    const hub = new SourceHub(async () => null, () => NOW);
    for (const source of labModule.sources) hub.register(source);
    const ctx = { now: NOW, mode: "live" as const, stageWidth: 3200, settings: {}, sources: hub.fromPayloads({ printers: idleFeed }) };
    const model = labModule.model(ctx);
    expect(labModule.chip!(model)).toEqual({ label: "1 AMS DRYING", tone: "info" });
    expect(labModule.detail!(model, ctx, { state: {}, rebuild() {} }).chip).toEqual({ label: "1 AMS DRYING", tone: "info" });

    const homeHub = new SourceHub(async () => null, () => NOW);
    for (const source of homeModule.sources) homeHub.register(source);
    const homeCtx = { now: NOW, mode: "live" as const, stageWidth: 800,
      settings: { place: "LAB", pages: { printers: "printers" } }, sources: homeHub.fromPayloads({ printers: idleFeed }) };
    const card = homeModule.model(homeCtx).cards.find((item) => item.key === "printers");
    expect(card).toMatchObject({ detail: "1 AMS drying", tone: "info" });
    expect(labModule.chip!(parseLab(feed, NOW))).toEqual({ label: "2 ERROR", tone: "bad" });
  });
});
