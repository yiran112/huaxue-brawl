// 读 glb：three 的 GLTFLoader 加上两处适配，网页版（three r170）和微信版（three r162 + WebGL1）走同一套代码。
// 1. 贴图：GLTFLoader 默认用 Blob + URL.createObjectURL 解码 glb 里的图片，微信小游戏没有这两样。
//    这里换成自己的贴图插件：网页用 Blob 地址给 <img>，微信先写成临时文件再给 wx.createImage。
// 2. 蒙皮：r162 的蒙皮着色器用了 WebGL2 才有的 texelFetch，微信版的 WebGL1 上编译不过。
//    改成 texture2D 按固定 16×16 的骨骼贴图取（最多 64 根骨骼），两个版本、两种上下文画出来一样。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installTextDecoder } from './utf8.js';

const scope = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;

// ---------- 蒙皮兼容 ----------
export const BONE_TEX = 16;
const SKIN_GLSL = `
#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		float j = i * 4.0;
		float y = floor( j / ${BONE_TEX}.0 );
		float x = j - y * ${BONE_TEX}.0;
		float v = ( y + 0.5 ) / ${BONE_TEX}.0;
		vec4 v1 = texture2D( boneTexture, vec2( ( x + 0.5 ) / ${BONE_TEX}.0, v ) );
		vec4 v2 = texture2D( boneTexture, vec2( ( x + 1.5 ) / ${BONE_TEX}.0, v ) );
		vec4 v3 = texture2D( boneTexture, vec2( ( x + 2.5 ) / ${BONE_TEX}.0, v ) );
		vec4 v4 = texture2D( boneTexture, vec2( ( x + 3.5 ) / ${BONE_TEX}.0, v ) );
		return mat4( v1, v2, v3, v4 );
	}
#endif
`;
let skinningPatched = false;
export function installSkinningCompat() {
  if (skinningPatched) return true;
  const CK = THREE.ShaderChunk;
  if (typeof CK.skinning_pars_vertex !== 'string' || !CK.skinning_pars_vertex.includes('getBoneMatrix')) return false;
  CK.skinning_pars_vertex = SKIN_GLSL;
  const plain = THREE.Skeleton.prototype.computeBoneTexture;
  THREE.Skeleton.prototype.computeBoneTexture = function computeBoneTexture() {
    if (this.bones.length * 4 > BONE_TEX * BONE_TEX) {
      console.warn(`骨骼 ${this.bones.length} 根，超过 ${(BONE_TEX * BONE_TEX) / 4} 根的上限`);
      return plain.call(this);
    }
    const boneMatrices = new Float32Array(BONE_TEX * BONE_TEX * 4);
    boneMatrices.set(this.boneMatrices);
    const boneTexture = new THREE.DataTexture(boneMatrices, BONE_TEX, BONE_TEX, THREE.RGBAFormat, THREE.FloatType);
    boneTexture.needsUpdate = true;
    this.boneMatrices = boneMatrices;
    this.boneTexture = boneTexture;
    return this;
  };
  skinningPatched = true;
  return true;
}
installSkinningCompat();

// 这块 GPU 能不能画蒙皮：骨骼矩阵放在浮点贴图里、在顶点着色器里读
export function canSkin(gl) {
  if (!gl) return false;
  if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) return true;
  try {
    return gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 0 && !!gl.getExtension('OES_texture_float');
  } catch {
    return false;
  }
}

// ---------- 贴图 ----------
const FILTERS = {
  9728: THREE.NearestFilter, 9729: THREE.LinearFilter, 9984: THREE.NearestMipmapNearestFilter,
  9985: THREE.LinearMipmapNearestFilter, 9986: THREE.NearestMipmapLinearFilter, 9987: THREE.LinearMipmapLinearFilter,
};
const WRAPS = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };

// 图片字节 → 图片对象（能当贴图，也能画到 2D 画布上取像素）。key 用来给微信的临时文件起名：
// 同一张图每次启动写到同一个文件，不会越存越多
export function decodeImage(bytes, mime, key = 'img') {
  const wxApi = scope.wx;
  if (wxApi && typeof wxApi.getFileSystemManager === 'function' && typeof wxApi.createImage === 'function') {
    const fs = wxApi.getFileSystemManager();
    const safe = String(key).replace(/[^\w-]/g, '_');
    const path = `${wxApi.env.USER_DATA_PATH}/art-${safe}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`;
    const data = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
    return new Promise((resolve, reject) => {
      fs.writeFile({
        filePath: path,
        data,
        success: () => {
          const img = wxApi.createImage();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('贴图解码失败：' + key));
          img.src = path;
        },
        fail: (e) => reject(new Error('贴图写入临时文件失败：' + (e?.errMsg || key))),
      });
    });
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'image/png' }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('贴图解码失败：' + key));
    };
    img.src = url;
  });
}

// GLTFLoader 插件：所有贴图都走 decodeImage
class ArtTextures {
  constructor(parser, key, decode) {
    this.name = 'HUAXUE_art_textures';
    this.parser = parser;
    this.key = key;
    this.decode = decode;
  }

  loadTexture(index) {
    const { parser } = this;
    const json = parser.json;
    const def = json.textures[index];
    if (def.source === undefined) return null;
    const img = json.images[def.source];
    if (img.bufferView === undefined) return Promise.reject(new Error('贴图必须打包在 glb 里'));
    return parser.getDependency('bufferView', img.bufferView)
      .then((buf) => this.decode(new Uint8Array(buf), img.mimeType, `${this.key}-${def.source}`))
      .then((image) => {
        const tex = new THREE.Texture(image);
        tex.flipY = false;
        tex.name = def.name || img.name || '';
        const s = (json.samplers || [])[def.sampler] || {};
        tex.magFilter = FILTERS[s.magFilter] || THREE.LinearFilter;
        tex.minFilter = FILTERS[s.minFilter] || THREE.LinearMipmapLinearFilter;
        tex.wrapS = WRAPS[s.wrapS] || THREE.RepeatWrapping;
        tex.wrapT = WRAPS[s.wrapT] || THREE.RepeatWrapping;
        tex.needsUpdate = true;
        parser.associations.set(tex, { textures: index });
        return tex;
      });
  }
}

// glb 字节 → GLTFLoader 的结果（{ scene, ... }）。decode 可换（测试里不解图）
export function parseGlb(buffer, { key = 'asset', decode = decodeImage } = {}) {
  installTextDecoder(scope);
  const loader = new GLTFLoader();
  loader.register((parser) => new ArtTextures(parser, key, decode));
  const ab = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  return new Promise((resolve, reject) => loader.parse(ab, '', resolve, (e) => reject(e instanceof Error ? e : new Error(String(e?.message || e)))));
}

// 图片 → 像素（RGBA 字节）。烘色板要用；网页和微信都是 2D 画布（微信版的 document 是适配层，createElement 出来的是 wx 画布）
export function readPixels(image) {
  const w = image.width;
  const h = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  return { data, width: w, height: h };
}
