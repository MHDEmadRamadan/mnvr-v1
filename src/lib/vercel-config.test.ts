import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The live site changes only when someone promotes a deployment in Vercel, never because of a merge or a push.
test("a merge into main does not deploy to Production by itself", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  const enabled = config.git?.deploymentEnabled;
  assert.equal(enabled?.main, false);
  // Vercel deploys when any matching rule is true, so a pattern such as "*": true would undo the line above.
  const turnedOn = Object.entries(enabled).filter(([, on]) => on).map(([branch]) => branch);
  assert.deepEqual(turnedOn, []);
});
