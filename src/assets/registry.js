// 美术模型登记处：启动时按 catalog.js 把模型全部读好、整理成模板；之后造角色时同步查（artAsset），
// 查不到就用程序拼的模型。所以可以一类一类地换：catalog 里有哪个槽位的哪个编号，就只换那一件。
import catalog from './catalog.js';
import { parseGlb } from './load.js';
import { prepareTemplate } from './prepare.js';

const templates = new Map();
export const artStatus = { loaded: [], failed: [], skipped: [] };
let enabled = true;

const keyOf = (slot, id) => slot + '/' + id;

export function artAsset(slot, id) {
  if (!enabled) return null;
  return templates.get(keyOf(slot, id)) || null;
}

// 预览工具 / 测试直接塞模板进来
export function registerArt(slot, id, tpl) {
  templates.set(keyOf(slot, id), tpl);
}
export function unregisterArt(slot, id) {
  templates.delete(keyOf(slot, id));
}
export function clearArt() {
  templates.clear();
}
// 预览工具对比用：临时全部不用（模板还留着）
export function setArtEnabled(on) {
  enabled = !!on;
}
export function artKeys() {
  return [...templates.keys()];
}

// 一个 glb（字节）→ 模板，登记上
export async function addArtFromBytes(slot, id, bytes, opts = {}) {
  const gltf = await parseGlb(bytes, { key: `${slot}-${id}`, ...opts });
  const tpl = prepareTemplate(gltf, slot, opts);
  registerArt(slot, id, tpl);
  return tpl;
}

function urlOf(entry) {
  if (entry.path) return entry.path; // 微信版：打包脚本填好的分包路径
  const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
  return base + 'models/' + entry.file;
}

// 启动时调用（在 new Game 之前）。没有任何模型时返回 null：调用方直接同步开游戏，和原来一模一样。
// skinning：这块 GPU 画不了蒙皮时（见 load.js canSkin）带骨骼的本体不加载，退回程序拼的人
export function loadArt({ skinning = true, list = catalog.assets || [], read } = {}) {
  if (!list.length) return null;
  const fetchBytes = read || ((url) => fetch(url).then((r) => {
    if (r.ok === false) throw new Error(`读取失败 ${r.status || ''}`);
    return r.arrayBuffer();
  }));
  return Promise.all(list.map(async (entry) => {
    const key = keyOf(entry.slot, entry.id);
    if (entry.skinned && !skinning) {
      artStatus.skipped.push(key);
      return;
    }
    try {
      const bytes = await fetchBytes(urlOf(entry));
      await addArtFromBytes(entry.slot, entry.id, bytes);
      artStatus.loaded.push(key);
    } catch (e) {
      // 一个模型坏了不影响开游戏：这一件退回程序拼的
      artStatus.failed.push(key);
      console.warn('美术模型加载失败，改用程序模型：' + key, e);
    }
  })).then(() => artStatus);
}
