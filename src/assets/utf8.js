// UTF-8 解码。读 glb 里的 JSON 要用；微信小游戏老版本基础库没有 TextDecoder，three 的 GLTFLoader 又直接 new 它，
// 所以没有的时候补一个只会解 UTF-8 的（installTextDecoder）
export function decodeUtf8(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input.buffer || input, input.byteOffset || 0, input.byteLength);
  let out = '';
  let chunk = [];
  for (let i = 0; i < b.length;) {
    let c = b[i++];
    if (c >= 0x80) {
      if (c >= 0xf0) {
        c = ((c & 0x07) << 18) | ((b[i++] & 0x3f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
      } else if (c >= 0xe0) {
        c = ((c & 0x0f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f);
      } else if (c >= 0xc0) {
        c = ((c & 0x1f) << 6) | (b[i++] & 0x3f);
      } else {
        c = 0xfffd;
      }
    }
    if (c > 0xffff) {
      c -= 0x10000;
      chunk.push(0xd800 + (c >> 10), 0xdc00 + (c & 0x3ff));
    } else {
      chunk.push(c);
    }
    if (chunk.length > 8000) {
      out += String.fromCharCode.apply(null, chunk);
      chunk = [];
    }
  }
  return out + String.fromCharCode.apply(null, chunk);
}

class Utf8Decoder {
  decode(input) {
    return input ? decodeUtf8(input) : '';
  }
}

export function installTextDecoder(scope = globalThis) {
  if (typeof scope.TextDecoder === 'undefined') scope.TextDecoder = Utf8Decoder;
}

export const textOf = (bytes) => (typeof TextDecoder !== 'undefined' ? new TextDecoder().decode(bytes) : decodeUtf8(bytes));
