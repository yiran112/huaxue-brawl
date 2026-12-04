// 手工设计的固定赛道。地形仍由种子生成，这里规定种子、长度、场景，以及地标放在哪里。
// 位置一律写成全程的比例（at: 0~1），实际位置会自动避开近道岔口和跳台。

export const TRACKS = [
  {
    id: 'cedar', name: '雪松村', theme: 'day', length: 2200, seed: 11071,
    desc: '穿村而过，头顶有缆车',
    landmarks: [{ type: 'village', at: 0.16 }, { type: 'lift', at: 0.58 }],
    pads: [0.4, 0.8],
  },
  {
    id: 'cablecar', name: '缆车坡', theme: 'sunset', length: 2400, seed: 22093,
    desc: '三道缆车，雪地摩托横穿',
    landmarks: [{ type: 'lift', at: 0.22 }, { type: 'lift', at: 0.52 }, { type: 'lift', at: 0.8 }],
    pads: [0.3, 0.66],
    movers: [{ type: 'snowmobile', at: 0.4 }],
  },
  {
    id: 'lumber', name: '伐木场', theme: 'day', length: 2500, seed: 33017,
    desc: '原木夹道，雪地摩托横穿',
    landmarks: [{ type: 'lumber', at: 0.28 }, { type: 'village', at: 0.7 }],
    movers: [{ type: 'snowmobile', at: 0.5 }, { type: 'snowmobile', at: 0.86 }],
    pads: [0.6],
  },
  {
    id: 'icelake', name: '冰湖环线', theme: 'night', length: 2700, seed: 44021, branches: 2,
    desc: '冰湖又快又滑，两条近道',
    landmarks: [{ type: 'icelake', at: 0.34 }],
    zones: [{ type: 'powder', at: 0.62, len: 160, side: 1 }],
    pads: [0.2, 0.78],
  },
  {
    id: 'crystal', name: '冰晶峡谷', theme: 'storm', length: 2800, seed: 55009,
    desc: '两座冰洞，一段冰面',
    landmarks: [{ type: 'tunnel', at: 0.28, variant: 'ice' }, { type: 'tunnel', at: 0.7, variant: 'ice' }],
    zones: [{ type: 'ice', at: 0.5, len: 140 }],
    pads: [0.12, 0.88],
  },
  {
    id: 'dusk', name: '黄昏雪崩', theme: 'sunset', length: 3000, seed: 66031,
    desc: '一段雪崩从身后追来',
    landmarks: [{ type: 'village', at: 0.14 }],
    avalanche: [{ at: 0.46, len: 420 }],
    pads: [0.32, 0.8],
  },
  {
    id: 'mine', name: '暴雪矿道', theme: 'storm', length: 3200, seed: 77013,
    desc: '矿洞、滚石和深雪',
    landmarks: [{ type: 'tunnel', at: 0.24, variant: 'mine' }, { type: 'tunnel', at: 0.64, variant: 'mine' }],
    movers: [{ type: 'boulder', at: 0.45 }, { type: 'boulder', at: 0.82 }],
    zones: [{ type: 'powder', at: 0.36, len: 170, side: -1 }, { type: 'powder', at: 0.76, len: 170, side: 1 }],
  },
  {
    id: 'aurora', name: '极光大跳台', theme: 'night', length: 3200, seed: 88003, branches: 1,
    desc: '连环大跳台，尽情空翻',
    features: [
      { type: 'big', at: 0.09 }, { type: 'jump', at: 0.17 }, { type: 'big', at: 0.26 }, { type: 'rollers', at: 0.35 },
      { type: 'big', at: 0.45 }, { type: 'drop', at: 0.54 }, { type: 'big', at: 0.63 }, { type: 'jump', at: 0.71 },
      { type: 'big', at: 0.8 }, { type: 'drop', at: 0.88 },
    ],
    pads: [0.07, 0.43, 0.78],
  },
  {
    id: 'summit', name: '山神之路', theme: 'day', length: 3400, seed: 99041,
    desc: '村庄、缆车、雪崩全都有',
    landmarks: [{ type: 'village', at: 0.1 }, { type: 'lift', at: 0.38 }],
    avalanche: [{ at: 0.6, len: 380 }],
    movers: [{ type: 'snowmobile', at: 0.26 }],
    pads: [0.3, 0.86],
  },
  {
    id: 'glacier', name: '冰川天梯', theme: 'storm', length: 3800, seed: 10103,
    desc: '一路冰洞冰湖，全程打滑',
    landmarks: [{ type: 'tunnel', at: 0.2, variant: 'ice' }, { type: 'icelake', at: 0.46 }, { type: 'tunnel', at: 0.76, variant: 'ice' }],
    zones: [{ type: 'ice', at: 0.62, len: 150 }],
    pads: [0.35, 0.9],
  },
  {
    id: 'avalanche', name: '雪崩狂飙', theme: 'sunset', length: 4000, seed: 12107,
    desc: '两段雪崩，还有摩托和滚石',
    avalanche: [{ at: 0.24, len: 450 }, { at: 0.64, len: 450 }],
    movers: [{ type: 'snowmobile', at: 0.46 }, { type: 'boulder', at: 0.56 }, { type: 'snowmobile', at: 0.9 }],
    pads: [0.15, 0.5, 0.86],
  },
  {
    id: 'ultimate', name: '终极雪山', theme: 'night', length: 4300, seed: 13109,
    desc: '全部地形和机关大集合',
    landmarks: [
      { type: 'village', at: 0.08 }, { type: 'tunnel', at: 0.24, variant: 'ice' }, { type: 'lift', at: 0.36 },
      { type: 'lumber', at: 0.7 }, { type: 'icelake', at: 0.84 },
    ],
    avalanche: [{ at: 0.5, len: 400 }],
    movers: [{ type: 'snowmobile', at: 0.3 }, { type: 'boulder', at: 0.62 }],
    pads: [0.18, 0.44, 0.78],
  },
  {
    id: 'niseko', name: '二世谷', theme: 'storm', length: 2700, seed: 15133, branches: 0,
    desc: '道边的粉雪又轻又快',
    landmarks: [{ type: 'village', at: 0.1, name: '比罗夫' }],
    features: [],
    width: [{ at: 0.16, len: 2100, w: 18, blend: 50 }],
    zones: [
      { type: 'float', at: 0.22, len: 480, band: 'edge', inner: 0.22 },
      { type: 'float', at: 0.48, len: 520, band: 'edge', inner: 0.22 },
      { type: 'float', at: 0.74, len: 420, band: 'edge', inner: 0.22 },
    ],
    pads: [0.44, 0.68],
  },
  {
    id: 'corbet', name: '科贝特槽', theme: 'day', length: 2500, seed: 16223, branches: 0,
    desc: '收进岩缝之后，雪道突然断开',
    features: [{ type: 'drop', at: 0.36, h: 15, len: 8 }],
    width: [
      { at: 0.14, len: 280, w: 34, blend: 36 },
      { at: 0.28, len: 420, w: 7.6, blend: 70 },
      { at: 0.52, len: 240, w: 30, blend: 40 },
    ],
    walls: [{ at: 0.36, len: 280, steep: 2.3, blend: 24 }],
    barren: [{ at: 0.26, len: 460, u: 48 }],
    pads: [0.72],
  },
  {
    id: 'blanche', name: '白谷', theme: 'day', length: 3400, seed: 17389, branches: 0,
    desc: '冰川正中裂开三道口子',
    features: [
      { type: 'gap', at: 0.3, span: 0.42, hole: 20, depth: 11, lip: 4.4 },
      { type: 'gap', at: 0.52, span: 0.5, hole: 24, depth: 13, lip: 5 },
      { type: 'gap', at: 0.74, span: 0.4, hole: 18, depth: 10, lip: 4.2 },
    ],
    width: [{ at: 0.1, len: 2800, w: 38, blend: 60 }],
    zones: [{ type: 'ice', at: 0.16, len: 2500, band: 'center', inner: 0.46, overlap: true }],
    open: [{ at: 0.1, len: 2900, u: 140, reach: 170 }],
    pitch: [{ at: 0.12, len: 2700, mul: 0.62 }],
    pads: [],
  },
  {
    id: 'pipe', name: '黑梳半管', theme: 'night', length: 2800, seed: 19601, branches: 0,
    desc: '冲上半管壁，人会被甩起来',
    features: [
      { type: 'pipe', at: 0.14, len: 500, wall: 8.5 },
      { type: 'big', at: 0.42 },
      { type: 'pipe', at: 0.52, len: 560, wall: 9.5 },
      { type: 'jump', at: 0.82 },
    ],
    width: [{ at: 0.12, len: 2300, w: 24, blend: 40 }],
    barren: [{ at: 0.14, len: 500, u: 16 }, { at: 0.52, len: 560, u: 16 }],
    pads: [0.36, 0.74],
  },
  {
    id: 'streif', name: '汉嫩卡姆', theme: 'sunset', length: 3000, seed: 18491, branches: 0,
    desc: '陡坡尽头一记大跳，落在冰上',
    features: [
      { type: 'kicker', at: 0.12, h: 12, len: 30 },
      { type: 'rollers', at: 0.58, amp: 3.5, period: 22, len: 120 },
    ],
    pitch: [
      { at: 0.05, len: 640, mul: 1.62 },
      { at: 0.55, len: 220, mul: 0.48 },
    ],
    zones: [{ type: 'ice', at: 0.18, len: 520 }],
    pads: [0.88],
  },
];

export const TRACK_MAP = Object.fromEntries(TRACKS.map((t) => [t.id, t]));

export const CEDAR_PRACTICE = {
  ...TRACK_MAP.cedar,
  practice: true,
  branches: 0,
  features: [],
  pads: [],
};
export const PRACTICE_SECONDS = 30;

// 计时赛奖牌线（秒）：[金, 银, 铜]。按长度估算，平均时速约 110 / 101 / 92 km/h
export function medalTimes(length) {
  return [length / 30.5, length / 28, length / 25.5];
}

export const CUPS = [
  { id: 'c1', name: '新手', icon: '❄️', tracks: ['cedar', 'cablecar', 'lumber'], difficulty: 0, botUp: 0, reward: { coins: 400, xp: 300 } },
  { id: 'c2', name: '进阶', icon: '🌙', tracks: ['icelake', 'crystal', 'dusk'], difficulty: 1, botUp: 1, reward: { coins: 700, xp: 450 } },
  { id: 'c3', name: '精英', icon: '⛰️', tracks: ['mine', 'aurora', 'summit'], difficulty: 1, botUp: 2, reward: { coins: 1000, xp: 600 } },
  { id: 'c4', name: '冠军', icon: '👑', tracks: ['glacier', 'avalanche', 'ultimate'], difficulty: 2, botUp: 3, reward: { coins: 1500, xp: 900 } },
  { id: 'c5', name: '名山', icon: '🗻', tracks: ['niseko', 'corbet', 'blanche', 'pipe', 'streif'], difficulty: 2, botUp: 3, reward: { coins: 1800, xp: 1100 } },
];
export const CUP_MAP = Object.fromEntries(CUPS.map((c) => [c.id, c]));
export const TROPHY = ['', '🥉', '🥈', '🥇'];
export const TROPHY_NAME = ['', '铜杯', '银杯', '金杯'];

// 赛道按等级分成五组，够等级就能在赛道大厅里选
export function trackCup(id) {
  return CUPS.findIndex((c) => c.tracks.includes(id));
}

