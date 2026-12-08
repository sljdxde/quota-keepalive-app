import assert from "node:assert/strict";
import test from "node:test";

import {
  beijingDay,
  heatmapCalendar,
  shiftDay,
  tokenHeatLevel,
  tokenHeatThresholds,
} from "../frontend/assets/usage-heatmap.js";

test("shiftDay moves across month and year boundaries", function () {
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDay("2026-12-08", 0), "2026-12-08");
});

test("calendar ends on the week containing today and starts on a Monday", function () {
  const { columns } = heatmapCalendar("2026-12-08", 26);
  assert.equal(columns.length, 26);
  assert.ok(columns.every((days) => days.length === 7));
  const flat = columns.flat();
  assert.equal(flat.length, 26 * 7);
  // 2026-12-08 是周二，所在周的周一是 12-07。
  assert.ok(flat.includes("2026-12-07"));
  assert.ok(flat.includes("2026-12-08"));
  assert.ok(flat.includes("2026-12-13"));
  assert.equal(flat[0], "2026-06-15");
  assert.equal(flat.at(-1), "2026-12-13");
  assert.deepEqual(flat, [...flat].sort(), "日期必须按时间升序排列");
});

test("calendar last column may include future days after today", function () {
  const { columns } = heatmapCalendar("2026-12-08", 2);
  const flat = columns.flat();
  // 今天 12-08，所在周的最后一天 12-13 是未来日期。
  assert.ok(flat.includes("2026-12-13"));
  assert.ok(flat.indexOf("2026-12-13") > flat.indexOf("2026-12-08"));
});

test("thresholds ignore zero days so quiet days do not collapse the scale", function () {
  const thresholds = tokenHeatThresholds([0, 0, 0, 10, 20, 30, 40]);
  assert.deepEqual(thresholds, [10, 20, 30, 40]);
  assert.deepEqual(tokenHeatThresholds([]), [0, 0, 0, 0]);
  assert.deepEqual(tokenHeatThresholds([0, -5, NaN]), [0, 0, 0, 0]);
});

test("tokenHeatLevel maps usage onto the shared 0-4 scale", function () {
  const thresholds = tokenHeatThresholds([10, 20, 30, 40]);
  assert.equal(tokenHeatLevel(0, thresholds), 0);
  assert.equal(tokenHeatLevel(5, thresholds), 1);
  assert.equal(tokenHeatLevel(10, thresholds), 1);
  assert.equal(tokenHeatLevel(20, thresholds), 2);
  assert.equal(tokenHeatLevel(30, thresholds), 3);
  assert.equal(tokenHeatLevel(40, thresholds), 4);
  assert.equal(tokenHeatLevel(9999, thresholds), 4);
  assert.equal(tokenHeatLevel(NaN, thresholds), 0);
});

test("levels never decrease as usage grows", function () {
  const thresholds = tokenHeatThresholds([10, 20, 30, 40]);
  const levels = [0, 1, 10, 15, 20, 25, 30, 40, 100].map(function (value) {
    return tokenHeatLevel(value, thresholds);
  });
  for (let i = 1; i < levels.length; i += 1) {
    assert.ok(levels[i] >= levels[i - 1], "用量更高不能落到更浅的档位");
  }
  assert.ok(levels.every((level) => level >= 0 && level <= 4), "只能出现 0-4 档");
});

test("beijingDay renders the Beijing calendar date", function () {
  assert.match(beijingDay(new Date("2026-12-07T16:30:00Z")), /^2026-12-08$/);
});

test("calendar falls back to today when the incoming day is malformed", function () {
  const { columns } = heatmapCalendar("not-a-day", 2);
  assert.equal(columns.length, 2);
  assert.ok(columns.flat().every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)));
  const { columns: empty } = heatmapCalendar("", 1);
  assert.equal(empty.length, 1);
});
