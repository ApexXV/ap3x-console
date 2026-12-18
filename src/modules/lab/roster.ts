import type { LabDevice, LabModel } from "./index";

const EXPECTED = [
  { id: "x1c", name: "X1C", kind: "fdm", planned: false },
  { id: "h2c", name: "H2C", kind: "fdm", planned: false },
  { id: "p2s", name: "P2S", kind: "fdm", planned: false },
  { id: "r1", name: "R1 LASER", kind: "laser", planned: true, pendingLabel: "SETUP" },
  { id: "formlabs", name: "FORM STUDIO 1", kind: "resin", planned: true, pendingLabel: "ARRIVING" },
  { id: "h3c", name: "H3C", kind: "fdm", planned: true, pendingLabel: "SETUP" },
] as const;

export interface RosterEntry {
  name: string;
  kind: LabDevice["kind"];
  device: LabDevice | null;
  planned?: boolean;
  pendingLabel?: string;
}

const norm = (value: string | null | undefined): string => (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function rosterId(device: LabDevice): string | null {
  const key = norm(device.key), name = norm(device.name), model = norm(device.model);
  if (key === "x1c" || key === "blackbox" || model === "bambu lab x1 carbon" || name === "x1c") return "x1c";
  if (key === "h2c" || model === "bambu lab h2c") return "h2c";
  if (key === "p2s" || model === "bambu lab p2s") return "p2s";
  if (key === "r1" || model === "bambu lab r1" || name === "r1 laser") return "r1";
  if (key === "h3c" || model === "bambu lab h3c") return "h3c";
  if (key === "formlabs" || key === "form-studio-1" || model.includes("form studio 1") || model.startsWith("formlabs") || name.startsWith("formlabs")) return "formlabs";
  return null;
}

/** Expected lab devices first, followed by any additional devices from the live collector. */
export function labRosterEntries(lab: LabModel): RosterEntry[] {
  const used = new Set<LabDevice>();
  const entries: RosterEntry[] = EXPECTED.map((expected) => {
    const device = lab.devices.find((candidate) => !used.has(candidate) && rosterId(candidate) === expected.id) ?? null;
    if (device) used.add(device);
    return { name: expected.name, kind: expected.kind, device, planned: expected.planned, pendingLabel: "pendingLabel" in expected ? expected.pendingLabel : undefined };
  });
  for (const device of lab.devices) {
    if (!used.has(device)) entries.push({ name: device.name, kind: device.kind, device });
  }
  return entries;
}

export function labRosterCoverage(lab: LabModel): { present: number; expected: number; missing: number } {
  const entries = labRosterEntries(lab).slice(0, EXPECTED.length).filter((entry) => !entry.planned);
  const present = entries.filter((entry) => entry.device !== null).length;
  return { present, expected: entries.length, missing: entries.length - present };
}
