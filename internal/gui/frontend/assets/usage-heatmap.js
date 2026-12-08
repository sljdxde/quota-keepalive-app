// 每日 Token 用量热力图的共享口径：主窗口和小窗都走这里，
// 避免一边按天、一边按采样，出现「颜色一样但含义不一样」。
const BEIJING_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

// beijingDay 返回北京时区的 YYYY-MM-DD，跨时区也不受本机时区影响。
export function beijingDay(date = new Date()) {
  return BEIJING_FORMAT.format(date);
}

// shiftDay 按天平移，用 UTC 解析纯日期避免夏令时/时区把日期带偏。
export function shiftDay(day, amount) {
  const date = new Date(String(day) + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + (Number(amount) || 0));
  return date.toISOString().slice(0, 10);
}

// heatmapCalendar 生成以周一为首列、共 weeks 周的日期表。
// 最后一列是 endDay 所在周，可能包含 endDay 之后的未来日期，由调用方置空。
export function heatmapCalendar(endDay, weeks = 26) {
  const raw = String(endDay || "");
  // 后端传来的日期是外部数据：格式不对就退回今天，避免整块热力图抛错。
  const end = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : beijingDay();
  const count = Math.max(1, Math.floor(Number(weeks) || 26));
  const date = new Date(end + "T00:00:00Z");
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  const start = shiftDay(shiftDay(end, -sinceMonday), -(count - 1) * 7);
  const columns = Array.from({ length: count }, function (_, week) {
    return Array.from({ length: 7 }, function (_, weekday) {
      return shiftDay(start, week * 7 + weekday);
    });
  });
  return { start, end, columns };
}

// tokenHeatThresholds 取历史每日用量的 25/50/75/90 分位作为 1-4 档边界。
// 只统计有用量的日子，零值不参与分位，否则空闲多的区间会把所有格子压到最深档。
export function tokenHeatThresholds(values) {
  const positive = (Array.isArray(values) ? values : [])
    .map(Number)
    .filter(function (value) { return Number.isFinite(value) && value > 0; })
    .sort(function (left, right) { return left - right; });
  return [0.25, 0.5, 0.75, 0.9].map(function (ratio) {
    if (!positive.length) return 0;
    return positive[Math.min(positive.length - 1, Math.ceil(positive.length * ratio) - 1)];
  });
}

// tokenHeatLevel 把某一天的用量映射到 0-4 档：0 表示当天没有用量。
export function tokenHeatLevel(tokens, thresholds) {
  const value = Number(tokens);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const limits = Array.isArray(thresholds) ? thresholds : [];
  if (value >= Number(limits[3])) return 4;
  if (value >= Number(limits[2])) return 3;
  if (value >= Number(limits[1])) return 2;
  return 1;
}
