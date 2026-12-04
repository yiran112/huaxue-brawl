// 美术风格实验：“潮流卡通”（亮面卡通着色 + 粗描边 + 糖果色 + 雪地上的亮面颜料）。
// 默认关，完全不影响原来的画面：网址带 ?style=pop 才打开（启动时读一次），控制台 game.setArtStyle('pop' | null) 会带上 / 去掉参数重新加载页面。
// 为什么必须重新加载：卡通着色是改 three 的公共着色器片段做的，而 three 按材质参数缓存编好的着色器程序，
// 中途改片段不会重编，已经编好的材质还是老样子；启动前改好，所有材质第一次编译时就是新的。
//
// 这一版只做“画法”这一层（不动角色造型、赛道、界面），全部在材质 / 几何体层面做，没有任何全屏后期：
// 1. 卡通着色：阳光分成三档明暗（亮 / 中 / 暗，边界干脆），人和道具加一个干净的白色高光点、一圈带天色的轮廓光，固有色更饱和；
// 2. 描边：人、装备、缆车、拱门这些加一圈深色描边（反面外扩的外壳，每个零件多画一次）；
// 3. 配色：四套场景的天空、雾、灯光、岩石、树换成更亮更纯的糖果色（直接改 THEMES，赛道建出来就是新颜色）；
// 4. 颜料：滑痕换成每人自己颜色的亮面颜料带；落地、被炸、被打中时地上溅一摊颜料、飞出颜料滴，颜料边缘有湿亮的高光。
// 网页版（three r170）和微信版（three r162，WebGL1）都只用两边一模一样的片段写法（见 look.js 的做法），
// 改的那一句找不到就不改（退回原来的样子），不会编译失败。
import * as THREE from 'three';
// 必须先让 look.js 把它那几处公共片段改完，这里接着在它的基础上改；顺序反了 look.js 找不到要替换的句子，会悄悄不改
import './look.js';
import { THEMES } from './config.js';
import { COL } from './fx.js';

// ---------- 开关 ----------
function readStyle() {
  try {
    return new URLSearchParams(location.search).get('style') === 'pop' ? 'pop' : null;
  } catch {
    return null; // 微信小游戏里没有网址，永远是原版
  }
}
export const ART_STYLE = readStyle();
const ON = ART_STYLE === 'pop';

// 控制台切换：'pop' 打开，null 关掉。着色器片段只在启动时改，所以换风格要带着参数重新加载
export function setArtStyle(name) {
  try {
    const u = new URL(location.href);
    if (name === 'pop') u.searchParams.set('style', 'pop');
    else u.searchParams.delete('style');
    if (u.href !== location.href) location.href = u.href;
    return name === 'pop' ? 'pop' : null;
  } catch {
    console.warn('这个环境里不能切换美术风格');
    return ART_STYLE;
  }
}

// 自己的随机数（固定种子）：不能用 Math.random——开关风格前后同一局比赛要一模一样（对比截图），
// 这里多抽一次随机数，后面整局的道具、机器人决策就全变了
let seed = 0x2f6b1a3d;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// three 给每个新建的材质、几何体、物体取 uuid 时也调 Math.random。这里新建的描边、颜料、溅射斑在原版里没有，
// 建的时候临时换成自己的随机数，游戏本身抽到的随机数序列和原版一模一样（同一个种子开关风格，赛道、机器人完全相同）
function quiet(fn) {
  const r = Math.random;
  Math.random = rnd;
  try {
    return fn();
  } finally {
    Math.random = r;
  }
}

const CK = THREE.ShaderChunk;
const failed = [];
function patch(name, find, replace) {
  const src = CK[name];
  if (typeof src !== 'string' || !src.includes(find)) {
    failed.push(name);
    return false;
  }
  CK[name] = src.replace(find, replace);
  return true;
}

// ---------- 调色 ----------
// 场景换成糖果色：天更蓝更透、影子是透亮的蓝紫而不是灰，岩石偏珊瑚粉、树偏青绿（和粉色岩石互补），
// 雪还是白的——白雪是颜料最好的底色，颜料和人在上面才跳得出来。
// popGlow：颜料自己发多少光（夜里像荧光漆，白天 0）；inkFog：描边在雾里淡得慢一点（见 OUTLINE）
const POP_THEMES = {
  day: {
    skyTop: 0x1b74ff, skyHor: 0xa9e6ff, fog: 0xc2e9ff,
    sunColor: 0xfff4dc, sunInt: 5.2, hemiSky: 0x7f9cff, hemiGround: 0xc7d0ff, hemiInt: 2.05,
    rock: 0xf79a88, rock2: 0xe2708f, tree: 0x0f9a82, tree2: 0x22bf92, trunk: 0x7a3f2a,
    popGlow: 0,
  },
  sunset: {
    skyTop: 0x4b3fd0, skyHor: 0xffb08a, fog: 0xffcdb8,
    sunColor: 0xffa65a, sunInt: 4.8, hemiSky: 0x8f84ff, hemiGround: 0xffd8c4, hemiInt: 1.7,
    rock: 0xff7a5a, rock2: 0xd2506a, tree: 0x14806e, tree2: 0x22a07a, trunk: 0x6b3426,
    cloud: 0xffd2c0, popGlow: 0.05,
  },
  storm: {
    skyTop: 0x7f8fe6, skyHor: 0xd9e2ff, fog: 0xcfd8f6,
    hemiSky: 0xaab8ff, hemiGround: 0xe4e8ff,
    rock: 0x8d6ad6, rock2: 0x6c4fb4, tree: 0x1a7486, tree2: 0x23949a,
    popGlow: 0.05,
  },
  night: {
    skyTop: 0x070a33, skyHor: 0x2a2f8f, fog: 0x1d2366,
    sunColor: 0xc4ccff, hemiSky: 0x5866e8, hemiGround: 0x4a58a8, hemiInt: 1.9,
    rock: 0x4f3e9c, rock2: 0x3a2c7a, tree: 0x0d5266, tree2: 0x137078, trunk: 0x2e2234,
    cloud: 0x26306e, popGlow: 0.6,
  },
};

// 颜料只用这八种（同一套游戏里颜料颜色是挑好的一组，不是角色衣服上随便什么颜色）：衣服的颜色按色相吸到最近的那一种
const INKS = [0xff2e8a, 0xff6a1a, 0xffcf1a, 0x9be81f, 0x19dc7c, 0x18c8ff, 0x3f63ff, 0xa64dff];
const TEAM_INK = [0xff4632, 0x2f8bff]; // 团队赛：红队 / 蓝队（和队旗、界面上的队伍颜色同一个方向，更亮更纯）
const _hsl = {};
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const inkHue = INKS.map((h) => new THREE.Color(h).getHSL({}).h);
function inkFor(look, team) {
  if (team === 0 || team === 1) return TEAM_INK[team];
  // 衣服是白 / 灰 / 黑的（不饱和）就看条纹，再不行看裤子
  for (const k of ['jacket', 'stripe', 'pants', 'hatColor']) {
    const v = look && look[k];
    if (v === undefined) continue;
    _c.set(v).getHSL(_hsl);
    if (_hsl.s < 0.3 || _hsl.l < 0.12 || _hsl.l > 0.9) continue;
    let best = 0;
    let bd = 9;
    for (let i = 0; i < INKS.length; i++) {
      const d = Math.min(Math.abs(_hsl.h - inkHue[i]), 1 - Math.abs(_hsl.h - inkHue[i]));
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return INKS[best];
  }
  return INKS[(((look && look.skin) | 0) * 3) % INKS.length];
}

// ---------- 卡通着色（公共片段） ----------
// 归类靠 three 自己就有的宏，不用给任何材质加东西（角色零件照样能按关节合并，见 gearParts.js compactRig）：
// POP_ACTOR：平滑着色、不是实例化的东西（人、装备、道具、动物）——要高光和轮廓光；颜料材质自己 #define POP_GLOSS 也算进来
// POP_GROUND：look.js 里关了轮廓光、又受雾影响的，就是地形（云也关了轮廓光，但不受雾）——明暗分档放宽一点，坡面起伏是一块块干脆的明暗
const F = (x) => x.toFixed(4);
const SAT_ACTOR = 1.28; // 人和道具的固有色饱和度乘多少（线性空间里算）
const SAT_WORLD = 1.12; // 树、石头、云
const SPEC = 0.85; // 高光点往白色里混多少（色调映射之后，1 = 正中心纯白）
const RIM = 0.3; // 天色轮廓光强度
const POP_PARS = `
#if ( !defined( USE_INSTANCING ) && !defined( FLAT_SHADED ) && !defined( LOOK_NO_RIM ) ) || defined( POP_GLOSS )
	#define POP_ACTOR
#endif
#if defined( LOOK_NO_RIM ) && defined( USE_FOG ) && !defined( POP_GLOSS )
	#define POP_GROUND
#endif
// 阳光分三档：背光（只剩天光）、侧光（0.36）、迎光（满）。过渡只有 0.08 宽，边界干脆又不至于锯齿
float popBand( float nl ) {
	#ifdef POP_GROUND
		return 0.4 * smoothstep( -0.1, 0.02, nl ) + 0.6 * smoothstep( 0.14, 0.26, nl );
	#else
		return 0.36 * smoothstep( -0.1, -0.02, nl ) + 0.64 * smoothstep( 0.24, 0.32, nl );
	#endif
}
// 高光不直接加进光照里：色调映射是保色相的（按最亮的通道整体缩放），加在前面的话蓝衣服上的高光被压成浅蓝、不是白的。
// 记在这个变量里，色调映射之后再往白色里混（见下面 tonemapping_fragment 末尾），高光点、颜料上的亮条就是干净的白；
// 亮度按这盏灯有多亮给（夜里的月光下高光弱一些，树荫里没有）
float popSpecOut = 0.0;
// 颜料上的高光只留在边上隆起的地方（颜料材质里按离边缘多近设，见 PAINT_FS_SHAPE）：
// 平的中间要是也反太阳，迎着光看过去整条颜料带被冲成一片浅色，看不出是什么颜色的漆
float popEdgeK = 1.0;
float popLineK = 0.0; // 颜料上那条湿亮高光的形状（颜料材质里算），在这里乘上阳光（含阴影）：树荫里的颜料不发亮
float popLightK( vec3 c ) { return saturate( dot( c, vec3( 0.3, 0.59, 0.11 ) ) * 0.3 ); }
vec3 popSaturate( vec3 c, float k ) {
	return max( mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, k ), 0.0 );
}
`;
const POP_DIRECT = `float dotNL = popBand( dot( geometryNormal, directLight.direction ) );`;
// 高光：Blinn 半角向量，过阈值就是一个边缘干脆的白点（塑料、橡胶、亮面布料那种），底下垫一层很淡的宽光泽；只出现在迎光那档里
const POP_SPEC_GLSL = `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	#ifdef POP_ACTOR
	{
		vec3 popH = normalize( directLight.direction + geometryViewDir );
		float popNH = saturate( dot( geometryNormal, popH ) );
		#ifdef POP_PAINT
			float popSpot = smoothstep( 0.92, 0.96, popNH ) * 1.5 * popEdgeK;
		#else
			float popSpot = smoothstep( 0.955, 0.975, popNH );
		#endif
		float popSheen = pow( popNH, 18.0 ) * 0.12;
		reflectedLight.directDiffuse += directLight.color * ( popSheen * dotNL ) * RECIPROCAL_PI;
		popSpecOut += popSpot * dotNL * popLightK( directLight.color ) * ${F(SPEC)};
		#ifdef POP_PAINT
			popSpecOut += popLineK * popLightK( directLight.color );
		#endif
	}
	#endif`;
// 影子里的颜色再纯一点：卡通画里暗部是带颜色的，不是往灰里压
const POP_INDIRECT = `reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( popSaturate( material.diffuseColor, 1.12 ) );`;
// 天色轮廓光：人和道具的边缘镶一圈干脆的亮边，颜色取天光（白天偏蓝、黄昏偏紫、夜里偏靛），朝上的边亮、朝下的边弱
const POP_RIM_GLSL = `
#if defined( POP_ACTOR ) && !defined( POP_PAINT ) && ( defined( LAMBERT ) || defined( PHONG ) || defined( STANDARD ) )
	{
		float popNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 popUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
		float popRim = smoothstep( 0.58, 0.68, 1.0 - popNV ) * ( 0.3 + 0.7 * saturate( dot( geometryNormal, popUp ) + 0.35 ) );
		vec3 popRimCol = vec3( 0.6, 0.7, 1.0 );
		#if NUM_HEMI_LIGHTS > 0
			popRimCol = hemisphereLights[ 0 ].skyColor;
		#endif
		reflectedLight.directDiffuse += popRim * popRimCol * mix( material.diffuseColor, vec3( 1.0 ), 0.5 ) * ${F(RIM)};
	}
#endif
`;
if (ON) {
  for (const k in POP_THEMES) if (THEMES[k]) Object.assign(THEMES[k], POP_THEMES[k]);
  const L = 'lights_lambert_pars_fragment';
  if (typeof CK[L] === 'string') CK[L] = POP_PARS + CK[L];
  patch(L, 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', POP_DIRECT);
  patch(L, 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', POP_SPEC_GLSL);
  patch(L, 'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', POP_INDIRECT);
  patch(
    'lights_lambert_fragment',
    'material.diffuseColor = diffuseColor.rgb;',
    `material.diffuseColor = diffuseColor.rgb;
	#ifdef POP_ACTOR
		material.diffuseColor = popSaturate( material.diffuseColor, ${F(SAT_ACTOR)} );
	#elif !defined( POP_GROUND )
		material.diffuseColor = popSaturate( material.diffuseColor, ${F(SAT_WORLD)} );
	#endif`,
  );
  if (typeof CK.lights_fragment_end === 'string') CK.lights_fragment_end += POP_RIM_GLSL;
  if (typeof CK.tonemapping_fragment === 'string') {
    CK.tonemapping_fragment += `
#if defined( LAMBERT ) && defined( POP_ACTOR )
	gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0 ), saturate( popSpecOut ) );
#endif
`;
  }
  if (failed.length) console.warn('潮流卡通：这些着色器片段对不上，没改：', failed.join(', '));
}

// ---------- 描边 ----------
// 反面外扩的外壳：同一份顶点（直接共用原来的 position 和索引，不多传一份），法线换成“同一位置的法线取平均”
// （方块、硬边零件的角上原来每个面一根法线，各自外扩会裂开缝，平均以后外壳是闭合的），只画背面，往外推几像素。
// 宽度按屏幕算（900 像素高的屏幕上约 2.6 像素），离远了收细一点（远处的小人不会糊成一团黑）；颜色是这个零件自己的颜色压得很暗、
// 再偏一点靛蓝——比纯黑柔和，红衣服是深红边、蓝衣服是深蓝边。
// 用 ShaderMaterial：远处替身烘焙（gearParts.js bakeStandIn）只收有 color 的普通材质，描边不会被烤进替身
const INK_VS = `
#include <common>
#include <fog_pars_vertex>
uniform float inkPx;
varying vec3 vInk;
void main() {
	#ifdef USE_INSTANCING
		vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
		vec3 n = normalMatrix * ( mat3( instanceMatrix ) * normal );
	#else
		vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
		vec3 n = normalMatrix * normal;
	#endif
	n = normalize( n );
	float z = max( - mvPosition.z, 0.1 );
	float px = inkPx * mix( 1.0, 0.6, smoothstep( 14.0, 60.0, z ) );
	mvPosition.xyz += n * min( px * z * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * 900.0 ), 0.3 );
	gl_Position = projectionMatrix * mvPosition;
	#ifdef USE_COLOR
		vInk = color;
	#else
		vInk = vec3( 0.5 );
	#endif
	#include <fog_vertex>
}`;
const INK_FS = `
#include <common>
#include <fog_pars_fragment>
varying vec3 vInk;
void main() {
	gl_FragColor = vec4( vInk * 0.2 + vec3( 0.03, 0.024, 0.07 ), 1.0 );
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;
function inkMaterial(px) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { inkPx: { value: px } }]),
    vertexShader: INK_VS,
    fragmentShader: INK_FS,
    side: THREE.BackSide,
    vertexColors: true,
    fog: true,
  });
}
let INK_ACTOR = null; // 人身上的（粗一点）
let INK_PROP = null; // 道具、缆车、拱门（细一点）；两个材质共用一个着色器程序

const INKED = new WeakSet(); // 已经加过描边的网格（不用 userData：零件合并会跳过 userData 不空的网格）
const inkGeos = new WeakMap(); // 原几何体 -> { 材质 -> 描边几何体 }
const plainCompile = THREE.Material.prototype.onBeforeCompile;
const _box = new THREE.Box3();

function inkGeometry(src, mat) {
  let byMat = inkGeos.get(src);
  if (!byMat) {
    byMat = new Map();
    inkGeos.set(src, byMat);
    // 原几何体释放时描边那份跟着释放（替身重烤、换装重拼时原来的几何体会被释放）
    src.addEventListener('dispose', () => {
      for (const g of byMat.values()) g.dispose();
      byMat.clear();
    });
  }
  const key = mat.uuid;
  let g = byMat.get(key);
  if (g) return g;
  const pos = src.attributes.position;
  const nor = src.attributes.normal;
  const n = pos.count;
  // 同一位置的法线加起来取平均（位置按 0.1 毫米取整对齐）
  const slot = new Map();
  const ids = new Int32Array(n);
  const sum = [];
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let s = slot.get(k);
    if (s === undefined) {
      s = sum.length / 3;
      slot.set(k, s);
      sum.push(0, 0, 0);
    }
    ids[i] = s;
    sum[s * 3] += nor.getX(i);
    sum[s * 3 + 1] += nor.getY(i);
    sum[s * 3 + 2] += nor.getZ(i);
  }
  const sn = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const vc = mat.vertexColors ? src.attributes.color : null;
  const base = mat.color || _c2.set(0x808080);
  for (let i = 0; i < n; i++) {
    const s = ids[i] * 3;
    const l = Math.hypot(sum[s], sum[s + 1], sum[s + 2]) || 1;
    sn[i * 3] = sum[s] / l;
    sn[i * 3 + 1] = sum[s + 1] / l;
    sn[i * 3 + 2] = sum[s + 2] / l;
    col[i * 3] = base.r * (vc ? vc.getX(i) : 1);
    col[i * 3 + 1] = base.g * (vc ? vc.getY(i) : 1);
    col[i * 3 + 2] = base.b * (vc ? vc.getZ(i) : 1);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', pos);
  g.setAttribute('normal', new THREE.BufferAttribute(sn, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (src.index) g.setIndex(src.index);
  g.setDrawRange(src.drawRange.start, src.drawRange.count);
  if (!src.boundingSphere) src.computeBoundingSphere();
  g.boundingSphere = src.boundingSphere.clone();
  g.boundingSphere.radius += 0.3; // 外壳比原来胖一点，别被视锥剔除早了
  byMat.set(key, g);
  return g;
}

// 能加描边的：普通的不透明受光照材质、单面、自己没改过着色器（地形、颜料都改过，不加）
function inkable(o, maxR) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || INKED.has(o)) return false;
  const m = o.material;
  if (!m || Array.isArray(m) || !(m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial)) return false;
  if (m.transparent || m.side !== THREE.FrontSide || !m.depthWrite || m.onBeforeCompile !== plainCompile) return false;
  const g = o.geometry;
  const p = g && g.attributes.position;
  if (!p || !g.attributes.normal || p.isInterleavedBufferAttribute || g.attributes.normal.isInterleavedBufferAttribute) return false;
  if (maxR) {
    if (!g.boundingSphere) g.computeBoundingSphere();
    o.getWorldScale(_v);
    if (g.boundingSphere.radius * Math.max(_v.x, _v.y, _v.z) > maxR) return false;
  }
  return true;
}
const _v = new THREE.Vector3();

// 给 root 下面所有能加描边的网格加上描边（描边挂成原网格的子物体：跟着动、跟着显隐）
export function inkTree(root, prop = false, maxR = 0) {
  if (!ON || !root) return 0;
  INK_ACTOR ??= inkMaterial(3.0);
  INK_PROP ??= inkMaterial(2.1);
  const list = [];
  root.traverse((o) => {
    if (inkable(o, maxR)) list.push(o);
  });
  for (const o of list) {
    INKED.add(o);
    const ink = new THREE.Mesh(inkGeometry(o.geometry, o.material), prop ? INK_PROP : INK_ACTOR);
    ink.castShadow = false;
    ink.receiveShadow = false;
    ink.raycast = () => {};
    ink.renderOrder = o.renderOrder;
    o.add(ink);
    // 是在画这一帧之前（three 已经算完所有物体的世界矩阵之后）加的：自己补算一次，不然这一帧描边画在原点上
    ink.updateMatrixWorld(true);
  }
  return list.length;
}

// ---------- 颜料（滑痕、溅射斑、颜料滴共用的着色片段） ----------
// 颜料是受光照的 Lambert：跟着场景明暗走、会落上树影，夜里自然变暗；再加一点自发光（popGlow，夜里像荧光漆）。
// 形状全在片元里算：边缘按世界坐标的噪声起伏（不像贴纸那样整齐），中间平、边上隆起——
// 把法线往边缘方向掰，卡通高光（见 POP_SPEC_GLSL 的 POP_PAINT）就落在迎光那一侧的边上，像湿漆的弯月面；
// 掠射角再反一点天色，远处的颜料带看着是亮的。
export const PAINT_UNIFORMS = {
  popTime: { value: 0 },
  popGlow: { value: 0 },
};
const NOISE_GLSL = `
float popHash( vec2 p ) { p = mod( p, 289.0 ); return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float popNoise( vec2 p ) {
	vec2 i = floor( p );
	vec2 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( popHash( i ), popHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( popHash( i + vec2( 0.0, 1.0 ) ), popHash( i + 1.0 ), f.x ), f.y );
}
`;
const PAINT_VS_PARS = `
uniform float popTime;
varying vec2 vPaintUv;
varying vec2 vPaintW;
varying float vPaintFade;
#ifdef POP_SPLAT
	attribute vec2 popSplat;
	varying float vPaintSeed;
	varying float vPaintGrow;
	varying vec3 vPaintT;
	varying vec3 vPaintB;
#endif
`;
const PAINT_VS_MAIN = `
	vPaintUv = uv;
	vec4 popWorld = modelMatrix * vec4( transformed, 1.0 );
	#ifdef POP_SPLAT
		popWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
		vPaintSeed = popSplat.x;
		// 溅开：0.12 秒里从三成大冲到 1.08 倍，再回落到原大；快干时（最后 3 秒）缩小消失
		float popAge = popTime - popSplat.y;
		float popG = popAge < 0.12 ? mix( 0.35, 1.08, popAge / 0.12 ) : mix( 1.08, 1.0, smoothstep( 0.12, 0.4, popAge ) );
		vPaintGrow = popG * ( 1.0 - smoothstep( ${F(26)}, ${F(29)}, popAge ) );
		vPaintT = normalize( ( modelViewMatrix * instanceMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
		vPaintB = normalize( ( modelViewMatrix * instanceMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
	#endif
	vPaintW = popWorld.xz;
`;
const PAINT_FS_PARS = `
uniform float popTime;
uniform float popGlow;
varying vec2 vPaintUv;
varying vec2 vPaintW;
varying float vPaintFade;
#ifdef POP_SPLAT
	varying float vPaintSeed;
	varying float vPaintGrow;
	varying vec3 vPaintT;
	varying vec3 vPaintB;
#endif
${NOISE_GLSL}
`;
// 算出 popR（0 = 颜料中心，1 = 边缘）和 popDir（从中心指向边缘的方向，用来掰法线），再按 popR 切出形状
const PAINT_FS_SHAPE = `
	float popR = 1.0;
	vec2 popDir = vec2( 1.0, 0.0 );
	#ifdef POP_TRAIL
	{
		// 滑痕：顶点透明度原来是 0~0.38（尾巴渐隐、腾空断开的地方是 0），这里换算成颜料带的宽窄——尾巴是收细，不是变淡
		float a = clamp( diffuseColor.a * 2.7, 0.0, 1.0 );
		float d = ( vPaintUv.x - 0.5 ) * 2.0;
		float edge = a * ( 0.55 + 0.36 * popNoise( vPaintW * 0.6 ) + 0.09 * popNoise( vPaintW * 3.1 ) );
		popR = abs( d ) / max( edge, 1e-3 );
		popDir = vec2( sign( d ), 0.0 );
		diffuseColor.a = 1.0;
	}
	#endif
	#ifdef POP_SPLAT
	{
		vec2 q = ( vPaintUv * 2.0 - 1.0 ) / max( vPaintGrow, 1e-3 );
		float s = vPaintSeed;
		float r = length( q );
		float ang = atan( q.y, q.x );
		// 主体：几层不同频率的起伏叠出来的不规则圆，再加几根溅出去的尖
		float rim = 0.5 + 0.06 * sin( ang * 5.0 + s * 40.0 ) + 0.045 * sin( ang * 8.0 + s * 71.0 ) + 0.03 * sin( ang * 13.0 + s * 13.0 );
		rim += 0.34 * pow( max( 0.0, sin( ang * 3.0 + s * 23.0 ) * sin( ang * 7.0 + s * 11.0 ) ), 5.0 );
		popR = r / rim;
		popDir = q / max( r, 1e-4 );
		// 周围甩出去的几颗小颜料点，各自是一个小圆顶
		for ( int k = 0; k < 7; k ++ ) {
			float fk = float( k );
			float a2 = s * 37.0 + fk * 0.9 + sin( fk * 3.7 + s * 9.0 ) * 0.6;
			float rr = 0.66 + 0.26 * fract( sin( fk * 12.9 + s * 78.2 ) * 437.5 );
			vec2 c = vec2( cos( a2 ), sin( a2 ) ) * rr;
			float sz = 0.03 + 0.055 * fract( sin( fk * 4.1 + s * 17.0 ) * 951.3 );
			vec2 dq = q - c;
			float dr = length( dq ) / sz;
			if ( dr < popR ) {
				popR = dr;
				popDir = dq / max( length( dq ), 1e-4 );
			}
		}
	}
	#endif
	#if __VERSION__ >= 300 || defined( GL_OES_standard_derivatives )
		float popAA = clamp( fwidth( popR ) * 1.2, 0.02, 0.4 );
	#else
		float popAA = 0.08;
	#endif
	float popBody = 1.0 - smoothstep( 1.0 - popAA, 1.0, popR );
	if ( popBody < 0.01 ) discard;
	diffuseColor.a *= popBody * vPaintFade;
	// 颜料的固有色压暗一半：太阳底下照满了会冲到色调映射的肩膀上被压淡（蓝漆变成浅紫），
	// 压下来颜色是浓的，白色高光在上面才亮得出来。边上一圈再深一点（颜料堆起来的厚边）
	diffuseColor.rgb *= 0.56 * mix( 1.04, 0.78, smoothstep( 0.55, 1.0, popR ) );
	float popSun = 0.0; // 颜料边缘朝着太阳的程度（下面掰法线时算），高光条画在朝阳的那一边
	popEdgeK = smoothstep( 0.4, 0.85, popR );
`;
// 把法线往边缘方向掰：中间平，越靠边越斜（颜料表面的弯月面）。顺便算出这一点的边缘是不是朝着太阳（popSun）
const PAINT_FS_NORMAL = `
	{
		vec3 popL = vec3( 0.0, 1.0, 0.0 );
		#if NUM_DIR_LIGHTS > 0
			popL = directionalLights[ 0 ].direction;
		#endif
		vec3 popT;
		#ifdef POP_SPLAT
			popT = vPaintT * popDir.x + vPaintB * popDir.y;
			vec2 popSd = vec2( dot( popL, vPaintT ), dot( popL, vPaintB ) );
			popSun = dot( popDir, popSd / max( length( popSd ), 1e-4 ) );
		#else
			popT = vec3( 1.0, 0.0, 0.0 );
			#if __VERSION__ >= 300 || defined( GL_OES_standard_derivatives )
			{
				// 颜料带横向（uv.x 增大的方向）在镜头空间里的方向，和 three 没有切线时算法线贴图的办法一样；
				// WebGL1 没开导数扩展时退回镜头的水平方向（追尾镜头里雪痕大多是横着看的，差不多）
				vec3 q0 = dFdx( - vViewPosition );
				vec3 q1 = dFdy( - vViewPosition );
				float s0 = dFdx( vPaintUv.x );
				float s1 = dFdy( vPaintUv.x );
				vec3 t = cross( q1, normal ) * s0 + cross( normal, q0 ) * s1;
				if ( dot( t, t ) > 1e-12 ) popT = normalize( t );
			}
			#endif
			popSun = sign( dot( popT, popL ) ) * popDir.x;
			popT *= popDir.x;
		#endif
		popT = normalize( popT - normal * dot( popT, normal ) );
		float popSlope = smoothstep( 0.35, 1.0, popR ) * 1.5;
		normal = normalize( normal + popT * popSlope );
		#ifdef POP_SPLAT
			// 溅射斑：朝阳一侧一道弯月形高光
			popLineK = ( 1.0 - smoothstep( 0.04, 0.1, abs( popR - 0.66 ) ) ) * smoothstep( 0.3, 0.75, popSun );
		#else
			// 颜料带：朝阳那一侧靠边一条断断续续的高光
			float popDash = smoothstep( 0.5, 0.6, popNoise( vPaintW * 0.45 + 3.0 ) * 0.75 + popNoise( vPaintW * 1.3 + 7.0 ) * 0.25 );
			popLineK = ( 1.0 - smoothstep( 0.04, 0.11, abs( popR - 0.6 ) ) ) * step( 0.0, popSun ) * popDash;
		#endif
		popLineK *= popBody * 0.95;
	}
`;
// 湿亮：掠射角反一点天色；夜里再加一点自发光（荧光漆）。
// 朝阳一侧靠边那条断断续续的白色高光（湿漆最典型的样子，不管从哪个角度看都在）在上面掰法线时算好形状，乘阳光在 POP_SPEC_GLSL 里
const PAINT_FS_GLOSS = `
	{
		float popNV = saturate( dot( normal, geometryViewDir ) );
		vec3 popSky = vec3( 0.5, 0.6, 0.8 );
		#if NUM_HEMI_LIGHTS > 0
			popSky = hemisphereLights[ 0 ].skyColor * 0.45;
		#endif
		totalEmissiveRadiance += popSky * pow( 1.0 - popNV, 4.0 ) * 0.3;
		totalEmissiveRadiance += diffuseColor.rgb * popGlow;
	}
`;
function paintCompile(shader) {
  Object.assign(shader.uniforms, PAINT_UNIFORMS);
  let vs = shader.vertexShader;
  let fs = shader.fragmentShader;
  const need = [
    [vs, '#include <beginnormal_vertex>'], [vs, '#include <project_vertex>'],
    [fs, '#include <color_fragment>'], [fs, '#include <normal_fragment_maps>'], [fs, '#include <aomap_fragment>'],
  ];
  if (need.some(([s, k]) => !s.includes(k))) return; // three 改了写法：颜料退回原来的样子（不至于编译失败）
  vs = PAINT_VS_PARS + vs.replace('#include <project_vertex>', `#include <project_vertex>
	${PAINT_VS_MAIN}
	vPaintFade = 1.0 - smoothstep( 50.0, 130.0, - mvPosition.z );`);
  // 滑痕没有法线（只是一条带子）：当作朝上的（雪坡不陡，看不出差别）
  if (shader.defines && 'POP_TRAIL' in shader.defines) {
    vs = vs.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );');
  }
  fs = PAINT_FS_PARS + fs
    .replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT_FS_SHAPE}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${PAINT_FS_NORMAL}`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${PAINT_FS_GLOSS}`);
  shader.vertexShader = vs;
  shader.fragmentShader = fs;
}
function paintMaterial(kind, opts = {}) {
  const m = new THREE.MeshLambertMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, ...opts,
  });
  m.defines = { POP_PAINT: '', POP_GLOSS: '', LOOK_NO_RIM: '', [kind]: '' };
  m.extensions = { derivatives: true }; // 微信版（WebGL1）要显式打开导数扩展才有 fwidth / dFdx；网页版（WebGL2）本来就有
  m.onBeforeCompile = paintCompile;
  m.customProgramCacheKey = () => 'pop-paint-' + kind;
  return m;
}

// 滑痕换成颜料带：材质换掉、颜色换成这个人的颜料色、带子放宽（原来是两道细雪痕）
const PAINTED = new WeakSet();
const TRAIL_WIDE = 1.5;
function paintTrail(trail, ink) {
  PAINTED.add(trail);
  const old = trail.mesh.material;
  const mat = paintMaterial('POP_TRAIL', { vertexColors: true, side: THREE.DoubleSide });
  trail.mesh.material = mat;
  old.dispose();
  trail.mesh.receiveShadow = true;
  _c.set(ink);
  trail.r = _c.r;
  trail.g = _c.g;
  trail.b = _c.b;
  // 已经画出来的那一段顶点色是按原来的雪痕颜色算的，要等下一次 add 才会重算（人在空中时不 add）：现在就改掉
  if (!trail.rainbow && trail.col) {
    const col = trail.col;
    for (let i = 0; i < trail.count * 2; i++) {
      col[i * 4] = _c.r;
      col[i * 4 + 1] = _c.g;
      col[i * 4 + 2] = _c.b;
    }
    const ca = trail.geo.attributes.color;
    ca.clearUpdateRanges();
    ca.needsUpdate = true;
  }
  const add = trail.add;
  trail.add = function (pos, right, normal, grounded, width = 0.34, strength = 1) {
    return add.call(this, pos, right, normal, grounded, width * TRAIL_WIDE, strength);
  };
}

// ---------- 溅射斑：所有人共用一个 InstancedMesh（一次绘制） ----------
const SPLAT_MAX = 72;
const SPLAT_LIFE = 29; // 和着色器里缩小消失的时间对上
class Splats {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(2, 2);
    this.seedAttr = new THREE.InstancedBufferAttribute(new Float32Array(SPLAT_MAX * 2), 2);
    this.seedAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('popSplat', this.seedAttr);
    this.mat = paintMaterial('POP_SPLAT');
    this.mesh = new THREE.InstancedMesh(geo, this.mat, SPLAT_MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.next = 0;
    this.used = 0;
    this.m = new THREE.Matrix4();
  }

  // 在 pos 处贴一摊颜料：n 是地面法线，r 是半径（米）
  spawn(pos, n, r, color) {
    const i = this.next;
    this.next = (i + 1) % SPLAT_MAX;
    this.used = Math.min(SPLAT_MAX, this.used + 1);
    // 贴着坡面（本地 z 轴 = 地面法线），绕法线随机转一下
    const z = _sz.copy(n).normalize();
    const t = Math.abs(z.y) < 0.9 ? _sx.set(0, 1, 0) : _sx.set(1, 0, 0);
    const x = t.crossVectors(t, z).normalize();
    const y = _sy.crossVectors(z, x);
    const a = rnd() * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    _sx2.copy(x).multiplyScalar(ca).addScaledVector(y, sa);
    _sy2.copy(y).multiplyScalar(ca).addScaledVector(x, -sa);
    this.m.makeBasis(_sx2.multiplyScalar(r), _sy2.multiplyScalar(r), z);
    this.m.setPosition(pos.x + z.x * 0.06, pos.y + z.y * 0.06, pos.z + z.z * 0.06);
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, _c.set(color));
    this.seedAttr.setXY(i, rnd(), PAINT_UNIFORMS.popTime.value);
    this.mesh.count = this.used;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
  }

  clear() {
    this.used = 0;
    this.next = 0;
    this.mesh.count = 0;
  }
}
const _sx = new THREE.Vector3();
const _sy = new THREE.Vector3();
const _sz = new THREE.Vector3();
const _sx2 = new THREE.Vector3();
const _sy2 = new THREE.Vector3();

// ---------- 颜料滴：飞出去的小水滴（拉长成顺着速度的椭球），落地就没了；同样一次绘制 ----------
const DROP_MAX = 220;
class Drops {
  constructor(scene) {
    const mat = new THREE.MeshLambertMaterial();
    // 实例化的也要高光（亮晶晶的颜料滴）；按颜料的宽高光算，小水滴上的亮点才看得见
    mat.defines = { POP_GLOSS: '', POP_PAINT: '', LOOK_NO_RIM: '' };
    // 颜料滴自己带一点亮：卡通分层后背光那半边太暗，小黄滴看着像金币。补一点自发光，看着才像半透亮的颜料
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.75;',
      );
    };
    mat.customProgramCacheKey = () => 'popDrop';
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 7), mat, DROP_MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.list = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.s = new THREE.Vector3();
    this.p = new THREE.Vector3();
  }

  burst(pos, color, n, power, size = 0.12) {
    for (let i = 0; i < n && this.list.length < DROP_MAX; i++) {
      const a = rnd() * Math.PI * 2;
      const up = 0.35 + rnd() * 0.9;
      const sp = power * (0.35 + rnd() * 0.75);
      this.list.push({
        x: pos.x, y: pos.y + 0.3, z: pos.z,
        vx: Math.cos(a) * sp, vy: up * power * (0.6 + rnd() * 0.6), vz: Math.sin(a) * sp,
        s: size * (0.5 + rnd() * 0.9), c: color, life: 1.6,
      });
    }
  }

  update(dt, course, splats, cam) {
    const L = this.list;
    let w = 0;
    for (let i = 0; i < L.length; i++) {
      const d = L[i];
      d.vy -= 20 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.life -= dt;
      const gy = course ? course.height(d.x, d.z) : -1e9;
      if (d.y < gy) {
        // 大一点的颜料滴落地留一个小斑点。斜着飞进山壁里的（还在往上飞，或者已经陷进去很深）直接消失，
        // 不然会在高处的山壁上凭空贴一块
        if (course && d.s > 0.13 && splats && d.vy < 0 && gy - d.y < 0.6) {
          course.normal(d.x, d.z, _sz2);
          splats.spawn(this.p.set(d.x, gy, d.z), _sz2, d.s * 2.6, d.c);
        }
        continue;
      }
      if (d.life <= 0) continue;
      L[w++] = d;
    }
    L.length = w;
    const mesh = this.mesh;
    for (let i = 0; i < w; i++) {
      const d = L[i];
      const v = Math.hypot(d.vx, d.vy, d.vz);
      _sz.set(d.vx, d.vy, d.vz).multiplyScalar(1 / (v || 1));
      this.q.setFromUnitVectors(_zAxis, _sz);
      // 正好甩到镜头跟前的颜料滴会糊成一大块挡住画面：离镜头三米多以内逐渐缩到没有
      let s = d.s;
      if (cam) {
        const k = (Math.hypot(d.x - cam.x, d.y - cam.y, d.z - cam.z) - 1.2) / 2.3;
        s *= k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
      }
      this.s.set(s, s, s * (1 + Math.min(1.3, v * 0.07)));
      this.m.compose(this.p.set(d.x, d.y, d.z), this.q, this.s);
      mesh.setMatrixAt(i, this.m);
      mesh.setColorAt(i, _c.set(d.c));
    }
    mesh.count = w;
    if (w) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  clear() {
    this.list.length = 0;
    this.mesh.count = 0;
  }
}
const _zAxis = new THREE.Vector3(0, 0, 1);
const _sz2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();

// ---------- 接到游戏上 ----------
// 主程序只在构造里调用这一句（在建赛道之前）。关着的时候只挂一个 setArtStyle 就返回，什么都不改。
// 打开时不改别的文件：游戏对象上几个方法外面包一层（主题、落地、爆炸、特效更新），
// 每次画主场景之前（scene.onBeforeRender）看一眼场上的人、大厅、展台、赛道，没加描边 / 没换颜料的补上
export function installArtStyle(game) {
  game.artStyle = ART_STYLE;
  game.setArtStyle = setArtStyle;
  if (!ON) return;
  const scene = game.scene;
  const splats = (game.popSplats = quiet(() => new Splats(scene)));
  const drops = (game.popDrops = quiet(() => new Drops(scene)));

  // 主题：颜料的夜光强度跟着主题走；雪痕原来往“阴影里的雪”这个颜色靠，颜料不用
  const applyTheme = game.applyTheme;
  game.applyTheme = function (theme) {
    applyTheme.call(this, theme);
    PAINT_UNIFORMS.popGlow.value = theme.popGlow ?? 0;
  };

  // 特效时钟和颜料滴跟着游戏逻辑走（固定步长推进时也对得上）
  const fx = game.fx;
  const fxUpdate = fx.update;
  fx.update = function (dt) {
    fxUpdate.call(this, dt);
    PAINT_UNIFORMS.popTime.value += dt;
    quiet(() => drops.update(dt, game.course, splats, game.camera.position));
  };
  const fxClear = fx.clear;
  fx.clear = function () {
    fxClear.call(this);
    splats.clear();
    drops.clear();
  };

  const paintAt = (pos, color, r, n, power, size) => quiet(() => {
    const c = game.course;
    if (!c) return;
    const gy = c.height(pos.x, pos.z);
    // 半空中被打中：颜料只往下甩，不在空中贴斑
    if (r > 0 && pos.y - gy < 3.5) {
      c.normal(pos.x, pos.z, _n);
      splats.spawn(_p.set(pos.x, gy, pos.z), _n, r, color);
    }
    if (n > 0) drops.burst(pos, color, n, power, size);
  });
  const racerInk = (r) => (r ? (r.popInk ??= inkFor(r.look, r.team)) : INKS[(rnd() * INKS.length) | 0]);

  // 爆炸：放炸弹的人的颜色炸开一大摊；原来那团黑灰色的烟（卡通着色下像一堆黑石头）换成这个颜色的浅色烟团。
  // 粒子记的是颜色对象的引用（见 fx.js Pool.spawn），所以按颜料色各留一对烟色，炸之前临时换上、炸完换回
  const smoke0 = COL.smoke0;
  const smoke1 = COL.smoke1;
  const smokeOf = new Map();
  const w = game.weapons;
  const explode = w.explode;
  w.explode = function (pos, R, owner, cause) {
    const ink = racerInk(owner);
    let sm = smokeOf.get(ink);
    if (!sm) smokeOf.set(ink, (sm = [new THREE.Color(ink).lerp(_c.set(0xffffff), 0.35), new THREE.Color(ink).lerp(_c.set(0xffffff), 0.75)]));
    COL.smoke0 = sm[0];
    COL.smoke1 = sm[1];
    let res;
    try {
      res = explode.call(this, pos, R, owner, cause);
    } finally {
      COL.smoke0 = smoke0;
      COL.smoke1 = smoke1;
    }
    if (game.nearCamera(pos, 220)) paintAt(pos, ink, Math.min(5.2, 1.6 + R * 0.42), 30, 10, 0.11);
    return res;
  };
  // 落地踩出一摊自己的颜色（重落地才有，平地上颠一下不算）
  const onSnowContact = game.onSnowContact;
  game.onSnowContact = function (r, load) {
    onSnowContact.call(this, r, load);
    if (load > 0.3) paintAt(r.pos, racerInk(r), 0.9 + load * 1.5, Math.round(4 + load * 10), 4 + load * 4, 0.09);
  };
  const onPlant = game.onPlant;
  game.onPlant = function (r) {
    onPlant.call(this, r);
    paintAt(r.pos, racerInk(r), 1.8, 12, 6, 0.12);
  };

  // 被打飞：打人那一方的颜色泼一身
  const wrapKnock = (r) => {
    const knock = r.knock;
    r.knock = function (impulse, dur, source, cause) {
      const res = knock.call(this, impulse, dur, source, cause);
      if (res !== false && game.nearCamera(this.pos, 160)) paintAt(this.pos, racerInk(source), 1.5, 16, 7, 0.12);
      return res;
    };
  };

  // 每次画主场景之前：补描边、换颜料
  const seen = new WeakMap(); // skier -> 已经描过边的替身
  const inkSkier = (sk) => {
    if (!sk) return;
    const done = seen.get(sk);
    if (done === undefined) {
      inkTree(sk.group);
      seen.set(sk, sk.standIn || null);
    } else if (sk.standIn && done !== sk.standIn) {
      for (const m of sk.standIn.parts) inkTree(m);
      for (const ps of sk.standIn.props) for (const m of ps) inkTree(m);
      seen.set(sk, sk.standIn);
    }
  };
  const done = new WeakSet();
  let showKey = null;
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    before.apply(this, args);
    quiet(popFrame);
  };
  function popFrame() {
    for (const r of game.racers) {
      if (!r.popInk) {
        r.popInk = inkFor(r.look, r.team);
        wrapKnock(r);
      }
      if (r.trail && !PAINTED.has(r.trail) && !r.ride) paintTrail(r.trail, r.popInk);
      inkSkier(r.skier);
    }
    if (game.replay && game.replay.on) for (const p of game.replay.puppets) inkSkier(p.skier || p);
    if (game.lobby && !done.has(game.lobby)) {
      done.add(game.lobby);
      const people = new Set(game.lobbySkiers.map((s) => s.group));
      for (const ch of game.lobby.children) if (!people.has(ch)) popChairlift(ch);
    }
    for (const s of game.lobbySkiers || []) inkSkier(s);
    const room = game.showroom;
    if (room && room.group.visible && room.lookKey !== showKey) {
      showKey = room.lookKey;
      inkTree(room.group);
    }
    const course = game.course;
    if (course && !done.has(course)) {
      done.add(course);
      for (const ch of course.group.children) if (isArch(ch)) popArch(ch);
      // 赛道上零散的道具（标牌、栏杆、站台……）：只描半径 25 米以内的小东西，山体、地形、实例化的树不描
      inkTree(course.group, true, 25);
    }
  }
}

// 缆车：灰色金属换成亮黄（街头运动场那种涂装），加描边。缆车是模板克隆的（几何体共用），只换材质，不动顶点色
let liftMat = null;
function popChairlift(root) {
  // 顶点色是灰的（0.3 左右），乘一个提亮过的黄：铁架是亮黄、座板是偏橙的深黄，两种灰的层次还在
  liftMat ??= new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color(0xffd23c).multiplyScalar(2.4) });
  root.traverse((o) => {
    if (o.isMesh && o.material && o.material.vertexColors && !o.material.map && !o.material.transparent) o.material = liftMat;
  });
  inkTree(root, true);
}

// 起终点拱门：白色圆环换成糖果色（起点青蓝、终点粉红），加描边
function isArch(o) {
  return o.isGroup && o.children[0] && o.children[0].geometry && o.children[0].geometry.type === 'TorusGeometry';
}
const archMats = [];
let archN = 0;
function popArch(g) {
  const finish = archN++ % 2 === 0; // 赛道先摆终点拱门、再摆起点（见 main.js buildWorld）
  const col = finish ? 0xff2e8a : 0x1fb8ff;
  let m = archMats.find((x) => x.color.getHex() === col);
  if (!m) archMats.push((m = new THREE.MeshLambertMaterial({ color: col })));
  g.children[0].material = m;
  // 横幅重画成街头运动风：糖果色底、斜条纹、白色粗字加深色描边（原来是白底彩字）
  for (const ch of g.children) {
    const map = ch.material && ch.material.map;
    const cv = map && map.image;
    if (!ch.material.isMeshBasicMaterial || !cv || !cv.getContext || cv.width !== 1024) continue;
    drawBanner(cv, finish ? 'FINISH' : 'START', finish ? ['#ff2e8a', '#ffcf1a'] : ['#18c8ff', '#9be81f']);
    map.needsUpdate = true;
  }
  inkTree(g, true);
}
function drawBanner(cv, text, [bg, accent]) {
  const g = cv.getContext('2d');
  const w = cv.width;
  const h = cv.height;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = -h; x < w; x += 56) {
    g.beginPath();
    g.moveTo(x, h);
    g.lineTo(x + 26, h);
    g.lineTo(x + 26 + h, 0);
    g.lineTo(x + h, 0);
    g.fill();
  }
  g.fillStyle = accent;
  g.fillRect(0, 0, w, 12);
  g.fillRect(0, h - 12, w, 12);
  g.font = 'italic 900 92px "Arial Black", Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 14;
  g.strokeStyle = '#1b1438';
  g.strokeText(text, w / 2, h / 2 + 4);
  g.fillStyle = '#ffffff';
  g.fillText(text, w / 2, h / 2 + 4);
  g.font = '900 60px "Arial Black", Impact, sans-serif';
  g.fillStyle = accent;
  for (const x of [110, w - 110]) {
    g.strokeText('>>', x, h / 2 + 4);
    g.fillText('>>', x, h / 2 + 4);
  }
}
