// 美术模型管线（src/assets/、scripts/build-art.js）：规范、检查、读文件、整理成模板、装到小人身上、打包
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

// 贴花要一块 2D 画布：Node 里没有，换成什么都不画的假画布
const noop = () => {};
const ctx = new Proxy({}, {
  get: (_, key) => (key === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop),
  set: () => true,
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

const { exportGlb, splitGlb, joinGlb, appendView } = await import('../scripts/lib/node-gltf.js');
const T = await import('../scripts/lib/art-template.js');
const { parseAssetPath, nodeKey, materialRole } = await import('../src/assets/spec.js');
const { validateGlb } = await import('../src/assets/validate.js');
const { decodeUtf8, installTextDecoder } = await import('../src/assets/utf8.js');
const { canSkin, decodeImage, BONE_TEX } = await import('../src/assets/load.js');
const { instantiate } = await import('../src/assets/prepare.js');
const reg = await import('../src/assets/registry.js');
const { relTo } = await import('../src/assets/skierArt.js');
const { bakeStandIn } = await import('../src/gearParts.js');
const { Skier } = await import('../src/skier.js');
const { LOOK_PRESETS } = await import('../src/config.js');
const { gltfpack, buildArt } = await import('../scripts/build-art.js');

const glb = (...objects) => {
  const scene = new THREE.Scene();
  for (const o of objects) scene.add(o);
  return exportGlb(scene);
};
const LOOK = { ...LOOK_PRESETS[1], gear: 'ski', goggles: 0, back: 0, scarf: 0 };
const linear = (hex) => new THREE.Color(hex);
const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps;
const world = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const meshesOf = (root, pick = () => true) => {
  const out = [];
  root.traverse((o) => o.isMesh && pick(o) && out.push(o));
  return out;
};
// 模型的蒙皮顶点在世界坐标里的包围盒
function skinnedBox(skier) {
  skier.group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const m of meshesOf(skier.group, (o) => o.isSkinnedMesh)) {
    for (let i = 0; i < m.geometry.attributes.position.count; i++) box.expandByPoint(m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld));
  }
  return box;
}
// 游戏里每帧都会给全这几项（steer 不给姿态会算出 NaN）
const POSES = [
  { grounded: true, speed: 8, steer: 0 },
  { grounded: false, speed: 22, steer: 0.8, tuck: true },
  { grounded: true, speed: 15, steer: -0.6, brake: true },
  { grounded: false, speed: 10, steer: 0.2, tumbling: true },
];

// 最小的 PNG 头（只为了让检查器量出宽高）
function pngHeader(w, h) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}
// 往 glb 里塞一张图，给指定材质当颜色贴图
function withImage(bytes, w, h, materials) {
  const { json, bin } = splitGlb(bytes);
  const { bin: next, view } = appendView(json, bin, pngHeader(w, h));
  json.images = [{ bufferView: view, mimeType: 'image/png' }];
  json.textures = [{ source: 0 }];
  for (const m of json.materials) if (materials.includes(m.name)) m.pbrMetallicRoughness = { ...m.pbrMetallicRoughness, baseColorTexture: { index: 0 } };
  return joinGlb(json, next);
}
function editJson(bytes, fn) {
  const { json, bin } = splitGlb(bytes);
  fn(json);
  return joinGlb(json, bin);
}

test.afterEach(() => {
  reg.clearArt();
  reg.setArtEnabled(true);
});

test('规范：文件名、节点名、材质名的认法', () => {
  assert.deepEqual(parseAssetPath('art/models/hat/3-长发胡子.glb'), { slot: 'hat', id: '3' });
  assert.deepEqual(parseAssetPath('gear\\sled.glb'), { slot: 'gear', id: 'sled' });
  assert.equal(parseAssetPath('hat/99.glb').unknown, true);
  assert.equal(parseAssetPath('shoes/1.glb'), null);
  // three 读文件时会删掉 . 并给重名的加 _1，Blender 复制出来的带 .001
  for (const n of ['arm_l', 'Arm_L', 'arm.L', 'armL', 'arm_l.001', 'arm_l_1']) assert.equal(nodeKey(n), 'arml', n);
  assert.deepEqual(materialRole('tex_tint_hat'), { zone: 'hat', tint: true, glow: false, tex: true });
  assert.equal(materialRole('Glow_Light').glow, true);
  assert.equal(materialRole('tint_banana').zone, null);
});

test('UTF-8：微信里没有 TextDecoder 时补一个', () => {
  const text = '滑雪别翻车 🏂 ski-01';
  assert.equal(decodeUtf8(new TextEncoder().encode(text)), text);
  const scope = {};
  installTextDecoder(scope);
  assert.equal(new scope.TextDecoder().decode(new TextEncoder().encode(text)), text);
  const own = function Own() {};
  const has = { TextDecoder: own };
  installTextDecoder(has);
  assert.equal(has.TextDecoder, own, '已有的不覆盖');
});

test('检查：示例和模板都合规，常见的导出错误都拦得下', async () => {
  for (const [key, make] of Object.entries(T.EXAMPLES)) {
    const [slot, id] = key.split('/');
    const r = validateGlb(await glb(make()), slot, id);
    assert.ok(r.ok, `${key}：${r.errors.join('；')}`);
    assert.deepEqual(r.warnings, [], key);
  }
  const skinned = await glb(T.skinnedMannequin());
  const body = validateGlb(skinned, 'body', 'default');
  assert.ok(body.ok && body.stats.skinned && body.stats.bones === 7, body.errors.join('；'));
  assert.deepEqual(body.warnings, []);
  assert.ok(body.stats.bounds.size[1] > 1.6 && body.stats.bounds.size[1] < 2.0, '人台约 1.8 米高');
  assert.ok(validateGlb(await glb(T.rigidMannequin()), 'body', 'default').ok);

  const fails = (bytes, slot, id, re) => {
    const r = validateGlb(bytes, slot, id);
    assert.equal(r.ok, false, `应该拦下：${re}`);
    assert.ok(r.errors.some((e) => re.test(e)), `${re} 不在 ${r.errors.join('；')}`);
  };
  const hat = await glb(T.EXAMPLES['hat/0']());
  fails(hat, 'hat', '99', /没有编号/);
  fails(new Uint8Array([1, 2, 3]), 'hat', '0', /glb/);
  fails(skinned, 'hat', '0', /只有角色本体可以带骨骼蒙皮/);
  fails(editJson(skinned, (j) => j.nodes.forEach((n) => n.name === 'arm_l' && (n.name = 'shoulder'))), 'body', 'default', /缺少关节：arml/);
  fails(editJson(hat, (j) => (j.buffers[0].uri = 'hat.bin')), 'hat', '0', /单个 \.glb/);
  fails(editJson(hat, (j) => (j.extensionsRequired = j.extensionsUsed = ['KHR_draco_mesh_compression'])), 'hat', '0', /Draco/);
  fails(editJson(hat, (j) => (j.extensionsUsed = ['KHR_lights_punctual'])), 'hat', '0', /灯光/);
  fails(withImage(hat, 100, 64, ['tint_hat']), 'hat', '0', /2 的幂/);
  const huge = new THREE.Mesh(new THREE.BoxGeometry(50, 1, 1), new THREE.MeshStandardMaterial());
  fails(await glb(huge), 'prop', 'gun', /单位应该是米/);
  const dense = new THREE.Mesh(new THREE.SphereGeometry(0.1, 80, 40), new THREE.MeshStandardMaterial());
  fails(await glb(dense), 'goggles', '1', /超过上限 3000/);
  // 双板没起 ski / ski_l / ski_r：能用，但提醒一下
  const plainSki = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 1.5), new THREE.MeshStandardMaterial());
  const w = validateGlb(await glb(plainSki), 'gear', 'race');
  assert.ok(w.ok && w.warnings.some((x) => /ski_l/.test(x)));
  // 镂空要留着贴图（tex_）才起作用
  const clip = (name) => validateGlb(editJson(hat, (j) => j.materials.forEach((m) => ((m.name = name), (m.alphaMode = 'MASK')))), 'hat', '0');
  assert.ok(clip('tint_hat').warnings.some((x) => /镂空不起作用/.test(x)));
  const kept = clip('tex_tint_hat');
  assert.ok(kept.ok && !kept.warnings.length && kept.notes.some((x) => /替身里不画/.test(x)));
});

test('蒙皮兼容：骨骼放在固定 16×16 的贴图里，着色器不用 WebGL2 才有的 texelFetch', () => {
  const chunk = THREE.ShaderChunk.skinning_pars_vertex;
  assert.ok(!/texelFetch|textureSize/.test(chunk));
  assert.match(chunk, /texture2D\( boneTexture/);
  const bones = Array.from({ length: 7 }, () => new THREE.Bone());
  const sk = new THREE.Skeleton(bones);
  sk.computeBoneTexture();
  assert.equal(sk.boneTexture.image.width, BONE_TEX);
  assert.equal(sk.boneTexture.image.height, BONE_TEX);
  assert.equal(sk.boneMatrices.length, BONE_TEX * BONE_TEX * 4);
  sk.dispose();

  const gl = (units, float) => ({
    MAX_VERTEX_TEXTURE_IMAGE_UNITS: 0x8b4c,
    getParameter: () => units,
    getExtension: (n) => (n === 'OES_texture_float' && float ? {} : null),
  });
  assert.equal(canSkin(gl(4, true)), true);
  assert.equal(canSkin(gl(0, true)), false, '顶点着色器里读不了贴图');
  assert.equal(canSkin(gl(4, false)), false, '没有浮点贴图');
  assert.equal(canSkin(null), false);
});

test('微信：glb 里的图片写成临时文件交给 wx.createImage（没有 Blob / URL.createObjectURL）', async () => {
  const written = [];
  globalThis.wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getFileSystemManager: () => ({
      writeFile: ({ filePath, data, success }) => {
        written.push([filePath, data.byteLength]);
        success();
      },
    }),
    createImage: () => {
      const img = { width: 0, height: 0 };
      Object.defineProperty(img, 'src', {
        set(v) {
          img.path = v;
          img.width = 4;
          img.height = 4;
          setTimeout(() => img.onload());
        },
      });
      return img;
    },
  };
  try {
    const bytes = new Uint8Array(40).subarray(8, 30); // 故意给一段不从 0 开始的视图
    const img = await decodeImage(bytes, 'image/png', 'hat-3/0');
    assert.equal(img.path, 'wxfile://usr/art-hat-3_0.png');
    assert.deepEqual(written, [['wxfile://usr/art-hat-3_0.png', 22]]);
  } finally {
    delete globalThis.wx;
  }
});

test('读进来整理：色板烘成顶点色、tex_ 留贴图、glow_ 不受光、tint_ 跟着外观变色', async () => {
  const parts = [['paint', 'palette'], ['face', 'tex_face'], ['coat', 'tint_jacket'], ['lamp', 'glow_lamp'], ['screen', 'tex_glow_screen'], ['flame', 'glow_flame']].map(([name, mat], i) => {
    const g = new THREE.PlaneGeometry(0.1, 0.1);
    // 色板那一块的 UV 全部落在右下角那一格
    if (name === 'paint') for (let k = 0; k < g.attributes.uv.count; k++) g.attributes.uv.setXY(k, 0.75, 0.75);
    // 脸那块：两个顶点落在红格、两个落在白格
    if (name === 'face') for (let k = 0; k < g.attributes.uv.count; k++) g.attributes.uv.setXY(k, k < 2 ? 0.75 : 0.25, k < 2 ? 0.75 : 0.25);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: mat, color: name === 'paint' ? 0x808080 : 0xffffff, transparent: name === 'flame', opacity: name === 'flame' ? 0.6 : 1 }));
    m.name = name;
    m.position.x = i * 0.2;
    return m;
  });
  const bytes = withImage(await glb(...parts), 2, 2, ['palette', 'tex_face', 'tex_glow_screen']);
  // 2×2 的色板：右下角那格是纯红（glTF 的 UV 原点在图片左上角）
  const px = new Uint8ClampedArray(16).fill(255);
  px.set([255, 0, 0, 255], 12);
  const decode = async () => ({ width: 2, height: 2 });
  const tpl = await reg.addArtFromBytes('hat', '0', bytes, { decode, readPixels: () => ({ data: px, width: 2, height: 2 }) });
  const byName = (root, n) => root.getObjectByName(n);
  const paint = byName(tpl.root, 'paint');
  const c = paint.geometry.attributes.color;
  const grey = linear(0x808080).r;
  assert.ok(near(c.getX(0), grey) && near(c.getY(0), 0) && near(c.getZ(0), 0), '材质颜色 × 色板那一格');
  assert.equal(paint.material.map, null);
  assert.equal(paint.material.name, 'art-lit', '普通材质换成共用的顶点色材质');
  assert.ok(byName(tpl.root, 'face').material.map, 'tex_ 留着贴图');
  assert.ok(byName(tpl.root, 'face').geometry.attributes.uv);
  assert.ok(byName(tpl.root, 'lamp').material.isMeshBasicMaterial);
  const screen = byName(tpl.root, 'screen').material;
  assert.ok(screen.isMeshBasicMaterial && screen.map, 'glow_ 加 tex_：不受光，也留着贴图');
  const flame = byName(tpl.root, 'flame').material;
  assert.ok(flame.isMeshBasicMaterial && flame.transparent && near(flame.opacity, 0.6), '半透明的发光材质照样半透明');
  // 远处替身不带贴图：tex_ 那块按贴图在这块上的平均颜色烤进去，不留洞
  const far = byName(tpl.root, 'face').material.userData.farTint;
  assert.ok(far && near(far[0], 1) && near(far[1], 0.5) && near(far[2], 0.5), '平均颜色：一半红一半白');
  tpl.root.updateMatrixWorld(true);
  const baked = bakeStandIn(tpl.root, 1e-4).lit.attributes.color;
  const hasFace = Array.from({ length: baked.count }, (_, i) => i).some((i) => near(baked.getX(i), 1) && near(baked.getY(i), 0.5) && near(baked.getZ(i), 0.5));
  assert.ok(hasFace, 'tex_ 那块在替身里');

  const a = instantiate(tpl, { jacket: 0xff0000 });
  const b = instantiate(tpl, { jacket: 0x0000ff });
  const col = (inst) => byName(inst.root, 'coat').geometry.attributes.color;
  assert.ok(near(col(a).getX(0), 1) && near(col(a).getZ(0), 0));
  assert.ok(near(col(b).getX(0), 0) && near(col(b).getZ(0), 1));
  assert.equal(a.own.length, 1, '只有染了色的那块复制一份几何体');
  assert.notEqual(byName(a.root, 'coat').geometry, byName(tpl.root, 'coat').geometry, '不改模板');
  assert.equal(byName(a.root, 'paint').geometry, byName(tpl.root, 'paint').geometry, '不染色的共用');
});

test('没有美术模型时，角色和原来一模一样', () => {
  const sk = new Skier(LOOK);
  assert.equal(sk.art, null);
  assert.ok(sk.bodyParts.length > 10 && sk.bodyParts.every((o) => o.parent));
  sk.group.traverse((o) => assert.ok(!o.name.startsWith('art-'), o.name));
  sk.dispose();
});

test('蒙皮本体：程序拼的身体拿掉，骨骼每帧对齐到驱动它的关节', async () => {
  await reg.addArtFromBytes('body', 'default', await glb(T.skinnedMannequin()));
  const sk = new Skier(LOOK);
  assert.ok(sk.art?.skinned);
  assert.ok(sk.bodyParts.every((o) => !o.parent), '程序拼的身体都拿掉了');
  const drivers = { root: sk.inner, torso: sk.torso, head: sk.head, arm_l: sk.arms[0], arm_r: sk.arms[1], leg_l: sk.legs[0], leg_r: sk.legs[1] };
  const bones = [...sk.art.joints];
  assert.deepEqual(bones.map((b) => b.name).sort(), Object.keys(drivers).sort());
  sk.group.updateMatrixWorld(true);
  const rest = new Map(bones.map((b) => [b, drivers[b.name].matrixWorld.clone().invert().multiply(b.matrixWorld)]));
  sk.t = 0;
  for (const pose of POSES) {
    for (let i = 0; i < 6; i++) sk.update(1 / 30, pose);
    sk.group.updateMatrixWorld(true);
    for (const b of bones) {
      const d = drivers[b.name];
      assert.ok(world(b).distanceTo(world(d)) < 1e-6, `${b.name} 的位置`);
      const rel = d.matrixWorld.clone().invert().multiply(b.matrixWorld);
      rel.elements.forEach((v, i) => assert.ok(near(v, rest.get(b).elements[i], 1e-5), `${b.name} 相对关节没变`));
    }
  }
  // 胳膊抬起来，手那一截的蒙皮顶点跟着走
  const box = skinnedBox(sk);
  assert.ok(box.max.y > 1.5 && box.min.y > -0.2);
  sk.dispose();
});

test('蒙皮本体：外观颜色、胡子、坐缆车、合并、远处替身、销毁', async () => {
  await reg.addArtFromBytes('body', 'default', await glb(T.skinnedMannequin()));
  const colorsOf = (sk) => {
    const c = meshesOf(sk.group, (o) => o.isSkinnedMesh)[0].geometry.attributes.color;
    const set = new Set();
    for (let i = 0; i < c.count; i++) set.add([c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join());
    return set;
  };
  const has = (set, hex) => set.has([linear(hex).r, linear(hex).g, linear(hex).b].map((v) => v.toFixed(3)).join());
  const a = new Skier({ ...LOOK, jacket: 0xff3d6e, mustache: true });
  const b = new Skier({ ...LOOK, jacket: 0x38d16a, mustache: false });
  assert.ok(has(colorsOf(a), 0xff3d6e) && !has(colorsOf(a), 0x38d16a));
  assert.ok(has(colorsOf(b), 0x38d16a));
  assert.equal(a.group.getObjectByName('mustache').visible, true);
  assert.equal(b.group.getObjectByName('mustache').visible, false);

  // 合并：蒙皮网格和骨骼留着，骨骼照样跟着走
  const before = meshesOf(a.group, (o) => o.visible).length;
  a.compact();
  assert.equal(meshesOf(a.group, (o) => o.isSkinnedMesh).length, 1);
  assert.ok(meshesOf(a.group, (o) => o.visible).length < before);
  a.update(1 / 30, POSES[1]);
  a.group.updateMatrixWorld(true);
  assert.ok(world(a.group.getObjectByName('arm_l')).distanceTo(world(a.arms[0])) < 1e-6);

  // 远处替身：蒙皮的身体按姿势烤进去，烤完临时的网格拿掉
  const count = meshesOf(a.inner).length;
  a.buildStandIn();
  const lit = a.standIn.parts[0].geometry;
  lit.computeBoundingBox();
  assert.ok(lit.boundingBox.max.y - lit.boundingBox.min.y > 1.5, '替身里有整个人');
  assert.equal(meshesOf(a.inner).length, count + a.standIn.parts.length + a.standIn.props.flat().length);

  // 坐缆车
  b.setSeated();
  b.compact();
  b.update(1 / 30, POSES[0]);
  b.group.updateMatrixWorld(true);
  assert.ok(world(b.group.getObjectByName('head')).distanceTo(world(b.head)) < 1e-6);

  // 衣柜里拍发型缩略图：切一份静态的头
  const c = new Skier(LOOK);
  const head = c.art.headPart();
  const hb = new THREE.Box3();
  for (const m of head) hb.union(m.geometry.boundingBox || (m.geometry.computeBoundingBox(), m.geometry.boundingBox));
  assert.ok(head.length && hb.max.y < 0.3 && hb.min.y > -0.3, '只有头');

  // 销毁：每个人自己那份骨骼贴图也释放
  const skel = meshesOf(a.group, (o) => o.isSkinnedMesh)[0].skeleton;
  skel.computeBoneTexture();
  let freed = false;
  skel.boneTexture.addEventListener('dispose', () => (freed = true));
  a.dispose();
  b.dispose();
  c.dispose();
  assert.ok(freed);
});

test('分件本体：关节节点直接挂到对应关节下面', async () => {
  await reg.addArtFromBytes('body', 'default', await glb(T.rigidMannequin()));
  const sk = new Skier(LOOK);
  assert.equal(sk.art.skinned, false);
  assert.equal(sk.torso.children.filter((c) => c.name === 'torso').length, 1);
  assert.equal(sk.arms[0].children.filter((c) => c.name === 'arm_l').length, 1);
  assert.equal(sk.legs[1].children.filter((c) => c.name === 'leg_r').length, 1);
  sk.group.updateMatrixWorld(true);
  for (const [name, d] of [['head', sk.head], ['arm_r', sk.arms[1]], ['leg_l', sk.legs[0]]]) {
    assert.ok(world(sk.group.getObjectByName(name)).distanceTo(world(d)) < 1e-6, name);
  }
  sk.compact();
  sk.buildStandIn();
  sk.dispose();
});

test('配饰、装备、道具：装在原来的位置，会动的零件接进原来的动画', async () => {
  for (const [key, make] of Object.entries(T.EXAMPLES)) {
    const [slot, id] = key.split('/');
    await reg.addArtFromBytes(slot, id, await glb(make()));
  }
  const sk = new Skier({ ...LOOK, hat: 0, goggles: 1, back: 2, scarf: 1, gear: 'ski' });
  sk.t = 0;
  const at = (o) => new THREE.Vector3().setFromMatrixPosition(relTo(o, sk.inner));
  const close = (o, x, y, z) => assert.ok(at(o).distanceTo(new THREE.Vector3(x, y, z)) < 1e-4, `${o.name} 在 ${at(o).toArray()}`);
  // 模型都在角色坐标里做：装上去以后还在原地
  close(sk.head.getObjectByName('beanie_top'), 0, 1.6, 0.06);
  close(sk.eyewear.getObjectByName('lens_l'), -0.09, 1.6, -0.2);
  close(sk.skis[0].getObjectByName('ski_l'), -0.17, 0.02, 0);
  close(sk.skis[1].getObjectByName('ski_r'), 0.17, 0.02, 0);
  close(sk.gatMuzzle, 0.5, 0.96, -1.3);
  close(sk.gatBarrels.parent, 0.5, 0.96, -0.3);
  // 程序拼的那件没有了
  assert.equal(meshesOf(sk.skis[0]).every((m) => m.material.name.startsWith('art-')), true);
  // 动画：披风、围巾尾巴、尾焰、加特林枪管
  assert.equal(sk.cape.name, 'cape');
  assert.equal(sk.scarfTail.name, 'scarf_tail');
  assert.equal(sk.gearFx.flames.length, 2);
  sk.setProp('gatling');
  const cape0 = sk.cape.rotation.x;
  for (let i = 0; i < 10; i++) {
    sk.gatFire = true;
    sk.update(1 / 30, { grounded: true, speed: 30, steer: 0, boost: true });
  }
  assert.notEqual(sk.cape.rotation.x, cape0);
  assert.ok(sk.gearFx.flames.every((f) => f.visible));
  assert.notEqual(sk.gatBarrels.rotation.z, 0);
  assert.equal(sk.gatBarrels.name, 'barrels');
  sk.compact();
  sk.buildStandIn();
  sk.dispose();

  // 单板这类载具：整个模型就是载具，转个不停的零件接进 fx.spin
  const board = new Skier({ ...LOOK, back: 4, gear: 'board' });
  assert.ok(board.vehicle.getObjectByName('deck'));
  assert.equal(board.gearFx.spin.length, 1);
  assert.equal(board.wings.length, 2);
  const spin0 = board.gearFx.spin[0].rotation.y;
  board.update(0.1, { grounded: false, speed: 10, steer: 0 });
  assert.ok(board.gearFx.spin[0].rotation.y > spin0);
  board.dispose();

  // 关掉美术模型（预览工具的对比开关）：全部退回程序拼的
  reg.setArtEnabled(false);
  const plain = new Skier({ ...LOOK, hat: 0, gear: 'ski' });
  assert.equal(plain.head.getObjectByName('beanie_top'), undefined);
  plain.dispose();
});

test('双板只做了左脚那只（ski_l）：右脚照着复制一份', async () => {
  const one = T.EXAMPLES['gear/ski']();
  one.remove(one.getObjectByName('ski_r'));
  await reg.addArtFromBytes('gear', 'race', await glb(one));
  const sk = new Skier({ ...LOOK, gear: 'race' });
  const r = sk.skis[1].getObjectByName('ski_l');
  assert.ok(r, '右脚也有一只');
  assert.ok(new THREE.Vector3().setFromMatrixPosition(relTo(r, sk.inner)).distanceTo(new THREE.Vector3(0.17, 0.02, 0)) < 1e-4);
  sk.dispose();
});

test('装备的姿态参数可以写在模型的自定义属性里', async () => {
  const sled = T.EXAMPLES['gear/board']();
  sled.userData = { sitDrop: 0.5, poles: false };
  await reg.addArtFromBytes('gear', 'wood', await glb(sled));
  const sk = new Skier({ ...LOOK, gear: 'wood' });
  assert.equal(sk.sitDrop, 0.5);
  assert.equal(sk.vehicle.position.y, 0.5, '载具抬回地面');
  sk.dispose();
});

test('gltfpack 压过的文件（顶点量化）读进来和原文件一样', async () => {
  const src = await glb(T.skinnedMannequin());
  const packed = await gltfpack(src);
  assert.ok(packed.byteLength < src.byteLength * 0.7);
  const r = validateGlb(packed, 'body', 'default');
  assert.ok(r.ok, r.errors.join('；'));
  assert.ok(!splitGlb(packed).json.extensionsUsed?.includes('KHR_texture_transform'), 'UV 不量化');
  const boxes = [];
  for (const bytes of [src, packed]) {
    reg.clearArt();
    await reg.addArtFromBytes('body', 'default', bytes);
    const sk = new Skier(LOOK);
    sk.t = 0;
    for (let i = 0; i < 5; i++) sk.update(1 / 30, POSES[3]);
    boxes.push(skinnedBox(sk));
    sk.dispose();
  }
  assert.ok(boxes[0].min.distanceTo(boxes[1].min) < 2e-3 && boxes[0].max.distanceTo(boxes[1].max) < 2e-3, '同一个姿势，蒙皮结果一样');
});

test('启动加载：按清单读、坏文件退回程序模型、画不了蒙皮的机器跳过蒙皮本体', async () => {
  assert.equal(reg.loadArt({ list: [] }), null, '没有模型时同步开游戏');
  const files = {
    '/models/hat/0.glb': await glb(T.EXAMPLES['hat/0']()),
    '/models/body/default.glb': await glb(T.skinnedMannequin()),
    'models-1/goggles/1.glb': new Uint8Array([1, 2, 3]),
  };
  const list = [
    { slot: 'hat', id: '0', file: 'hat/0.glb' },
    { slot: 'body', id: 'default', file: 'body/default.glb', skinned: true },
    { slot: 'goggles', id: '1', file: 'goggles/1.glb', path: 'models-1/goggles/1.glb' },
  ];
  const read = async (url) => {
    if (!files[url]) throw new Error('没有 ' + url);
    return files[url].slice().buffer;
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const status = await reg.loadArt({ list, read, skinning: false });
    assert.ok(status.loaded.includes('hat/0'));
    assert.ok(status.skipped.includes('body/default'));
    assert.ok(status.failed.includes('goggles/1'));
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(reg.artKeys(), ['hat/0']);
});

test('npm run art：检查、压缩、写清单，删掉没有源文件的旧输出', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huaxue-art-'));
  try {
    const src = path.join(dir, 'src');
    const out = path.join(dir, 'out');
    const catalog = path.join(dir, 'catalog.mjs');
    const put = async (rel, bytes) => {
      fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true });
      fs.writeFileSync(path.join(src, rel), bytes);
    };
    await put('body/default-人台.glb', await glb(T.skinnedMannequin()));
    await put('hat/0-毛线帽.glb', await glb(T.EXAMPLES['hat/0']()));
    await put('prop/gatling.glb', await glb(T.EXAMPLES['prop/gatling']()));
    await put('hat/99.glb', await glb(T.EXAMPLES['hat/0']())); // 编号不对
    await put('goggles/1.glb', await glb(T.skinnedMannequin())); // 配饰带骨骼
    const lines = [];
    const r = await buildArt({ src, out, catalog, log: (s) => lines.push(s) });
    assert.equal(r.errors, 2, lines.join('\n'));
    assert.deepEqual(r.assets.map((a) => a.slot + '/' + a.id), ['body/default', 'hat/0', 'prop/gatling']);
    assert.equal(r.assets[0].skinned, true);
    for (const a of r.assets) assert.equal(fs.statSync(path.join(out, a.file)).size, a.bytes);
    const cat = (await import(pathToFileURL(catalog).href + '?1')).default;
    assert.deepEqual(cat.assets, r.assets);

    fs.rmSync(path.join(src, 'prop'), { recursive: true });
    const again = await buildArt({ src, out, catalog, log: () => {} });
    assert.equal(again.assets.length, 2);
    assert.equal(fs.existsSync(path.join(out, 'prop')), false, '源文件删了，输出也删');
    const check = await buildArt({ src, out: path.join(dir, 'nothing'), catalog: path.join(dir, 'nothing.js'), check: true, log: () => {} });
    assert.equal(check.assets.length, 2);
    assert.equal(fs.existsSync(path.join(dir, 'nothing.js')), false, '--check 不写文件');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
