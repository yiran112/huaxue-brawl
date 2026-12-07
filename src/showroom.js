// 展厅：成长 / 车库 / 角色页的背景。一间天蓝色的圆形派对展厅（墙上挂彩旗），中间是蓝白两层的圆形展台，玩家的角色踩着装备站在台上。
// 整间展厅是封闭的，主程序把它放在离赛道很远的高空，从里面看不到外面的雪山。
import * as THREE from 'three';
import { Skier, lam } from './skier.js';
import { canvasTex, glowTexture } from './props.js';
import { makeGearPreview } from './gearThumb.js';

const R = 18; // 展厅半径
const H = 15; // 展厅高度
export const STAGE_TOP = 0.34; // 展台台面离地高度
// 角色默认朝向：面对镜头（镜头在 +Z 一侧），再侧过去一点
const FACE = Math.PI - 0.62;
const WARDROBE_ANGLE = { front: Math.PI - 0.25, back: -0.32 };
// 车库里只摆装备时：侧得更多（看得到整条板），最长的一边放大到 GEAR_SIZE 米，
// 往镜头这边倾 GEAR_TILT，板面上的图案看得清；悬多高按装备的样子算（见 placeGear），上下浮动 GEAR_BOB
const GEAR_FACE = Math.PI - 1.05;
const GEAR_SIZE = 4.2;
export const GEAR_TILT = 0.32;
export const GEAR_BOB = 0.05;
export const GEAR_CLEAR = 0.15; // 转到哪个方向、浮到最低，离台面也至少留这么高
const HOLO_FONT = '900 168px "Arial Black", Impact, "Microsoft YaHei", sans-serif';

// 只摆装备时的摆法：包围盒中心对准转轴，最长的一边放大到 GEAR_SIZE。
// 圆的（雪圈、飞碟）宽和长差不多，同样长度看着大一圈，按宽的 1.5 倍算。
// 往镜头倾以后，朝着镜头的那一头会往下沉：顶点离转轴的水平距离是 r，不管转到哪个方向最多沉 r·sin(倾角)。
// 按沉得最深的顶点把装备抬起来，左右拖着转一整圈也碰不到台面（高的载具抬得多，扁的板子抬得少）。
// 返回 lift：支架离台面多高；top：转一圈装备最高能到离台面多高，镜头按它框
const _v = new THREE.Vector3();
export function placeGear(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const k = GEAR_SIZE / Math.max(size.x, size.z, Math.min(size.x, size.z) * 1.5);
  const cos = Math.cos(GEAR_TILT);
  const sin = Math.sin(GEAR_TILT);
  let sink = 0;
  let rise = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).sub(c).multiplyScalar(k);
      const r = Math.hypot(_v.x, _v.z) * sin;
      sink = Math.max(sink, r - _v.y * cos);
      rise = Math.max(rise, r + _v.y * cos);
    }
  });
  root.scale.setScalar(k);
  root.position.copy(c).multiplyScalar(-k);
  const lift = sink + GEAR_BOB + GEAR_CLEAR;
  return { lift, top: lift + GEAR_BOB + rise };
}

const basic = (opts) => new THREE.MeshBasicMaterial({ fog: false, ...opts });
const glow = (opts) => basic({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...opts });

// 墙面：天蓝渐变 + 宽竖条纹 + 白色圆点，中间一圈彩旗，墙脚一圈深天蓝护墙板，绕一圈重复三次。
// 画布 2048×512 贴到 37.7 米宽、15 米高的一段墙上，竖着被拉长约 1.6 倍，所以圆点画成扁椭圆，贴上去才是圆的。
// 镜头只看得到墙的下半截（画布 y > 240），彩旗和护墙板都画在这一段
const WALL_SQUASH = 0.63;
const FLAGS = ['#ffd43b', '#ff5c8a', '#3fd68b', '#ff9a2e', '#a274ff', '#ffffff'];
function wallTex() {
  const t = canvasTex(2048, 512, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#2a6fe0');
    bg.addColorStop(0.5, '#3d8bff');
    bg.addColorStop(1, '#62adff');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // 宽竖条纹
    const n = 16;
    const sw = w / n;
    g.fillStyle = 'rgba(255, 255, 255, 0.1)';
    for (let i = 0; i < n; i += 2) g.fillRect(i * sw, 0, sw, h);
    // 白色圆点（错开排）
    g.fillStyle = 'rgba(255, 255, 255, 0.2)';
    const step = 64;
    for (let row = 0, y = 20; y < 440; y += step * WALL_SQUASH, row++) {
      for (let x = (row % 2) * step / 2; x < w + step; x += step) {
        g.beginPath();
        g.ellipse(x, y, 7, 7 * WALL_SQUASH, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 彩旗：每一段绳子往下垂一点，挂一串三角旗
    const spans = 8;
    const sp = w / spans;
    for (let i = 0; i < spans; i++) {
      const x0 = i * sp;
      const sag = (x) => 262 + Math.sin(((x - x0) / sp) * Math.PI) * 34;
      g.strokeStyle = '#1e2a5a';
      g.lineWidth = 3;
      g.beginPath();
      for (let x = x0; x <= x0 + sp; x += 8) {
        if (x === x0) g.moveTo(x, sag(x));
        else g.lineTo(x, sag(x));
      }
      g.stroke();
      const flags = 7;
      for (let k = 0; k < flags; k++) {
        const fx = x0 + ((k + 0.5) / flags) * sp;
        const fw = (sp / flags) * 0.72;
        const y = sag(fx);
        g.beginPath();
        g.moveTo(fx - fw / 2, y);
        g.lineTo(fx + fw / 2, y);
        g.lineTo(fx, y + 52);
        g.closePath();
        g.fillStyle = FLAGS[(i * flags + k) % FLAGS.length];
        g.fill();
        g.lineWidth = 3;
        g.stroke();
      }
    }
    // 墙脚：深天蓝护墙板，上沿一道深色描边和一道白边，板上一排竖缝
    g.fillStyle = '#2f6be8';
    g.fillRect(0, 446, w, h - 446);
    g.fillStyle = '#1e2a5a';
    g.fillRect(0, 440, w, 6);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 446, w, 7);
    g.fillStyle = 'rgba(31, 79, 184, 0.7)';
    for (let x = 0; x < w; x += 64) g.fillRect(x, 466, 4, h - 466);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

// 地面：中间浅蓝、往外渐渐变成天蓝，外圈一圈放射状的浅色扇面，几道白色同心圈
function floorTex() {
  return canvasTex(1024, 1024, (g, w) => {
    const c = w / 2;
    const bg = g.createRadialGradient(c, c, 0, c, c, c);
    bg.addColorStop(0, '#b8dcff');
    bg.addColorStop(0.3, '#93c7ff');
    bg.addColorStop(0.7, '#66acff');
    bg.addColorStop(1, '#4a95f2');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, w);
    g.fillStyle = 'rgba(255, 255, 255, 0.16)';
    const n = 24;
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      g.beginPath();
      g.arc(c, c, c, a0, a1);
      g.arc(c, c, 170, a1, a0, true);
      g.closePath();
      g.fill();
    }
    for (const [r, alpha, lw] of [[170, 0.9, 6], [230, 0.6, 3], [320, 0.45, 3], [420, 0.35, 3]]) {
      g.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      g.lineWidth = lw;
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

// 光柱：上亮下淡
function beamTex() {
  return canvasTex(8, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.7, 'rgba(255,255,255,0.25)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
}

function flat(geo, mat, y) {
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

export class Showroom {
  constructor() {
    const g = (this.group = new THREE.Group());
    g.visible = false;
    this.t = 0;
    this.yaw = 0;
    this.skier = null;
    this.lookKey = '';
    this.label = null;

    // 外壳
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 72, 1, true), basic({ map: wallTex(), side: THREE.BackSide })).translateY(H / 2));
    g.add(flat(new THREE.CircleGeometry(R, 72), basic({ map: floorTex() }), 0));
    const ceil = flat(new THREE.CircleGeometry(R, 48), basic({ color: 0x2f7cf0, side: THREE.BackSide }), H);
    g.add(ceil);

    // 展台：天蓝底座 + 浅蓝台面，台沿一圈黄边
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.7, 0.24, 72), lam(0x3d8bff));
    base.position.y = 0.12;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.1, 72), lam(0xa8d2ff));
    top.position.y = STAGE_TOP - 0.05;
    g.add(base, top);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.05, 8, 96), basic({ color: 0xffd43b }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = STAGE_TOP - 0.02;
    g.add(rim);
    g.add(flat(new THREE.RingGeometry(1.52, 1.62, 72), basic({ color: 0x7fc8fd }), STAGE_TOP + 0.004));
    // 地上绕着展台的黄圈，会慢慢呼吸；外面再一道白圈。地面偏亮，用普通混合（叠加发光在亮地上看不见）
    this.ring = flat(new THREE.RingGeometry(3.1, 3.26, 96), basic({ color: 0xffd43b, transparent: true, opacity: 0.9, depthWrite: false }), 0.02);
    g.add(this.ring);
    g.add(flat(new THREE.RingGeometry(4.7, 4.8, 96), basic({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }), 0.02));
    // 展台周围地面被照亮的一片
    const pool = flat(new THREE.PlaneGeometry(17, 17), basic({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0.24, depthWrite: false }), 0.015);
    g.add(pool);
    // 从顶上打下来的光柱
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 3.5, 13, 40, 1, true), glow({ map: beamTex(), color: 0xffffff, opacity: 0.06, side: THREE.DoubleSide }));
    beam.position.y = STAGE_TOP + 6.5;
    g.add(beam);

    // 背后的大字招牌：白字深色粗描边
    this.holoTex = canvasTex(1024, 256, () => {});
    this.holo = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), basic({ map: this.holoTex, transparent: true, depthWrite: false }));
    this.holo.position.set(0, 3.7, -7.5);
    g.add(this.holo);

    // 转台：只转角色，展台本身是圆的不用转
    this.turn = new THREE.Group();
    this.turn.position.y = STAGE_TOP;
    g.add(this.turn);
    // 脚下一团软阴影，顺着装备的方向拉长，跟着角色一起转（展厅里不用实时阴影）
    const shadow = basic({ map: glowTexture(), color: 0x1e2a5a, transparent: true, opacity: 0.4, depthWrite: false });
    this.turn.add(flat(new THREE.PlaneGeometry(2.7, 3.9), shadow, 0.008));

    // 只摆装备时的支架：往镜头倾，里面一层跟着转台转
    this.stand = new THREE.Group();
    this.stand.position.y = STAGE_TOP;
    this.stand.rotation.x = GEAR_TILT;
    this.spinner = new THREE.Group();
    this.stand.add(this.spinner);
    g.add(this.stand);
    this.gear = null;
    this.gearLift = 0;
    this.gearTop = 0;
  }

  // 换装备、换造型后重新拼一个角色。gearOnly：不摆人，只把装备放大了悬在台上（车库看装备）
  setLook(look, gearOnly = false) {
    const key = JSON.stringify(look) + gearOnly;
    if (key === this.lookKey) return;
    this.lookKey = key;
    if (this.skier) this.skier.dispose();
    if (this.gear) this.gear.removeFromParent();
    this.gear = null;
    if (!gearOnly) {
      // 不做按关节合并：展台上一次只画一个人，合并省下的绘制次数不多，
      // 可玩家每点一下换装都要重拼一遍，合并那一下在手机上反而会让点击卡一下
      this.skier = new Skier({ ...look });
      this.turn.add(this.skier.group);
      return;
    }
    // 从拼好的角色身上把装备摘下来，放大、抬高到倾过来也碰不到台面
    const { root, skier } = makeGearPreview(look.gear, look);
    const { lift, top } = placeGear(root);
    this.gearLift = lift;
    this.gearTop = top;
    this.spinner.add(root);
    this.skier = skier;
    this.gear = root;
  }

  setLabel(text) {
    if (text === this.label) return;
    this.label = text;
    const cv = this.holoTex.image;
    const g = cv.getContext('2d');
    const w = cv.width;
    const h = cv.height;
    g.clearRect(0, 0, w, h);
    g.font = HOLO_FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // 字太长就整体压窄，保证不出画布
    const k = Math.min(1, (w - 60) / g.measureText(text).width);
    g.save();
    g.translate(w / 2, h / 2 + 8);
    g.scale(k, 1);
    // 先压一层往下错开的深色字当厚度，再描粗边、填白字
    g.lineJoin = 'round';
    g.fillStyle = '#1e2a5a';
    g.strokeStyle = '#1e2a5a';
    g.lineWidth = 22;
    g.strokeText(text, 0, 12);
    g.fillText(text, 0, 12);
    g.strokeText(text, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillText(text, 0, 0);
    g.restore();
    this.holoTex.needsUpdate = true;
  }

  // 切换装扮部位时转到对应方向，同一部位内保留手动旋转的角度。
  setView(view) {
    if (view === this.view) return;
    this.view = view;
    this.yaw = 0;
    this.holo.visible = !view;
  }

  drag(dx) {
    this.yaw += dx * 0.012;
  }

  update(dt) {
    this.t += dt;
    const t = this.t;
    if (this.gear) {
      // 只摆装备：慢慢上下浮动，会转的灯圈照样转；脚下那团阴影跟着装备一起转
      this.spinner.rotation.y = GEAR_FACE + this.yaw + Math.sin(t * 0.4) * 0.12;
      this.stand.position.y = STAGE_TOP + this.gearLift + Math.sin(t * 1.3) * GEAR_BOB;
      for (const s of this.skier.gearFx.spin) s.rotation.y += s.userData.spin * dt;
      this.turn.rotation.y = this.spinner.rotation.y;
    } else {
      if (this.skier) this.skier.update(dt, { grounded: true, speed: 0, steer: Math.sin(t * 0.7) * 0.16 });
      this.turn.rotation.y = (WARDROBE_ANGLE[this.view] ?? FACE) + this.yaw + Math.sin(t * 0.4) * 0.1;
    }
    this.holo.position.y = 3.7 + Math.sin(t * 1.2) * 0.06;
    this.ring.material.opacity = 0.65 + Math.sin(t * 1.6) * 0.25;
  }
}
