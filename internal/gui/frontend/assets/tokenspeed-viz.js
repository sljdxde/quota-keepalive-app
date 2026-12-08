// 速度可视化的共享常量与纯函数，参数取自 agent-speed 的 spec/DESIGN.md §1
// 与 spec/METRICS.md §7：热谱色板、红线缩放的比例阶梯、称号迟滞、数字格式。
// 悬浮球（bar.html）、速度页（main.html）与菜单栏面板（panel.js）共用，
// 避免三处各写一套导致「同一个速度看起来不一样」。

// HEAT_STOPS 是热谱色板：h=0 的板岩灰（怠速）到 h=1 的金色（红线）。
// 插值在 sRGB 空间做（比 OKLab 简单，52px 的球面上看不出差别）。
export const HEAT_STOPS = [
  { at: 0.0, hex: "#7C8798" }, // slate，怠速
  { at: 0.1, hex: "#2DD4BF" }, // teal
  { at: 0.3, hex: "#38BDF8" }, // sky
  { at: 0.48, hex: "#818CF8" }, // indigo
  { at: 0.64, hex: "#E879F9" }, // fuchsia
  { at: 0.78, hex: "#FB7185" }, // rose
  { at: 0.9, hex: "#FB923C" }, // orange
  { at: 1.0, hex: "#FACC15" }, // gold
];

// WHITE_HOT 是高光的白热点：越过红线后高光朝它混合。
export const WHITE_HOT = "#FFF7D6";

// SPEED_TITLE_RATIOS 是 13 档称号相对红线的比例；红线 400 时即 QKA 原有的
// 0.5/8/12/…/400 阶梯，因此改红线只是整体缩放，档位含义不变。
// DEFAULT_REDLINE 是红线默认值（tok/s）。与 Go 侧 tokenspeed.DefaultRedline
// 保持一致：500 让 10–60 tok/s 的日常会话也能看见仪表点亮。
export const DEFAULT_REDLINE = 500;

export const SPEED_TITLE_RATIOS = [
  0, 0.02, 0.03, 0.04, 0.06, 0.08, 0.12, 0.17, 0.24, 0.34, 0.5, 0.7, 1.0,
];

// EFFECT_TIER_RATIOS 是五档特效（怠速/巡航/加速/狂飙/极限）的进入阈值。
export const EFFECT_TIER_RATIOS = [0.15, 0.375, 0.75];

export function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(1, number));
}

function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

const HEAT_RGB = HEAT_STOPS.map((stop) => ({ at: stop.at, rgb: hexToRgb(stop.hex) }));

// heatRgb 返回热谱在 h 处的 RGB 分量，供 canvas 拼 rgba()。
export function heatRgb(h) {
  const value = clamp01(h);
  let lower = HEAT_RGB[0];
  let upper = HEAT_RGB[HEAT_RGB.length - 1];
  for (let i = 0; i < HEAT_RGB.length - 1; i += 1) {
    if (value >= HEAT_RGB[i].at && value <= HEAT_RGB[i + 1].at) {
      lower = HEAT_RGB[i];
      upper = HEAT_RGB[i + 1];
      break;
    }
  }
  const span = upper.at - lower.at;
  const t = span <= 0 ? 0 : (value - lower.at) / span;
  return {
    r: Math.round(lower.rgb.r + (upper.rgb.r - lower.rgb.r) * t),
    g: Math.round(lower.rgb.g + (upper.rgb.g - lower.rgb.g) * t),
    b: Math.round(lower.rgb.b + (upper.rgb.b - lower.rgb.b) * t),
  };
}

// heatColor 返回热谱在 h 处的 CSS 颜色。
export function heatColor(h, alpha = 1) {
  const rgb = heatRgb(h);
  if (alpha >= 1) {
    return "rgb(" + rgb.r + " " + rgb.g + " " + rgb.b + ")";
  }
  return "rgba(" + rgb.r + "," + rgb.g + "," + rgb.b + "," + clamp01(alpha) + ")";
}

// mixWithWhiteHot 把热谱颜色朝白热点混合，用于「当前段」与红线高光。
export function mixWithWhiteHot(h, amount) {
  const rgb = heatRgb(h);
  const target = hexToRgb(WHITE_HOT);
  const t = clamp01(amount);
  return (
    "rgb(" +
    Math.round(rgb.r + (target.r - rgb.r) * t) + " " +
    Math.round(rgb.g + (target.g - rgb.g) * t) + " " +
    Math.round(rgb.b + (target.b - rgb.b) * t) + ")"
  );
}

// heatForSpeed 返回速度在红线下的热度 h = min(1,(v/R)^0.6)。
export function heatForSpeed(value, redline) {
  const v = Math.max(0, Number(value) || 0);
  const r = Number(redline) > 0 ? Number(redline) : DEFAULT_REDLINE;
  if (v <= 0) return 0;
  return Math.min(1, Math.pow(v / r, 0.6));
}

// clampPeakFlagPercent 把「今日峰值」标签的中心钳在仪表轨道内：
// 标签宽 flagWidth、轨道宽 trackWidth 时，中心至少留半个标签宽，最多留到
// 轨道右端减去半个标签宽；100% 峰值时标签不会溢出到右侧等级卡下面。
// 轨道宽度无效（未布局/隐藏）时按 0-100 原样钳制，不强行改位置。
export function clampPeakFlagPercent(peakPct, flagWidth, trackWidth) {
  const pct = Number(peakPct);
  const flag = Number(flagWidth);
  const track = Number(trackWidth);
  if (!Number.isFinite(pct)) return 0;
  const clamped = Math.max(0, Math.min(100, pct));
  if (!(track > 0) || !(flag > 0)) return clamped;
  const halfPct = (flag / 2 / track) * 100;
  if (halfPct >= 50) return 50;
  return Math.max(halfPct, Math.min(100 - halfPct, clamped));
}

// titleThresholdsFor 返回按红线缩放的 13 档称号阈值（与 Go 侧同源）。
export function titleThresholdsFor(redline) {
  const r = Number(redline) > 0 ? Number(redline) : DEFAULT_REDLINE;
  return SPEED_TITLE_RATIOS.map((ratio, index) =>
    index === 0 ? 0.5 : Math.round(ratio * r * 100) / 100);
}

const speedNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });

// formatSpeed 统一按整数 tok/s 展示；保留千分位以减少读数歧义。
export function formatSpeed(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "0";
  return speedNumber.format(Math.round(number));
}

// ballReadoutFontSize 返回悬浮球数值的字号（px）。基准 0.25×球径（64px 球
// 上是 16px），但 36 段环内侧只有约 0.60×球径 的横向余量：比例字体按
// 0.58em/字符 估算，超出就整体收字号，长数字（1.23k / 100.00k）不会顶出
// 刻度环。下限 9px 保证贴边态仍能读。
export function ballReadoutFontSize(ballSize, text) {
  const size = Math.max(16, Number(ballSize) || 64);
  const base = Math.max(10, 0.25 * size);
  const chars = Math.max(1, String(text == null ? "" : text).length);
  const maxWidth = 0.60 * size;
  const estimated = chars * 0.58 * base;
  const fitted = estimated <= maxWidth ? base : maxWidth / (chars * 0.58);
  return Math.round(Math.max(9, fitted) * 10) / 10;
}

// ballReadoutUnitSize 返回 tok/s 单位行的字号（px）：0.086×球径，最低 9px
// （64px 球只有 5.5px，8px 在 Windows 上会糊成一团灰点）。
export function ballReadoutUnitSize(ballSize) {
  const size = Math.max(16, Number(ballSize) || 64);
  return Math.round(Math.max(9, 0.086 * size) * 10) / 10;
}

// createLevelTracker 实现称号/档位的迟滞：升档在当前阈值即进入，降档要跌破
// 该档阈值的 90%，且候选档必须稳定 0.8s 才生效（DESIGN §1）。返回的 level
// 是 0（怠速）到 13。
export function createLevelTracker(thresholds, holdMs = 800) {
  const ladder = Array.isArray(thresholds) && thresholds.length ? thresholds : titleThresholdsFor(DEFAULT_REDLINE);
  let level = 0;
  let candidate = 0;
  let candidateSince = 0;

  function targetFor(value, active) {
    const v = Math.max(0, Number(value) || 0);
    if (!active || v < 0.5) return 0;
    let target = 1;
    for (let i = 0; i < ladder.length; i += 1) {
      if (v >= ladder[i]) target = i + 1;
    }
    return target;
  }

  return {
    // update 返回当前稳定档位；nowMs 用 performance.now()。
    update(value, active, nowMs) {
      const next = targetFor(value, active);
      if (next === level) {
        candidate = level;
        return level;
      }
      // 过迟滞：升档只要达到目标；降档要跌到当前档阈值的 90% 以下。
      if (next < level) {
        const floor = ladder[level - 1] * 0.9;
        if ((Number(value) || 0) >= floor) {
          candidate = level;
          return level;
        }
      }
      if (next !== candidate) {
        candidate = next;
        candidateSince = nowMs;
        return level;
      }
      if (nowMs - candidateSince >= holdMs) {
        level = next;
      }
      return level;
    },
    get level() {
      return level;
    },
    reset() {
      level = 0;
      candidate = 0;
      candidateSince = 0;
    },
  };
}

// effectTierFor 返回五档特效等级：0 怠速 / 1 巡航 / 2 加速 / 3 狂飙 / 4 极限。
export function effectTierFor(value, redline) {
  const v = Math.max(0, Number(value) || 0);
  const r = Number(redline) > 0 ? Number(redline) : DEFAULT_REDLINE;
  if (v < 0.5) return 0;
  if (v >= EFFECT_TIER_RATIOS[2] * r) return 4;
  if (v >= EFFECT_TIER_RATIOS[1] * r) return 3;
  if (v >= EFFECT_TIER_RATIOS[0] * r) return 2;
  return 1;
}

// drawLedStrip 在速度页画 36 段横向 LED 条：段色取该段位置的热谱，亮起
// 段数 = 热度 × 36，当前段白热；今日峰值处画一条细金线。
export function drawLedStrip(canvas, options) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const width = Math.max(1, canvas.clientWidth || 360);
  const height = Math.max(1, canvas.clientHeight || 14);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const segments = 36;
  const gap = 2;
  const segmentWidth = (width - gap * (segments - 1)) / segments;
  const radius = Math.min(2, segmentWidth / 2);
  const value = Math.max(0, Number(options && options.value) || 0);
  const redline = Number(options && options.redline) > 0 ? Number(options.redline) : DEFAULT_REDLINE;
  const heat = heatForSpeed(value, redline);
  const lit = value < 0.5 ? 0 : heat * segments;

  for (let i = 0; i < segments; i += 1) {
    const x = i * (segmentWidth + gap);
    const position = i / (segments - 1);
    const on = i < Math.ceil(lit);
    ctx.globalAlpha = on ? (i === Math.ceil(lit) - 1 ? 1 : 0.82) : 0.14;
    ctx.fillStyle = on
      ? (i === Math.ceil(lit) - 1 ? mixWithWhiteHot(position, 0.7) : heatColor(position))
      : heatColor(position);
    ctx.beginPath();
    ctx.roundRect(x, 2, segmentWidth, height - 4, radius);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const peak = Number(options && options.peak);
  if (Number.isFinite(peak) && peak > 0) {
    const peakHeat = heatForSpeed(peak, redline);
    const x = Math.min(width - 1, Math.max(0, peakHeat * width));
    ctx.fillStyle = "rgba(255,208,107,.95)";
    ctx.fillRect(x - 1, 0, 2, height);
  }
}

// monotoneTangents 计算单调三次 Hermite（Fritsch–Carlson）的切线斜率。
// 相邻斜率取加权调和平均，并在斜率变号/归零处收敛到 0：
// 采样单调升降时不会过冲，平段也不会出现多余起伏。
export function monotoneTangents(points) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const spans = [];
  const slopes = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const span = points[i + 1].x - points[i].x;
    spans.push(span);
    slopes.push(span > 0 ? (points[i + 1].y - points[i].y) / span : 0);
  }
  const tangents = new Array(points.length).fill(0);
  tangents[0] = slopes[0];
  tangents[points.length - 1] = slopes[slopes.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const left = slopes[i - 1];
    const right = slopes[i];
    if (left === 0 || right === 0 || left * right < 0) {
      tangents[i] = 0;
      continue;
    }
    const w1 = 2 * spans[i] + spans[i - 1];
    const w2 = spans[i] + 2 * spans[i - 1];
    tangents[i] = (w1 + w2) / (w1 / left + w2 / right);
  }
  return tangents;
}

// traceSmoothPath 用单调三次 Hermite 把折线画成平滑曲线，避免生硬的折角。
function traceSmoothPath(ctx, points) {
  if (!points.length) return;
  if (points.length === 1) {
    ctx.moveTo(points[0].x, points[0].y);
    return;
  }
  const spans = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    spans.push(points[i + 1].x - points[i].x);
  }
  const tangents = monotoneTangents(points);
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < points.length - 1; i += 1) {
    const third = spans[i] / 3;
    ctx.bezierCurveTo(
      points[i].x + third,
      points[i].y + tangents[i] * third,
      points[i + 1].x - third,
      points[i + 1].y - tangents[i + 1] * third,
      points[i + 1].x,
      points[i + 1].y
    );
  }
}

// drawSparkline 画最近 N 个采样的实时速率曲线，并标出今日峰值虚线。
//
// options:
//   redline 红线（tok/s）
//   peak    今日峰值（画一条虚线）
//   times   与 series 等长的采样时间戳（ms），用于横轴刻度
//   now     当前时间（ms），最后一段按它计算
//   label   纵轴单位，默认 tok/s
//   axis    是否画坐标轴与网格，默认 true
export function drawSparkline(canvas, series, options) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const width = Math.max(1, canvas.clientWidth || 360);
  const height = Math.max(1, canvas.clientHeight || 56);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const values = Array.isArray(series) ? series : [];
  const redline = Number(options && options.redline) > 0 ? Number(options.redline) : DEFAULT_REDLINE;
  const peak = Number(options && options.peak);
  const drawAxis = !options || options.axis !== false;
  const unit = (options && options.label) || "tok/s";
  // 轴色跟随主题：从 canvas 读取 CSS 变量；canvas 自身不继承文字色时，
  // 再退到最近的 .speed-trend 容器（它在面板里一直挂着）。
  const theme = axisColors(canvas);
  // 纵轴刻度取「整步长」：先按 3 格估一步，再把步长抬到 1/2/2.5/5 × 10^n，
  // 上限 = 步长 × 3，刻度才是 0 / 800 / 1.6k / 2.4k 而不是 833.3。
  const axis = axisPlan(values, { peak: peak, redline: redline });
  const axisTicks = axis.ticks;
  const tickStep = axis.step;
  const niceMax = axis.max;
  const plot = drawAxis
    ? { left: 34, right: width - 4, top: 14, bottom: height - 18 }
    : { left: 0, right: width, top: 2, bottom: height - 3 };
  const plotW = Math.max(1, plot.right - plot.left);
  const plotH = Math.max(1, plot.bottom - plot.top);

  const times = Array.isArray(options && options.times) ? options.times : [];
  const now = Number(options && options.now) || Date.now();
  const firstTime = Number(times[0]) || 0;
  const lastTime = Number(times[times.length - 1]) || 0;
  const timeSpan = firstTime > 0 && lastTime > firstTime;
  // 采样窗口不足一分钟时，只显示时分会出现三个相同刻度，改成带秒。
  const showSeconds = timeSpan && lastTime - firstTime < 60 * 1000;
  const hasTimeAxis = drawAxis && values.length >= 2 && timeSpan;

  if (drawAxis) {
    drawTrendAxes(ctx, {
      plot: plot,
      width: width,
      height: height,
      maxValue: niceMax,
      tickStep: tickStep,
      ticks: axisTicks,
      times: times,
      now: now,
      hasTimeAxis: hasTimeAxis,
      theme: theme,
      // 空态只画轴线与刻度，不铺网格，保持干净。
      grid: values.length >= 2 && hasTimeAxis,
    });
  }

  if (values.length >= 2) {
    const points = mapTrendPoints(values, times, {
      left: plot.left,
      width: plotW,
      bottom: plot.bottom,
      height: plotH,
      max: niceMax,
      useTime: hasTimeAxis,
    });
    const lineColor = heatColor(heatForSpeed(values[values.length - 1], redline), 1);

    // 面积：同一条平滑路径向下封口，顶部 22% 渐隐到 0。
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, heatColor(heatForSpeed(values[values.length - 1], redline), 0.22));
    gradient.addColorStop(1, heatColor(heatForSpeed(values[values.length - 1], redline), 0));
    ctx.beginPath();
    traceSmoothPath(ctx, points);
    ctx.lineTo(points[points.length - 1].x, plot.bottom);
    ctx.lineTo(points[0].x, plot.bottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.beginPath();
    traceSmoothPath(ctx, points);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  // 空态不画峰值虚线，避免只剩一条悬空的虚线。
  if (Number.isFinite(peak) && peak > 0 && hasTimeAxis) {
    const y = plot.bottom - (peak / niceMax) * plotH;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = theme.peak;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 曲线是纯视觉元素：把坐标范围交给读屏，别让人只听到一个空图。
  if (canvas.setAttribute && values.length >= 2) {
    const from = hasTimeAxis ? clockLabel(Number(times[0]), showSeconds) : "开始";
    const to = hasTimeAxis ? clockLabel(Number(times[times.length - 1]), showSeconds) : "现在";
    canvas.setAttribute(
      "aria-label",
      "速率曲线 " + from + " 至 " + to + "，纵轴 0 到 " +
        formatTick(niceMax) + " " + unit
    );
  }
}

function axisColors(canvas) {
  const host = canvas.closest ? (canvas.closest(".speed-trend") || canvas) : canvas;
  const styles = window.getComputedStyle ? window.getComputedStyle(host) : null;
  const read = (name, fallback) => {
    const value = styles ? styles.getPropertyValue(name).trim() : "";
    return value || fallback;
  };
  return {
    text: read("--faint", "#64748b"),
    grid: read("--line", "rgba(100,116,139,.2)"),
    peak: read("--amber", "#b45309"),
  };
}

// niceCeil 把上限抬到 1/2/2.5/5 × 10^n 的整档，纵轴刻度才不会是 1,238 这种。
export function niceCeil(value) {
  const number = Math.max(1, Number(value) || 0);
  const magnitude = Math.pow(10, Math.floor(Math.log10(number)));
  const ratio = number / magnitude;
  const step = ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 2.5 ? 2.5 : ratio <= 5 ? 5 : 10;
  return step * magnitude;
}

// axisPlan 算出纵轴方案：3 档刻度、整步长、上限。
// 上限至少给红线留出 5% 的余量，空序列也有一个可见的刻度区间。
export function axisPlan(series, options) {
  const values = Array.isArray(series) ? series : [];
  const redline = Number(options && options.redline) > 0
    ? Number(options.redline)
    : DEFAULT_REDLINE;
  const ticks = 3;
  let maxValue = Math.max(redline * 0.05, Number(options && options.peak) || 0);
  for (const value of values) maxValue = Math.max(maxValue, Number(value) || 0);
  // 顶部留 12% 余量，曲线不会贴着上边框。
  maxValue *= 1.12;
  const step = niceCeil(maxValue / ticks);
  return { ticks: ticks, step: step, max: step * ticks };
}

// mapTrendPoints 把采样映射成画布坐标。
// useTime 为真时按真实时间戳落点（采样断档会如实留空），否则等距铺开。
export function mapTrendPoints(series, times, plot) {
  const values = Array.isArray(series) ? series : [];
  if (!values.length) return [];
  const width = Math.max(1, Number(plot && plot.width) || 1);
  const height = Math.max(1, Number(plot && plot.height) || 1);
  const left = Number(plot && plot.left) || 0;
  const bottom = Number(plot && plot.bottom) || height;
  const max = Number(plot && plot.max) > 0 ? Number(plot.max) : 1;
  const stamps = Array.isArray(times) ? times : [];
  // 时间戳可能是 0（测试或相对时间轴），不能用 `|| 0` 判缺失。
  const stampAt = (index) => {
    const value = Number(stamps[index]);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const first = stampAt(0);
  const last = stampAt(stamps.length - 1);
  const useTime = !!plot && plot.useTime === true &&
    first !== null && last !== null && last > first;
  const span = last - first;
  const step = width / Math.max(1, values.length - 1);
  return values.map((value, index) => {
    const stamp = stampAt(index);
    const x = useTime && stamp !== null
      ? left + ((stamp - first) / span) * width
      : left + index * step;
    return {
      x: x,
      y: bottom - (Math.max(0, Number(value) || 0) / max) * height,
    };
  });
}

// formatTick 把刻度值压成短标签：1000 → 1k，1200000 → 1.2M。
export function formatTick(value) {
  const number = Number(value) || 0;
  if (number >= 1e9) return trimZero(number / 1e9) + "B";
  if (number >= 1e6) return trimZero(number / 1e6) + "M";
  if (number >= 1e3) return trimZero(number / 1e3) + "k";
  return String(Math.round(number * 10) / 10);
}

function trimZero(value) {
  return String(Math.round(value * 10) / 10);
}

function clockLabel(ms, withSeconds = false) {
  const date = new Date(ms);
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  });
}

// drawTrendAxes 画纵轴刻度、横向网格与横轴时间刻度。
// 轴线与文字都用 currentColor 的派生色，暗色主题下自动跟着变。
function drawTrendAxes(ctx, options) {
  const { plot, tickStep, ticks, times, now, hasTimeAxis, theme, grid } = options;
  ctx.font = '9px -apple-system, "SF Pro Text", "PingFang SC", system-ui, sans-serif';
  ctx.lineWidth = 1;
  ctx.lineCap = "round";

  for (let i = 0; i <= ticks; i += 1) {
    const value = tickStep * i;
    const y = plot.bottom - (i / ticks) * (plot.bottom - plot.top);
    // 网格用短虚线并向上逐级变淡，读数时不会和曲线抢注意力。
    if (grid && i > 0) {
      ctx.save();
      ctx.globalAlpha = i === ticks ? 0.26 : 0.4;
      ctx.strokeStyle = theme.grid;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(plot.left, Math.round(y) + 0.5);
      ctx.lineTo(plot.right, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = i === 0 ? 0.9 : 0.62;
    ctx.fillStyle = theme.text;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(formatTick(value), plot.left - 6, y);
    ctx.globalAlpha = 1;
  }

  // 横轴：底边基线 + 起/中/止三个时间刻度。
  ctx.globalAlpha = 0.75;
  ctx.strokeStyle = theme.grid;
  ctx.beginPath();
  ctx.moveTo(plot.left, plot.bottom + 0.5);
  ctx.lineTo(plot.right, plot.bottom + 0.5);
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (!hasTimeAxis) {
    return;
  }

  const first = Number(times[0]);
  const last = Number(times[times.length - 1]) || now;
  const withSeconds = last - first < 60 * 1000;
  const mid = first + (last - first) / 2;
  const marks = [
    { x: plot.left, align: "left", at: first },
    { x: plot.left + (plot.right - plot.left) / 2, align: "center", at: mid },
    { x: plot.right, align: "right", at: last },
  ];
  marks.forEach((mark) => {
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(mark.x, plot.bottom + 1);
    ctx.lineTo(mark.x, plot.bottom + 4);
    ctx.stroke();
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = theme.text;
    ctx.textAlign = mark.align;
    ctx.textBaseline = "top";
    ctx.fillText(clockLabel(mark.at, withSeconds), mark.x, plot.bottom + 7);
  });
  ctx.globalAlpha = 1;
}

/**
 * createSpeedThrottle 让速度数字最多每 minIntervalMs 变一次。
 *
 * 为什么需要：采样可以调到 200ms，实时速率本身也在窗口里连续变化。若每次都
 * 重画，数字每 200ms 抖一下、连滚动画永远重启，人眼来不及读。这里强制
 * 两次提交之间至少隔 minIntervalMs（默认 500ms），期间只记最新值，到点再
 * 提交，保证「看得清每一次变化」。
 *
 * 用法：
 *   const throttle = createSpeedThrottle(500, (text) => render(text));
 *   throttle.push("1.2k");
 *
 * @param {number} minIntervalMs 两次提交的最小间隔
 * @param {(text: string) => void} commit 真正重画的回调
 */
export function createSpeedThrottle(minIntervalMs, commit) {
  const interval = Number(minIntervalMs) > 0 ? Number(minIntervalMs) : 500;
  let lastAt = 0;
  let pending = null;
  let timer = 0;

  function flush() {
    timer = 0;
    if (pending === null) return;
    lastAt = performance.now();
    const text = pending;
    pending = null;
    commit(text);
  }

  return {
    push(text) {
      const value = String(text == null ? "0" : text);
      if (!lastAt) {
        // 首帧直接落位，避免启动时先等半秒。
        lastAt = performance.now();
        commit(value);
        return;
      }
      pending = value;
      const wait = interval - (performance.now() - lastAt);
      if (wait <= 0) {
        flush();
        return;
      }
      if (!timer) timer = setTimeout(flush, wait);
    },
    /** 立即提交挂起值（窗口隐藏/切页前调用，避免丢失最后一次更新）。 */
    flush() {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      flush();
    },
    /** 数据源停顿后重置节流窗口（下一次 push 立即生效）。 */
    reset() {
      if (timer) clearTimeout(timer);
      timer = 0;
      pending = null;
      lastAt = 0;
    },
  };
}
