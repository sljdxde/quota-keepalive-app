// 额度口径的纯逻辑：标签、健康度、切换方向、圆环读数。
// 抽成模块是为了单测：这些规则一改，三个页面的圆环与文案会一起变。

// normalizeQuotaMode 只认 "used"，其余一律回到 "remaining"。
export function normalizeQuotaMode(value) {
  return value === "used" ? "used" : "remaining";
}

// toggleQuotaMode 在「剩余 / 已用」之间切换。
export function toggleQuotaMode(mode) {
  return normalizeQuotaMode(mode) === "used" ? "remaining" : "used";
}

// quotaModeLabel 是给用户看的口径说明。
export function quotaModeLabel(mode) {
  return normalizeQuotaMode(mode) === "used" ? "已用" : "剩余";
}

// quotaTone 按「剩余」判断健康度，与当前口径无关：
// 切到「已用」时 80% 已用不能因为数字大就被画成绿色。
export function quotaTone(remainingPct) {
  if (remainingPct == null || remainingPct === "") return "";
  const value = Number(remainingPct);
  if (!Number.isFinite(value)) return "";
  if (value <= 10) return "bad";
  if (value <= 30) return "warn";
  return "good";
}

// clampPercent 把任意读数收进 0-100；非数字返回 null（圆环显示「—」）。
export function clampPercent(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(0, Math.min(100, number));
}

// quotaDialReadout 产出圆环要显示的百分比与无障碍文案。
// 没有总量时 percent 为 null，界面显示「—」，不拿 100% 冒充。
export function quotaDialReadout(percent, mode) {
  const known = clampPercent(percent);
  const label = quotaModeLabel(mode);
  return {
    percent: known,
    text: known == null ? "—" : Math.round(known) + "%",
    title: known == null
      ? "暂无额度总量 · 等待额度读数"
      : "额度" + label + " " + Math.round(known) + "%",
    ariaLabel: known == null
      ? "额度总量未知"
      : "额度" + label + " " + Math.round(known) + "%",
  };
}
