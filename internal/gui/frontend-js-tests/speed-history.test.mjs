import assert from "node:assert/strict";
import test from "node:test";

import {
  activeSampleCount,
  createSpeedHistory,
  pushSpeedSample,
  SPEED_HISTORY_CAPACITY,
  SPEED_TREND_WINDOW,
  trendWindow,
} from "../frontend/assets/speed-history.js";

test("new history starts empty with zero values and timestamps", function () {
  const history = createSpeedHistory(4);
  assert.deepEqual(history.values, [0, 0, 0, 0]);
  assert.deepEqual(history.times, [0, 0, 0, 0]);
  assert.equal(history.values.length, history.times.length);
});

test("default capacity matches the panel buffer", function () {
  const history = createSpeedHistory();
  assert.equal(history.values.length, SPEED_HISTORY_CAPACITY);
  assert.equal(SPEED_HISTORY_CAPACITY, 96);
  assert.equal(SPEED_TREND_WINDOW, 48);
});

test("pushing samples keeps values and timestamps in lockstep", function () {
  const history = createSpeedHistory(3);
  pushSpeedSample(history, 10, 1000);
  pushSpeedSample(history, 20, 2000);
  assert.deepEqual(history.values, [0, 10, 20]);
  assert.deepEqual(history.times, [0, 1000, 2000]);
});

test("history drops the oldest sample when full", function () {
  const history = createSpeedHistory(2);
  pushSpeedSample(history, 1, 100);
  pushSpeedSample(history, 2, 200);
  pushSpeedSample(history, 3, 300);
  assert.deepEqual(history.values, [2, 3]);
  assert.deepEqual(history.times, [200, 300]);
});

test("invalid values fall back to 0 instead of NaN", function () {
  const history = createSpeedHistory(2);
  pushSpeedSample(history, NaN, 500);
  pushSpeedSample(history, "oops", 600);
  assert.deepEqual(history.values, [0, 0]);
  assert.deepEqual(history.times, [500, 600]);
});

test("missing timestamp is filled with now", function () {
  const history = createSpeedHistory(2);
  const before = Date.now();
  pushSpeedSample(history, 5);
  assert.ok(history.times.at(-1) >= before, "缺省时刻应写入当前时间");
});

test("capacity below two is raised to two so the buffer stays valid", function () {
  const history = createSpeedHistory(1);
  assert.equal(history.values.length, 2);
  assert.equal(history.times.length, 2);
});

test("trend window takes only the newest N samples", function () {
  const history = createSpeedHistory(6);
  [1, 2, 3, 4, 5, 6].forEach(function (value, index) {
    pushSpeedSample(history, value, 1000 * (index + 1));
  });
  const tail = trendWindow(history, 3);
  assert.deepEqual(tail.values, [4, 5, 6]);
  assert.deepEqual(tail.times, [4000, 5000, 6000]);
  assert.equal(tail.values.length, tail.times.length);
});

test("trend window defaults to 48 points", function () {
  const history = createSpeedHistory(96);
  for (let i = 0; i < 96; i += 1) pushSpeedSample(history, i, i + 1);
  const tail = trendWindow(history);
  assert.equal(tail.values.length, 48);
  assert.equal(tail.values.at(-1), 95);
});

test("active sample count ignores zero and negative noise", function () {
  assert.equal(activeSampleCount([0, 0, 0]), 0);
  assert.equal(activeSampleCount([0, 12, 0, 3]), 2);
  assert.equal(activeSampleCount([-1, 0]), 0);
  assert.equal(activeSampleCount([]), 0);
});
