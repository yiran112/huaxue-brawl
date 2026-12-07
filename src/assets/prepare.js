// 读进来的 glTF 场景整理成游戏用的“模板”，每个角色再从模板复制一份（instantiate）：
// - 转 180°：Blender 里正面朝 -Y（前视图看到脸），游戏里朝 -Z
// - 量化过的顶点数据（打包脚本压过）还原成浮点：后面要和程序拼的零件合并、要按矩阵摆
// - 材质按名字分三类（规范见 spec.js materialRole）：
//   普通材质：颜色（× 色板贴图上那一格 × 顶点色）烘进顶点色，换成共用的 Lambert 顶点色材质——
//            和程序拼的零件一个画法，compact 时能并成一份网格，远处替身也烘得进去，微信里也不用留贴图；
//   tex_：留着贴图（脸、文字这类细节）；glow_ / 无光照材质：自己发光、不受光照
// - tint_<区域>：这块颜色跟着外观变，记下每个顶点属于哪个区域，复制时乘上外观颜色
// - 同一个节点下的多个图元（Blender 里一个物体用了几个材质）按最终材质合成一份
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { FACING_FLIP, ZONES, materialRole, nodeKey } from './spec.js';
import { readPixels as defaultReadPixels } from './load.js';

export const ZONE_LIST = [null, ...Object.keys(ZONES)];
const ZONE_INDEX = Object.fromEntries(ZONE_LIST.map((z, i) => [z, i]).filter(([z]) => z));
// 装备姿态参数：可以在 Blender 里给物体或场景加自定义属性覆盖 gearModels.js 里的默认值
export const STANCE_KEYS = ['sitDrop', 'legBase', 'armSpread', 'poles', 'grip', 'lift', 'bob'];

// ---------- 共用材质 ----------
const mats = new Map();
function shared(kind, side) {
  const key = kind + side;
  let m = mats.get(key);
  if (!m) {
    const opts = { vertexColors: true };
    if (side !== THREE.FrontSide) opts.side = side;
    m = kind === 'glow' ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshLambertMaterial(opts);
    m.name = 'art-' + kind;
    mats.set(key, m);
  }
  return m;
}

// ---------- 顶点数据 ----------
const comp = (a, i, k) => (k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : k === 2 ? a.getZ(i) : a.getW(i));
// 任意格式（交错、归一化整数）→ 普通浮点（或 type 指定的数组）
function plain(attr, itemSize = attr.itemSize, Type = Float32Array) {
  if (!attr.isInterleavedBufferAttribute && !attr.normalized && attr.array instanceof Type && attr.itemSize === itemSize) return attr;
  const n = attr.count;
  const out = new Type(n * itemSize);
  for (let i = 0; i < n; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = k < attr.itemSize ? comp(attr, i, k) : 0;
  return new THREE.BufferAttribute(out, itemSize);
}

// 只留索引用到的顶点。一个物体用了几个材质时，导出工具常让各段共用同一份顶点（每段只是索引不同），
// 拆开后每段都背着整个物体的顶点；合并、复制之前先瘦身。属性须是普通数组（plain 过的）
export function compactVertices(geo) {
  const idx = geo.index;
  const n = geo.attributes.position.count;
  if (!idx) return geo;
  const map = new Int32Array(n).fill(-1);
  let used = 0;
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i);
    if (map[v] < 0) map[v] = used++;
  }
  if (used === n) return geo;
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const k = attr.itemSize;
    const out = new attr.array.constructor(used * k);
    for (let v = 0; v < n; v++) {
      const to = map[v];
      if (to >= 0) for (let c = 0; c < k; c++) out[to * k + c] = attr.array[v * k + c];
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, k, attr.normalized));
  }
  const ni = used > 65535 ? new Uint32Array(idx.count) : new Uint16Array(idx.count);
  for (let i = 0; i < idx.count; i++) ni[i] = map[idx.getX(i)];
  geo.setIndex(new THREE.BufferAttribute(ni, 1));
  return geo;
}

const srgbToLinear =(c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const pixelCache = new WeakMap();

// 贴图上 (u, v) 那一格的颜色（线性空间）。glTF 的 UV 原点在图片左上角
function sampler(texture, readPixels) {
  const img = texture?.image;
  if (!img || !img.width) return null;
  let px = pixelCache.get(img);
  if (!px) {
    try {
      px = readPixels(img);
    } catch (e) {
      console.warn('读不出贴图像素，按白色处理', e);
      return null;
    }
    pixelCache.set(img, px);
  }
  const { data, width: w, height: h } = px;
  return (u, v, out) => {
    const x = Math.min(w - 1, Math.floor((u - Math.floor(u)) * w));
    const y = Math.min(h - 1, Math.floor((v - Math.floor(v)) * h));
    const o = (y * w + x) * 4;
    out[0] = srgbToLinear(data[o] / 255);
    out[1] = srgbToLinear(data[o + 1] / 255);
    out[2] = srgbToLinear(data[o + 2] / 255);
    return out;
  };
}

// 贴图在这块网格上的平均颜色（线性空间）：每个三角形取 4 个内部点，按面积加权。读不出贴图返回 null
const _ta = new THREE.Vector3();
const _tb = new THREE.Vector3();
const _tc = new THREE.Vector3();
function averageColor(geo, sample) {
  if (!sample) return null;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const idx = geo.index;
  const sum = [0, 0, 0];
  const px = [0, 0, 0];
  let total = 0;
  for (let i = 0; i + 2 < idx.count; i += 3) {
    const a = idx.getX(i);
    const b = idx.getX(i + 1);
    const c = idx.getX(i + 2);
    _ta.fromBufferAttribute(pos, a);
    _tb.fromBufferAttribute(pos, b).sub(_ta);
    _tc.fromBufferAttribute(pos, c).sub(_ta);
    const w = _tb.cross(_tc).length();
    if (!(w > 0)) continue;
    const cu = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3;
    const cv = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
    for (const v of [-1, a, b, c]) {
      sample(v < 0 ? cu : (cu + uv.getX(v)) / 2, v < 0 ? cv : (cv + uv.getY(v)) / 2, px);
      sum[0] += px[0] * w;
      sum[1] += px[1] * w;
      sum[2] += px[2] * w;
    }
    total += 4 * w;
  }
  return total > 0 ? sum.map((v) => v / total) : null;
}

// 一个图元：整理顶点数据、烘颜色、换材质。返回这块的区域编号数组（每个顶点一个）
function prepareMesh(mesh, readPixels, report) {
  const src = mesh.material;
  const role = materialRole(src.name);
  const g = mesh.geometry;
  const unlit = src.isMeshBasicMaterial;
  const emissive = src.emissive ? Math.max(src.emissive.r, src.emissive.g, src.emissive.b) * (src.emissiveIntensity ?? 1) : 0;
  const glow = role.glow || unlit || emissive > 0.3;
  const keepMap = role.tex && src.map;
  const n = g.attributes.position.count;
  // 顶点色 = 材质颜色 × 原有顶点色 × 色板（发光材质用自发光颜色）
  const base = glow && !unlit && emissive > 0.3 && !role.glow ? src.emissive : src.color;
  const col = new Float32Array(n * 3);
  const vc = src.vertexColors && g.attributes.color;
  const uv = g.attributes.uv;
  const sample = !keepMap && src.map && uv ? sampler(src.map, readPixels) : null;
  if (src.map && !keepMap && !sample) report.push(`材质“${src.name}”的贴图读不出来，按纯色处理`);
  const tmp = [1, 1, 1];
  for (let i = 0; i < n; i++) {
    let r = base.r;
    let gg = base.g;
    let b = base.b;
    if (vc) {
      r *= vc.getX(i);
      gg *= vc.getY(i);
      b *= vc.getZ(i);
    }
    if (sample) {
      sample(uv.getX(i), uv.getY(i), tmp);
      r *= tmp[0];
      gg *= tmp[1];
      b *= tmp[2];
    }
    col[i * 3] = r;
    col[i * 3 + 1] = gg;
    col[i * 3 + 2] = b;
  }
  // 只留要用的属性，全部转成普通浮点（骨骼编号转成 16 位整数），统一带索引
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', plain(g.attributes.position, 3));
  if (g.attributes.normal) out.setAttribute('normal', plain(g.attributes.normal, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (keepMap && uv) out.setAttribute('uv', plain(uv, 2));
  if (mesh.isSkinnedMesh) {
    out.setAttribute('skinIndex', plain(g.attributes.skinIndex, 4, Uint16Array));
    out.setAttribute('skinWeight', plain(g.attributes.skinWeight, 4));
  }
  if (g.index) out.setIndex(plain(g.index, 1, g.index.array instanceof Uint32Array || n > 65535 ? Uint32Array : Uint16Array));
  else {
    const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    out.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  compactVertices(out);
  if (!out.attributes.normal) out.computeVertexNormals();
  out.computeBoundingSphere();
  out.computeBoundingBox();
  mesh.geometry = out;
  g.dispose();
  // 留贴图的这块，远处替身里没有贴图：记下贴图在这块上的平均颜色，替身按它烤（gearParts.js bakeStandIn）。
  // 每个三角形在里面取 4 个点（中心、中心和各顶点的中点），按面积加权——只取顶点 UV 的话，
  // 铺满整张图的面片四个角全落在图的边上（UV 0 / 1 绕回同一格），量不准。存成数组（材质复制时 userData 走 JSON）
  const farTint = keepMap && out.attributes.uv ? averageColor(out, sampler(src.map, readPixels)) : null;

  const side = src.side;
  // 留贴图的、半透明的单独一份材质（发光的也一样：发光的屏幕、半透明的尾焰），其余共用。
  // 镂空（alphaTest）靠贴图的透明通道，只有留着贴图（tex_）才有用
  let mat;
  if (keepMap || src.transparent) {
    const Mat = glow ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
    mat = new Mat({ vertexColors: true, side, name: src.name });
    if (keepMap) mat.map = src.map;
    if (farTint) mat.userData.farTint = farTint;
    if (src.transparent) {
      mat.transparent = true;
      mat.opacity = src.opacity;
      mat.depthWrite = false;
    }
    if (keepMap && src.alphaTest) mat.alphaTest = src.alphaTest;
  } else mat = shared(glow ? 'glow' : 'lit', side);
  if (src !== mat && !keepMap && src.map) src.map.dispose();
  mesh.material = mat;
  mesh.castShadow = !src.transparent;
  mesh.receiveShadow = false;
  mesh.morphTargetInfluences = undefined;
  mesh.morphTargetDictionary = undefined;
  const zones = new Uint8Array(out.attributes.position.count);
  if (role.zone) zones.fill(ZONE_INDEX[role.zone]);
  return zones;
}

const isIdentity = (o) => o.position.lengthSq() === 0 && o.quaternion.w === 1 && o.scale.x === 1 && o.scale.y === 1 && o.scale.z === 1;

// 同一个父节点下、原地摆着（GLTFLoader 给多材质物体拆出来的图元就是这样）、最终材质一样的网格合成一份
function mergeSiblings(root, zoneOf) {
  const parents = new Set();
  root.traverse((o) => {
    if (o.isMesh && o.parent) parents.add(o.parent);
  });
  for (const parent of parents) {
    const bins = new Map();
    for (const ch of parent.children) {
      if (!ch.isMesh || ch.children.length || !isIdentity(ch) || nodeKey(ch.name) in MARKER_KEYS) continue;
      const key = ch.material.uuid + (ch.isSkinnedMesh ? '|s' + ch.skeleton.uuid : '');
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(ch);
    }
    for (const list of bins.values()) {
      if (list.length < 2) continue;
      const names = Object.keys(list[0].geometry.attributes);
      if (!list.every((m) => Object.keys(m.geometry.attributes).length === names.length && names.every((k) => m.geometry.attributes[k]))) continue;
      const merged = mergeGeometries(list.map((m) => m.geometry));
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const zones = new Uint8Array(merged.attributes.position.count);
      let at = 0;
      for (const m of list) {
        const z = zoneOf.get(m.geometry);
        zones.set(z, at);
        at += z.length;
      }
      zoneOf.set(merged, zones);
      const first = list[0];
      first.geometry.dispose();
      first.geometry = merged;
      for (const m of list.slice(1)) {
        m.geometry.dispose();
        m.removeFromParent();
      }
    }
  }
}

// 特殊节点名（spec.js 的关节和标记），合并时不动它们
const MARKER_KEYS = Object.fromEntries(['root', 'torso', 'head', 'arml', 'armr', 'legl', 'legr', 'mustache', 'cape', 'wingl', 'wingr', 'jetflame',
  'scarftail', 'ski', 'skil', 'skir', 'fxflame', 'fxspin', 'fxwingl', 'fxwingr', 'fxflag', 'barrels', 'muzzle'].map((k) => [k, true]));

export function collectMarkers(root) {
  const markers = new Map();
  root.traverse((o) => {
    const k = nodeKey(o.name);
    if (!MARKER_KEYS[k]) return;
    if (!markers.has(k)) markers.set(k, []);
    markers.get(k).push(o);
  });
  return markers;
}

// glTF 场景 → 模板 { slot, root, skinned, zoneOf, extras, notes }
export function prepareTemplate(gltf, slot, { readPixels = defaultReadPixels } = {}) {
  const scene = gltf.scene || gltf.scenes?.[0];
  const notes = [];
  // 自定义属性（Blender 里给物体 / 场景加的）：GLTFLoader 放在 userData 里
  const extras = {};
  const pick = (ud) => {
    for (const k of [...STANCE_KEYS, 'spin']) if (ud && ud[k] !== undefined && extras[k] === undefined) extras[k] = ud[k];
  };
  pick(scene.userData);
  for (const ch of scene.children) pick(ch.userData);
  const spinOf = new Map();
  const meshes = [];
  const drop = [];
  scene.traverse((o) => {
    if (o.isLight || o.isCamera) drop.push(o);
    else if (o.isMesh) meshes.push(o);
    if (o.userData && o.userData.spin !== undefined) spinOf.set(o, Number(o.userData.spin));
  });
  drop.forEach((o) => o.removeFromParent());
  const zoneOf = new WeakMap();
  let skinned = false;
  for (const m of meshes) {
    if (Array.isArray(m.material)) m.material = m.material[0];
    const zones = prepareMesh(m, readPixels, notes);
    zoneOf.set(m.geometry, zones);
    if (m.isSkinnedMesh) skinned = true;
  }
  mergeSiblings(scene, zoneOf);
  // userData 清空：带 userData 的网格 compactRig 不合并；要用的自定义属性上面已经取出来了
  scene.traverse((o) => {
    o.userData = {};
  });
  for (const [o, spin] of spinOf) if (Number.isFinite(spin)) o.userData.spin = spin;
  const root = new THREE.Group();
  root.name = 'art-' + slot;
  root.rotation.y = FACING_FLIP;
  root.add(scene);
  root.updateMatrixWorld(true);
  return { slot, root, skinned, zoneOf, extras, notes };
}

// ---------- 每个角色复制一份 ----------
const _c = new THREE.Color();
// colors：{ jacket: 0xff8a1f, ... }（sRGB 十六进制）。带 tint 区域的网格复制一份几何体、重算顶点色，归调用方释放（own）
export function instantiate(tpl, colors = {}) {
  const root = tpl.skinned ? cloneSkinned(tpl.root) : tpl.root.clone(true);
  const own = [];
  const zoneColors = ZONE_LIST.map((z) => (z && colors[z] !== undefined ? _c.set(colors[z]).clone() : null));
  root.traverse((o) => {
    if (!o.isMesh) return;
    const zones = tpl.zoneOf.get(o.geometry);
    if (!zones || !zones.some((z) => z && zoneColors[z])) return;
    const g = o.geometry.clone();
    const col = g.attributes.color;
    for (let i = 0; i < zones.length; i++) {
      const c = zoneColors[zones[i]];
      if (!c) continue;
      col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    }
    o.geometry = g;
    own.push(g);
  });
  return { root, markers: collectMarkers(root), own };
}
