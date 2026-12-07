// 生成美术用的模板和参考模型（scripts/export-art-template.js 导出给美术），测试里也拿它造样例模型。
// 坐标全部换成“Blender 前视图看到正面”的朝向：游戏里角色朝 -Z，这里绕 Y 轴转 180° 写进顶点和骨骼位置里，
// 不留一个转了 180° 的父节点——美术在 Blender 里打开看到的就是干净的、朝前站好的模型。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 游戏坐标 → 文件坐标
const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);
const flipV = (v) => new THREE.Vector3(-v.x, v.y, -v.z);

// 关节在文件里的名字（spec.js 的 nodeKey 会把 arm_l 认成 arml）
export const JOINT_NODES = { root: 'root', torso: 'torso', head: 'head', arml: 'arm_l', armr: 'arm_r', legl: 'leg_l', legr: 'leg_r' };
const PARENT = { root: null, torso: 'root', head: 'torso', arml: 'torso', armr: 'torso', legl: 'root', legr: 'root' };

// 一个 skier.js 的 Skier 实例（刚造好、还是初始姿势）→ 各关节在角色坐标里的位置
export function rigPivots(skier, relTo) {
  const drivers = {
    root: skier.inner, torso: skier.torso, head: skier.head,
    arml: skier.arms[0], armr: skier.arms[1], legl: skier.legs[0], legr: skier.legs[1],
  };
  const out = {};
  for (const [k, d] of Object.entries(drivers)) out[k] = new THREE.Vector3().setFromMatrixPosition(relTo(d, skier.inner));
  return out;
}

// 写死的一份（和 skier.js 当前的骨架一致）：测试里不想造 Skier 时用
export const DEFAULT_PIVOTS = {
  root: new THREE.Vector3(0, 0, 0),
  torso: new THREE.Vector3(0, 0.7, 0.08),
  head: new THREE.Vector3(0, 1.54, 0.06),
  arml: new THREE.Vector3(-0.31, 1.2, 0.08),
  armr: new THREE.Vector3(0.31, 1.2, 0.08),
  legl: new THREE.Vector3(-0.13, 0.72, 0.1),
  legr: new THREE.Vector3(0.13, 0.72, 0.1),
};

const material = (name, color) => new THREE.MeshStandardMaterial({ name, color, roughness: 1, metalness: 0 });

// a 到 b 的一截圆柱（两头圆），游戏坐标
function limb(a, b, r) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, dir.length()), 3, 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
function ball(c, rx, ry, rz) {
  const g = new THREE.SphereGeometry(1, 16, 12);
  g.scale(rx, ry, rz);
  g.translate(c.x, c.y, c.z);
  return g;
}
function box(c, sx, sy, sz) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(c.x, c.y, c.z);
  return g;
}

// 人台的零件（游戏坐标）：[关节, 材质名, 几何体, 节点名]
function mannequinParts(P) {
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const at = (k, x, y, z) => P[k].clone().add(v(x, y, z));
  const parts = [
    ['torso', 'tint_jacket', limb(at('torso', 0, 0.12, 0), at('torso', 0, 0.5, 0), 0.25)],
    ['head', 'tint_skin', ball(P.head, 0.25, 0.25, 0.24)],
    ['head', 'eye', ball(at('head', -0.09, 0.04, -0.22), 0.045, 0.055, 0.03)],
    ['head', 'eye', ball(at('head', 0.09, 0.04, -0.22), 0.045, 0.055, 0.03)],
    ['head', 'tint_skin', ball(at('head', 0, -0.03, -0.25), 0.05, 0.045, 0.04)],
    ['head', 'hair', box(at('head', 0, -0.09, -0.235), 0.12, 0.035, 0.04), 'mustache'],
  ];
  for (const [arm, sx] of [['arml', -1], ['armr', 1]]) {
    parts.push([arm, 'tint_jacket', limb(P[arm], at(arm, sx * 0.07, -0.4, -0.3), 0.085)]);
    parts.push([arm, 'glove', ball(at(arm, sx * 0.07, -0.42, -0.32), 0.085, 0.09, 0.095)]);
  }
  for (const [leg, sx] of [['legl', -1], ['legr', 1]]) {
    const knee = v(sx * 0.18, 0.5, -0.14);
    parts.push([leg, 'tint_pants', limb(P[leg], knee, 0.11)]);
    parts.push([leg, 'tint_pants', limb(knee, v(sx * 0.17, 0.24, 0.04), 0.1)]);
    parts.push([leg, 'tint_stripe', box(v(sx * 0.17, 0.11, -0.02), 0.2, 0.2, 0.36)]);
  }
  return parts;
}

const COLORS = { tint_jacket: 0xffffff, tint_pants: 0xffffff, tint_skin: 0xffffff, tint_stripe: 0xffffff, eye: 0x273646, glove: 0x2c3b51, hair: 0x3d2419 };

// 骨骼蒙皮的人台：一套 7 根骨骼 + 按材质分开的蒙皮网格（每个顶点整个绑在一根骨骼上）
export function skinnedMannequin(P = DEFAULT_PIVOTS) {
  const scene = new THREE.Group();
  scene.name = 'character';
  const bones = {};
  const order = Object.keys(JOINT_NODES);
  for (const k of order) {
    const b = new THREE.Bone();
    b.name = JOINT_NODES[k];
    const parent = PARENT[k];
    b.position.copy(flipV(parent ? P[k].clone().sub(P[parent]) : P[k]));
    bones[k] = b;
    if (parent) bones[parent].add(b);
  }
  const armature = new THREE.Group();
  armature.name = 'armature';
  armature.add(bones.root);
  scene.add(armature);
  scene.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(order.map((k) => bones[k]));
  // 一个网格、按材质分几段（Blender 里一个物体用几个材质，导出来就是这样，共用一套骨架）
  const byMat = new Map();
  for (const [joint, mat, geo, name] of mannequinParts(P)) {
    geo.deleteAttribute('uv');
    if (name) {
      // 胡子单独一个物体、挂在头骨上（不蒙皮），外观里没胡子时整个藏起来
      geo.translate(-P[joint].x, -P[joint].y, -P[joint].z);
      geo.applyMatrix4(FLIP);
      const m = new THREE.Mesh(geo, material(mat, COLORS[mat]));
      m.name = name;
      bones[joint].add(m);
      continue;
    }
    geo.applyMatrix4(FLIP);
    const n = geo.attributes.position.count;
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      idx[i * 4] = order.indexOf(joint);
      w[i * 4] = 1;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(geo);
  }
  const mats = [...byMat.keys()].map((k) => material(k, COLORS[k]));
  const mesh = new THREE.SkinnedMesh(mergeGeometries([...byMat.values()].map((list) => mergeGeometries(list)), true), mats);
  mesh.name = 'body';
  scene.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  return scene;
}

// 分件刚体的人台：每个关节一个空节点，零件挂在对应关节下面（不用骨骼，拿 Blender 里的物体父子关系做）
export function rigidMannequin(P = DEFAULT_PIVOTS) {
  const scene = new THREE.Group();
  scene.name = 'character';
  const nodes = {};
  for (const k of Object.keys(JOINT_NODES)) {
    const n = new THREE.Group();
    n.name = JOINT_NODES[k];
    const parent = PARENT[k];
    n.position.copy(flipV(parent ? P[k].clone().sub(P[parent]) : P[k]));
    nodes[k] = n;
    (parent ? nodes[parent] : scene).add(n);
  }
  const mats = {};
  const byKey = new Map();
  for (const [joint, mat, geo, name] of mannequinParts(P)) {
    // 零件挪到所属关节的坐标里
    geo.translate(-P[joint].x, -P[joint].y, -P[joint].z);
    geo.applyMatrix4(FLIP);
    geo.deleteAttribute('uv');
    const key = joint + '|' + (name || mat);
    if (!byKey.has(key)) byKey.set(key, { joint, mat, name, list: [] });
    byKey.get(key).list.push(geo);
  }
  for (const { joint, mat, name, list } of byKey.values()) {
    mats[mat] = mats[mat] || material(mat, COLORS[mat]);
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[mat]);
    mesh.name = name || `${JOINT_NODES[joint]}_${mat.replace('tint_', '')}`;
    nodes[joint].add(mesh);
  }
  return scene;
}

// 游戏里一组物体 → 参考模型（只要形状和颜色）：每个网格按它在 frame 坐标里的位置烘进顶点，再翻到文件坐标。
// 贴花这类带贴图的薄片跳过（Node 里画不出来，形状也没参考价值）
export function referenceOf(objects, frame, name) {
  const out = new THREE.Group();
  out.name = name;
  const inv = new THREE.Matrix4();
  frame.updateWorldMatrix(true, true);
  inv.copy(frame.matrixWorld).invert();
  const mats = new Map();
  const m = new THREE.Matrix4();
  for (const obj of [].concat(objects)) {
    obj.updateWorldMatrix(true, true);
    obj.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const src = Array.isArray(o.material) ? o.material[0] : o.material;
      if (src.map || src.opacity < 0.05) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', o.geometry.attributes.position.clone());
      if (o.geometry.attributes.normal) g.setAttribute('normal', o.geometry.attributes.normal.clone());
      if (o.geometry.attributes.color) g.setAttribute('color', o.geometry.attributes.color.clone());
      if (o.geometry.index) g.setIndex(o.geometry.index.clone());
      m.multiplyMatrices(inv, o.matrixWorld).premultiply(FLIP);
      g.applyMatrix4(m);
      if (g.attributes.normal) g.normalizeNormals();
      const vc = !!g.attributes.color;
      const key = (src.color ? src.color.getHex() : 0xffffff) + (vc ? 'v' : '');
      if (!mats.has(key)) {
        const mat = material('ref', src.color ? src.color.getHex() : 0xffffff);
        mat.vertexColors = vc;
        mats.set(key, mat);
      }
      const mesh = new THREE.Mesh(g, mats.get(key));
      mesh.name = 'ref';
      out.add(mesh);
    });
  }
  return out;
}

// ---------- 示例模型：每个槽位一件，演示节点和材质怎么起名（也是测试用的样例） ----------
// 树形描述（游戏坐标，只平移不旋转，旋转直接做进几何体里）：{ name, at, geo, mat, children }
function tree(spec, mats) {
  const o = spec.geo ? new THREE.Mesh(spec.geo.applyMatrix4(FLIP), mats(spec.mat)) : new THREE.Group();
  if (spec.geo) spec.geo.deleteAttribute('uv');
  o.name = spec.name || '';
  if (spec.at) o.position.copy(flipV(new THREE.Vector3(...spec.at)));
  for (const ch of spec.children || []) o.add(tree(ch, mats));
  return o;
}
const EX_COLORS = { tint_hat: 0xffffff, tint_stripe: 0xffffff, tint_main: 0xffffff, tint_trim: 0xffffff, tint_jacket: 0xffffff, lens: 0x2a3140, glow_flame: 0xff9a2a, metal: 0x9aa0ac, dark: 0x2a2d33 };
function exampleScene(spec) {
  const cache = {};
  const mats = (name) => (cache[name] = cache[name] || material(name, EX_COLORS[name] ?? 0xffffff));
  const scene = tree(spec, mats);
  scene.name = scene.name || 'example';
  return scene;
}
const cyl = (r, h, axis = 'y') => {
  const g = new THREE.CylinderGeometry(r, r, h, 16);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  return g;
};
const boxG = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const half = (r) => new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);

// 槽位/编号 → 示例（坐标都是角色坐标；装备里的载具是载具坐标，见 skierArt.js）
export const EXAMPLES = {
  'hat/0': () => exampleScene({
    name: 'beanie', children: [
      { name: 'beanie_top', at: [0, 1.6, 0.06], geo: half(0.27), mat: 'tint_hat' },
      { name: 'beanie_band', at: [0, 1.62, 0.06], geo: cyl(0.275, 0.08), mat: 'tint_stripe' },
      { name: 'pom', at: [0, 1.89, 0.06], geo: new THREE.SphereGeometry(0.07, 12, 8), mat: 'tint_stripe' },
    ],
  }),
  'goggles/1': () => exampleScene({
    name: 'goggles', children: [
      { name: 'lens_l', at: [-0.09, 1.6, -0.2], geo: boxG(0.14, 0.09, 0.04), mat: 'lens' },
      { name: 'lens_r', at: [0.09, 1.6, -0.2], geo: boxG(0.14, 0.09, 0.04), mat: 'lens' },
      { name: 'strap', at: [0, 1.6, 0.06], geo: cyl(0.262, 0.05), mat: 'tint_stripe' },
    ],
  }),
  'back/2': () => exampleScene({
    name: 'cape_set', children: [
      // 披风的轴心在肩膀上：动画绕它往后掀
      { name: 'cape', at: [0, 1.22, 0.26], children: [{ name: 'cape_cloth', at: [0, -0.3, 0.02], geo: boxG(0.5, 0.6, 0.03), mat: 'tint_jacket' }] },
    ],
  }),
  'back/4': () => exampleScene({
    name: 'wings_set', children: [
      { name: 'wing_l', at: [-0.1, 1.15, 0.25], children: [{ name: 'feather_l', at: [-0.25, 0.1, 0.05], geo: boxG(0.5, 0.3, 0.03), mat: 'tint_stripe' }] },
      { name: 'wing_r', at: [0.1, 1.15, 0.25], children: [{ name: 'feather_r', at: [0.25, 0.1, 0.05], geo: boxG(0.5, 0.3, 0.03), mat: 'tint_stripe' }] },
    ],
  }),
  'scarf/1': () => exampleScene({
    name: 'scarf', children: [
      { name: 'scarf_wrap', at: [0, 1.3, 0.08], geo: new THREE.TorusGeometry(0.19, 0.05, 8, 24).rotateX(Math.PI / 2), mat: 'tint_stripe' },
      { name: 'scarf_tail', at: [0.08, 1.3, 0.22], children: [{ name: 'tail_cloth', at: [0, 0, 0.16], geo: boxG(0.1, 0.03, 0.32), mat: 'tint_stripe' }] },
    ],
  }),
  // 双板：左右各一只，尾巴上一团尾焰（加速时亮）
  'gear/ski': () => exampleScene({
    name: 'skis', children: [-1, 1].map((s) => ({
      name: s < 0 ? 'ski_l' : 'ski_r', at: [s * 0.17, 0.02, 0], children: [
        { name: 'ski_body', at: [0, 0, 0], geo: boxG(0.13, 0.03, 1.6), mat: 'tint_main' },
        { name: 'ski_edge', at: [0, 0.02, 0], geo: boxG(0.14, 0.01, 1.2), mat: 'tint_trim' },
        { name: 'fx_flame', at: [0, 0.05, 0.85], children: [{ name: 'flame', at: [0, 0, 0.12], geo: cyl(0.04, 0.24, 'z'), mat: 'glow_flame' }] },
      ],
    })),
  }),
  // 单板：整块板就是载具，在载具坐标里做（原点在脚底）
  'gear/board': () => exampleScene({
    name: 'board', children: [
      { name: 'deck', at: [0, 0.02, 0], geo: boxG(0.34, 0.04, 1.5), mat: 'tint_main' },
      { name: 'binding', at: [0, 0.07, 0], geo: boxG(0.3, 0.06, 0.5), mat: 'dark' },
      { name: 'fin', at: [0, 0.06, 0.6], geo: boxG(0.02, 0.08, 0.2), mat: 'tint_trim' },
      { name: 'fx_spin', at: [0, 0.1, -0.55], children: [{ name: 'spinner', at: [0.06, 0, 0], geo: boxG(0.12, 0.02, 0.02), mat: 'tint_trim' }] },
    ],
  }),
  // 加特林：枪管束绕 Z 轴转，枪口一个空节点
  'prop/gatling': () => exampleScene({
    name: 'gatling', children: [
      { name: 'receiver', at: [0.5, 0.96, -0.06], geo: boxG(0.22, 0.25, 0.47), mat: 'dark' },
      {
        name: 'barrels', at: [0.5, 0.96, -0.3], children: [
          ...[0, 1, 2, 3, 4, 5].map((i) => ({ name: 'barrel', at: [Math.cos(i * 1.047) * 0.13, Math.sin(i * 1.047) * 0.13, -0.48], geo: cyl(0.04, 0.96, 'z'), mat: 'metal' })),
          { name: 'muzzle', at: [0, 0, -1.0] },
        ],
      },
    ],
  }),
};
