// 北京时间当日累计 Token 只决定技能等级；伙伴形象始终使用首形态。
export const POKEMON_EVOLUTION_THRESHOLDS = [0, 200000000, 400000000];
export const POKEMON_MAX_DAILY_TOKENS = 1000000000;

const POKEMON_SOURCE = [
  {
    id: "bulbasaur",
    eyeMaterial: "Eye",
    name: "妙蛙种子",
    stageNames: ["妙蛙种子", "妙蛙草", "妙蛙花"],
    stages: [
      { name: "妙蛙种子", sprite: "bulbasaur.png", model: "./assets/pokemon3d/1.glb" },
      { name: "妙蛙草", sprite: "ivysaur.png", model: "./assets/pokemon3d/2.glb" },
      { name: "妙蛙花", sprite: "venusaur.png", model: "./assets/pokemon3d/3.glb" },
    ],
    subtitle: "形象保持妙蛙种子；当日 Token 达到 2 亿、4 亿时依次强化藤鞭技能。",
    accent: "#63b978",
    effect: "leaf",
    messages: [
      "藤鞭正在校准鼠标位置。",
      "叶子上沾了一点今天的 Token。",
      "藤鞭蓄力完成，技能还会继续变强。",
    ],
  },
  {
    id: "charmander",
    eyeMaterial: "Eye",
    name: "小火龙",
    stageNames: ["小火龙", "火恐龙", "喷火龙"],
    stages: [
      { name: "小火龙", sprite: "charmander.png", model: "./assets/pokemon3d/4.glb",
        // 模型绑定姿势是平举的 T-pose，肩部绕 Z 轴向下收一点，站姿立刻自然很多。
        pose: {
          LShoulder: [0, 0, -0.95],
          RShoulder: [0, 0, 0.95],
          LForeArm: [0, 0, -0.2],
          RForeArm: [0, 0, 0.2],
        } },
      { name: "火恐龙", sprite: "charmeleon.png", model: "./assets/pokemon3d/5.glb" },
      { name: "喷火龙", sprite: "charizard.png", model: "./assets/pokemon3d/6.glb" },
    ],
    subtitle: "形象保持小火龙；当日 Token 达到 2 亿、4 亿时依次强化火焰技能。",
    accent: "#ef8e43",
    effect: "ember",
    messages: [
      "火苗跟着点击跳了一下。",
      "今天的 Token，已经把尾巴烧起来了。",
      "火焰喷射已就绪，技能继续蓄力。",
    ],
  },
  {
    id: "squirtle",
    eyeMaterial: "Eye",
    name: "杰尼龟",
    stageNames: ["杰尼龟", "卡咪龟", "水箭龟"],
    stages: [
      { name: "杰尼龟", sprite: "squirtle.png", model: "./assets/pokemon3d/7.glb" },
      { name: "卡咪龟", sprite: "wartortle.png", model: "./assets/pokemon3d/8.glb" },
      { name: "水箭龟", sprite: "blastoise.png", model: "./assets/pokemon3d/9.glb" },
    ],
    subtitle: "形象保持杰尼龟；当日 Token 达到 2 亿、4 亿时依次强化水泡技能。",
    accent: "#4ea9d7",
    effect: "water",
    messages: [
      "水泡已经瞄准鼠标。",
      "龟壳接住这一波今天的 Token。",
      "水炮充能完成，继续累积 Token。",
    ],
  },
  {
    id: "pikachu",
    eyeMesh: "Object_9",
    name: "皮卡丘",
    stageNames: ["皮卡丘", "雷丘", "皮卡丘·巅峰"],
    stages: [
      { name: "皮卡丘", sprite: "pikachu.png", model: "./assets/pokemon3d/25.glb",
        rotation: [-Math.PI / 2, 0, 0],
        // 模型绑定姿势的头部略微上仰，正视时看起来「总在看天」。给头骨一个
        // 约 11° 的下压作为默认平视基准；鼠标跟随仍以它为基准摆动。
        pose: { Head: [0.2, 0, 0] } },
      { name: "雷丘", sprite: "raichu.png", model: "./assets/pokemon3d/26.glb" },
      { name: "皮卡丘·巅峰", sprite: "pikachu.png", model: "./assets/pokemon3d/25.glb",
        rotation: [-Math.PI / 2, 0, 0] },
    ],
    subtitle: "形象保持皮卡丘；当日 Token 越多，十万伏特技能越强。",
    accent: "#e4b51e",
    effect: "electric",
    messages: [
      "皮卡！鼠标位置收到。",
      "电弧已经跟上今天的 Token 总量。",
      "十万伏特的进度条正在发光。",
    ],
  },
  {
    id: "gengar",
    name: "耿鬼",
    stageNames: ["耿鬼"],
    stages: [{ name: "耿鬼", sprite: "gengar.png", model: "./assets/pokemon3d/94.glb" }],
    subtitle: "影之道馆伙伴；表现保持 2D 首形态，技能继续按当日 Token 强化。",
    accent: "#8657af",
    effect: "electric",
    messages: ["影子正在跟着鼠标移动。", "影之道馆的力量已经连接。", "暗影波动蓄力完成。"],
  },
  {
    id: "eevee",
    name: "伊布",
    stageNames: ["伊布"],
    stages: [{ name: "伊布", sprite: "eevee.png", model: "./assets/pokemon3d/133.glb" }],
    subtitle: "岩之道馆伙伴；表现保持 2D 首形态，技能继续按当日 Token 强化。",
    accent: "#a67c4c",
    effect: "leaf",
    messages: ["伊布眨了眨眼。", "岩之道馆的进度已经记录。", "适应之力准备就绪。"],
  },
  {
    id: "snorlax",
    name: "卡比兽",
    stageNames: ["卡比兽"],
    stages: [{ name: "卡比兽", sprite: "snorlax.png", model: "./assets/pokemon3d/143.glb" }],
    subtitle: "梦之道馆伙伴；表现保持 2D 首形态，技能继续按当日 Token 强化。",
    accent: "#398b88",
    effect: "water",
    messages: ["卡比兽翻了个身。", "梦之道馆的能量正在聚集。", "睡梦冲击准备就绪。"],
  },
  {
    id: "dragonite",
    name: "快龙",
    stageNames: ["快龙"],
    stages: [{ name: "快龙", sprite: "dragonite.png", model: "./assets/pokemon3d/149.glb" }],
    subtitle: "龙之道馆伙伴；表现保持 2D 首形态，技能继续按当日 Token 强化。",
    accent: "#df9b42",
    effect: "electric",
    messages: ["快龙展开了翅膀。", "龙之道馆已经响应。", "龙之波动准备就绪。"],
  },
  {
    id: "jessie",
    name: "武藏",
    stageNames: ["武藏"],
    stages: [{ name: "武藏", sprite: "jessie.svg", model: null }],
    subtitle: "八座常规道馆全部解锁后获得；当前提供本地 2D 立绘。",
    accent: "#a34c63",
    effect: "ember",
    messages: ["武藏已经就位。", "火箭队秘馆的彩蛋仍在存档里。", "今天的舞台准备好了。"],
  },
  {
    id: "james",
    name: "小次郎",
    stageNames: ["小次郎"],
    stages: [{ name: "小次郎", sprite: "james.svg", model: null }],
    subtitle: "八座常规道馆全部解锁后获得；当前提供本地 2D 立绘。",
    accent: "#7964ac",
    effect: "leaf",
    messages: ["小次郎带着玫瑰来了。", "火箭队秘馆的彩蛋仍在存档里。", "今天的计划已经写进图鉴。"],
  },
  {
    id: "meowth",
    name: "喵喵",
    stageNames: ["喵喵"],
    stages: [{ name: "喵喵", sprite: "meowth.png", model: "./assets/pokemon3d/52.glb" }],
    subtitle: "喵喵秘馆伙伴；八座常规道馆全部解锁后获得。",
    accent: "#bb914b",
    effect: "electric",
    messages: ["喵喵亮出了爪子。", "喵喵秘馆的彩蛋仍在存档里。", "见面礼已经准备好了喵。"],
  },
];

function pokemonArtMarkup(pokemon) {
  const images = pokemon.stages.map(function (stage, index) {
    return `<img class="pokemon-stage-image" data-stage="${index + 1}" ` +
      `src="./assets/pokemon/${stage.sprite}" alt="" draggable="false">`;
  }).join("");
  return `<span class="pokemon-sprites" aria-hidden="true">${images}</span>`;
}

export const POKEMON_CATALOG = POKEMON_SOURCE.map(function (pokemon) {
  return Object.assign({}, pokemon, { art: pokemonArtMarkup(pokemon) });
});

export function pokemonById(id) {
  return POKEMON_CATALOG.find(function (pokemon) {
    return pokemon.id === id;
  }) || null;
}

export function evolutionStageForDailyTokens(todayTotalTokens) {
  const value = Math.max(0, Number(todayTotalTokens) || 0);
  let stage = 1;
  POKEMON_EVOLUTION_THRESHOLDS.forEach(function (threshold, index) {
    if (threshold > 0 && value >= threshold) stage = index + 1;
  });
  return stage;
}

// skillProgressForDailyTokens 返回技能进度条：
//   stage  当前技能等级（1-3）
//   next   下一等级（已满级为 0）
//   percent 进度百分比（0-100）
//   target 本段的目标 Token 数（满级时是当日封顶值）
// 满级后按「4 亿 → 10 亿」继续强化，不再停在 100%。
export function skillProgressForDailyTokens(todayTotalTokens) {
  const value = Math.max(0, Number(todayTotalTokens) || 0);
  const stage = evolutionStageForDailyTokens(value);
  const next = stage < 3 ? stage + 1 : 0;
  const from = POKEMON_EVOLUTION_THRESHOLDS[stage - 1] || 0;
  const target = next
    ? POKEMON_EVOLUTION_THRESHOLDS[next - 1]
    : POKEMON_MAX_DAILY_TOKENS;
  const span = Math.max(1, target - from);
  const ratio = (value - from) / span;
  const percent = Math.max(3, Math.min(100, ratio * 100));
  return {
    stage: stage,
    next: next,
    percent: value >= target ? 100 : percent,
    target: target,
    capped: value >= POKEMON_MAX_DAILY_TOKENS,
  };
}
