// 检查一个 glb 文件合不合规范（spec.js）。不依赖画布、不建网格，Node（打包脚本）和浏览器（预览工具）都能跑。
// 返回 { ok, errors, warnings, notes, stats }：errors 有一条就不收这个文件；warnings 能用但该改；notes 只是告诉一声
import * as THREE from 'three';
import {
  SLOTS, BUDGET, MAX_BONES, WARN_BONES, TEXTURE, ALLOWED_EXTENSIONS, REQUIRED_JOINTS, MARKERS, JOINTS, ZONES, nodeKey, materialRole,
} from './spec.js';
import { textOf } from './utf8.js';
import { GEAR } from '../gear.js';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

// 拆 glb：{ json, bin }；格式不对抛出带中文说明的错误
export function readGlb(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 20) throw new Error('文件太小，不是 glb');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('不是 glb 文件（请用 glTF 二进制格式 .glb 导出）');
  if (view.getUint32(4, true) !== 2) throw new Error('只支持 glTF 2.0');
  const total = Math.min(view.getUint32(8, true), bytes.byteLength);
  let json = null;
  let bin = null;
  for (let at = 12; at + 8 <= total;) {
    const len = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(textOf(body));
    else if (type === CHUNK_BIN && !bin) bin = body;
    at += 8 + len;
  }
  if (!json) throw new Error('glb 里没有 JSON 部分');
  return { json, bin };
}

// 图片宽高（只认 PNG 和 JPEG）
export function imageSize(bytes) {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { w: v.getUint32(16), h: v.getUint32(20), mime: 'image/png' };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) break;
      const m = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8], mime: 'image/jpeg' };
      }
      i += 2 + len;
    }
    return { w: 0, h: 0, mime: 'image/jpeg' };
  }
  return null;
}

const pot = (n) => n > 0 && (n & (n - 1)) === 0;
const kb = (n) => Math.round(n / 102.4) / 10;
const NORM_MAX = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function nodeMatrix(def) {
  const m = new THREE.Matrix4();
  if (def.matrix) return m.fromArray(def.matrix);
  const t = new THREE.Vector3().fromArray(def.translation || [0, 0, 0]);
  const r = new THREE.Quaternion().fromArray(def.rotation || [0, 0, 0, 1]);
  const s = new THREE.Vector3().fromArray(def.scale || [1, 1, 1]);
  return m.compose(t, r, s);
}

// size：查不查文件大小（打包脚本查源文件时关掉——源文件没压缩，压完再查一遍）
export function validateGlb(input, slot, id, { size = true } = {}) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const stats = { bytes: bytes.byteLength, tris: 0, images: [], bones: 0, joints: [], markers: [], materials: [], skinned: false, bounds: null };
  const report = { slot, id, ok: false, errors, warnings, notes, stats };
  if (!SLOTS[slot]) errors.push(`不认识的槽位“${slot}”，只能是：${Object.keys(SLOTS).join('、')}`);
  else if (id !== undefined && !SLOTS[slot].ids.includes(String(id))) {
    errors.push(`“${slot}”槽位没有编号“${id}”，可用的编号：${SLOTS[slot].ids.join('、')}`);
  }
  let json;
  let bin;
  try {
    ({ json, bin } = readGlb(bytes));
  } catch (e) {
    errors.push(e.message);
    return report;
  }
  if (!json.asset || !String(json.asset.version).startsWith('2')) errors.push('glTF 版本不是 2.0');

  // 扩展
  for (const ext of json.extensionsRequired || []) {
    if (!ALLOWED_EXTENSIONS.includes(ext)) errors.push(`用了游戏不支持的扩展 ${ext}（导出时关掉 Draco 压缩、WebP / KTX2 贴图这类选项）`);
  }
  for (const ext of json.extensionsUsed || []) {
    if (ext === 'KHR_lights_punctual') errors.push('文件里带了灯光，导出时取消勾选“灯光 / Punctual Lights”');
    else if (!ALLOWED_EXTENSIONS.includes(ext) && !(json.extensionsRequired || []).includes(ext)) warnings.push(`扩展 ${ext} 游戏里会被忽略`);
  }
  if ((json.buffers || []).some((b) => b.uri !== undefined)) errors.push('模型数据在外部文件里：请导出成单个 .glb（glTF 二进制）');
  if ((json.animations || []).length) warnings.push(`带了 ${json.animations.length} 段动画：游戏的动作是程序驱动的，动画片段目前会被忽略`);
  if ((json.cameras || []).length) notes.push('带了摄像机，游戏里会忽略');

  // 贴图：哪些材质用它当颜色贴图、是细节贴图（tex_）还是色板（烘成顶点色）
  const materials = json.materials || [];
  const imageRole = new Map();
  const otherMaps = new Set();
  materials.forEach((m, mi) => {
    const role = materialRole(m.name);
    stats.materials.push({ name: m.name || `材质${mi}`, ...role, alpha: m.alphaMode || 'OPAQUE' });
    if (role.tint && !role.zone) warnings.push(`材质“${m.name}”写了 tint 但后面不是认识的区域，可用：${Object.keys(ZONES).join('、')}`);
    const base = m.pbrMetallicRoughness?.baseColorTexture;
    if (base) {
      const tex = (json.textures || [])[base.index];
      if (tex?.source !== undefined) imageRole.set(tex.source, imageRole.get(tex.source) === 'tex' || role.tex ? 'tex' : 'palette');
      if (base.extensions?.KHR_texture_transform) warnings.push(`材质“${m.name}”的贴图用了 UV 变换，游戏里不支持，请把变换应用到 UV 上`);
    }
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) if (m[k]) otherMaps.add(k);
    if (m.pbrMetallicRoughness?.metallicRoughnessTexture) otherMaps.add('metallicRoughnessTexture');
    // 普通材质的贴图烘进顶点色，贴图上的透明度就没了：镂空、按贴图透明都得留着贴图（tex_）
    if (m.alphaMode === 'MASK' && !role.tex) warnings.push(`材质“${m.name}”是镂空（Alpha Clip），但名字里没有 tex_：贴图会烘成顶点色，镂空不起作用（要镂空就在材质名里加 tex_）`);
    else if (m.alphaMode === 'MASK') notes.push(`材质“${m.name}”是镂空（Alpha Clip）：远处替身里不画这块`);
    if (m.alphaMode === 'BLEND' && base && !role.tex) notes.push(`材质“${m.name}”是半透明：透明度按材质整体的 Alpha 算，贴图上的透明度不算（要按贴图透明就在材质名里加 tex_）`);
  });
  if (otherMaps.size) notes.push('法线 / 粗糙度 / 自发光 / AO 贴图游戏里不用（卡通光照），可以不导出，省包体');
  (json.images || []).forEach((img, i) => {
    if (img.uri !== undefined) {
      errors.push(`图片 ${img.name || i} 是外部文件：请导出成单个 .glb`);
      return;
    }
    const bv = (json.bufferViews || [])[img.bufferView];
    const data = bv && bin ? bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength) : null;
    const size = data ? imageSize(data) : null;
    const role = imageRole.get(i) || 'unused';
    const entry = { name: img.name || `图片${i}`, w: size?.w || 0, h: size?.h || 0, mime: img.mimeType || size?.mime, role, kb: kb(bv?.byteLength || 0) };
    stats.images.push(entry);
    if (!['image/png', 'image/jpeg'].includes(entry.mime)) errors.push(`图片 ${entry.name} 格式是 ${entry.mime}，只支持 PNG / JPEG`);
    if (!size) return;
    if (!pot(size.w) || !pot(size.h)) errors.push(`图片 ${entry.name} 是 ${size.w}×${size.h}，边长必须是 2 的幂（64、128、256、512……）`);
    const long = Math.max(size.w, size.h);
    if (long > TEXTURE.max) errors.push(`图片 ${entry.name} 边长 ${long} 超过上限 ${TEXTURE.max}`);
    else if (role === 'palette' && long > TEXTURE.warnPalette) warnings.push(`色板贴图 ${entry.name} 边长 ${long}，建议不超过 ${TEXTURE.warnPalette}（色板只需要一格一格的纯色）`);
    else if (role === 'tex' && long > TEXTURE.warnDetail) warnings.push(`细节贴图 ${entry.name} 边长 ${long}，建议不超过 ${TEXTURE.warnDetail}`);
    if (role === 'unused') notes.push(`图片 ${entry.name} 没有材质拿它当颜色贴图，游戏里不用`);
  });

  // 网格：三角形数、包围盒
  const accessors = json.accessors || [];
  const meshes = json.meshes || [];
  meshes.forEach((mesh, mi) => {
    for (const p of mesh.primitives || []) {
      const mode = p.mode ?? 4;
      if (mode !== 4) {
        errors.push(`网格“${mesh.name || mi}”里有不是三角面的图元（模式 ${mode}），只支持三角面`);
        continue;
      }
      if (p.attributes?.JOINTS_0 !== undefined) stats.skinned = true;
      if (p.targets?.length) warnings.push(`网格“${mesh.name || mi}”带形态键（Shape Key），游戏里不用`);
      if (p.attributes?.NORMAL === undefined) notes.push(`网格“${mesh.name || mi}”没有法线，游戏里会自动算（硬边会变圆）`);
    }
  });
  const nodes = json.nodes || [];
  const box = new THREE.Box3();
  const corner = new THREE.Vector3();
  // 先求每个节点的世界矩阵（蒙皮网格要用骨骼的）
  const worlds = new Map();
  const place = (index, parent) => {
    const def = nodes[index];
    if (!def || worlds.has(index)) return;
    const world = parent.clone().multiply(nodeMatrix(def));
    worlds.set(index, world);
    for (const ch of def.children || []) place(ch, world);
  };
  const scene = (json.scenes || [])[json.scene ?? 0];
  for (const root of scene?.nodes || []) place(root, new THREE.Matrix4());
  // 蒙皮网格按初始姿势摆：第一根骨骼的世界矩阵 × 它的逆绑定矩阵（压缩过的文件把顶点量化的缩放也放在这里）
  const skinMatrix = (skin) => {
    const m = new THREE.Matrix4();
    const j = skin?.joints?.[0];
    if (j === undefined || !worlds.has(j)) return m;
    const acc = accessors[skin.inverseBindMatrices];
    const bv = acc && (json.bufferViews || [])[acc.bufferView];
    if (bv && bin && acc.componentType === 5126) {
      const at = bin.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const f = new Float32Array(bin.buffer.slice(at, at + 64));
      m.fromArray(f);
    }
    return worlds.get(j).clone().multiply(m);
  };
  // 三角形按场景里每个用到网格的节点算（同一个网格挂在两个节点上算两份）
  for (const [index, world] of worlds) {
    const def = nodes[index];
    const mesh = def.mesh !== undefined ? meshes[def.mesh] : null;
    if (!mesh) continue;
    const m = def.skin !== undefined ? skinMatrix((json.skins || [])[def.skin]) : world;
    for (const p of mesh.primitives || []) {
      if ((p.mode ?? 4) !== 4) continue;
      const count = p.indices !== undefined ? accessors[p.indices]?.count : accessors[p.attributes?.POSITION]?.count;
      stats.tris += Math.floor((count || 0) / 3);
      const acc = accessors[p.attributes?.POSITION];
      if (!acc?.min || !acc?.max) continue;
      const k = acc.normalized ? 1 / (NORM_MAX[acc.componentType] || 1) : 1;
      for (let c = 0; c < 8; c++) {
        corner.set(c & 1 ? acc.max[0] : acc.min[0], c & 2 ? acc.max[1] : acc.min[1], c & 4 ? acc.max[2] : acc.min[2]).multiplyScalar(k);
        box.expandByPoint(corner.applyMatrix4(m));
      }
    }
  }
  if (!box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3());
    stats.bounds = { min: box.min.toArray().map((v) => +v.toFixed(3)), max: box.max.toArray().map((v) => +v.toFixed(3)), size: size.toArray().map((v) => +v.toFixed(3)) };
    if (Math.max(size.x, size.y, size.z) > 20) errors.push(`模型有 ${Math.max(size.x, size.y, size.z).toFixed(1)} 米大，单位应该是米（检查导出缩放）`);
  } else if (!errors.length) {
    errors.push('文件里没有能显示的网格');
  }

  // 节点名：关节和特殊节点
  const keys = new Map();
  nodes.forEach((n) => {
    const k = nodeKey(n.name);
    if (!k) return;
    keys.set(k, (keys.get(k) || 0) + 1);
  });
  const known = { ...(slot === 'body' ? JOINTS : {}), ...(MARKERS[slot] || {}) };
  for (const k of Object.keys(known)) if (keys.has(k)) stats.markers.push(k);
  if (slot === 'body') {
    const missing = REQUIRED_JOINTS.filter((k) => !keys.has(k));
    if (missing.length) errors.push(`角色本体缺少关节：${missing.join('、')}（骨骼或空物体，名字照规范起，比如 arm_l、leg_r）`);
    for (const k of Object.keys(JOINTS)) if ((keys.get(k) || 0) > 1) warnings.push(`关节 ${k} 有 ${keys.get(k)} 个同名节点，只用第一个`);
  }
  if (slot === 'gear' && GEAR[id]?.form === 'ski' && !['ski', 'skil', 'skir'].some((k) => keys.has(k))) {
    warnings.push('双板类装备没有 ski / ski_l / ski_r 节点：整个模型当成左脚那一只，右脚照着复制一份');
  }
  const skins = json.skins || [];
  if (skins.length) {
    stats.bones = Math.max(...skins.map((s) => s.joints.length));
    stats.joints = skins[0].joints.map((j) => nodes[j]?.name || String(j));
    if (slot && slot !== 'body') errors.push('只有角色本体可以带骨骼蒙皮；配饰、装备、道具请做成不蒙皮的普通网格（挂在对应部位上）');
    if (skins.length > 1) warnings.push(`有 ${skins.length} 套骨架：请所有蒙皮网格共用同一套`);
    if (stats.bones > MAX_BONES) errors.push(`骨骼 ${stats.bones} 根，超过上限 ${MAX_BONES}`);
    else if (stats.bones > WARN_BONES) warnings.push(`骨骼 ${stats.bones} 根，建议不超过 ${WARN_BONES}`);
  } else if (slot === 'body') {
    notes.push('角色本体没有蒙皮：按分件刚体处理（每个关节节点下面的网格跟着那一节动）');
  }

  // 预算
  const budget = BUDGET[slot];
  if (budget) {
    if (stats.tris > budget.tris.max) errors.push(`${stats.tris} 个三角形，超过上限 ${budget.tris.max}`);
    else if (stats.tris > budget.tris.warn) warnings.push(`${stats.tris} 个三角形，建议不超过 ${budget.tris.warn}`);
    const k = size ? kb(stats.bytes) : 0;
    if (k > budget.kb.max) errors.push(`文件 ${k} KB，超过上限 ${budget.kb.max} KB`);
    else if (k > budget.kb.warn) warnings.push(`文件 ${k} KB，建议不超过 ${budget.kb.warn} KB`);
  }
  report.ok = errors.length === 0;
  return report;
}

// 报告转成几行文字（打包脚本打印、预览工具显示）
export function formatReport(r) {
  const s = r.stats;
  const head = `${r.slot}/${r.id}  ${kb(s.bytes)} KB · ${s.tris} 三角形` + (s.bones ? ` · ${s.bones} 根骨骼` : '') +
    (s.images.length ? ` · 贴图 ${s.images.map((i) => `${i.w}×${i.h}`).join(' ')}` : '');
  return [head, ...r.errors.map((e) => '  ✗ ' + e), ...r.warnings.map((w) => '  ! ' + w), ...r.notes.map((n) => '  · ' + n)].join('\n');
}
