# 免费额度页 · 徽章集章册 — 交付包

给实现方的完整规格 + 可运行原型。先读 `SPEC.md`，再打开原型核对视觉。

## 读法

1. **`SPEC.md`** — 完整需求规格，自包含，读完就能拿到全部口径与待办。
2. **`free-quota-page.html`** — 可运行原型，`file://` 直开，用于核对视觉与交互。
3. **`free-quota-DESIGN.md`** — 设计记录，看立项依据、参考选择、自审与验证状态。
4. **`free-quota-page.smoke.mjs`** — 渲染路径冒烟测试，实现后用它回归。

## 快速验证

```bash
node free-quota-page.smoke.mjs   # 12 组断言
open free-quota-page.html        # macOS 直开原型
```

## 三条硬性要求（容易踩坑）

1. 徽章进度条必须按「当前档位 → 下一档位」插值，**不能**按 `金额/固定值` 线性算。
2. 彩蛋宠物是「武藏」（火箭队首领）和「喵喵」（火箭队的猫），**不要**写成「火箭队」组织名。
3. 组件自带 `display:flex` 会盖过浏览器 `[hidden]{display:none}`，
   必须加 `[hidden] { display: none !important; }` 全局兜底。
