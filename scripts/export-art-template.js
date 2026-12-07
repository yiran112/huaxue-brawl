// 导出美术用的模板和参考：npm run art:template → art/模板/
//   本体-蒙皮模板.glb    骨架（7 根骨骼，名字、位置和游戏里的关节一一对应）+ 一个简单的人台，在 Blender 里打开直接在上面做
//   本体-分件模板.glb    不用骨骼的做法：每个关节一个空物体，零件挂在下面
//   参考-*.glb           现在游戏里程序拼的模型（角色、发型帽子、眼镜、背饰、围巾、每件装备、手持道具），按游戏里的位置摆好，
//                        导进 Blender 当参照：尺寸、位置照着它来，新模型原地做
//   示例/<槽位>/*.glb    每个槽位一件最简单的示例，演示节点和材质怎么起名；复制到 art/models/ 下面就能走一遍打包流程
// 坐标、朝向、起名规范见 docs/美术资源规范.md。游戏里的骨架改了要重新导出
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

// skier.js 的贴花要 2D 画布：Node 里没有，给一个什么都不画的
const noop = () => {};
const ctx = new Proxy({}, { get: (_, key) => (key === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
globalThis.document = globalThis.document || { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

const { exportGlb } = await import('./lib/node-gltf.js');
const T = await import('./lib/art-template.js');
const { Skier } = await import('../src/skier.js');
const { relTo } = await import('../src/assets/skierArt.js');
const { LOOK_PRESETS, HATS } = await import('../src/config.js');
const { GEAR, GOGGLES, BACKS, SCARVES } = await import('../src/gear.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'art', '模板');
const BASE = { ...LOOK_PRESETS[0], gear: 'ski', goggles: 0, back: 0, scarf: 0, mustache: false };

const written = [];
async function save(rel, ...objects) {
  const scene = new THREE.Scene();
  for (const o of objects) scene.add(o);
  const bytes = await exportGlb(scene);
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  written.push(`${rel}  ${(bytes.byteLength / 1024).toFixed(1)} KB`);
}
const safe = (s) => String(s).replace(/[\\/:*?"<>|+\s]+/g, '');

// 1. 本体模板：关节位置从真的 Skier 上量
const base = new Skier(BASE);
const P = T.rigPivots(base, relTo);
await save('本体-蒙皮模板.glb', T.skinnedMannequin(P));
await save('本体-分件模板.glb', T.rigidMannequin(P));
await save('参考-现有角色.glb', T.referenceOf(base.bodyParts, base.inner, '现有角色'));
base.dispose();

// 2. 配饰：每个编号一个节点（名字是“编号-名称”），在 Blender 的大纲里可以一个个开关
async function accessories(file, field, names, pick) {
  const groups = [];
  for (let i = 0; i < names.length; i++) {
    if (field !== 'hat' && i === 0) continue; // 0 是“无”
    const sk = new Skier({ ...BASE, [field]: i });
    groups.push(T.referenceOf(pick(sk), sk.inner, `${i}-${names[i]}`));
    sk.dispose();
  }
  await save(file, ...groups);
}
await accessories('参考-发型帽子.glb', 'hat', HATS, (sk) => {
  const face = sk.bodyParts.find((p) => p.parent === sk.head);
  return sk.head.children.filter((c) => c !== face && c !== sk.eyewear);
});
await accessories('参考-眼镜.glb', 'goggles', GOGGLES.map((g) => g.name), (sk) => sk.eyewear);
await accessories('参考-背饰.glb', 'back', BACKS.map((g) => g.name), (sk) => sk.backwear);
await accessories('参考-围巾.glb', 'scarf', SCARVES.map((g) => g.name), (sk) => sk.neckwear);

// 3. 装备：双板在角色坐标里（两只脚的雪板）；其它是载具坐标（原点在脚底 / 雪面，见文档），
//    连同摆好姿势（坐着、侧站……）的角色一起导出
for (const [id, def] of Object.entries(GEAR)) {
  const sk = new Skier({ ...BASE, gear: id });
  sk.t = 0;
  let frame = sk.inner;
  let gear = sk.skis;
  if (sk.vehicle) {
    for (let i = 0; i < 20; i++) sk.update(1 / 30, { grounded: true, speed: 12, steer: 0 });
    frame = sk.vehicle;
    gear = [sk.vehicle];
  }
  await save(`参考-装备/${id}-${safe(def.name)}.glb`, T.referenceOf(gear, frame, `${id}-${def.name}`), T.referenceOf(sk.bodyParts, frame, '角色（参考，不要导出）'));
  sk.dispose();
}

// 4. 手持道具
{
  const sk = new Skier(BASE);
  const props = [['tube', sk.propTube, '炮筒'], ['gun', sk.propGun, '手枪类'], ['gatling', sk.propGatling, '加特林']];
  const groups = props.map(([id, g, name]) => {
    g.visible = true;
    return T.referenceOf(g, sk.inner, `${id}-${name}`);
  });
  await save('参考-道具.glb', ...groups, T.referenceOf(sk.bodyParts, sk.inner, '角色（参考，不要导出）'));
  sk.dispose();
}

// 5. 示例
for (const [key, make] of Object.entries(T.EXAMPLES)) await save(`示例/${key}-示例.glb`, make());
{
  // 本体示例直接用蒙皮模板
  await save('示例/body/default-示例.glb', T.skinnedMannequin(P));
}

console.log(`导出到 ${path.relative(ROOT, OUT)}/：\n  ` + written.join('\n  '));
