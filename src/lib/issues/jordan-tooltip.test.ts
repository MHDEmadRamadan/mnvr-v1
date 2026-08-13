import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";

describe("formatJordanTooltip", () => {
  it("returns undefined when not reported", () => {
    assert.equal(formatJordanTooltip({ jordanReported: false }), undefined);
    assert.equal(formatJordanTooltip({}), undefined);
  });

  it("formats shared tooltip fields with placeholders", () => {
    const tip = formatJordanTooltip({
      jordanReported: true,
      jordanReviewedBy: "T.J",
      jordanReportedAt: "2026-08-01T12:00:00.000Z",
      jordanReportNote: "Waiting for firmware",
    });
    assert.ok(tip);
    assert.match(tip!, /Jordan Reported/);
    assert.match(tip!, /Reviewed by: T\.J/);
    assert.match(tip!, /Jordan Report Note: Waiting for firmware/);
  });

  it("uses em dashes for empty optional fields", () => {
    const tip = formatJordanTooltip({ jordanReported: true });
    assert.ok(tip);
    assert.match(tip!, /Reviewed by: —/);
    assert.match(tip!, /Report Date: —/);
    assert.match(tip!, /Jordan Report Note: —/);
  });

  it("still formats the Jordan Reported badge without a report URL", () => {
    const tip = formatJordanTooltip({
      jordanReported: true,
      jordanReviewedBy: "Emad",
      jordanReportedAt: "2026-08-13T12:00:00.000Z",
    });
    assert.ok(tip);
    assert.match(tip!, /Jordan Reported/);
    assert.match(tip!, /Reviewed by: Emad/);
    assert.equal(tip!.includes("javascript:"), false);
  });
});
