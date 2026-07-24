import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deviceExistenceHint,
  suggestionListHasExact,
  vehicleExistenceHint,
} from "@/lib/form-entity-hints";
import { repeatCountTone } from "@/lib/issues/repeat-count";

describe("form-entity-hints", () => {
  it("matches exact suggestions case-insensitively", () => {
    assert.equal(suggestionListHasExact(["ABC-1", "XYZ"], " abc-1 "), true);
    assert.equal(suggestionListHasExact(["ABC-1"], "ABC-2"), false);
    assert.equal(suggestionListHasExact(undefined, "x"), false);
  });

  it("returns vehicle existence hints only when ready and non-empty", () => {
    assert.equal(vehicleExistenceHint("V1", ["V1"], false), undefined);
    assert.equal(vehicleExistenceHint("", ["V1"], true), undefined);
    assert.deepEqual(vehicleExistenceHint("V1", ["V1"], true), {
      message: "Existing vehicle found.",
      tone: "existing",
    });
    assert.deepEqual(vehicleExistenceHint("NEW-1", ["V1"], true), {
      message: "New vehicle. A new vehicle record will be created.",
      tone: "new",
    });
  });

  it("returns device existence hints only when ready and non-empty", () => {
    assert.deepEqual(deviceExistenceHint("111", ["111"], true), {
      message: "Existing device found.",
      tone: "existing",
    });
    assert.deepEqual(deviceExistenceHint("999", ["111"], true), {
      message: "New device. A new device record will be created.",
      tone: "new",
    });
  });
});

describe("repeatCountTone", () => {
  it("maps totals to gray / blue / yellow / red bands", () => {
    assert.equal(repeatCountTone(1), "gray");
    assert.equal(repeatCountTone(2), "blue");
    assert.equal(repeatCountTone(3), "blue");
    assert.equal(repeatCountTone(4), "yellow");
    assert.equal(repeatCountTone(5), "yellow");
    assert.equal(repeatCountTone(6), "red");
    assert.equal(repeatCountTone(12), "red");
  });
});
