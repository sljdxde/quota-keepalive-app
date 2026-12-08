import assert from "node:assert/strict";
import test from "node:test";

import {
  clampPercent,
  normalizeQuotaMode,
  quotaDialReadout,
  quotaModeLabel,
  quotaTone,
  toggleQuotaMode,
} from "../frontend/assets/quota-mode.js";

test("only used is a valid mode, everything else is remaining", function () {
  assert.equal(normalizeQuotaMode("used"), "used");
  assert.equal(normalizeQuotaMode("remaining"), "remaining");
  assert.equal(normalizeQuotaMode(""), "remaining");
  assert.equal(normalizeQuotaMode(null), "remaining");
  assert.equal(normalizeQuotaMode(42), "remaining");
});

test("mode toggle flips between the two labels", function () {
  assert.equal(toggleQuotaMode("remaining"), "used");
  assert.equal(toggleQuotaMode("used"), "remaining");
  assert.equal(toggleQuotaMode("bogus"), "used");
  assert.equal(quotaModeLabel("remaining"), "剩余");
  assert.equal(quotaModeLabel("used"), "已用");
});

test("health tone is judged by remaining, not by the displayed mode", function () {
  assert.equal(quotaTone(0), "bad");
  assert.equal(quotaTone(10), "bad");
  assert.equal(quotaTone(11), "warn");
  assert.equal(quotaTone(30), "warn");
  assert.equal(quotaTone(31), "good");
  assert.equal(quotaTone(null), "");
  assert.equal(quotaTone(""), "");
  assert.equal(quotaTone("abc"), "");
});

test("percent clamps into 0-100 and rejects junk", function () {
  assert.equal(clampPercent(0), 0);
  assert.equal(clampPercent(49.6), 49.6);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent(-3), 0);
  assert.equal(clampPercent(null), null);
  assert.equal(clampPercent(""), null);
  assert.equal(clampPercent(NaN), null);
  assert.equal(clampPercent("23"), 23);
});

test("dial shows an em dash when the total is unknown", function () {
  const readout = quotaDialReadout(null, "remaining");
  assert.equal(readout.percent, null);
  assert.equal(readout.text, "—");
  assert.equal(readout.title, "暂无额度总量 · 等待额度读数");
  assert.equal(readout.ariaLabel, "额度总量未知");
});

test("dial text follows the selected mode", function () {
  const remaining = quotaDialReadout(23.4, "remaining");
  assert.equal(remaining.text, "23%");
  assert.equal(remaining.ariaLabel, "额度剩余 23%");

  const used = quotaDialReadout(76.6, "used");
  assert.equal(used.text, "77%");
  assert.equal(used.ariaLabel, "额度已用 77%");
});

test("dial percent never leaves the ring even for out-of-range input", function () {
  assert.equal(quotaDialReadout(150, "remaining").percent, 100);
  assert.equal(quotaDialReadout(-10, "used").percent, 0);
});
