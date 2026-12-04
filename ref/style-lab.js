// 美术风格实验（调试用，不属于游戏本体）。
// 在真实游戏画面上加一道后期：场景先画到离屏纹理（带深度），再画一遍法线 + 角色遮罩，
// 最后用每种风格自己的着色器合成到屏幕。
// 用法：控制台 await import('/ref/style-lab.js')，然后 __style('riso') / __style(null)
import * as THREE from 'three';

const g = window.game;
const R = g.renderer;
const rawRender = R.__rawRender || (R.__rawRender = R.render.bind(R));

// ---------- 离屏目标 ----------
const sceneRT = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4) });
const normRT = new THREE.WebGLRenderTarget(4, 4);
const flatN = (opacity) =>
  new THREE.MeshNormalMaterial({
    flatShading: true, opacity,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
  });
const smoothN = (opacity) => {
  const m = flatN(opacity);
  m.flatShading = false;
  return m;
};
const N_ENV_FLAT = flatN(0);
const N_ENV_SMOOTH = smoothN(0);
const N_CHAR = flatN(1);

const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postScene = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
postScene.add(quad);

const srgbVec = (h) => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
const oklab = (v) => {
  const l = [v.x, v.y, v.z].map((c) => Math.pow(c, 2.2));
  const L = Math.cbrt(0.4122214708 * l[0] + 0.5363325363 * l[1] + 0.0514459929 * l[2]);
  const M = Math.cbrt(0.2119034982 * l[0] + 0.6806995451 * l[1] + 0.1073969566 * l[2]);
  const S = Math.cbrt(0.0883024619 * l[0] + 0.2817188376 * l[1] + 0.6299787005 * l[2]);
  return new THREE.Vector3(
    0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S,
    1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S,
    0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S
  );
};
const palette = (list, key = 'pal') => {
  const size = key === 'pal' ? 24 : 12;
  const pal = [], ok = [];
  for (let i = 0; i < size; i++) {
    const v = srgbVec(list[Math.min(i, list.length - 1)]);
    pal.push(v);
    ok.push(oklab(v));
  }
  return { [key]: { value: pal }, [key + 'Ok']: { value: ok }, [key + 'N']: { value: list.length } };
};

// ---------- 公共着色器片段 ----------
const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const COMMON = /* glsl */ `
precision highp float;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tNormal;
uniform vec2 res; uniform float cNear; uniform float cFar; uniform float uScale;
uniform vec3 pal[24]; uniform vec3 palOk[24]; uniform int palN;
uniform vec3 palB[12]; uniform vec3 palBOk[12]; uniform int palBN;
varying vec2 vUv;
vec3 toSRGB(vec3 c){ c = max(c, 0.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(vec3(0.0031308), c)); }
vec3 srgb(vec2 uv){ return clamp(toSRGB(texture2D(tColor, uv).rgb), 0.0, 1.0); }
float lin(vec2 uv){ float d = texture2D(tDepth, uv).x; return cNear*cFar/(cFar - d*(cFar-cNear)); }
float mask(vec2 uv){ return step(0.5, texture2D(tNormal, uv).a); }
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x), mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*vnoise(p); p=p*2.03+vec2(7.1,3.7); a*=0.5; } return v; }
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
vec3 oklab(vec3 c){ vec3 l = pow(max(c,0.0), vec3(2.2));
  vec3 lms = pow(max(vec3(
    0.4122214708*l.r + 0.5363325363*l.g + 0.0514459929*l.b,
    0.2119034982*l.r + 0.6806995451*l.g + 0.1073969566*l.b,
    0.0883024619*l.r + 0.2817188376*l.g + 0.6299787005*l.b), 0.0), vec3(1.0/3.0));
  return vec3(0.2104542553*lms.x + 0.7936177850*lms.y - 0.0040720468*lms.z,
              1.9779984951*lms.x - 2.4285922050*lms.y + 0.4505937099*lms.z,
              0.0259040371*lms.x + 0.7827717662*lms.y - 0.8086757660*lms.z); }
vec3 nearestPal(vec3 c, float cw){ vec3 o = oklab(c); o.yz *= cw; float best = 1e9; vec3 bc = pal[0];
  for(int i=0;i<24;i++){ if(i>=palN) break; vec3 q = palOk[i]; q.yz *= cw; vec3 dd = o-q; float d = dot(dd,dd); if(d<best){ best=d; bc=pal[i]; } }
  return bc; }
vec3 nearestPalB(vec3 c, float cw){ vec3 o = oklab(c); o.yz *= cw; float best = 1e9; vec3 bc = palB[0];
  for(int i=0;i<12;i++){ if(i>=palBN) break; vec3 q = palBOk[i]; q.yz *= cw; vec3 dd = o-q; float d = dot(dd,dd); if(d<best){ best=d; bc=palB[i]; } }
  return bc; }
vec3 gradMap(float t){ float x = clamp(t,0.0,1.0)*float(palN-1); int i = int(min(floor(x), float(palN-2))); return mix(pal[i], pal[i+1], x-float(i)); }
// 一组平行线：t 越大线越粗（0 没线，1 铺满）
float hatch(vec2 fp, float ang, float sp, float t, float jit){
  vec2 dd = vec2(cos(ang), sin(ang));
  float across = dot(fp, vec2(-dd.y, dd.x)) + (vnoise(fp*0.05)-0.5)*jit;
  float f = abs(fract(across/sp)-0.5)*2.0;
  float w = clamp(t, 0.0, 1.0);
  return (1.0 - smoothstep(w-0.12, w+0.12, f))*smoothstep(0.0, 0.06, t); }
// 带断笔的排线（彩铅）
float hatchS(vec2 fp, float ang, float sp, float t, float jit){
  vec2 dd = vec2(cos(ang), sin(ang));
  float across = dot(fp, vec2(-dd.y, dd.x)) + (vnoise(fp*0.05)-0.5)*jit;
  float id = floor(across/sp);
  float brk = smoothstep(0.15, 0.4, vnoise(vec2(dot(fp, dd)*0.035, id*7.31)));
  return hatch(fp, ang, sp, t, jit)*mix(1.0, brk, 0.7); }
// 深度二阶差分：只在前后遮挡处出线，平坦斜坡不出线
float edgeD(vec2 uv, float w, float th){ vec2 px = w/res; float c = lin(uv);
  float l = lin(uv-vec2(px.x,0.0)), r = lin(uv+vec2(px.x,0.0)), u = lin(uv+vec2(0.0,px.y)), d = lin(uv-vec2(0.0,px.y));
  float lap = max(abs(l+r-2.0*c), abs(u+d-2.0*c));
  return smoothstep(th, th*2.0, lap/c); }
float edgeN(vec2 uv, float w, float th){ vec2 px = w/res; vec3 c = texture2D(tNormal, uv).xyz;
  float e = max(max(length(texture2D(tNormal, uv-vec2(px.x,0.0)).xyz-c), length(texture2D(tNormal, uv+vec2(px.x,0.0)).xyz-c)),
                max(length(texture2D(tNormal, uv+vec2(0.0,px.y)).xyz-c), length(texture2D(tNormal, uv-vec2(0.0,px.y)).xyz-c)));
  return smoothstep(th, th*1.4, e); }
float edgeM(vec2 uv, float w){ vec2 px = w/res; float c = mask(uv);
  return max(max(abs(mask(uv-vec2(px.x,0.0))-c), abs(mask(uv+vec2(px.x,0.0))-c)), max(abs(mask(uv+vec2(0.0,px.y))-c), abs(mask(uv-vec2(0.0,px.y))-c))); }
float dilateM(vec2 uv, float w){ vec2 px = w/res; float m = 0.0;
  for(int i=0;i<8;i++){ float a = float(i)*0.7853982; m = max(m, mask(uv + vec2(cos(a), sin(a))*px)); } return m; }
`;

// ---------- 各风格 ----------
const STYLES = {
  // 1. 复古滑雪海报：平涂色块、暖色天空、颗粒感，没有描边，角色一圈深蓝线
  poster: {
    name: '复古滑雪海报',
    theme: { skyTop: 0x2f6f9f, skyHor: 0xf2cf98, fog: 0xead9bb, fogNear: 120, fogFar: 1300, hemiSky: 0x7f9fd0, hemiGround: 0xf0dcc0 },
    uniforms: palette([
      0xf3e9d2, 0xd5dcd6, 0x9db7c4, 0x5b86a6, 0x2f4d6b, 0x1d2b40,
      0x2e6b5b, 0x5e9a76, 0xcc5a3c, 0x8a3a2a, 0xf0b64a, 0xe9876c,
      0xd8739a, 0x7a5aa6, 0xf2cf98, 0x3f78a8,
      0xf1cda6, 0xcf9466, 0x7d4a30,
    ]),
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec3 c = srgb(vUv);
        float m = mask(vUv);
        c = clamp((c-0.5)*1.12+0.5, 0.0, 1.0);
        vec3 p = nearestPal(c, 1.7);
        float e = max(edgeM(vUv, 1.6*uScale), m*max(edgeD(vUv, uScale, 0.08), edgeN(vUv, uScale, 0.5)));
        p = mix(p, vec3(0.114,0.169,0.251), e);
        // 印刷颗粒 + 纸纹 + 四角压暗
        p *= 0.95 + 0.07*hash(floor(fp));
        p *= 0.97 + 0.05*fbm(fp/55.0);
        vec2 q = vUv-0.5; p *= 1.0 - 0.22*dot(q,q);
        gl_FragColor = vec4(p, 1.0);
      }`,
  },

  // 2. 孔版印刷：荧光粉 / 蓝 / 黄三块版，网点 + 套色错位 + 油墨斑驳
  riso: {
    name: '孔版印刷',
    theme: { fog: 0xdfe8f5 },
    uniforms: (() => {
      const inks = [0x0078bf, 0xff48b0, 0xffe800].map(srgbVec);
      const a = inks.map((v) => new THREE.Vector3(1, 1, 1).sub(v));
      const M = new THREE.Matrix3().set(a[0].x, a[1].x, a[2].x, a[0].y, a[1].y, a[2].y, a[0].z, a[1].z, a[2].z).invert();
      return { sepInv: { value: M }, inkB: { value: inks[0] }, inkP: { value: inks[1] }, inkY: { value: inks[2] } };
    })(),
    frag: `
      uniform mat3 sepInv; uniform vec3 inkB; uniform vec3 inkP; uniform vec3 inkY;
      vec3 cov(vec2 uv){ vec3 c = srgb(uv); c = clamp((c-0.5)*1.15+0.52, 0.0, 1.0); return clamp(sepInv*(1.0-c), 0.0, 1.0); }
      float dots(vec2 fp, float k, float ang, float cell){
        float s = sin(ang), co = cos(ang);
        vec2 q = mat2(co, -s, s, co)*fp/cell;
        vec2 f = fract(q)-0.5;
        float r = sqrt(k)*0.74;
        return 1.0 - smoothstep(r-0.09, r+0.09, length(f)); }
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec2 px = uScale/res;
        float b = cov(vUv + vec2(1.4,-1.0)*px).x;
        float p = cov(vUv + vec2(-1.2,1.1)*px).y;
        float y = cov(vUv + vec2(0.4,0.8)*px).z;
        b = smoothstep(0.07, 0.95, b); p = smoothstep(0.07, 0.95, p); y = smoothstep(0.1, 0.95, y);
        // 油墨不匀：大片区域里有浅斑
        float blot = 0.82 + 0.3*fbm(fp/38.0);
        float hb = dots(fp, b*blot, 0.2618, 4.2);
        float hp = dots(fp, p*blot, 1.309, 4.2);
        float hy = dots(fp, y, 0.7854, 4.2);
        float mc = mask(vUv);
        hb = mix(hb, step(0.42, b), mc); hp = mix(hp, step(0.42, p), mc); hy = mix(hy, step(0.42, y), mc);
        // 角色描一圈蓝版
        float e = max(edgeM(vUv + vec2(1.4,-1.0)*px, 1.3*uScale), mask(vUv)*edgeD(vUv + vec2(1.4,-1.0)*px, uScale, 0.1));
        hb = max(hb, e);
        vec3 col = vec3(0.965, 0.945, 0.905);
        col *= mix(vec3(1.0), inkB, hb*0.93);
        col *= mix(vec3(1.0), inkP, hp*0.9);
        col *= mix(vec3(1.0), inkY, hy*0.85);
        col *= 0.95 + 0.05*hash(floor(fp*1.5));
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 3. 国风水墨：宣纸 + 分层墨色 + 飞白笔触，角色保留颜色（矿物色）
  ink: {
    name: '国风水墨',
    theme: { fog: 0xf2eee4, fogNear: 40, fogFar: 700, skyTop: 0xf2eee4, skyHor: 0xf2eee4 },
    uniforms: {},
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec2 wob = (vec2(vnoise(fp*0.045), vnoise(fp*0.045+17.0))-0.5)*3.0*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        float m = mask(uv);
        vec3 paper = vec3(0.941, 0.918, 0.859) * (0.95 + 0.06*fbm(fp/45.0)) * (0.985 + 0.03*fbm(fp*vec2(0.25,0.04)));
        float dens = smoothstep(0.08, 0.82, 1.0 - luma(c));
        // 皴擦：中间调里加斜向的干笔纹
        vec2 sd = vec2(fp.x*0.6 + fp.y*0.8, fp.y*0.6 - fp.x*0.8);
        float cun = smoothstep(0.58, 0.8, vnoise(vec2(sd.x*0.025, sd.y*0.4)));
        dens = clamp(dens + cun*0.14*smoothstep(0.3, 0.5, dens)*(1.0 - smoothstep(0.75, 0.95, dens)), 0.0, 1.0);
        float wn = fbm(fp/70.0 + 3.0);
        float q = clamp(floor(dens*4.0 + wn*0.9 - 0.25)/4.0, 0.0, 1.0);
        float ink = pow(clamp((mix(q, dens, 0.3) - 0.16)/0.8, 0.0, 1.0), 1.1);
        ink *= 1.0 - 0.75*smoothstep(60.0, 700.0, d);
        float sky = step(2600.0, d);
        ink = mix(ink, 0.10*smoothstep(0.45, 1.0, vUv.y)*fbm(fp/90.0), sky);
        vec3 inkCol = vec3(0.09, 0.09, 0.10);
        vec3 col = mix(paper, inkCol, ink*0.94);
        float w = (0.9 + 1.4*vnoise(fp*0.03))*uScale;
        float near = 1.0 - smoothstep(30.0, 160.0, d);
        float e = max(edgeD(uv, w, 0.07), edgeN(uv, w, 0.34)*near*0.85);
        e = max(e, edgeM(uv, w*1.2));
        e *= 1.0 - 0.7*smoothstep(80.0, 900.0, d);
        e *= smoothstep(0.15, 0.55, vnoise(fp*vec2(0.08,0.2)) + 0.25);
        if (m > 0.5) {
          float l = luma(c);
          vec3 hue = c/max(l, 0.05);
          vec3 pc = clamp(hue*((floor(l*3.0)+0.65)/3.0), 0.0, 1.0);
          pc = mix(vec3(luma(pc)), pc, 0.85) * vec3(1.04, 0.97, 0.88);
          col = pc * (0.94 + 0.06*fbm(fp/20.0));
        }
        col = mix(col, inkCol, e*0.92);
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 4. 低保真像素：降分辨率 + 13 色调色板 + 有序抖动 + 一像素描边
  pixel: {
    name: '低保真像素',
    theme: {},
    uniforms: palette([
      0xf4f1e8, 0xc4d6ea, 0x8aa2d4, 0x5262a8, 0x2a2550, 0x14122a,
      0x2f6b5b, 0x6fae6a, 0xe0703c, 0x8e3b3b, 0xf4c552, 0xee7aa2,
      0x7450b0, 0x62c6de, 0x3b8ad9,
      0xf4d0a8, 0xd0935f, 0x7f4a2e,
    ]),
    frag: `
      float bayer(vec2 p){ int i = int(mod(p.x,4.0)) + int(mod(p.y,4.0))*4;
        float b[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.); return (b[i]+0.5)/16.0; }
      void main(){
        float bs = max(2.0, floor(3.2*uScale + 0.5));
        vec2 cell = floor(gl_FragCoord.xy/bs);
        vec2 uv = (cell + 0.5)*bs/res;
        vec3 c = srgb(uv);
        c = clamp((c-0.5)*1.1+0.5, 0.0, 1.0);
        c += (bayer(cell) - 0.5)*0.11*(1.0 - mask(uv));
        vec3 p = nearestPal(c, 1.5);
        // 角色不走调色板（肤色容易被拽成绿 / 橙），直接按通道压成 7 阶
        p = mix(p, floor(c*6.0 + 0.5)/6.0, mask(uv));
        float e = max(edgeD(uv, bs, 0.12), edgeM(uv, bs));
        p = mix(p, vec3(0.078, 0.071, 0.165), step(0.5, e));
        gl_FragColor = vec4(p, 1.0);
      }`,
  },

  // 5. 剪纸拼贴：彩色卡纸平涂 + 纸纹 + 层层投影，角色外圈留白边
  paper: {
    name: '剪纸拼贴',
    theme: { fog: 0xd8e6f0 },
    uniforms: palette([
      0xfbf7ee, 0xdbe7f0, 0xa9c4e0, 0x6a8fc8, 0x34477a,
      0x3f8a5f, 0x24573f, 0xc08552, 0xd9503f, 0x8f3a33,
      0xf2c23d, 0xf08fb0, 0x7a5bb5, 0x9cc9ea, 0x2a2a3a,
      0xf6d4b0, 0xd59a6a, 0x7f4c32,
    ]),
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec2 wob = (vec2(vnoise(fp*0.035), vnoise(fp*0.035+9.0))-0.5)*2.6*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        float m = mask(uv);
        c = clamp((c-0.5)*1.1+0.5, 0.0, 1.0);
        vec3 p = nearestPal(c, 1.8);
        p *= 0.95 + 0.07*fbm(fp/80.0);
        p *= 0.975 + 0.04*fbm(fp*vec2(0.35,0.06));
        // 上层纸片往右下投的影
        vec2 so = vec2(-2.6, 3.0)*uScale/res;
        float sh = 0.0;
        for (int i=1;i<=3;i++){ float k = float(i)/3.0; float o = lin(uv + so*(0.5+k)); sh += smoothstep(0.03, 0.1, (d-o)/d); }
        sh /= 3.0;
        p *= 1.0 - 0.3*sh;
        // 角色：贴纸白边
        float dm = dilateM(uv, 3.2*uScale);
        p = mix(p, vec3(0.99, 0.98, 0.95), (1.0-m)*dm);
        float rim = (1.0-m)*dilateM(uv + so*1.4, 3.2*uScale)*(1.0-dm);
        p *= 1.0 - 0.25*rim;
        gl_FragColor = vec4(p, 1.0);
      }`,
  },
  // 6. 木刻版画：米纸 + 黑墨排线刻痕，暗部整块黑再刻白线；角色用红 / 赭 / 靛几块套色
  woodcut: {
    name: '木刻版画',
    theme: { fog: 0xefe5cf, fogNear: 60, fogFar: 950 },
    uniforms: palette([0xefe5cf, 0xc8372d, 0xd9a13b, 0x2f5d7c, 0x1a1612, 0xe9c9a0, 0x8a5a3a], 'palB'),
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec2 wob = (vec2(vnoise(fp*0.06), vnoise(fp*0.06+5.0))-0.5)*1.6*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        float m = mask(uv);
        float t = 1.0 - smoothstep(0.25, 0.9, luma(c));
        t *= 1.0 - 0.75*smoothstep(120.0, 900.0, d);
        float ink = max(hatch(fp, 0.55, 3.6, t*1.05, 3.0), hatch(fp, 2.2, 3.6, (t-0.5)*1.5, 3.0));
        float solid = step(0.8, t);
        float gouge = hatch(fp, 0.5, 8.0, 0.22, 7.0) * step(0.45, vnoise(fp*0.035));
        ink = max(ink, solid*(1.0 - gouge));
        float sky = step(2600.0, d);
        ink = mix(ink, hatch(fp, 0.0, 6.5, 0.16*smoothstep(0.45, 1.0, vUv.y), 2.0), sky);
        float near = 1.0 - smoothstep(40.0, 180.0, d);
        float e = max(edgeD(uv, 1.4*uScale, 0.07), edgeN(uv, 1.2*uScale, 0.34)*near);
        e = max(e, edgeM(uv, 1.8*uScale));
        ink = max(ink, e);
        vec3 paper = vec3(0.937, 0.898, 0.812)*(0.95 + 0.06*fbm(fp/40.0));
        vec3 inkC = vec3(0.10, 0.085, 0.07);
        ink *= 0.88 + 0.12*step(0.3, vnoise(fp*1.2));
        vec3 col = mix(paper, inkC, ink);
        if (m > 0.5) {
          vec3 blk = nearestPalB(c, 2.2)*(0.94 + 0.06*fbm(fp/16.0));
          col = mix(blk, inkC, max(e, edgeN(uv, uScale, 0.4)));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 7. 蓝晒：普鲁士蓝单色 + 纸纤维 + 手刷药水的毛边；角色是茶褐色调
  cyan: {
    name: '蓝晒',
    theme: { fog: 0xe6eef2, fogNear: 100, fogFar: 1200 },
    uniforms: {},
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec3 c = srgb(vUv);
        float m = mask(vUv);
        float L = luma(c);
        float v = smoothstep(0.12, 0.95, L) + (fbm(fp/60.0)-0.5)*0.14;
        vec3 deep = vec3(0.055, 0.16, 0.31), mid = vec3(0.15, 0.39, 0.60), pale = vec3(0.70, 0.83, 0.90), paper = vec3(0.965, 0.955, 0.92);
        vec3 col = v < 0.4 ? mix(deep, mid, v/0.4) : (v < 0.75 ? mix(mid, pale, (v-0.4)/0.35) : mix(pale, paper, clamp((v-0.75)/0.25, 0.0, 1.0)));
        if (m > 0.5) {
          float u = smoothstep(0.08, 0.92, L);
          vec3 s0 = vec3(0.22, 0.11, 0.06), s1 = vec3(0.70, 0.42, 0.24), s2 = vec3(0.98, 0.90, 0.76);
          col = u < 0.5 ? mix(s0, s1, u*2.0) : mix(s1, s2, (u-0.5)*2.0);
        }
        float e = max(edgeD(vUv, uScale, 0.08), edgeM(vUv, 1.3*uScale));
        col = mix(col, v > 0.55 ? deep : paper, e*0.8);
        col *= 0.955 + 0.07*fbm(fp*vec2(0.32, 0.05) + 3.0);
        col *= 0.97 + 0.04*vnoise(fp*0.9);
        vec2 R = res/uScale;
        float bd = min(min(fp.x, R.x-fp.x), min(fp.y, R.y-fp.y));
        float coat = smoothstep(4.0, 22.0, bd + (fbm(vec2(fp.x+fp.y, fp.y-fp.x)*0.045)-0.5)*36.0);
        col = mix(paper, col, coat);
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 8. 粉笔黑板：墨绿黑板 + 擦痕，场景用粉笔排线，角色用彩色粉笔
  chalk: {
    name: '粉笔黑板',
    theme: { fog: 0x33433c, fogNear: 60, fogFar: 800, skyTop: 0x24302b, skyHor: 0x2e3c36 },
    uniforms: {
      ...palette([0xeeeee6, 0xa9cfe6, 0x8fc58a, 0xe8a05c, 0xc9c9c0, 0x6f9fbf]),
      ...palette([0xf4f2ea, 0xf2d86b, 0xf29bb8, 0x8cc7e8, 0x9bd88a, 0xf2a65a, 0xb9a0e8, 0xe86a6a, 0xf2d2b0, 0xb07850], 'palB'),
    },
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        vec2 wob = (vec2(vnoise(fp*0.05), vnoise(fp*0.05+3.0))-0.5)*2.0*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        float m = mask(uv);
        float L = luma(c);
        vec3 board = vec3(0.13, 0.18, 0.16)*(0.88 + 0.22*fbm(fp/110.0));
        board += vec3(0.06)*smoothstep(0.55, 0.85, fbm(vec2(fp.x*0.008 + fp.y*0.004, fp.y*0.03) + 7.0));
        // 粉笔颗粒顺着笔触方向拉长，不要电视雪花
        vec2 sd = vec2(cos(0.4), sin(0.4));
        float grain = smoothstep(0.25, 0.7, vnoise(vec2(dot(fp, sd)*0.28, dot(fp, vec2(-sd.y, sd.x))*0.85)));
        grain = mix(grain, 1.0, 0.35*smoothstep(0.4, 0.8, fbm(fp/30.0)));
        float k = smoothstep(0.12, 0.95, L);
        // 抹开的粉笔底色 + 稀疏的斜向笔触
        float smudge = 0.6 + 0.4*fbm(vec2(dot(fp, sd)*0.025, dot(fp, vec2(-sd.y, sd.x))*0.07) + 2.0);
        float cov = k*0.8*smudge*mix(0.68, 1.0, grain);
        vec3 col = mix(board, nearestPal(c, 1.5), cov);
        if (m > 0.5) {
          vec3 cc = nearestPalB(c, 2.0);
          col = mix(board, cc, mix(0.65, 1.0, grain)*smoothstep(0.02, 0.2, L + 0.12));
        }
        float near = 1.0 - smoothstep(30.0, 150.0, d);
        float e = max(edgeD(uv, 1.2*uScale, 0.07), edgeM(uv, 1.5*uScale));
        e = max(e, edgeN(uv, uScale, 0.35)*near*0.8);
        e *= (1.0 - 0.6*smoothstep(80.0, 700.0, d))*mix(0.45, 1.0, grain);
        col = mix(col, vec3(0.94, 0.94, 0.9), e*0.9);
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 9. 彩铅手绘：白纸 + 斜向彩铅排线（颜色故意涂出线一点）+ 铅笔勾边
  pencil: {
    name: '彩铅手绘',
    theme: {},
    uniforms: {},
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        float m0 = mask(vUv);
        vec2 wob = (vec2(fbm(fp*0.03), fbm(fp*0.03+4.0))-0.5)*4.0*mix(1.0, 0.35, m0)*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        float L = luma(c);
        vec3 paper = vec3(0.985, 0.978, 0.958)*(0.975 + 0.025*vnoise(fp*0.7));
        vec3 pc = clamp(mix(vec3(L), c, 1.35), 0.0, 1.0);
        float k = clamp((1.0 - L)*1.25 + length(c - vec3(L))*0.9, 0.0, 1.0);
        k *= 1.0 - 0.55*smoothstep(150.0, 1100.0, d);
        float tooth = smoothstep(0.2, 0.6, vnoise(fp*1.15));
        float s1 = hatchS(fp, 0.95, 2.5, k*1.05, 3.0);
        float s2 = hatchS(fp, 2.35, 2.5, (k-0.45)*1.6, 3.0);
        float cov = max(s1, s2)*mix(0.45, 1.0, tooth);
        vec3 col = mix(paper, pc*mix(1.0, 0.82, s2), cov);
        float near = 1.0 - smoothstep(30.0, 150.0, d);
        float e = max(edgeD(vUv, uScale, 0.07), edgeM(vUv, 1.2*uScale));
        e = max(e, edgeN(vUv, uScale, 0.35)*near*0.7);
        e *= mix(0.35, 1.0, tooth)*(1.0 - 0.6*smoothstep(60.0, 700.0, d));
        col = mix(col, vec3(0.24, 0.23, 0.26), e*0.8);
        gl_FragColor = vec4(col, 1.0);
      }`,
  },

  // 10. 霓虹蒸汽波：亮度映射到 紫-品红-橙-奶油 渐变，青色霓虹描边 + 光晕 + 扫描线
  neon: {
    name: '霓虹蒸汽波',
    theme: { skyTop: 0x14062e, skyHor: 0xffc890, fog: 0xc06a8a, fogNear: 120, fogFar: 1100 },
    uniforms: palette([0x0b0320, 0x2a0b5a, 0x7a1c8c, 0xe0407a, 0xff9a5a, 0xffe6b0]),
    frag: `
      void main(){
        vec3 c = srgb(vUv);
        float d = lin(vUv);
        float m = mask(vUv);
        float L = luma(c);
        vec3 col = gradMap(clamp(L*1.05 - 0.02, 0.0, 1.0));
        if (m > 0.5) col = clamp(mix(vec3(L), c, 1.6)*1.08, 0.0, 1.0);
        float e = max(edgeD(vUv, uScale, 0.07), edgeM(vUv, 1.4*uScale));
        float g = 0.0;
        for (int i=0;i<8;i++){ float a = float(i)*0.7854; g += edgeD(vUv + vec2(cos(a), sin(a))*3.5*uScale/res, 2.0*uScale, 0.07); }
        g /= 8.0;
        float fade = 1.0 - 0.6*smoothstep(150.0, 1000.0, d);
        vec3 neon = mix(vec3(0.18, 0.9, 0.92), vec3(1.0, 0.36, 0.82), m);
        col += neon*g*0.55*fade;
        col = mix(col, neon*1.15, e*fade);
        col *= 0.93 + 0.07*step(0.5, fract(gl_FragCoord.y/(3.0*uScale)));
        vec2 q = vUv - 0.5;
        col *= 1.0 - 0.7*dot(q, q);
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }`,
  },

  // 11. 水彩：颜色晕出线外、按明度分几层水渍、颜料在边缘积深、纸面颗粒，加淡铅笔线
  water: {
    name: '水彩',
    theme: { fog: 0xe4eef6 },
    uniforms: {},
    frag: `
      void main(){
        vec2 fp = gl_FragCoord.xy/uScale;
        float m0 = mask(vUv);
        vec2 wob = (vec2(fbm(fp*0.02), fbm(fp*0.02+11.0))-0.5)*7.0*mix(1.0, 0.3, m0)*uScale/res;
        vec2 uv = vUv + wob;
        vec3 c = srgb(uv);
        float d = lin(uv);
        vec3 paper = vec3(0.992, 0.984, 0.965);
        vec3 pig = (1.0 - c)*0.88;
        float a = luma(pig);
        float aq = floor(a*4.0 + fbm(fp/45.0)*0.9)/4.0;
        pig *= mix(1.0, aq/max(a, 0.02), 0.65);
        pig *= smoothstep(0.03, 0.12, a);
        float gran = vnoise(fp*0.8)*0.5 + vnoise(fp*2.2)*0.5;
        pig *= 0.82 + 0.36*gran;
        vec2 px = 2.0*uScale/res;
        float lg = abs(luma(srgb(uv+vec2(px.x,0.0))) - luma(srgb(uv-vec2(px.x,0.0)))) + abs(luma(srgb(uv+vec2(0.0,px.y))) - luma(srgb(uv-vec2(0.0,px.y))));
        pig *= 1.0 + smoothstep(0.03, 0.2, lg)*0.7;
        vec3 col = paper*(1.0 - clamp(pig, 0.0, 1.0));
        float e = max(edgeD(vUv, uScale, 0.07), edgeM(vUv, 1.2*uScale))*(1.0 - 0.75*smoothstep(50.0, 600.0, d));
        col = mix(col, vec3(0.36, 0.34, 0.38), e*0.45);
        col *= 0.975 + 0.035*fbm(fp*0.45);
        gl_FragColor = vec4(col, 1.0);
      }`,
  },
};

for (const k in STYLES) {
  const s = STYLES[k];
  s.mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: COMMON + s.frag,
    uniforms: {
      tColor: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture }, tNormal: { value: normRT.texture },
      res: { value: new THREE.Vector2() }, cNear: { value: 0.3 }, cFar: { value: 5000 }, uScale: { value: 1 },
      ...(s.uniforms.pal ? {} : palette([0xffffff])),
      ...(s.uniforms.palB ? {} : palette([0xffffff], 'palB')),
      ...s.uniforms,
    },
    depthTest: false, depthWrite: false,
  });
}

// ---------- 法线 + 角色遮罩那一遍 ----------
const _size = new THREE.Vector2();
const _clear = new THREE.Color();
function charRoots() {
  const roots = [];
  for (const r of g.racers || []) if (r.skier && r.skier.group) roots.push(r.skier.group);
  for (const s of g.lobbySkiers || []) if (s.group) roots.push(s.group);
  return roots;
}
function renderNormals(scene, cam) {
  const chars = new Set();
  for (const root of charRoots()) root.traverse((o) => chars.add(o));
  const swapped = [], hidden = [];
  scene.traverse((o) => {
    if (!o.visible) return;
    if (o === g.sky || o.isPoints || o.isSprite || o.isLine) {
      o.visible = false;
      hidden.push(o);
      return;
    }
    if (!o.isMesh) return;
    const m = o.material;
    if (Array.isArray(m) || m.transparent || m.blending !== THREE.NormalBlending || !m.depthWrite) {
      o.visible = false;
      hidden.push(o);
      return;
    }
    swapped.push(o, m);
    o.material = chars.has(o) ? N_CHAR : m.flatShading ? N_ENV_FLAT : N_ENV_SMOOTH;
  });
  // 天空藏起来了，但它在 traverse 里被跳过的子节点不用管
  R.getClearColor(_clear);
  const a = R.getClearAlpha();
  const fog = scene.fog;
  scene.fog = null;
  R.setClearColor(0x000000, 0);
  R.setRenderTarget(normRT);
  R.clear();
  rawRender(scene, cam);
  R.setClearColor(_clear, a);
  scene.fog = fog;
  for (let i = 0; i < swapped.length; i += 2) swapped[i].material = swapped[i + 1];
  for (const o of hidden) o.visible = true;
}

let current = null;
R.render = function (scene, cam) {
  if (!current || scene !== g.scene || R.getRenderTarget() !== null || R.getScissorTest()) return rawRender(scene, cam);
  R.getDrawingBufferSize(_size);
  if (sceneRT.width !== _size.x || sceneRT.height !== _size.y) {
    sceneRT.setSize(_size.x, _size.y);
    normRT.setSize(_size.x, _size.y);
  }
  R.setRenderTarget(sceneRT);
  rawRender(scene, cam);
  renderNormals(scene, cam);
  R.setRenderTarget(null);
  const u = current.mat.uniforms;
  u.res.value.copy(_size);
  u.cNear.value = cam.near;
  u.cFar.value = cam.far;
  u.uScale.value = _size.y / 585;
  quad.material = current.mat;
  rawRender(postScene, postCam);
};

// ---------- 切换 ----------
const THEME_KEYS = ['skyTop', 'skyHor', 'fog', 'fogNear', 'fogFar', 'hemiSky', 'hemiGround'];
function applyThemePatch(patch) {
  const t = { ...g.theme, ...(patch || {}) };
  g.skyMat.uniforms.top.value.set(t.skyTop);
  g.skyMat.uniforms.hor.value.set(t.skyHor);
  g.scene.fog.color.set(t.fog);
  g.scene.fog.near = t.fogNear;
  g.scene.fog.far = t.fogFar;
  g.hemi.color.set(t.hemiSky);
  g.hemi.groundColor.set(t.hemiGround);
}

window.__styles = Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, s.name]));
window.__style = (key) => {
  current = key ? STYLES[key] : null;
  applyThemePatch(current && current.theme);
  return key ? current.name : '原版';
};
// 同步地画一帧再立刻读画布（不开 preserveDrawingBuffer 也能读到）
window.__grab = (key) => {
  window.__style(key);
  const cam = g.replay && g.replay.on ? g.replay.cam : g.camera;
  R.render(g.scene, cam);
  return R.domElement.toDataURL('image/png');
};
window.__save = (name, url) =>
  fetch('http://localhost:5197/save?name=' + encodeURIComponent(name), { method: 'POST', body: url }).then((r) => r.text());
export { STYLES, THEME_KEYS };
