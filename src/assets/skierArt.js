// 把美术模型装到滑雪小人（skier.js）身上。小人的动作照旧由 skier.js 的姿态代码驱动：
// 程序拼的那套关节（inner / torso / head / arms / legs）留着当“驱动骨架”，模型跟着它们动——
// - 骨骼蒙皮的本体：名字对上的骨骼每帧对齐到对应关节（sync），蒙皮网格跟着变形；
// - 分件刚体：名字对上的节点直接挂到对应关节下面；
// - 配饰、装备、道具：挂在原来放程序零件的那个组里，会动的零件（披风、翅膀、尾焰……）按名字接进原来的动画表。
// 哪一件查不到模型，就照旧用程序拼的，所以可以一件一件地换。
//
// 坐标：所有模型都在“角色坐标”里做——套在骨架模板（npm run art:template 导出的）身上原地做，原点在脚下地面，
// 装的时候再换算到头、上身、脚、道具各自的坐标里。这样美术不用管每个挂点在哪。
// 装都发生在 skier.build() 里，那时所有关节都还是初始姿势，换算用的就是初始姿势下的位置。
import * as THREE from 'three';
import { SKINS } from '../config.js';
import { GEAR_COLOR } from '../gear.js';
import { artAsset } from './registry.js';
import { instantiate, compactVertices, STANCE_KEYS } from './prepare.js';

const _D = new THREE.Matrix4();
const _B = new THREE.Matrix4();
const _P = new THREE.Matrix4();
const _v = new THREE.Vector3();

// obj 在 ancestor 坐标里的矩阵（只乘本地矩阵，不依赖整棵树的世界矩阵是否最新）
export function relTo(obj, ancestor, out = new THREE.Matrix4()) {
  out.identity();
  for (let o = obj; o && o !== ancestor; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    out.premultiply(o.matrix);
  }
  return out;
}

function depthOf(o) {
  let d = 0;
  for (let p = o.parent; p; p = p.parent) d++;
  return d;
}

// 外观 → 各区域颜色（tint_ 材质乘的颜色）
export function lookColors(look, trim) {
  const skin = look.skin < 16 ? SKINS[look.skin] : look.skin;
  return { skin, jacket: look.jacket, pants: look.pants, stripe: look.stripe, hat: look.hatColor, trim, main: GEAR_COLOR };
}

// 模型根节点（已经转了 180°）再左乘一个矩阵：从角色坐标换算到挂点坐标
function place(root, pre) {
  root.updateMatrix();
  pre.multiply(root.matrix).decompose(root.position, root.quaternion, root.scale);
}

// 会动的零件外面包一层：外层记住模型里摆好的位置和朝向，里层归动画代码转，转的都是相对摆好的样子
function pivot(node) {
  const rest = new THREE.Group();
  rest.name = node.name + '-rest';
  node.parent.add(rest);
  rest.position.copy(node.position);
  rest.quaternion.copy(node.quaternion);
  rest.scale.copy(node.scale);
  rest.add(node);
  node.position.set(0, 0, 0);
  node.quaternion.identity();
  node.scale.set(1, 1, 1);
  return node;
}

const inside = (o, root) => {
  for (let p = o; p; p = p.parent) if (p === root) return true;
  return false;
};

// 装备的动画零件接进 kit.fx（skier.js animateExtras 照常转它们，compact 时也当关节留着）
function wireGearFx(markers, within, kit, extras) {
  const each = (k, fn) => (markers.get(k) || []).filter((o) => inside(o, within)).forEach(fn);
  each('fxflame', (o) => {
    pivot(o).userData.len = 1;
    o.visible = false;
    kit.fx.flames.push(o);
  });
  each('fxspin', (o) => {
    const spin = Number(o.userData.spin ?? extras.spin ?? 8) || 8;
    pivot(o).userData.spin = spin;
    kit.fx.spin.push(o);
  });
  each('fxwingl', (o) => kit.fx.wings.push({ o: pivot(o), s: -1 }));
  each('fxwingr', (o) => kit.fx.wings.push({ o: pivot(o), s: 1 }));
  each('fxflag', (o) => kit.fx.flags.push(pivot(o)));
}

// ---------- 装备 ----------

// 装备的姿态参数（坐多高、腿伸多远……）：模型里写了自定义属性就覆盖程序版的
export function artStance(gearId, spec) {
  const tpl = artAsset('gear', gearId);
  if (!tpl) return spec;
  const over = {};
  for (const k of STANCE_KEYS) {
    const v = tpl.extras[k];
    if (v === undefined) continue;
    over[k] = k === 'poles' ? !(v === false || v === 0 || v === 'false') : Number(v);
  }
  return { ...spec, ...over };
}

// 双板类：每只脚一份。g：这只脚放雪板的组（还没挂上去），hold：它要挂上去的组，side：-1 左脚，1 右脚。
// 模型里 ski_l / ski_r 分别放在两只脚下面；只做一只的叫 ski、放在左脚下面，右脚照着左脚的位置复制一份；
// 只做了 ski_l（或只有 ski_r）的，另一只脚照它复制；一个名字都没对上的，整个模型当成左脚那一只
export function artSki(skier, g, hold, side, kit) {
  const tpl = artAsset('gear', skier.gear);
  if (!tpl) return false;
  const inst = instantiate(tpl, skier.artColors);
  const m = inst.markers;
  // node：这只脚用的那一份；from：它是照着哪只脚的位置做的
  let node = m.get(side < 0 ? 'skil' : 'skir')?.[0];
  let from = side;
  if (!node && (node = m.get('ski')?.[0])) from = -1;
  if (!node && (node = m.get(side < 0 ? 'skir' : 'skil')?.[0])) from = -side;
  if (!node) {
    node = inst.root;
    from = -1;
  }
  // 那只脚在角色坐标里的位置：两只脚左右对称，各自的雪板组在 x = ±|g.x| 处
  g.updateMatrix();
  const foot = relTo(hold, skier.inner).multiply(g.matrix);
  if (from !== side) foot.multiply(_P.makeTranslation(-2 * g.position.x, 0, 0));
  foot.invert();
  inst.root.updateMatrix();
  const T = foot.multiply(inst.root.matrix).multiply(relTo(node, inst.root));
  g.add(node);
  T.decompose(node.position, node.quaternion, node.scale);
  wireGearFx(m, node, kit, tpl.extras);
  // 复制出来的染色几何体只留这只脚用到的，别的现在就释放
  const used = new Set();
  node.traverse((o) => o.isMesh && used.add(o.geometry));
  for (const geo of inst.own) {
    if (used.has(geo)) kit.own.push(geo);
    else geo.dispose();
  }
  return true;
}

// 单板、雪橇、雪圈、坐骑：整个模型就是载具。载具的组正好在角色脚下的地面上（skier.js 里 inner 沉多少它抬多少），不用换算
export function artVehicle(skier, v, kit) {
  const tpl = artAsset('gear', skier.gear);
  if (!tpl) return false;
  const inst = instantiate(tpl, skier.artColors);
  kit.own.push(...inst.own);
  v.add(inst.root);
  wireGearFx(inst.markers, inst.root, kit, tpl.extras);
  return true;
}

// ---------- 配饰 ----------

function artPart(skier, slot, id, parent, kit) {
  const tpl = artAsset(slot, String(id));
  if (!tpl) return null;
  const inst = instantiate(tpl, skier.artColors);
  place(inst.root, relTo(parent, skier.inner).invert());
  parent.add(inst.root);
  kit.own.push(...inst.own);
  return inst;
}

export function artHat(skier, kit) {
  return !!artPart(skier, 'hat', skier.look.hat | 0, skier.head, kit);
}

export function artGoggles(skier, kind, kit) {
  return !!(kind && artPart(skier, 'goggles', kind, skier.eyewear, kit));
}

// 背饰：返回和 outfitModels.js buildBack 一样的 { cape, wings, jetFlames }，没有模型返回 null
export function artBack(skier, kind) {
  if (!kind) return null;
  const kit = skier.outfit;
  const inst = artPart(skier, 'back', kind, skier.backwear, kit);
  if (!inst) return null;
  const m = inst.markers;
  const cape = m.get('cape')?.[0] ? pivot(m.get('cape')[0]) : null;
  const wl = m.get('wingl')?.[0];
  const wr = m.get('wingr')?.[0];
  const wings = wl && wr ? [pivot(wl), pivot(wr)] : null;
  const jets = m.get('jetflame');
  const jetFlames = jets ? jets.map((o) => {
    pivot(o).visible = false;
    return o;
  }) : null;
  kit.fx.flags.push(...[cape, ...(wings || []), ...(jetFlames || [])].filter(Boolean));
  return { cape, wings, jetFlames };
}

// 围巾：返回会飘的那一条（没有就 null）；没有模型返回 undefined
export function artScarf(skier, kind) {
  if (!kind) return undefined;
  const kit = skier.outfit;
  const inst = artPart(skier, 'scarf', kind, skier.neckwear, kit);
  if (!inst) return undefined;
  const tail = inst.markers.get('scarftail')?.[0];
  if (!tail) return null;
  pivot(tail);
  kit.fx.flags.push(tail);
  return tail;
}

// ---------- 手持道具 ----------

export function artProps(skier) {
  for (const [kind, group] of [['tube', skier.propTube], ['gun', skier.propGun], ['gatling', skier.propGatling]]) {
    const tpl = artAsset('prop', kind);
    if (!tpl) continue;
    const inst = instantiate(tpl, skier.artColors);
    skier.ownGeos.push(...inst.own);
    group.clear();
    place(inst.root, relTo(group, skier.inner).invert());
    group.add(inst.root);
    if (kind === 'gatling') {
      const barrels = inst.markers.get('barrels')?.[0];
      const muzzle = inst.markers.get('muzzle')?.[0];
      skier.gatBarrels = barrels ? pivot(barrels) : new THREE.Group();
      if (!barrels) group.add(skier.gatBarrels);
      if (muzzle) skier.gatMuzzle = muzzle;
      else {
        skier.gatMuzzle = new THREE.Object3D();
        skier.gatMuzzle.position.set(0, 0, -0.78);
        group.add(skier.gatMuzzle);
      }
    }
  }
}

// ---------- 本体 ----------

// 换掉程序拼的身体（skier.bodyParts）。返回 { sync, snapshot, dispose, joints }，没有模型返回 null
export function artBody(skier) {
  const tpl = artAsset('body', 'default');
  if (!tpl) return null;
  const inst = instantiate(tpl, skier.artColors);
  skier.ownGeos.push(...inst.own);
  const inner = skier.inner;
  inner.add(inst.root);
  for (const o of skier.bodyParts) o.removeFromParent();
  const drivers = {
    root: inner, torso: skier.torso, head: skier.head,
    arml: skier.arms[0], armr: skier.arms[1], legl: skier.legs[0], legr: skier.legs[1],
  };
  const driven = [];
  const joints = new Set();
  inst.root.traverse((o) => {
    if (o.isBone) joints.add(o);
  });
  // 先父后子（root、torso 在 head、arms 前面）：刚体节点挪走时带着自己的子节点
  for (const [k, driver] of Object.entries(drivers)) {
    const node = inst.markers.get(k)?.[0];
    if (!node) continue;
    relTo(driver, inner, _D);
    relTo(node, inner, _B);
    const offset = _D.clone().invert().multiply(_B);
    if (node.isBone) {
      driven.push({ bone: node, driver, offset, depth: depthOf(node) });
    } else {
      driver.add(node);
      offset.decompose(node.position, node.quaternion, node.scale);
    }
  }
  driven.sort((a, b) => a.depth - b.depth);
  for (const o of inst.markers.get('mustache') || []) o.visible = !!skier.look.mustache;

  const sync = () => {
    for (const d of driven) {
      relTo(d.driver, inner, _D);
      _B.multiplyMatrices(_D, d.offset);
      relTo(d.bone.parent, inner, _P).invert();
      d.bone.matrix.multiplyMatrices(_P, _B);
      d.bone.matrixAutoUpdate = false;
      d.bone.matrixWorldNeedsUpdate = true;
    }
  };
  sync();

  // 远处替身（skier.buildStandIn）烤不了蒙皮网格：按眼下的姿势算一份不蒙皮的放在旁边一起烤，烤完拿掉
  const snapshot = () => {
    const made = [];
    if (!tpl.skinned) return () => {};
    skier.group.updateMatrixWorld(true);
    inst.root.traverse((o) => {
      if (!o.isSkinnedMesh || !o.visible) return;
      const src = o.geometry;
      const n = src.attributes.position.count;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        o.getVertexPosition(i, _v);
        pos[i * 3] = _v.x;
        pos[i * 3 + 1] = _v.y;
        pos[i * 3 + 2] = _v.z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', src.attributes.color.clone());
      if (src.index) g.setIndex(src.index.clone());
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, o.material);
      m.position.copy(o.position);
      m.quaternion.copy(o.quaternion);
      m.scale.copy(o.scale);
      o.parent.add(m);
      made.push(m);
    });
    return () => made.forEach((m) => {
      m.removeFromParent();
      m.geometry.dispose();
    });
  };
  // 衣柜里发型的缩略图只拍头（gearThumb.js 把 skier.head 摘出来）：蒙皮的头不在 skier.head 下面，
  // 按初始姿势切一份出来——主要绑在头骨（和它下面的骨骼）上的三角形，摆在头的坐标里。要在刚造好、还没动过时调用
  const headPart = () => {
    const head = driven.find((d) => d.driver === skier.head)?.bone;
    if (!head) return null;
    const toHead = relTo(skier.head, inner).invert();
    const out = [];
    inst.root.traverse((o) => {
      if (!o.isSkinnedMesh || !o.visible) return;
      const bones = new Set(o.skeleton.bones.map((b, i) => (b === head || inside(b, head) ? i : -1)).filter((i) => i >= 0));
      if (!bones.size) return;
      const g = o.geometry;
      const si = g.attributes.skinIndex;
      const sw = g.attributes.skinWeight;
      const onHead = (i) => {
        let best = 0;
        let w = -1;
        for (let k = 0; k < 4; k++) {
          const wk = sw.getComponent(i, k);
          if (wk > w) {
            w = wk;
            best = si.getComponent(i, k);
          }
        }
        return bones.has(best);
      };
      const idx = g.index.array;
      const keep = [];
      for (let t = 0; t < idx.length; t += 3) if (onHead(idx[t]) && onHead(idx[t + 1]) && onHead(idx[t + 2])) keep.push(idx[t], idx[t + 1], idx[t + 2]);
      if (!keep.length) return;
      const n = g.attributes.position.count;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) o.getVertexPosition(i, _v).toArray(pos, i * 3);
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      part.setAttribute('color', g.attributes.color.clone());
      part.setIndex(keep);
      compactVertices(part);
      part.applyMatrix4(_D.multiplyMatrices(toHead, relTo(o, inner)));
      part.computeVertexNormals();
      skier.ownGeos.push(part);
      out.push(new THREE.Mesh(part, o.material));
    });
    return out;
  };
  // 每个复制出来的骨架有自己的骨骼贴图，人销毁时一起释放
  const dispose = () => inst.root.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton.dispose();
  });
  return { sync, snapshot, headPart, dispose, joints, skinned: tpl.skinned };
}
