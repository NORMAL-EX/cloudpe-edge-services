import assert from "node:assert/strict";
import test from "node:test";
import { catalogsEqual } from "../src/check-edgeless-change.mjs";

test("catalog comparison ignores object identity but detects real list changes", () => {
  const current = { code: 200, data: [{ category: "A", list: [{ name: "X", size: "1B" }] }] };
  const identical = JSON.parse(JSON.stringify(current));
  const changed = JSON.parse(JSON.stringify(current));
  changed.data[0].list[0].size = "2B";
  assert.equal(catalogsEqual(current, identical), true);
  assert.equal(catalogsEqual(current, changed), false);
});
