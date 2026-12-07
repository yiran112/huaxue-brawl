// 美术模型预览（npm run art:lab）：拖进 glb → 按规范检查 → 装到游戏里真正的小人（skier.js）身上看效果。
// 光照、色调映射和游戏一样（look.js）；能切外观、装备、姿势，能和程序拼的模型对比，能看合并网格、远处替身、绘制次数。
// 微信版模拟（npm run art:lab:wechat）：换成微信用的 three r162 + WebGL1，检查蒙皮兼容那一套在微信的条件下画得对不对
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Skier } from '../src/skier.js';
import { LOOK_PRESETS, HATS } from '../src/config.js';
import { GEAR, GOGGLES, BACKS, SCARVES } from '../src/gear.js';
import { applyToneMapping } from '../src/look.js';
import { SLOTS } from '../src/assets/spec.js';
import { validateGlb, formatReport } from '../src/assets/validate.js';
import { addArtFromBytes, unregisterArt, setArtEnabled, artKeys, artAsset, loadArt } from '../src/assets/registry.js';
import { canSkin } from '../src/assets/load.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const webgl1 = params.has('webgl1');

// ---------- 画面 ----------
const view = $('view');
let renderer;
try {
  if (webgl1) {
    if (Number(THREE.REVISION) >= 163) throw new Error('现在的 three 不支持 WebGL1：用 npm run art:lab:wechat 打开（换成微信版的 three r162）');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl', { antialias: true });
    renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  } else {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  }
} catch (e) {
  $('warn').textContent = e.message;
  $('warn').style.display = 'block';
  throw e;
}
const gl = renderer.getContext();
const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
applyToneMapping(renderer);
view.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c3e2);
scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5a94, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(-0.5, 1, -0.6);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48), new THREE.MeshLambertMaterial({ color: 0xeef3fb }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
camera.position.set(2.4, 2.1, -3.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.05, 0);
controls.update();
new ResizeObserver(() => {
  const w = view.clientWidth;
  const h = view.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe(view);

// ---------- 面板 ----------
const options = (sel, list, keep) => {
  const old = keep ? sel.value : null;
  sel.innerHTML = '';
  for (const [value, text] of list) sel.add(new Option(text, value));
  if (old !== null && list.some(([v]) => v === old)) sel.value = old;
};
const named = (arr, from = 0) => arr.map((n, i) => [String(i), `${i} ${typeof n === 'string' ? n : n.name}`]).slice(from);
options($('slot'), Object.entries(SLOTS).map(([k, s]) => [k, `${k} ${s.name}`]));
const fillIds = () => options($('id'), SLOTS[$('slot').value].ids.map((id) => [id, `${id} ${SLOTS[$('slot').value].names[id] || ''}`]));
fillIds();
$('slot').onchange = fillIds;
options($('gear'), Object.entries(GEAR).map(([k, g]) => [k, `${k} ${g.name}`]));
options($('hat'), named(HATS));
options($('goggles'), named(GOGGLES));
options($('back'), named(BACKS));
options($('scarf'), named(SCARVES));
options($('prop'), [['', '不拿'], ['tube', '炮筒'], ['gun', '手枪类'], ['gatling', '加特林']]);
const POSES = {
  stand: ['站着', () => ({ grounded: true, speed: 0, steer: 0 })],
  ride: ['滑行', (t) => ({ grounded: true, steer: Math.sin(t * 0.8) * 0.3 })],
  carve: ['压弯', (t) => ({ grounded: true, steer: Math.sign(Math.sin(t * 0.5)) * 0.9 })],
  tuck: ['蹲低加速', () => ({ grounded: true, steer: 0, tuck: true })],
  brake: ['刹车', () => ({ grounded: true, steer: 0, brake: true })],
  air: ['腾空', (t) => ({ grounded: false, steer: Math.sin(t) * 0.4 })],
  grab: ['腾空抓板', () => ({ grounded: false, steer: 0, grab: true })],
  tumble: ['摔倒翻滚', () => ({ grounded: false, steer: 0, tumbling: true })],
  seated: ['坐缆车', () => ({ grounded: true, speed: 0, steer: 0 })],
};
options($('pose'), Object.entries(POSES).map(([k, [name]]) => [k, name]));
$('pose').value = 'ride';
const base = LOOK_PRESETS[0];
for (const k of ['jacket', 'pants', 'stripe', 'hatColor']) $(k).value = '#' + base[k].toString(16).padStart(6, '0');
$('hat').value = String(base.hat);
$('mustache').checked = !!base.mustache;

const hex = (id) => parseInt($(id).value.slice(1), 16);
const look = () => ({
  ...base,
  gear: $('gear').value,
  hat: +$('hat').value,
  goggles: +$('goggles').value,
  back: +$('back').value,
  scarf: +$('scarf').value,
  jacket: hex('jacket'),
  pants: hex('pants'),
  stripe: hex('stripe'),
  hatColor: hex('hatColor'),
  mustache: $('mustache').checked,
});

// ---------- 角色 ----------
let skier = null;
function rebuild() {
  if (skier) skier.dispose();
  setArtEnabled(!$('compare').checked);
  skier = new Skier(look());
  skier.t = 0;
  if ($('pose').value === 'seated') skier.setSeated();
  skier.setProp($('prop').value || null);
  if ($('compact').checked) skier.compact();
  if ($('far').checked) skier.buildStandIn();
  scene.add(skier.group);
  const body = artAsset('body', 'default');
  const cant = body?.skinned && !canSkin(gl);
  $('warn').textContent = cant ? '这块显卡画不了骨骼蒙皮：游戏里这台机器会跳过蒙皮的本体，用程序拼的人' : '';
  $('warn').style.display = cant ? 'block' : 'none';
  window.lab.skier = skier;
}
for (const id of ['gear', 'hat', 'goggles', 'back', 'scarf', 'prop', 'jacket', 'pants', 'stripe', 'hatColor', 'mustache', 'compare', 'compact', 'far', 'pose']) {
  $(id).addEventListener(id === 'jacket' || id === 'pants' || id === 'stripe' || id === 'hatColor' ? 'input' : 'change', rebuild);
}

// ---------- 读模型 ----------
// 文件名 → 槽位、编号：hat-3-长发.glb、gear-sled.glb、body.glb；认不出来就用面板上选的
function guess(name) {
  const stem = name.replace(/\.glb$/i, '');
  const parts = stem.split(/[-_\s]+/);
  const [a, b] = parts;
  if (SLOTS[a] && b !== undefined && SLOTS[a].ids.includes(b)) return { slot: a, id: b };
  if (SLOTS[a] && SLOTS[a].ids.length === 1) return { slot: a, id: SLOTS[a].ids[0] };
  if (/^(body|本体|人台|角色)/i.test(stem)) return { slot: 'body', id: 'default' };
  const sel = $('slot').value;
  if (SLOTS[sel].ids.includes(a)) return { slot: sel, id: a };
  for (const slot of ['gear', 'prop']) if (SLOTS[slot].ids.includes(a)) return { slot, id: a };
  return { slot: sel, id: $('id').value };
}

function showReport(r, extra = '') {
  const lines = formatReport(r).split('\n').map((l) => {
    const cls = /^\s*✗/.test(l) ? 'err' : /^\s*!/.test(l) ? 'warn' : /^\s*·/.test(l) ? 'note' : 'ok';
    const span = document.createElement('div');
    span.className = cls;
    span.textContent = l;
    return span;
  });
  const head = document.createElement('div');
  head.className = r.ok ? 'ok' : 'err';
  head.textContent = (r.ok ? '✓ 合规' : '✗ 游戏会拒收这个文件（改好再打包），下面先照样预览') + extra;
  $('report').replaceChildren(head, ...lines);
}

// 装上之后把外观切到这一件，马上能看到
function focus(slot, id) {
  const field = { hat: 'hat', goggles: 'goggles', back: 'back', scarf: 'scarf', gear: 'gear', prop: 'prop' }[slot];
  if (field) $(field).value = id;
  $('slot').value = slot;
  fillIds();
  $('id').value = id;
}

async function addBytes(bytes, slot, id, label) {
  const r = validateGlb(bytes, slot, id, { size: false });
  showReport(r, `（${label} → ${slot}/${id}；文件大小打包压缩后再查）`);
  try {
    await addArtFromBytes(slot, id, bytes);
  } catch (e) {
    const err = document.createElement('div');
    err.className = 'err';
    err.textContent = '读不出来：' + (e.message || e);
    $('report').append(err);
    return false;
  }
  focus(slot, id);
  listLoaded();
  rebuild();
  return true;
}

async function addFiles(files) {
  for (const f of files) {
    const { slot, id } = guess(f.name);
    await addBytes(new Uint8Array(await f.arrayBuffer()), slot, id, f.name);
  }
}

function listLoaded() {
  $('loaded').replaceChildren(...artKeys().sort().map((key) => {
    const li = document.createElement('li');
    const [slot, id] = key.split('/');
    const tpl = artAsset(slot, id);
    const span = document.createElement('span');
    span.textContent = `${key}  ${SLOTS[slot]?.names[id] || ''}${tpl?.skinned ? ' · 蒙皮' : ''}`;
    const rm = document.createElement('button');
    rm.textContent = '移除';
    rm.onclick = () => {
      unregisterArt(slot, id);
      listLoaded();
      rebuild();
    };
    li.append(span, rm);
    return li;
  }));
}

const drop = $('drop');
drop.onclick = () => $('file').click();
$('file').onchange = (e) => addFiles([...e.target.files]);
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add('over');
};
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  addFiles([...e.dataTransfer.files].filter((f) => /\.glb$/i.test(f.name)));
};
document.body.ondragover = (e) => e.preventDefault();
document.body.ondrop = (e) => {
  e.preventDefault();
  addFiles([...e.dataTransfer.files].filter((f) => /\.glb$/i.test(f.name)));
};
$('packed').onclick = async () => {
  const ready = loadArt({ skinning: canSkin(gl) });
  if (!ready) {
    $('report').textContent = '游戏里还没有打包的模型（把 glb 放进 art/models/ 再运行 npm run art）';
    return;
  }
  const status = await ready;
  $('report').textContent = `载入 ${status.loaded.length} 个` + (status.failed.length ? `，失败：${status.failed.join('、')}` : '') +
    (status.skipped.length ? `，跳过（画不了蒙皮）：${status.skipped.join('、')}` : '');
  listLoaded();
  rebuild();
};

// ---------- 循环 ----------
const clock = new THREE.Clock();
let t = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  t += dt;
  if (skier) {
    const pose = POSES[$('pose').value][1](t);
    const s = { speed: +$('speed').value, boost: $('boost').checked, ...pose };
    if ($('prop').value === 'gatling') skier.gatFire = $('fire').checked;
    skier.update(dt, s);
    if (skier.standIn) skier.setFar($('far').checked);
    if ($('turn').checked) skier.group.rotation.y += dt * 0.6;
  }
  controls.update();
  renderer.render(scene, camera);
  const info = renderer.info.render;
  $('stats').textContent = `绘制 ${info.calls} 次 · ${info.triangles} 三角形 · three r${THREE.REVISION} · WebGL${isWebGL2 ? 2 : 1} · 蒙皮${canSkin(gl) ? '可用' : '不可用'}`;
  requestAnimationFrame(frame);
}

// 调试用：在控制台里 lab.loadUrl('/xxx.glb', 'hat', '3')
window.lab = {
  renderer, scene, camera, skier: null, rebuild,
  async loadUrl(url, slot, id) {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const g = slot ? { slot, id } : guess(decodeURIComponent(url.split('/').pop()));
    return addBytes(bytes, g.slot, g.id, url);
  },
  set(values) {
    for (const [k, v] of Object.entries(values)) {
      const el = $(k);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = String(v);
    }
    rebuild();
  },
};
listLoaded();
rebuild();
frame();
