import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { POKEMON_CATALOG, skillProgressForDailyTokens } from "../frontend/assets/pokemon-art.js";

// 球面宠物模式只读 2D 立绘：任何可选伙伴的 sprite 缺失，球面都会变成
// 只有数字的空白球。这里直接检查真实文件，防止目录与目录项漂移。
const FRONTEND = fileURLToPath(new URL("../frontend/", import.meta.url));

test("球面宠物立绘：每个可选伙伴的 2D 图都存在且非空", function () {
  assert.equal(POKEMON_CATALOG.length, 11, "宠物目录应包含八位伙伴和三位隐藏角色");
  for (const pet of POKEMON_CATALOG) {
    assert.ok(Array.isArray(pet.stages) && pet.stages.length > 0, `${pet.id} 缺阶段`);
    const sprite = pet.stages[0].sprite;
    assert.ok(sprite, `${pet.id} 缺 sprite`);
    const file = path.join(FRONTEND, "assets", "pokemon", sprite);
    assert.ok(existsSync(file), `${pet.id} 的立绘不存在: ${file}`);
    assert.ok(statSync(file).size > 0, `${pet.id} 的立绘是空文件: ${file}`);
    if (pet.stages[0].model) {
      const model = path.join(FRONTEND, pet.stages[0].model.replace(/^\.\//, ""));
      assert.ok(existsSync(model), `${pet.id} 的 3D 模型不存在: ${model}`);
      assert.ok(statSync(model).size > 0, `${pet.id} 的 3D 模型是空文件: ${model}`);
    }
  }
});

test("skill progress walks the three evolution thresholds", function () {
  const early = skillProgressForDailyTokens(100000000);
  assert.equal(early.stage, 1);
  assert.equal(early.next, 2);
  assert.equal(early.target, 200000000);
  // 1 亿在 0 → 2 亿这段走了一半。
  assert.equal(Math.round(early.percent), 50);

  const mid = skillProgressForDailyTokens(300000000);
  assert.equal(mid.stage, 2);
  assert.equal(mid.next, 3);
  assert.equal(mid.target, 400000000);
  assert.equal(Math.round(mid.percent), 50);
});

test("skill progress keeps strengthening after the last stage", function () {
  const strengthening = skillProgressForDailyTokens(700000000);
  assert.equal(strengthening.stage, 3);
  assert.equal(strengthening.next, 0);
  assert.equal(strengthening.target, 1000000000);
  assert.equal(strengthening.capped, false);
  assert.equal(Math.round(strengthening.percent), 50);
});

test("skill progress caps at 100% and never regresses", function () {
  const capped = skillProgressForDailyTokens(1000000000);
  assert.equal(capped.percent, 100);
  assert.equal(capped.capped, true);
  const over = skillProgressForDailyTokens(5000000000);
  assert.equal(over.percent, 100, "超过封顶值也不能超过 100%");
});

test("skill progress always shows a sliver above zero", function () {
  const zero = skillProgressForDailyTokens(0);
  assert.ok(zero.percent >= 3, "进度条不能是 0 宽，否则看不出在推进");
  const negative = skillProgressForDailyTokens(-100);
  assert.ok(negative.percent >= 3);
});
