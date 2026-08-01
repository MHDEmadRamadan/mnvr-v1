import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatSummarySsd, parseSummarySsd } from "@/lib/summary-ssd";

describe("summary-ssd", () => {
  it("parses structured Label: value lines", () => {
    const entries = parseSummarySsd("CRC Error: 15\nATA Error: 3\nMax Temperature: 85°C\nBad Block: 10");
    assert.deepEqual(entries, [
      { kind: "crc", value: "15" },
      { kind: "ata", value: "3" },
      { kind: "maxTemp", value: "85" },
      { kind: "badBlock", value: "10" },
    ]);
  });

  it("parses legacy dotted labels with spaces", () => {
    const entries = parseSummarySsd("CRC.Error 15\nATA.Error 3\nMax Temp 85\nBad Block 10");
    assert.deepEqual(entries, [
      { kind: "crc", value: "15" },
      { kind: "ata", value: "3" },
      { kind: "maxTemp", value: "85" },
      { kind: "badBlock", value: "10" },
    ]);
  });

  it("round-trips known entries to canonical storage text", () => {
    const text = formatSummarySsd([
      { kind: "crc", value: "15" },
      { kind: "ata", value: "3" },
      { kind: "maxTemp", value: "85" },
      { kind: "badBlock", value: "10" },
      { kind: "other", name: "Reallocated", value: "2" },
    ]);
    assert.equal(
      text,
      "CRC Error: 15\nATA Error: 3\nMax Temperature: 85°C\nBad Block: 10\nReallocated: 2",
    );
    assert.deepEqual(parseSummarySsd(text), [
      { kind: "crc", value: "15" },
      { kind: "ata", value: "3" },
      { kind: "maxTemp", value: "85" },
      { kind: "badBlock", value: "10" },
      { kind: "other", name: "Reallocated", value: "2" },
    ]);
  });

  it("preserves unparseable legacy lines as raw", () => {
    const entries = parseSummarySsd("something unusual happened");
    assert.deepEqual(entries, [{ kind: "raw", text: "something unusual happened" }]);
    assert.equal(formatSummarySsd(entries), "something unusual happened");
  });
});
