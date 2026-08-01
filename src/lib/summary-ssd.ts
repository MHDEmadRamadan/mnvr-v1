/**
 * SSD Summary helpers — store remains freeform text on storage.summary_ssd.
 * Structured UI serializes to stable "Label: value" lines; legacy text is preserved.
 */

export type KnownSummarySsdKind = "crc" | "ata" | "maxTemp" | "badBlock";

export type SummarySsdEntry =
  | { kind: KnownSummarySsdKind; value: string }
  | { kind: "other"; name: string; value: string }
  | { kind: "raw"; text: string };

export const KNOWN_SUMMARY_SSD_OPTIONS: {
  kind: KnownSummarySsdKind | "other";
  label: string;
}[] = [
  { kind: "crc", label: "CRC Error" },
  { kind: "ata", label: "ATA Error" },
  { kind: "maxTemp", label: "Max Temperature" },
  { kind: "badBlock", label: "Bad Block" },
  { kind: "other", label: "Other" },
];

const KNOWN_LABELS: Record<KnownSummarySsdKind, string> = {
  crc: "CRC Error",
  ata: "ATA Error",
  maxTemp: "Max Temperature",
  badBlock: "Bad Block",
};

const KNOWN_ALIASES: { kind: KnownSummarySsdKind; pattern: RegExp }[] = [
  { kind: "crc", pattern: /^crc[\s._-]*error$/i },
  { kind: "ata", pattern: /^ata[\s._-]*error$/i },
  { kind: "maxTemp", pattern: /^max[\s._-]*(temp|temperature)$/i },
  { kind: "badBlock", pattern: /^bad[\s._-]*blocks?$/i },
];

function normalizeKnownName(name: string): KnownSummarySsdKind | null {
  const t = name.trim();
  for (const { kind, pattern } of KNOWN_ALIASES) {
    if (pattern.test(t)) return kind;
  }
  return null;
}

/** Parse stored summary_ssd text into structured entries (best-effort). */
export function parseSummarySsd(text: string | null | undefined): SummarySsdEntry[] {
  if (text == null) return [];
  const raw = String(text).replace(/\r\n/g, "\n").trim();
  if (!raw) return [];

  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const entries: SummarySsdEntry[] = [];
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon === -1) {
      // Legacy "CRC.Error 15" / "Max Temp 85"
      const m = line.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*(°C|C)?$/i);
      if (m) {
        const known = normalizeKnownName(m[1]!);
        const num = m[2]!;
        if (known) {
          entries.push({ kind: known, value: num });
          continue;
        }
        entries.push({ kind: "other", name: m[1]!.trim(), value: `${num}${m[3] ? "°C" : ""}` });
        continue;
      }
      entries.push({ kind: "raw", text: line });
      continue;
    }

    const name = line.slice(0, colon).trim();
    let value = line.slice(colon + 1).trim();
    const known = normalizeKnownName(name);
    if (known === "maxTemp") {
      value = value.replace(/\s*°?\s*C\s*$/i, "").trim();
      entries.push({ kind: "maxTemp", value });
      continue;
    }
    if (known) {
      entries.push({ kind: known, value });
      continue;
    }
    entries.push({ kind: "other", name, value });
  }

  return entries;
}

/** Serialize structured entries back to storage text. */
export function formatSummarySsd(entries: SummarySsdEntry[]): string {
  return entries
    .map((e) => {
      if (e.kind === "raw") return e.text.trim();
      if (e.kind === "other") {
        const name = e.name.trim();
        const value = e.value.trim();
        if (!name && !value) return "";
        if (!name) return value;
        if (!value) return name;
        return `${name}: ${value}`;
      }
      const label = KNOWN_LABELS[e.kind];
      const value = e.value.trim();
      if (!value) return "";
      if (e.kind === "maxTemp") return `${label}: ${value}°C`;
      return `${label}: ${value}`;
    })
    .filter(Boolean)
    .join("\n");
}

export function knownSummaryLabel(kind: KnownSummarySsdKind): string {
  return KNOWN_LABELS[kind];
}
