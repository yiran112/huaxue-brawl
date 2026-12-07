// 美术模型打包：npm run art
// 扫 art/models/<槽位>/<编号>[-备注].glb → 按规范检查 → gltfpack 压缩 → public/models/<槽位>/<编号>.glb，
// 再把清单写进 src/assets/catalog.js（游戏启动时按它加载）。规范见 docs/美术资源规范.md、src/assets/spec.js。
//
//   npm run art              打包
//   npm run art -- --check   只检查不写文件
//
// 有错的文件不收（游戏里那一件继续用程序拼的），脚本最后以非 0 退出，方便发现。
// 改完记得重新打包网页版 / 微信版（npm run build、npm run build:wechat）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pack } from 'gltfpack';
import { SLOTS, parseAssetPath } from '../src/assets/spec.js';
import { validateGlb, formatReport } from '../src/assets/validate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULTS = {
  src: path.join(ROOT, 'art', 'models'),
  out: path.join(ROOT, 'public', 'models'),
  catalog: path.join(ROOT, 'src', 'assets', 'catalog.js'),
};

// gltfpack 参数：
// -kn / -km / -ke：保留有名字的节点、材质名、自定义属性（关节、标记、tint_ 材质、姿态参数都靠名字和属性认）
// -vtf：UV 用浮点（量化 UV 要靠 KHR_texture_transform 还原，色板烘焙按原始 UV 取色，不能量化）
// 不加 -c：meshopt 压缩要额外的解码器，微信版不带；顶点量化（KHR_mesh_quantization）three 原生支持
export const PACK_ARGS = ['-kn', '-km', '-ke', '-vtf'];

export async function gltfpack(bytes, args = PACK_ARGS) {
  let out = null;
  await pack(['-i', 'in.glb', '-o', 'out.glb', ...args], {
    read: (p) => {
      if (p === 'in.glb') return bytes;
      throw new Error('gltfpack 要读外部文件 ' + p + '：请导出成单个 .glb');
    },
    write: (p, data) => {
      if (p === 'out.glb') out = new Uint8Array(data);
    },
  });
  if (!out) throw new Error('gltfpack 没有输出');
  return out;
}

const kb = (n) => (n / 1024).toFixed(1) + ' KB';

// 扫源目录：[{ slot, id, file, rel }]；文件名不对的记进 problems
export function scan(src) {
  const found = [];
  const problems = [];
  if (!fs.existsSync(src)) return { found, problems };
  for (const slot of fs.readdirSync(src)) {
    const dir = path.join(src, slot);
    if (!fs.statSync(dir).isDirectory()) continue;
    if (!SLOTS[slot]) {
      problems.push(`${slot}/：不认识的槽位文件夹，只能是 ${Object.keys(SLOTS).join('、')}`);
      continue;
    }
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (!fs.statSync(file).isFile()) continue;
      if (/\.(gltf|bin)$/i.test(name)) {
        problems.push(`${slot}/${name}：请导出成单个 .glb（glTF 二进制），不要 .gltf + .bin`);
        continue;
      }
      if (!/\.glb$/i.test(name)) continue;
      const hit = parseAssetPath(`${slot}/${name}`);
      if (hit.unknown) {
        problems.push(`${slot}/${name}：编号“${hit.id}”不对，这个槽位的编号是 ${SLOTS[slot].ids.join('、')}`);
        continue;
      }
      found.push({ slot, id: hit.id, file, rel: `${slot}/${name}` });
    }
  }
  // 同一个编号放了两个文件
  const seen = new Map();
  for (const f of found) {
    const k = f.slot + '/' + f.id;
    if (seen.has(k)) problems.push(`${f.rel} 和 ${seen.get(k)} 是同一个编号，只能留一个`);
    else seen.set(k, f.rel);
  }
  const dup = new Set(problems.filter((p) => p.includes('同一个编号')).map((p) => p.split(' ')[0]));
  return { found: found.filter((f) => !dup.has(f.rel)), problems };
}

export function writeCatalog(file, assets) {
  const body = JSON.stringify({ version: 1, assets }, null, 2);
  const text = '// 由 npm run art 生成，不要手改：游戏里有哪些美术模型（public/models/ 下面的文件）。\n' +
    '// assets 为空时游戏完全用程序拼的模型，启动流程和原来一样\n' +
    `export default ${body};\n`;
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (old.replace(/\r\n/g, '\n') !== text) fs.writeFileSync(file, text);
}

export async function buildArt({ src = DEFAULTS.src, out = DEFAULTS.out, catalog = DEFAULTS.catalog, check = false, log = console.log } = {}) {
  const { found, problems } = scan(src);
  const results = [];
  let errors = problems.length;
  for (const p of problems) log('✗ ' + p);
  if (!found.length && !problems.length) log(`${path.relative(ROOT, src) || src} 里还没有模型：游戏全部用程序拼的模型`);

  for (const f of found) {
    const raw = new Uint8Array(fs.readFileSync(f.file));
    const first = validateGlb(raw, f.slot, f.id, { size: false });
    if (!first.ok) {
      errors++;
      log(`✗ ${f.rel}\n${formatReport(first)}`);
      continue;
    }
    let packed;
    try {
      packed = await gltfpack(raw);
    } catch (e) {
      errors++;
      log(`✗ ${f.rel}：压缩失败\n  ${String(e.message || e).trim().split('\n').join('\n  ')}`);
      continue;
    }
    const report = validateGlb(packed, f.slot, f.id);
    // 源文件上的提醒（比如没用的贴图）压缩后可能看不出来了：两份合起来
    for (const w of first.warnings) if (!report.warnings.includes(w)) report.warnings.push(w);
    for (const n of first.notes) if (!report.notes.includes(n)) report.notes.push(n);
    if (!report.ok) {
      errors++;
      log(`✗ ${f.rel}\n${formatReport(report)}`);
      continue;
    }
    log(`${report.warnings.length ? '!' : '✓'} ${f.rel}  ${kb(raw.byteLength)} → ${kb(packed.byteLength)}\n${formatReport(report)}`);
    results.push({ ...f, packed, report });
  }

  const assets = results
    .map((r) => ({ slot: r.slot, id: r.id, file: `${r.slot}/${r.id}.glb`, bytes: r.packed.byteLength, skinned: r.report.stats.skinned }))
    .sort((a, b) => (a.slot + '/' + a.id).localeCompare(b.slot + '/' + b.id));
  if (!check) {
    // 写新的，删掉已经没有源文件的旧输出
    const keep = new Set();
    for (const r of results) {
      const dest = path.join(out, r.slot, r.id + '.glb');
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, r.packed);
      keep.add(path.resolve(dest));
    }
    if (fs.existsSync(out)) {
      for (const slot of fs.readdirSync(out)) {
        const dir = path.join(out, slot);
        if (!fs.statSync(dir).isDirectory()) continue;
        for (const name of fs.readdirSync(dir)) {
          const file = path.resolve(dir, name);
          if (/\.glb$/i.test(name) && !keep.has(file)) {
            fs.rmSync(file);
            log(`- 删掉没有源文件的 ${slot}/${name}`);
          }
        }
        if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
      }
      if (!fs.readdirSync(out).length) fs.rmdirSync(out);
    }
    writeCatalog(catalog, assets);
  }
  const total = assets.reduce((n, a) => n + a.bytes, 0);
  log(`\n${check ? '检查' : '打包'}完成：${assets.length} 个模型（${kb(total)}）` + (errors ? `，${errors} 个有错没收` : ''));
  return { assets, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes('--check');
  buildArt({ check }).then(({ errors }) => {
    if (errors) process.exitCode = 1;
  }, (e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
