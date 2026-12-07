// 在 Node 里用 three 的 GLTFExporter 导出 glb（生成美术模板、测试里造模型用）。
// GLTFExporter 要浏览器的 FileReader，Node 有 Blob 没有 FileReader，补一个最小的。不导出贴图（Node 里没有画布）
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

class FileReaderShim {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((b) => {
      this.result = b;
      this.onloadend?.();
    });
  }

  readAsDataURL(blob) {
    blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,` + Buffer.from(b).toString('base64');
      this.onloadend?.();
    });
  }
}

export async function exportGlb(object, options = {}) {
  if (typeof globalThis.FileReader === 'undefined') globalThis.FileReader = FileReaderShim;
  const out = await new GLTFExporter().parseAsync(object, { binary: true, onlyVisible: true, ...options });
  return new Uint8Array(out);
}

// glb 拆开 / 拼回（测试里往文件里塞贴图、改名字用）
export function splitGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let json = null;
  let bin = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const len = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(Buffer.from(body).toString('utf8'));
    else if (type === 0x004e4942) bin = body;
    at += 8 + len;
  }
  return { json, bin };
}

const pad4 = (n) => (n + 3) & ~3;
export function joinGlb(json, bin) {
  if (json.buffers?.[0]) json.buffers[0].byteLength = bin.byteLength;
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jl = pad4(text.length);
  const bl = pad4(bin.byteLength);
  const total = 12 + 8 + jl + (bin.byteLength ? 8 + bl : 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  v.setUint32(12, jl, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20);
  out.fill(0x20, 20 + text.length, 20 + jl);
  if (bin.byteLength) {
    v.setUint32(20 + jl, bl, true);
    v.setUint32(24 + jl, 0x004e4942, true);
    out.set(bin, 28 + jl);
  }
  return out;
}

// 往 glb 里追加一段数据（图片），返回 bufferView 编号
export function appendView(json, bin, data) {
  const offset = pad4(bin.byteLength);
  const next = new Uint8Array(offset + data.byteLength);
  next.set(bin, 0);
  next.set(data, offset);
  json.bufferViews = json.bufferViews || [];
  json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength });
  return { bin: next, view: json.bufferViews.length - 1 };
}
