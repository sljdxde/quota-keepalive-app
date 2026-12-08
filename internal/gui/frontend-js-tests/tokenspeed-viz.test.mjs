import assert from "node:assert/strict";
import test from "node:test";

import {
  axisPlan,
  clampPeakFlagPercent,
  formatSpeed,
  formatTick,
  mapTrendPoints,
  monotoneTangents,
  niceCeil,
} from "../frontend/assets/tokenspeed-viz.js";

test("speed display always uses integers", function () {
  assert.equal(formatSpeed(9.7), "10");
  assert.equal(formatSpeed(995.74), "996");
  assert.equal(formatSpeed(71864.36), "71,864");
});

test("peak flag at 100% stays inside the track", function () {
  // 919px 窗口下轨道约 406.7px、标签约 51px；旧实现 100% 时标签右缘
  // 会伸进右侧等级卡约 11.5px。
  const left = clampPeakFlagPercent(100, 51, 406.7);
  assert.ok(left < 100, "标签中心必须左移");
  const half = (51 / 2 / 406.7) * 100;
  assert.ok(Math.abs(left - (100 - half)) < 1e-9, "右缘应刚好贴住轨道右端");
});

test("peak flag keeps its position when there is room", function () {
  assert.equal(clampPeakFlagPercent(42.5, 51, 800), 42.5);
  assert.equal(clampPeakFlagPercent(50, 51, 406.7), 50);
});

test("peak flag at 0% is pushed in by half its width", function () {
  const half = (51 / 2 / 406.7) * 100;
  assert.ok(Math.abs(clampPeakFlagPercent(0, 51, 406.7) - half) < 1e-9);
});

test("missing or invalid layout falls back to plain 0-100 clamp", function () {
  assert.equal(clampPeakFlagPercent(120, 51, 0), 100);
  assert.equal(clampPeakFlagPercent(-5, 51, 0), 0);
  assert.equal(clampPeakFlagPercent(60, 0, 406.7), 60);
  assert.equal(clampPeakFlagPercent(NaN, 51, 406.7), 0);
});

test("flag wider than the track centers at 50%", function () {
  assert.equal(clampPeakFlagPercent(100, 600, 406.7), 50);
  assert.equal(clampPeakFlagPercent(0, 600, 406.7), 50);
});

test("axis max snaps to a whole tick step", function () {
  // 2154 峰值 ×1.12 = 2412，按 3 格估步长后应落在 800×3=2400 以上。
  const step = niceCeil(2412 / 3);
  assert.equal(step, 1000);
  assert.equal(step * 3, 3000);
  assert.equal(niceCeil(0), 1);
  assert.equal(niceCeil(90), 100);
});

test("axis labels stay short and never show long decimals", function () {
  assert.equal(formatTick(0), "0");
  assert.equal(formatTick(1000), "1k");
  assert.equal(formatTick(2400), "2.4k");
  assert.equal(formatTick(1200000), "1.2M");
  assert.equal(formatTick(833.3333), "833.3");
});

test("axis plan uses three whole steps above the tallest sample", function () {
  const plan = axisPlan([100, 685, 2154], { peak: 2154, redline: 500 });
  assert.equal(plan.ticks, 3);
  assert.equal(plan.step, 1000);
  assert.equal(plan.max, 3000);
  // 每个刻度都落在整步长上，不会出现 833.3 这种值。
  for (let i = 0; i <= plan.ticks; i += 1) {
    assert.equal(plan.step * i, Number((plan.step * i).toFixed(6)));
  }
});

test("axis plan keeps a visible range with no samples", function () {
  const plan = axisPlan([], { redline: 500 });
  assert.ok(plan.max > 0);
  assert.equal(plan.max, plan.step * plan.ticks);
});

test("axis plan never clips the peak above the plot", function () {
  const plan = axisPlan([2154], { peak: 2154, redline: 500 });
  assert.ok(plan.max >= 2154, "上限必须包住最高点");
});

test("trend points follow real timestamps", function () {
  const times = [1000, 2000, 4000];
  const points = mapTrendPoints([10, 20, 30], times, {
    left: 0, width: 300, bottom: 100, height: 100, max: 30, useTime: true,
  });
  assert.equal(points[0].x, 0);
  assert.equal(points[1].x, 100);
  // 2s→4s 的间隔是 1s 的两倍，横坐标也必须拉开两倍。
  assert.equal(points[2].x, 300);
  // 30 tok/s 在 max=30 时贴顶，10 tok/s 落在 2/3 高度处。
  assert.equal(points[2].y, 0);
  assert.equal(points[0].y, 100 - (10 / 30) * 100);
});

test("trend points leave a gap when sampling stalls", function () {
  // 中间缺了一次采样（时间戳跳了 9s），点距应该明显大于相邻两点。
  const times = [0, 1000, 10000, 11000];
  const points = mapTrendPoints([1, 1, 1, 1], times, {
    left: 0, width: 330, bottom: 50, height: 50, max: 1, useTime: true,
  });
  const firstGap = points[1].x - points[0].x;
  const stallGap = points[2].x - points[1].x;
  assert.ok(stallGap > firstGap * 5, "断档应如实拉开距离");
});

test("trend points fall back to even spacing without timestamps", function () {
  const points = mapTrendPoints([1, 2, 3], [], {
    left: 10, width: 200, bottom: 100, height: 100, max: 3, useTime: true,
  });
  assert.equal(points[0].x, 10);
  assert.equal(points[1].x, 110);
  assert.equal(points[2].x, 210);
});

test("trend points clamp negative and invalid samples to the baseline", function () {
  const points = mapTrendPoints([-5, NaN, 30], [], {
    left: 0, width: 100, bottom: 40, height: 40, max: 30, useTime: false,
  });
  assert.equal(points[0].y, 40);
  assert.equal(points[1].y, 40);
  assert.equal(points[2].y, 0);
});

test("trend points return nothing for an empty series", function () {
  assert.deepEqual(mapTrendPoints([], [], { width: 100, height: 50 }), []);
});

test("smooth curve tangents flatten plateaus and peaks without overshoot", function () {
  const flat = monotoneTangents([
    { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 20, y: 10 },
  ]);
  assert.deepEqual(flat, [0, 0, 0]);

  const peak = monotoneTangents([
    { x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 },
  ]);
  assert.equal(peak[1], 0, "波峰处切线归零，曲线不会冲过峰值");
  assert.ok(peak[0] > 0 && peak[2] < 0);

  const rising = monotoneTangents([
    { x: 0, y: 0 }, { x: 10, y: 5 }, { x: 20, y: 20 },
  ]);
  assert.ok(rising.every(function (tangent) { return tangent >= 0; }));
  assert.deepEqual(monotoneTangents([]), []);
  assert.deepEqual(monotoneTangents([{ x: 0, y: 0 }]), []);
});
