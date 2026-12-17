import assert from "node:assert/strict";
import test from "node:test";

import {
  beijingDayProgress,
  dailyRatePoints,
  dailyTokenPoints,
  formatRate,
  formatTokensBySystem,
  MOCK_RANK_POOL_SIZE,
  mockRankValue,
  rankTitleFor,
} from "../frontend/assets/speed-usage.js";

const board = {
  day: "2026-12-08",
  history: [
    { day: "2026-12-02", tokens: 900, output_tokens: 600, speed_samples: 2, peak_speed: 120 },
    { day: "2026-12-08", tokens: 2400, output_tokens: 1600, speed_samples: 4, peak_speed: 240 },
  ],
};

test("7 day rate chart renders one column per day and ends today", function () {
  const points = dailyRatePoints(board, 7);
  assert.equal(points.length, 7);
  assert.equal(points[0].day, "2026-12-02");
  assert.equal(points.at(-1).day, "2026-12-08");
  assert.equal(points.at(-1).label, "今天");
  assert.equal(points.at(-1).value, 240);
});

test("30 day rate chart renders one column per day and fills missing days", function () {
  const points = dailyRatePoints(board, 30);
  assert.equal(points.length, 30);
  assert.equal(points[0].day, "2026-11-09");
  assert.equal(points.at(-1).today, true);
  assert.equal(points.filter((point) => point.value === 0).length, 28);
});

test("30 day usage trend uses daily token totals", function () {
  const points = dailyTokenPoints({
    day: "2026-12-08",
    history: [
      { day: "2026-12-07", tokens: 1200, output_tokens: 800, speed_samples: 4 },
      { day: "2026-12-08", tokens: 2400, output_tokens: 1800, speed_samples: 6 },
    ],
  }, 30);
  assert.equal(points.length, 30);
  assert.equal(points[28].value, 1200);
  assert.equal(points[28].input, 400);
  assert.equal(points.at(-1).value, 2400);
  assert.equal(points.at(-1).today, true);
});

test("usage trend exposes daily peak speed for hover", function () {
  const points = dailyTokenPoints(board, 7);
  assert.equal(points[0].peak, 120);
  assert.equal(points.at(-1).peak, 240);
});

test("token units switch as one system", function () {
  assert.equal(formatTokensBySystem(1205663710), "1.21B");
  assert.equal(formatTokensBySystem(1205663710, "chinese"), "12.06亿");
  assert.equal(formatTokensBySystem(53056037), "53.06M");
  assert.equal(formatTokensBySystem(53056037, "chinese"), "5,305.6万");
  assert.equal(formatTokensBySystem(1234, "chinese"), "1.23千");
});

test("token speed uses integer formatting everywhere", function () {
  assert.equal(formatRate(995.74), "996");
  assert.equal(formatRate(71864.36), "71,864");
});

test("mock leaderboard grows through the same day", function () {
  const morning = mockRankValue("q-daily", "2026-12-08", "Kestrel", .2);
  const evening = mockRankValue("q-daily", "2026-12-08", "Kestrel", .85);
  assert.ok(evening > morning);
  assert.equal(morning, mockRankValue("q-daily", "2026-12-08", "Kestrel", .2));
});

test("mock leaderboard pool contains 500 people", function () {
  assert.equal(MOCK_RANK_POOL_SIZE, 500);
});

test("leaderboard titles are tied to rank and differ per board", function () {
  assert.equal(rankTitleFor(1), "极速冠军");
  assert.equal(rankTitleFor(10, "s-daily"), "极速十强");
  assert.equal(rankTitleFor(11, "s-daily"), "高速达人");
  assert.equal(rankTitleFor(171, "s-daily"), "稳速同行");
  assert.equal(rankTitleFor(400, "s-daily"), "起步加速");
  assert.equal(rankTitleFor(1, "q-daily"), "日榜冠军");
  assert.equal(rankTitleFor(1, "q-total"), "总榜至尊");
  assert.notEqual(rankTitleFor(1, "q-daily"), rankTitleFor(1, "q-total"));
});

test("mock speed leaderboard behaves as a daily peak", function () {
  const morning = mockRankValue("s-daily", "2026-12-08", "林深", .25);
  const evening = mockRankValue("s-daily", "2026-12-08", "林深", .9);
  assert.ok(evening > morning);
});

test("mock cumulative leaderboard advances by calendar day", function () {
  const first = mockRankValue("q-total", "2026-12-08", "Echo_Dev", .2);
  const next = mockRankValue("q-total", "2026-12-09", "Echo_Dev", .2);
  assert.ok(next > first);
});

test("Beijing day progress uses the user-facing timezone", function () {
  const noon = new Date("2026-12-08T04:00:00Z");
  assert.equal(beijingDayProgress(noon), .5);
});
