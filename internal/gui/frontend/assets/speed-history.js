// 速度页采样环形缓冲：数值与时间戳一一对应。
// 面板每收到一次快照就 push 一次，超过容量丢最旧的；趋势图取尾部窗口，
// 横轴按真实时间落点，所以这里必须同时记时刻，不能只存数值。
export const SPEED_HISTORY_CAPACITY = 96;
export const SPEED_TREND_WINDOW = 48;

// createSpeedHistory 建一个定长缓冲，初始值 0、时刻 0（尚未采样）。
export function createSpeedHistory(capacity = SPEED_HISTORY_CAPACITY) {
  const size = Math.max(2, Math.floor(Number(capacity) || SPEED_HISTORY_CAPACITY));
  return {
    values: Array.from({ length: size }, function () { return 0; }),
    times: Array.from({ length: size }, function () { return 0; }),
  };
}

// pushSpeedSample 写入一次采样；时刻缺省用 Date.now()。
export function pushSpeedSample(history, value, at) {
  const number = Number(value);
  const stamp = Number(at);
  history.values.shift();
  history.values.push(Number.isFinite(number) ? number : 0);
  history.times.shift();
  history.times.push(Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now());
  return history;
}

// trendWindow 返回绘图用的尾部窗口（数值与时刻同长）。
export function trendWindow(history, size = SPEED_TREND_WINDOW) {
  const count = Math.max(1, Math.floor(Number(size) || SPEED_TREND_WINDOW));
  return {
    values: history.values.slice(-count),
    times: history.times.slice(-count),
  };
}

// activeSampleCount 统计窗口里有输出的采样次数，用于「N 次有输出」文案。
export function activeSampleCount(values) {
  return (Array.isArray(values) ? values : []).filter(function (value) {
    return Number(value) > 0;
  }).length;
}
