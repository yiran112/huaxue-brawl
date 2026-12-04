// 画面风格的共用部分：色调映射曲线、轮廓光、雪面闪光、没有实时阴影时脚下的一团影子。
// 网页版（three r170）和微信版（three r162，WebGL1）都要能用：只改两个版本里一模一样的着色器片段，
// 找不到要改的那一句就原样不动（画面退回原来的样子，不会编译失败）。
import * as THREE from 'three';

const CK = THREE.ShaderChunk;

// 把着色器片段里的一句换掉；那一句不在（three 升级改了写法）就什么都不做，返回 false
function patch(name, find, replace) {
  const src = CK[name];
  if (typeof src !== 'string' || !src.includes(find)) return false;
  CK[name] = src.replace(find, replace);
  return true;
}

// ---------- 色调映射 ----------
// 中低亮度原样输出（卡通配色一点不变），只有快要冲出白色的部分（阳光下的雪、白衣服、亮岩壁）
// 才平滑地压下来：雪坡迎光、背光的明暗在阳光下也看得出，不再是一整片死白，颜色也不会被单个通道截断而发黄发紫。
// 思路和 Khronos 的 Neutral 曲线一样（按最亮的通道整体缩放，保持色相），自己写一份是因为
// r162 和 r170 自带的 Neutral 实现不一样，微信版和网页版颜色会对不上
const TONE_START = 0.82; // 从这个亮度开始往下压
const TONE_DESAT = 0.2; // 压得越狠越往白色靠一点，过曝的彩色高光不会变成一块浓色
const f = (x) => x.toFixed(4);
const TONE_GLSL = `vec3 CustomToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak <= ${f(TONE_START)} ) return color;
	float newPeak = 1.0 - ${f((1 - TONE_START) ** 2)} / ( peak - ${f(2 * TONE_START - 1)} );
	color *= newPeak / peak;
	float g = 1.0 - 1.0 / ( ${f(TONE_DESAT)} * ( peak - newPeak ) + 1.0 );
	return mix( color, vec3( newPeak ), g );
}`;
const TONE_OK = patch('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', TONE_GLSL);
// 只有受光照的材质走色调映射。发光的东西（MeshBasic 的光晕、招牌、特效，精灵、粒子）本来就是按屏幕颜色画的，
// 压了反而发灰；天空是自己写的着色器，不包含这一段，也不受影响
patch(
  'tonemapping_fragment',
  '#if defined( TONE_MAPPING )',
  '#if defined( TONE_MAPPING ) && ( defined( LAMBERT ) || defined( PHONG ) || defined( STANDARD ) || defined( TOON ) )',
);

export function applyToneMapping(renderer, exposure = 1) {
  renderer.toneMapping = TONE_OK ? THREE.CustomToneMapping : THREE.NeutralToneMapping;
  renderer.toneMappingExposure = exposure;
}

// ---------- 轮廓光 ----------
const RIM_ACTOR = 1.45; // 人和道具的轮廓光比树、石头强多少
// 所有受光照的物体（人、树、石头、远山、云……）的轮廓上加一圈光：
// 1. 太阳 / 月亮在物体背后（黄昏、夜晚镜头迎着光跑）时，迎光那一侧镶一道暖色 / 冷色光边，人从逆光的暗处“跳”出来；
// 2. 一层很淡的天光，轮廓和背景分得开一点。
// 直接写进 three 的公共片段，不给每个材质单独加东西：零件合并、材质缓存都不受影响，也不会多出着色器程序。
// 结算领奖台、装备缩略图那两块自己的小画布也走同一套色调映射（见 podium3d.js、gearThumb.js），和比赛里看着一样。
// 地形、云自己 #define LOOK_NO_RIM 关掉（大片雪地远处几乎都是掠射角，加了会整片发亮；云加了像塑料）。
// 人、道具、小动物（平滑着色、不是实例化的东西）再亮一档，从雪地和树林里跳出来；
// 树、石头、远山是实例化或者硬边着色的，保持原来的强度。靠的是 three 自己就有的宏，不用给角色材质加任何东西，零件照样能合并
const RIM_GLSL = `
#if !defined( LOOK_NO_RIM ) && ( defined( LAMBERT ) || defined( PHONG ) || defined( STANDARD ) || defined( TOON ) )
	{
		float lookRim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
		lookRim *= lookRim * lookRim;
		#if !defined( USE_INSTANCING ) && !defined( FLAT_SHADED )
			lookRim *= ${f(RIM_ACTOR)};
		#endif
		vec3 lookRimLight = vec3( 0.0 );
		#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
			// directLight 这时是最后一盏平行光（就是太阳），已经乘过阴影：站在树荫里不镶边
			float lookBack = 0.5 + 0.5 * dot( - geometryViewDir, directLight.direction );
			lookRimLight += directLight.color * ( lookBack * lookBack * saturate( dot( geometryNormal, directLight.direction ) + 0.4 ) * 0.6 );
		#endif
		#if NUM_HEMI_LIGHTS > 0
			lookRimLight += hemisphereLights[ 0 ].skyColor * 0.15;
		#endif
		#ifdef LOOK_BACK_RIM
			// 大厅里的逆光（平时是 0）：方向是镜头空间里固定的“人背后、左上方”，只亮朝那边的轮廓
			lookRimLight += lookBackRim * saturate( dot( geometryNormal, vec3( -0.45, 0.6, -0.66 ) ) + 0.35 );
		#endif
		reflectedLight.directDiffuse += lookRim * lookRimLight * mix( material.diffuseColor, vec3( 1.0 ), 0.4 ) * RECIPROCAL_PI;
	}
#endif
`;
// 大厅的逆光：缆车上一排人和背后亮堂堂的雪山挤在一起，从背后给轮廓镶一道光，人就从背景里分出来。
// 不加灯（加一盏平行光所有材质都要重编、每个像素多算一盏灯，比赛里白花），只往公共片段里加一个 uniform，
// 主程序在大厅里给它颜色（setLobbyRim），别的时候是 0。
// 这个 uniform 挂在 three 的几种受光照材质的模板上；故意用普通对象而不是 THREE.Vector3：
// three 给每个材质复制 uniform 时只复制 Vector3、Color 这类对象，普通对象是大家共用同一个，改一处全都跟着变。
// 哪天 three 改了复制的规则，大家各拿一份 0，只是没有这道逆光，不会出错
const LOBBY_RIM = { x: 0, y: 0, z: 0 };
let lobbyRimOk = false;
{
  const end = CK.lights_fragment_end;
  // 这段代码用到的变量（geometryNormal、directLight……）在两个版本里名字一样；片段被别人改过就不加
  if (typeof end === 'string' && end.includes('RE_IndirectDiffuse( irradiance')) {
    CK.lights_fragment_end = end + RIM_GLSL;
    const libs = ['lambert', 'phong', 'standard', 'physical', 'toon'].map((k) => THREE.ShaderLib[k]);
    if (typeof CK.lights_pars_begin === 'string' && libs.every((l) => l && l.uniforms)) {
      CK.lights_pars_begin = `#define LOOK_BACK_RIM\nuniform vec3 lookBackRim;\n${CK.lights_pars_begin}`;
      for (const l of libs) l.uniforms.lookBackRim = { value: LOBBY_RIM };
      lobbyRimOk = true;
    }
  }
}

// 大厅里调用：color 是逆光的颜色（一般就是主题的阳光色），k 是强度；离开大厅传 k = 0
const _rc = new THREE.Color();
export function setLobbyRim(color, k) {
  if (!lobbyRimOk) return;
  if (k > 0) _rc.set(color).multiplyScalar(k);
  else _rc.setRGB(0, 0, 0);
  LOBBY_RIM.x = _rc.r;
  LOBBY_RIM.y = _rc.g;
  LOBBY_RIM.z = _rc.b;
}

// ---------- 空气感 ----------
// 场景原来的雾要到一两百米外才开始起，近处到中景（岩壁、树林、前面的人）一点空气感都没有，颜色全是满的、挤在一个平面上。
// 从十几米开始加一层很淡的雾色，到雾的起点刚好接上原来的雾：中景往后退一点，远近有层次。
// 只改公共的雾片段：天空、云、名字牌这些本来就不进雾的不受影响。
// 雾的起点比 16 米还近时（smoothstep 两头反了，结果没有定义）就按 16 米算
const AERIAL = 0.16; // 这层薄雾最多盖掉多少
patch(
  'fog_fragment',
  'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
  `#ifndef FOG_EXP2
		fogFactor = max( fogFactor, ${f(AERIAL)} * smoothstep( 15.0, max( fogNear, 16.0 ), vFogDepth ) );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );`,
);

// ---------- 实时阴影 ----------
// three 自带的软阴影（PCFSoft）每个像素要查 16 次阴影贴图，整片雪地都要查，手机上很费。
// 换成 4 次查询 + 双线性插值：影子边缘照样是平滑过渡（宽一个阴影贴图格子，高画质约 9 厘米、中画质约 19 厘米），
// 只是没原来那么虚。另外阴影框（跟着人走的那一块，前方约 130 米）边上的 10% 慢慢淡掉：
// 远处的树影随着人往前滑是一点点浮现出来，不再在某一条线上突然冒出来。
// 两个版本的这一段一字不差，换之前整段核对；对不上（three 升级改过）就不动，退回自带的 16 次
const PCF_SOFT_BEGIN = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
const PCF_SOFT_END = '#elif defined( SHADOWMAP_TYPE_VSM )';
const PCF4_GLSL = `${PCF_SOFT_BEGIN}

			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			vec2 st = shadowCoord.xy * shadowMapSize - 0.5;
			vec2 f = fract( st );
			vec2 uv = ( floor( st ) + 0.5 ) * texelSize;
			shadow = mix(
				mix( texture2DCompare( shadowMap, uv, shadowCoord.z ),
					texture2DCompare( shadowMap, uv + vec2( texelSize.x, 0.0 ), shadowCoord.z ), f.x ),
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texelSize.y ), shadowCoord.z ),
					texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ), f.x ),
				f.y );
			vec2 lookEdge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
			shadow = mix( 1.0, shadow, smoothstep( 0.0, 0.1, min( lookEdge.x, lookEdge.y ) ) );

		`;
{
  const src = CK.shadowmap_pars_fragment;
  const a = typeof src === 'string' ? src.indexOf(PCF_SOFT_BEGIN) : -1;
  const b = a >= 0 ? src.indexOf(PCF_SOFT_END, a) : -1;
  // 原来那一段：16 次 texture2DCompare、除以 9
  const old = b > a ? src.slice(a, b) : '';
  if (old.split('texture2DCompare(').length - 1 === 16 && old.includes('( 1.0 / 9.0 )') && src.indexOf(PCF_SOFT_BEGIN, a + 1) < 0) {
    CK.shadowmap_pars_fragment = src.slice(0, a) + PCF4_GLSL + src.slice(b);
  }
}

// ---------- 雪面 ----------
// 地形材质共用的 uniform，主程序写：
// snowSparkle：雪面闪光的密度（0 关；中画质 0.5，只有一半的雪粒会闪；高画质 1）
// snowLight：白雪上的阳光、天光各乘多少（主题给，见 config.js）。人、树、石头的亮度不变，只把地上的雪压下来：
//   原来阳光下的雪在色调映射前有 1.1～1.7，全挤在曲线最顶上那一小段，迎光背光只差十来级灰，
//   沟纹和明暗起伏只在阴影里看得见；压到 1 左右，坡面朝不朝太阳一眼就分得出来，人站在雪上也更跳
// snowSheen：迎着太阳时远处雪面反光的强度（黄昏压低，不然地平线一片白）
export const SNOW_UNIFORMS = {
  snowSparkle: { value: 0 },
  snowLight: { value: new THREE.Vector2(1, 1) },
  snowSheen: { value: 0.08 },
};

// 地形不要轮廓光（LOOK_NO_RIM）：远处的雪地几乎都是掠射角，加了会整片发亮。
// snowWhite：哪些地方算白雪——颜色最暗的通道也够亮（岩石、冰面、跳台的颜色都不算；夜里偏蓝的雪也算）
const SNOW_PARS = `#define LOOK_NO_RIM
uniform float snowSparkle;
uniform vec2 snowLight;
uniform float snowSheen;
varying vec4 vSnowSurface;
float snowWhite( vec3 c ) { return smoothstep( 0.35, 0.7, min( c.r, min( c.g, c.b ) ) ); }
`;

// 几十米一片、若有若无的明暗和冷暖起伏，像被风吹过的雪原，远看不再是一张平板。记进 snowMul，最后再乘（见 snowFragment）
const SNOW_MACRO_GLSL = `
	{
		vec2 q = vSnowSurface.xy;
		float m = sin( q.x * 0.061 + sin( q.y * 0.019 ) * 2.4 ) * sin( q.y * 0.043 + sin( q.x * 0.027 + 1.7 ) * 2.1 );
		m = m * 0.7 + sin( ( q.x - q.y ) * 0.11 + sin( q.y * 0.057 ) * 1.6 ) * 0.3;
		float white = snowWhite( diffuseColor.rgb );
		snowMul *= 1.0 + white * m * 0.04;
		snowMul *= mix( vec3( 1.0 ), vec3( 0.95, 0.975, 1.0 ), white * smoothstep( 0.0, 0.9, - m ) );
	}
`;

// 白雪上的阳光、天光按主题压一压（见 SNOW_UNIFORMS）
const SNOW_LIGHT_GLSL = `
	{
		float white = snowWhite( diffuseColor.rgb );
		reflectedLight.directDiffuse *= mix( 1.0, snowLight.x, white );
		reflectedLight.indirectDiffuse *= mix( 1.0, snowLight.y, white );
	}
`;

// 迎光的雪面反光：雪在掠射角会把阳光往前反，迎着太阳（黄昏、夜里的月亮）看过去，远处的雪坡泛起一层暖光 / 冷光；
// 背着太阳（白天）几乎没有。各档都有，很便宜
const SNOW_SHEEN_GLSL = `
	#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	{
		float white = snowWhite( diffuseColor.rgb );
		vec3 rl = reflect( - geometryViewDir, geometryNormal );
		float sheen = pow( saturate( dot( rl, directLight.direction ) ), 6.0 ) * ( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ) );
		reflectedLight.directDiffuse += directLight.color * ( sheen * white * snowSheen );
	}
	#endif
`;

// 雪面闪光。每 0.6 米一颗雪粒，各有一个随机朝向的小镜面，只有刚好把阳光（月光）反进镜头的那几颗亮，
// 镜头一动就换一批，看起来一闪一闪。snowSparkle 是留下多少颗（中画质只留一半，省一点也不那么花）。
// 只在镜头附近、而且雪粒在屏幕上够大时出现（太小会满地噪点闪烁）；阴影里没有；fwidth 必须放在分支外面算
const SNOW_SPARKLE_GLSL = `
	#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct ) && ( __VERSION__ >= 300 || defined( GL_OES_standard_derivatives ) )
	{
		vec2 sp = vec2( vSnowSurface.x, mod( vSnowSurface.y, 512.0 ) ) * 1.7;
		float spW = fwidth( sp.x ) + fwidth( sp.y );
		if ( snowSparkle > 0.0 && vViewPosition.z < 40.0 && spW < 0.6 ) {
			vec2 cell = floor( sp );
			vec3 h3 = fract( vec3( cell.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
			h3 += dot( h3, h3.yxz + 33.33 );
			h3 = fract( ( h3.xxy + h3.yxx ) * h3.zyx );
			vec2 fp = fract( sp ) - 0.25 - h3.xy * 0.5;
			float grain = ( 1.0 - smoothstep( 0.06, 0.13, length( fp ) ) ) * step( fract( h3.x * 7.13 + h3.z * 3.71 ), snowSparkle );
			vec3 facet = normalize( geometryNormal * 0.45 + ( h3 - 0.5 ) );
			float glint = smoothstep( 0.975, 0.995, dot( facet, normalize( geometryViewDir + directLight.direction ) ) );
			float near = ( 1.0 - smoothstep( 0.25, 0.6, spW ) ) * ( 1.0 - smoothstep( 22.0, 40.0, vViewPosition.z ) );
			float white = snowWhite( diffuseColor.rgb );
			reflectedLight.directDiffuse += directLight.color * ( grain * glint * near * white * 0.6 );
		}
	}
	#endif
`;

// 地形材质的片元着色器。detail 是调用方自己的沟纹（GLSL，往 snowMul 上乘）。
// 沟纹和大片起伏放到色调映射之后才乘：阳光下的雪在曲线顶上被压扁，在那之前乘会被压掉大半，迎光的坡上就看不见了。
// 找不到色调映射那一句（three 改过写法）就退回原来的做法，直接乘在雪的颜色上
export function snowFragment(fs, detail) {
  const post = fs.includes('#include <tonemapping_fragment>');
  fs = SNOW_PARS + fs
    .replace('#include <color_fragment>', `#include <color_fragment>
	vec3 snowMul = vec3( 1.0 );
	${detail}${SNOW_MACRO_GLSL}${post ? '' : '\tdiffuseColor.rgb *= snowMul;\n'}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SNOW_LIGHT_GLSL}${SNOW_SHEEN_GLSL}${SNOW_SPARKLE_GLSL}`);
  if (post) fs = fs.replace('#include <tonemapping_fragment>', '#include <tonemapping_fragment>\n\tgl_FragColor.rgb *= snowMul;');
  return fs;
}

// ---------- 脚下的影子 ----------
// 低画质（或者关了实时阴影）时角色没有影子，看着像飘在雪上。给每个人脚下贴一团软影子：
// 所有人共用一个 InstancedMesh，只多一次绘制；离地越高影子越小，飞高了就没了
const _q = new THREE.Quaternion();
const _qy = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const BLOB_MAX = 16;

export class BlobShadows {
  constructor(scene) {
    // 白色圆斑、边缘渐隐；颜色由材质给
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(1, 1.6);
    geo.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({
      map: tex, color: 0x1d2f5c, transparent: true, opacity: 0.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, BLOB_MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  // 影子颜色跟着场景走：天光颜色压暗，白天是淡蓝、夜里是深蓝
  setTint(hemiSky) {
    this.mat.color.set(hemiSky).multiplyScalar(0.22);
  }

  // racers：比赛里的人。puppets：回放时的替身（和 racers 一一对应）；给了就按替身的位置贴，
  // 不然回放里（低画质没有实时阴影）替身脚下空空的，和比赛时看着不一样
  update(racers, course, on, puppets = null) {
    const mesh = this.mesh;
    mesh.visible = on && !!course && racers.length > 0;
    if (!mesh.visible) return;
    let n = 0;
    for (let i = 0; i < racers.length && n < BLOB_MAX; i++) {
      const r = racers[i];
      let x, y, z, yaw;
      if (puppets) {
        const g = puppets[i] && puppets[i].group;
        if (!g || !g.visible) continue;
        x = g.position.x;
        y = g.position.y;
        z = g.position.z;
        // 替身只记了整体朝向（四元数），朝前的方向投到水平面上就是航向
        _f.set(0, 0, -1).applyQuaternion(g.quaternion);
        yaw = Math.atan2(-_f.x, -_f.z);
      } else {
        const g = r.skier && r.skier.group;
        if (!g || !g.visible || r.out) continue;
        x = r.pos.x;
        y = r.pos.y;
        z = r.pos.z;
        yaw = r.yaw || 0;
      }
      const gy = course.surfaceY ? course.surfaceY(x, z) : course.height(x, z);
      const h = Math.max(0, y - gy);
      const k = 1 - Math.min(1, h / 9);
      if (k <= 0.05) continue;
      // 贴着坡面，长的一边顺着雪板（跟着人的朝向转）
      course.normal(x, z, _n);
      _q.setFromUnitVectors(UP, _n).multiply(_qy.setFromAxisAngle(UP, yaw));
      const size = (r.ride ? 2.1 : 1.45) * (0.55 + 0.45 * k);
      _p.set(x, gy + 0.04, z);
      _s.set(size, 1, size);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(n++, _m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.map.dispose();
    this.mat.dispose();
  }
}
