// 美术资源（glTF 模型）的约定：有哪些槽位、每个槽位认哪些编号、节点和材质怎么起名、面数和体积预算。
// 游戏运行时（网页 / 微信）、打包脚本 scripts/build-art.js、预览工具 tools/art-lab.html 都按这一份来，
// 规范文档 docs/美术资源规范.md 里的表也是照这里写的，改这里要同步改文档。
import { HATS } from '../config.js';
import { GEAR, GOGGLES, BACKS, SCARVES } from '../gear.js';

const range = (from, to) => Array.from({ length: to - from }, (_, i) => String(from + i));

// 槽位：文件放在 art/models/<槽位>/<编号>[-备注].glb
// ids：这个槽位认的编号（和存档里外观字段的值一一对应）；names：给人看的名字
export const SLOTS = {
  body: { name: '角色本体', ids: ['default'], names: { default: '默认体型' } },
  hat: { name: '发型 / 帽子', ids: range(0, HATS.length), names: Object.fromEntries(HATS.map((n, i) => [String(i), n])) },
  goggles: { name: '眼镜', ids: range(1, GOGGLES.length), names: Object.fromEntries(GOGGLES.map((g, i) => [String(i), g.name])) },
  back: { name: '背饰', ids: range(1, BACKS.length), names: Object.fromEntries(BACKS.map((g, i) => [String(i), g.name])) },
  scarf: { name: '围巾', ids: range(1, SCARVES.length), names: Object.fromEntries(SCARVES.map((g, i) => [String(i), g.name])) },
  gear: { name: '滑行装备', ids: Object.keys(GEAR), names: Object.fromEntries(Object.entries(GEAR).map(([k, g]) => [k, g.name])) },
  prop: { name: '手持道具', ids: ['tube', 'gun', 'gatling'], names: { tube: '炮筒（火箭筒、追踪导弹）', gun: '手枪类（雪球、冰冻枪、霰弹枪、钩爪）', gatling: '加特林' } },
};

// 文件名 → { slot, id }；不认识的返回 null。备注写在编号后面、用 - 隔开（hat/3-长发胡子.glb）
export function parseAssetPath(path) {
  const parts = String(path).replaceAll('\\', '/').split('/');
  const file = parts.pop();
  const slot = parts.pop();
  if (!SLOTS[slot] || !/\.glb$/i.test(file)) return null;
  const id = file.replace(/\.glb$/i, '').split('-')[0].trim();
  return SLOTS[slot].ids.includes(id) ? { slot, id } : { slot, id, unknown: true };
}

// 节点名归一化：小写、去掉符号、去掉末尾的序号。
// three 读文件时会删掉名字里的 . : / [ ] 并给重名的加 _1，Blender 复制出来的会带 .001，所以 arm.L、arm_L、Arm_L.001 都算 arml
export function nodeKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/\d+$/, '');
}

// 角色本体的关节：key → 游戏里驱动它的那一节（见 skier.js）。骨骼或空物体都行，名字对上就跟着动
export const JOINTS = {
  root: '身体根节点（整个人的侧倾、翻滚、蹲起都在它上面）',
  torso: '上身（腰部转轴）',
  head: '头（脖子转轴）',
  arml: '左臂（肩膀转轴，角色自己的左边）',
  armr: '右臂',
  legl: '左腿（胯部转轴）',
  legr: '右腿',
};
export const REQUIRED_JOINTS = ['torso', 'head', 'arml', 'armr', 'legl', 'legr'];

// 各槽位里有特殊用途的节点名
export const MARKERS = {
  body: { mustache: '胡子（只在选了“有胡子”的外观里显示）' },
  hat: {},
  goggles: {},
  back: { cape: '披风（随速度往后飘）', wingl: '左翅膀（腾空时扇动）', wingr: '右翅膀', jetflame: '火箭喷火（加速时显示）' },
  scarf: { scarftail: '围巾垂下来的一条（随速度飘）' },
  gear: {
    ski: '一只雪板（两只脚各放一份）', skil: '左脚的雪板', skir: '右脚的雪板',
    fxflame: '尾焰（加速时沿 Z 轴伸缩闪烁）', fxspin: '一直绕 Y 轴转的零件（转速写在自定义属性 spin，默认 8）',
    fxwingl: '左翼（腾空时扇动）', fxwingr: '右翼', fxflag: '小旗（随速度摆）',
  },
  prop: { barrels: '加特林枪管（开火时绕 Z 轴转）', muzzle: '枪口位置（空物体，子弹从这里出）' },
};

// 材质名约定。按 _ 分词：tint_jacket、tex_tint_hat、glow_light 都行
// tint_<区域>：这块颜色跟着玩家选的外观变（材质本身的颜色当白色用，乘上外观颜色）
export const ZONES = {
  skin: '肤色', jacket: '外套', pants: '裤子', stripe: '外套配色 / 围巾', hat: '帽子颜色', trim: '装备稀有度镶边色', main: '装备主色',
};
export function materialRole(name) {
  const tokens = String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const i = tokens.indexOf('tint');
  const zone = i >= 0 && ZONES[tokens[i + 1]] ? tokens[i + 1] : null;
  return { zone, tint: i >= 0, glow: tokens.includes('glow'), tex: tokens.includes('tex') };
}

// 预算：tris 三角形数，kb 文件大小（打包压缩后），超过 warn 给警告，超过 max 直接报错不收
export const BUDGET = {
  body: { tris: { warn: 6000, max: 15000 }, kb: { warn: 600, max: 1500 } },
  hat: { tris: { warn: 1500, max: 5000 }, kb: { warn: 150, max: 500 } },
  goggles: { tris: { warn: 800, max: 3000 }, kb: { warn: 100, max: 400 } },
  back: { tris: { warn: 1500, max: 5000 }, kb: { warn: 150, max: 500 } },
  scarf: { tris: { warn: 800, max: 3000 }, kb: { warn: 100, max: 400 } },
  gear: { tris: { warn: 3000, max: 8000 }, kb: { warn: 250, max: 800 } },
  prop: { tris: { warn: 1500, max: 4000 }, kb: { warn: 150, max: 500 } },
};
// 骨骼：微信版的蒙皮把骨骼矩阵放在一张 16×16 的浮点贴图里，最多 64 根
export const MAX_BONES = 64;
export const WARN_BONES = 32;
// 贴图：边长必须是 2 的幂；色板贴图（会烘成顶点色）建议不超过 256，细节贴图（tex_）不超过 512
export const TEXTURE = { max: 1024, warnPalette: 256, warnDetail: 512 };
// 允许的 glTF 扩展：量化（打包脚本压缩用，读的时候 three 原生支持）、无光照材质、自发光强度
export const ALLOWED_EXTENSIONS = ['KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_materials_emissive_strength'];

// 模型里的“正面”：Blender 前视图里看到脸（朝 -Y），导出 glTF 后是 +Z；游戏里角色朝 -Z，读进来转 180°
export const FACING_FLIP = Math.PI;
