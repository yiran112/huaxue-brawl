// 选手：滑雪物理 + 翻滚 + 机器人 AI
import * as THREE from 'three';
import { Skier } from './skier.js';
import { Trail, COL } from './fx.js';
import { nameSprite } from './props.js';
import { clamp, lerp, damp, wrapAngle } from './util.js';
import { WEAPONS } from './config.js';
import { gearMods, trailColor } from './gear.js';
import { Chain } from './chain.js';
import { landingLoad, landingSpeedFactor } from './landing.js';

const G = 24;
const TAU = Math.PI * 2;
const FLIP_RATE = TAU / 0.85; // 一个跟头 0.85 秒
const FLIP_TOL = 0.8; // 落地时允许的角度误差（弧度）
const SPIN_RATE = TAU / 0.75; // 转体一圈 0.75 秒
const SPIN_TOL = 0.85;
const SPIN_SNAP = 1.0; // 松手时离整圈不到这么多，会自己慢慢转正
const GRAB_MIN = 0.25; // 抓板至少抓这么久才算一招
const DRIFT_L1 = 0.55; // 漂移蓄力：小喷射
const DRIFT_L2 = 1.2; // 漂移蓄力：大喷射
const SHORTCUT_CHANCE = [0, 0.12, 0.4]; // 机器人按难度（简单/普通/困难）尝试近道的概率
const PLANT_IMPACT = 10; // 翻滚中砸向地面的速度超过它，就一头栽进雪里
const PLANT_TIME = 1.25; // 倒插在雪里蹬腿的时间
const PLANT_DEPTH = 0.95; // 埋多深：正好埋到腰，只剩两条腿在外面
const NITRO_MAX = 2; // 氮气最多存几瓶
const NITRO_TIME = 1.4; // 一瓶喷多久
const DRAFT_LEN = 26; // 前面的人离自己多远之内算吸尾流（米）
const DRAFT_W = 2.4; // 横向偏开多少还算在尾流里
const BOT_NITRO = [0.25, 0.7, 1.5]; // 机器人有氮气时，直道上每秒放的概率（按难度）
const NET_DELAY = 0.1; // 联机：别人的角色按 0.1 秒前的状态显示，中间丢一两个包也不抖
const NET_EXTRAP = 0.25; // 联机：断流时最多顺着速度往前推这么久
const Y = new THREE.Vector3(0, 1, 0);
const XA = new THREE.Vector3(1, 0, 0);
const ZA = new THREE.Vector3(0, 0, 1);
const _f = new THREE.Vector3();
const _fs = new THREE.Vector3();
const _lat = new THREE.Vector3();
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _v = new THREE.Vector3();
// 查附近障碍时复用的桶列表（撞障碍、躲障碍各用一个），每帧不新建数组和回调
const _hitLists = [];
const _aimLists = [];
// 机器人判断要不要开火：对手相对自己的位置（fwd 往前多远、lat 往右多远）满足条件就开。
// 条件函数只建一次，每帧不再新建
const FIRE_AHEAD = (fwd, lat) => fwd > 6 && fwd < 95 && Math.abs(lat) < 2.5 + fwd * 0.05;
const FIRE_NEAR = (fwd, lat) => fwd > 1 && fwd < 22 && Math.abs(lat) < 2 + fwd * 0.45;
const FIRE_BEHIND = (fwd, lat) => fwd < -3 && fwd > -45 && Math.abs(lat) < 14;
const FIRE_MELEE = (fwd, lat) => fwd * fwd + lat * lat < 28;

export class Racer {
  // opt.bot：由 AI 控制；opt.owned：由本机负责模拟（联机时别人的角色是 false）；opt.id：联机时对应的玩家编号
  constructor(game, idx, look, name, isPlayer, opt = {}) {
    this.game = game;
    this.idx = idx;
    this.name = name;
    this.look = look;
    this.isPlayer = isPlayer; // 本机玩家自己
    this.isBot = opt.bot !== undefined ? !!opt.bot : !isPlayer;
    this.owned = opt.owned !== undefined ? !!opt.owned : true;
    this.netId = opt.id || 0;
    this.snaps = []; // 联机：收到的状态，按时间排好，用来插值
    this.netOff = 0; // 联机：对方时钟和本机时钟的差
    this.netN = 0;
    this.tpTs = 0;
    this.vis = { steer: 0, tuck: false, brake: false }; // 这一帧的姿态（发给别人用）
    // 场上八个人：每人的零件按关节合并，绘制次数少一大半（见 Skier.compact）
    this.skier = new Skier(look).compact();
    game.scene.add(this.skier.group);
    this.ride = game.course.def?.practice
      ? { board: this.skier.form === 'board', edge: 0, skid: 0, powder: 0 }
      : null;
    this.trail = this.ride
      ? new Trail(game.scene, 0x4267a5, 170, this.ride.board ? 'board' : 'skis')
      : new Trail(game.scene, trailColor(look) ?? game.trailColor);
    this.scrapeTrail = this.ride ? new Trail(game.scene, 0x829cc4, 170, 'scrape') : null;
    // 装备属性（改装等级由调用方给）、队伍（-1 不分队）、是否已被淘汰
    this.gear = look.gear || 'ski';
    this.mods = gearMods(this.gear, opt.up, !!opt.fair);
    this.team = opt.team ?? -1;
    this.out = false;
    this.surf = 0; // 脚下地表：0 普通 / 1 冰面 / 2 深雪
    this.padCool = 0;
    if (this.team >= 0) this.skier.setTeam(this.team === 0 ? 0xe8343a : 0x2f7bff);
    // 离镜头远了换成一整块的替身；替身在开赛后的头几帧里一帧烤一个（见 main.js prepView）
    this.skier.wantStandIn = true;
    this.label = null;
    if (!isPlayer) {
      // 真人对手的名字用青色，机器人用白色
      this.label = nameSprite(name, this.isBot ? '#ffffff' : '#7fe0ff');
      this.label.scale.set(1.7, 0.425, 1);
      this.label.position.y = 2.0;
      this.skier.group.add(this.label);
    }
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.up = new THREE.Vector3(0, 1, 0);
    this.normal = new THREE.Vector3(0, 1, 0);
    this.right = new THREE.Vector3(1, 0, 0);
    this.grounded = true;
    this.state = 'ready';
    // flip：空中翻跟头方向，+1 后空翻 / -1 前空翻；spin：空中转体方向（同 steer）；grab：空中抓板
    this.input = { steer: 0, tuck: false, brake: false, jump: false, drift: false, flip: 0, spin: 0, grab: false };
    this.weapon = null;
    this.ammo = 0;
    this.shieldT = 0;
    this.boostT = 0;
    this.turboT = 0; // 漂移 / 空翻奖励的小喷射
    // 氮气：漂移、空中动作、尾流攒气，攒满一格存一瓶，自己按键放
    this.nitro = 0; // 这一格攒了多少（0~1）
    this.nitroN = 0; // 存着几瓶
    this.nitroT = 0; // 正在喷（和道具“氮气加速”分开：这个撞人不会把人撞飞）
    this.draftOn = false; // 正贴在别人身后
    this.draftT = 0;
    this.flip = 0; // 本次腾空已翻过的角度
    this.spinA = 0; // 本次腾空已转过的角度（绕竖直轴）
    this.grabbing = false;
    this.grabT = 0; // 本次腾空抓板的总时长
    this.chain = new Chain(this);
    this.tricks = 0;
    this.drifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.driftPts = 0; // 这一段漂移攒的技巧分
    this.driftOutT = 0;
    this.liftZ = false;
    this.wasGrounded = true;
    this.inShort = null; // 所在的近道（岔路对象）
    this.onIce = false;
    this.invulnT = 0;
    this.frozenT = 0;
    this.tumbleT = 0;
    this.plantT = 0; // 倒插在雪里的剩余时间
    this.plantK = 0; // 埋进雪里的程度 0~1（画面用）
    this.planted = false; // 这次被击飞已经栽过一回
    this.airT = 0;
    this.landingPress = 0;
    this.spinAxis = new THREE.Vector3(1, 0, 0);
    this.spinSpeed = 0;
    this.d = 0;
    this.rank = 1;
    this.finished = false;
    this.finishTime = 0;
    this.stuckT = 0;
    this.offT = 0;
    this.speed = 0;
    this.slip = 0;
    this.hookT = 0;
    this.hookTarget = null;
    this.sprayAcc = 0;
    this.hits = 0;
    // 结算「本局之最」用：击飞别人几次、被击飞几次、技巧链结算总分、最高时速（km/h）
    this.knocks = 0;
    this.downs = 0;
    this.skillPts = 0;
    this.topSpeed = 0;
    this.t = Math.random() * 10;
    this.cdMul = 1;
    // sc：正在走的近道 { b, i }；scSeen：已经做过“走不走近道”决定的岔路；flipN：这次腾空打算翻几圈
    // spinN / spinDir：这次腾空打算转几圈、往哪边；grabEnd：抓板抓到腾空第几秒
    this.ai = { lane: (Math.random() * 2 - 1) * 0.6, laneT: Math.random() * 3, useT: 0, holdT: 0, steer: 0, sc: null, scSeen: new Set(), flipN: 0, spinN: 0, spinDir: 1, grabEnd: 0 };
  }

  // 清掉这次腾空的空中动作
  clearAir() {
    this.flip = 0;
    this.spinA = 0;
    this.grabbing = false;
    this.grabT = 0;
  }

  place(x, z, yaw) {
    const c = this.game.course;
    this.pos.set(x, c.height(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    c.normal(x, z, this.normal);
    this.up.copy(this.normal);
    this.grounded = true;
    this.d = -z;
    this.landingPress = 0;
    this.trail.reset();
    if (this.ride) {
      this.scrapeTrail.reset();
      this.ride.edge = 0;
      this.ride.skid = 0;
      this.ride.powder = 0;
      this.sprayAcc = 0;
    }
    this.skier.spin.quaternion.identity();
  }

  respawn() {
    const c = this.game.course;
    const rp = c.respawnPoint(this.pos.x, clamp(this.d, 0, c.L + 60));
    const yaw = rp.yaw;
    this.place(rp.x, -rp.d, yaw);
    this.vel.set(-Math.sin(yaw) * 14, 0, -Math.cos(yaw) * 14);
    this.state = 'ski';
    this.tumbleT = 0;
    this.plantT = 0;
    this.frozenT = 0;
    this.invulnT = 2;
    this.stuckT = 0;
    this.offT = 0;
    this.chain.break('复位');
    this.clearAir();
    this.drifting = false;
    this.driftCharge = 0;
    this.driftPts = 0;
    this.ai.sc = null;
  }

  // 结束漂移：score 时把这段漂移记进技巧链；boost 时蓄力够了再给一次小喷射
  endDrift(score, boost = score) {
    const c = this.driftCharge;
    const pts = this.driftPts;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftPts = 0;
    this.driftOutT = 0.4; // 收尾：这段时间里残余的横滑继续转成前进速度
    this.chain.setLive(0);
    if (!score) return;
    const lv = !boost ? 0 : c >= DRIFT_L2 ? 2 : c >= DRIFT_L1 ? 1 : 0;
    if (pts >= 40) this.chain.add(['漂移', '漂移喷射', '漂移大喷射'][lv], pts + [0, 100, 250][lv]);
    if (!lv) return;
    const big = c >= DRIFT_L2;
    this.turboT = Math.max(this.turboT, big ? 1.0 : 0.5);
    this.addNitro(big ? 0.16 : 0.08);
    this.game.onDriftBoost(this, big);
    this.game.weapons.evade(this);
  }

  addNitro(k) {
    if (this.nitroN >= NITRO_MAX || !(k > 0)) return;
    this.nitro += k * this.mods.gain;
    while (this.nitro >= 1 && this.nitroN < NITRO_MAX) {
      this.nitro -= 1;
      this.nitroN++;
    }
    if (this.nitroN >= NITRO_MAX) this.nitro = 0;
  }

  useNitro() {
    if (this.nitroN <= 0 || this.state !== 'ski' || this.frozenT > 0 || this.finished || this.out) return false;
    this.nitroN--;
    this.nitroT = NITRO_TIME * this.mods.nitro;
    this.game.onNitro?.(this);
    return true;
  }

  // 起步喷：倒计时喊“冲”的那一下踩准了
  startBoost(perfect) {
    this.turboT = Math.max(this.turboT, perfect ? 1.3 : 0.6);
    _v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(perfect ? 7 : 3.5);
    this.vel.add(_v);
    this.game.onStartBoost?.(this, perfect);
  }

  // 尾流：贴在别人身后风阻小、慢慢攒氮气；吸够了再闪出来，弹一下
  updateDraft(dt) {
    const was = this.draftOn;
    let on = false;
    if (this.state === 'ski' && this.grounded && this.speed > 15 && !this.finished && this.frozenT <= 0) {
      const cy = Math.cos(this.yaw);
      const sy = Math.sin(this.yaw);
      for (const o of this.game.racers) {
        if (o === this || o.out || o.finished || o.state !== 'ski') continue;
        const rx = o.pos.x - this.pos.x;
        const rz = o.pos.z - this.pos.z;
        const fwd = -sy * rx - cy * rz;
        if (fwd < 3 || fwd > DRAFT_LEN || Math.abs(o.pos.y - this.pos.y) > 3) continue;
        if (Math.abs(cy * rx - sy * rz) < DRAFT_W) {
          on = true;
          break;
        }
      }
    }
    this.draftOn = on;
    if (on) {
      this.draftT = Math.min(2, this.draftT + dt);
      this.addNitro(dt * 0.12);
      return;
    }
    if (was && this.draftT > 0.8 && this.state === 'ski' && this.frozenT <= 0 && !this.finished) {
      this.turboT = Math.max(this.turboT, 0.35 + 0.3 * this.draftT);
      this.game.onDraft?.(this);
    }
    this.draftT = 0;
  }

  // 同队（团队赛）：道具互不伤害
  isAlly(o) {
    return this.team >= 0 && !!o && o !== this && o.team === this.team;
  }

  // 落地结算这次腾空：空翻 / 转体转够整圈就加速，没转正就摔；抓板要在落地前松手；滞空久了也算一招
  landAir(airT, impact) {
    const tol = this.mods.flipTol;
    const turns = this.flip / TAU;
    const n = Math.round(turns);
    const ferr = Math.abs(turns - n) * TAU;
    const back = this.flip > 0;
    const sTurns = this.spinA / TAU;
    const sn = Math.round(sTurns);
    const serr = Math.abs(sTurns - sn) * TAU;
    // 落地时头是不是朝下
    const headDown = Math.cos(this.flip) < -0.2;
    const grab = this.grabT;
    const sloppy = this.grabbing;
    const horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    const travelYaw = Math.atan2(-this.vel.x, -this.vel.z);
    const headingError = horizontalSpeed > 6 ? Math.abs(wrapAngle(travelYaw - this.yaw - this.spinA)) : 0;
    this.clearAir();
    if (ferr > FLIP_TOL * tol || serr > SPIN_TOL * tol) {
      _v.set(0, 4, 0);
      if (!this.knock(_v, 1.2, null, ferr > FLIP_TOL * tol ? '空翻没转完' : '转体没转完')) this.vel.multiplyScalar(0.6);
      else if (headDown) this.plant();
      return;
    }
    if (airT >= 0.18 || impact > 5) {
      const load = landingLoad(impact, headingError, Math.max(ferr, serr));
      this.vel.addScaledVector(this.normal, impact);
      if (!sloppy) this.vel.multiplyScalar(landingSpeedFactor(load));
      this.showLanding(sloppy ? Math.max(0.82, load) : load);
    }
    const chain = this.chain;
    const parts = [];
    let grabOk = 0;
    if (sloppy) {
      // 抓着板落地：站不稳，掉速，这次抓板不算
      this.vel.x *= 0.75;
      this.vel.z *= 0.75;
      this.game.onSloppy?.(this);
    } else if (grab >= GRAB_MIN) {
      const label = `抓板 ${grab.toFixed(1)}s`;
      chain.add(label, 60 + grab * 160);
      parts.push(label);
      grabOk = grab;
    }
    if (n !== 0) {
      const k = Math.min(3, Math.abs(n));
      this.turboT = Math.max(this.turboT, 0.5 + 0.55 * k);
      this.vel.x += -Math.sin(this.yaw) * (2 + 2.5 * k);
      this.vel.z += -Math.cos(this.yaw) * (2 + 2.5 * k);
      this.tricks += k;
      const an = Math.abs(n);
      const label = `${back ? '后空翻' : '前空翻'}${an > 1 ? ' ×' + an : ''}`;
      chain.add(label, (250 * an * (an + 1)) / 2);
      parts.push(label);
      this.game.onTrick(this, back ? '后空翻' : '前空翻', an, 'flip');
    }
    if (sn !== 0) {
      const an = Math.abs(sn);
      const k = Math.min(3, an);
      this.turboT = Math.max(this.turboT, 0.3 + 0.35 * k);
      this.tricks += k;
      const label = `转体 ${an * 360}`;
      chain.add(label, (200 * an * (an + 1)) / 2);
      parts.push(label);
      this.game.onTrick(this, '转体', an, 'spin');
    }
    if (airT > 1.2) chain.add(`滞空 ${airT.toFixed(1)}s`, (airT - 0.8) * 150);
    this.addNitro(Math.min(3, Math.abs(n)) * 0.12 + Math.min(3, Math.abs(sn)) * 0.1 + grabOk * 0.1 + (airT > 1.2 ? 0.05 : 0));
    if (n !== 0 || sn !== 0) this.game.weapons.evade(this);
    if (parts.length) this.game.onLanded?.(this, parts, grabOk);
  }

  showLanding(load) {
    this.landingPress = 0.46 + 0.54 * load;
    if (this.game.nearCamera(this.pos, 155)) this.game.onSnowContact(this, load);
  }

  // 预估还要多久落地（机器人决定翻不翻跟头用）
  predictAir() {
    const c = this.game.course;
    const h = 0.05;
    let x = this.pos.x;
    let y = this.pos.y;
    let z = this.pos.z;
    let vy = this.vel.y;
    for (let t = h; t < 3.2; t += h) {
      x += this.vel.x * h;
      z += this.vel.z * h;
      vy -= G * h;
      y += vy * h;
      if (y <= c.height(x, z)) return t;
    }
    return 3.2;
  }

  giveWeapon(id) {
    this.weapon = id;
    this.ammo = WEAPONS[id].ammo;
    this.ai.useT = 0.7 + Math.random() * 2.2;
    this.ai.holdT = 0;
    this.skier.setProp(WEAPONS[id].prop);
  }

  consumeAmmo() {
    if (!this.owned) return; // 别人的弹药以他发来的状态为准
    this.ammo--;
    if (this.ammo <= 0) {
      this.weapon = null;
      this.skier.setProp(null);
    }
  }

  // 被击飞。返回是否生效。联机时只有负责这个角色的那台机器说了算
  knock(impulse, dur, source, cause) {
    if (!this.owned || this.out) return false;
    if (this.finished || this.state === 'ready') return false;
    if (this.invulnT > 0) return false;
    if (this.isAlly(source)) return false;
    const k = this.mods.knock;
    dur *= k;
    if (impulse) impulse.multiplyScalar(0.5 + 0.5 * k);
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.invulnT = 0.5;
      this.game.fx.ring(this.pos, 4, 0x66d9ff, 0.35);
      this.game.sfxAt('shield', this.pos);
      return false;
    }
    this.state = 'tumble';
    this.tumbleT = dur;
    this.plantT = 0;
    this.planted = false;
    this.frozenT = 0;
    this.boostT = 0;
    this.turboT = 0;
    this.nitroT = 0;
    this.hookT = 0;
    this.clearAir();
    this.drifting = false;
    this.driftCharge = 0;
    this.driftPts = 0;
    this.chain.break(cause);
    if (impulse) this.vel.add(impulse);
    this.grounded = false;
    this.pos.y += 0.25;
    const a = Math.random() * 6.28;
    this.spinAxis.set(Math.cos(a), (Math.random() - 0.5) * 0.6, Math.sin(a)).normalize();
    this.spinSpeed = 9 + Math.random() * 7;
    this.hits++;
    this.game.onKnock(this, source, cause);
    return true;
  }

  freeze(dur, source) {
    if (!this.owned || this.out) return false;
    if (this.finished || this.invulnT > 0 || this.state !== 'ski') return false;
    if (this.isAlly(source)) return false;
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.invulnT = 0.5;
      return false;
    }
    this.frozenT = dur;
    this.boostT = 0;
    this.turboT = 0;
    this.nitroT = 0;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftPts = 0;
    this.chain.break('冰冻枪');
    this.game.onKnock(this, source, '冰冻枪', true);
    return true;
  }

  // 头朝下栽进雪里：定在原地蹬腿，过一会儿自己拔出来
  plant() {
    const c = this.game.course;
    this.planted = true;
    this.plantT = PLANT_TIME;
    this.state = 'tumble';
    this.tumbleT = PLANT_TIME;
    this.vel.set(0, 0, 0);
    this.pos.y = c.height(this.pos.x, this.pos.z);
    c.normal(this.pos.x, this.pos.z, this.normal);
    this.grounded = true;
    this.game.onPlant(this);
  }

  // 从雪里拔出来：往前上方蹦一下，接着滑
  unplant() {
    this.plantT = 0;
    this.tumbleT = 0;
    this.state = 'ski';
    this.invulnT = 1.6;
    // 尽量朝下坡方向
    const dy = wrapAngle(this.yaw);
    if (Math.abs(dy) > 1.2) this.yaw = Math.sign(dy) * 1.0;
    this.vel.set(-Math.sin(this.yaw) * 14, 6.5, -Math.cos(this.yaw) * 14);
    this.grounded = false;
    this.pos.y += 0.1;
    this.game.onUnplant(this);
  }

  update(dt) {
    const game = this.game;
    const course = game.course;
    this.t += dt;
    if (this.out) return;
    if (!this.owned) {
      this.updateRemote(dt);
      return;
    }
    if (this.state === 'ready') {
      this.syncVisual(dt);
      return;
    }
    if (this.shieldT > 0) this.shieldT -= dt;
    if (this.padCool > 0) this.padCool -= dt;
    if (this.boostT > 0) this.boostT -= dt;
    if (this.turboT > 0) this.turboT -= dt;
    if (this.nitroT > 0) this.nitroT -= dt;
    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.frozenT > 0) {
      this.frozenT -= dt;
      if (this.frozenT <= 0) {
        // 冰坨崩碎
        game.fx.iceShatter(this.pos);
        game.sfxAt(game.sfx.shatter ? 'shatter' : 'freeze', this.pos, 0.9);
        this.invulnT = 0.8;
      } else if (Math.random() < dt * 14 && game.nearCamera(this.pos, 130)) {
        // 冻着的时候身上不停往下掉冰碴、冒冷气
        const a = Math.random() * 6.28;
        game.fx.glow.spawn(this.pos.x + Math.cos(a) * 0.8, this.pos.y + 0.4 + Math.random() * 1.8, this.pos.z + Math.sin(a) * 0.8,
          this.vel.x * 0.5, 1 + Math.random() * 1.5, this.vel.z * 0.5, 0.6, 0.1, 0.3, COL.frost, COL.ice0, -0.5, 1.5);
      }
    }
    // 所在地表：道外距离、是否在近道 / 冰面上
    const off = course.offTrack(this.pos.x, this.d);
    this.inShort = course._us < 1.5 && course._um > 1 ? course._br : null;
    this.onIce = !!this.inShort && course._us < 0 && this.d > this.inShort.dIce;
    this.surf = course.zones.length ? course.surfaceKind(this.pos.x, this.d) : 0;
    if (this.ride) this.ride.powder = this.surf === 3 ? 1 : course.practicePowder(this.pos.x, this.d);
    const mods = this.mods;
    this.updateDraft(dt);
    if (this.isBot && !this.finished) this.think(dt);

    const inp = this.input;
    const controllable = this.state === 'ski' && this.frozenT <= 0;
    let steer = controllable ? inp.steer : 0;
    let tuck = controllable && inp.tuck;
    let brake = controllable && inp.brake;
    if (this.finished) {
      steer = clamp(wrapAngle(this.yaw) * 2, -1, 1);
      tuck = false;
      brake = true;
    }

    // 漂移：按住漂移键 + 方向进入；松开时按蓄力给小喷射
    if (this.drifting) {
      if (!controllable || !inp.drift || this.finished || this.speed < 7 || (!this.grounded && this.airT > 0.35)) {
        this.endDrift(controllable && !this.finished, this.grounded);
      } else if (steer * this.driftDir < -0.6) {
        // 一直按着漂移键反打方向：结算这一段，直接换边接着漂
        this.endDrift(true, this.grounded);
        this.drifting = true;
        this.driftDir = Math.sign(steer);
      }
    } else if (controllable && inp.drift && this.grounded && !this.finished && this.speed > 9 && Math.abs(steer) > 0.3) {
      this.drifting = true;
      this.driftDir = Math.sign(steer);
      this.driftCharge = 0;
      this.driftPts = 0;
    }
    // 空中转体：方向键这时候用来转身子，不再拐弯
    const spinning = controllable && !this.grounded && !this.finished && inp.spin !== 0;

    // 转向
    if (controllable && !spinning) {
      let turn = (this.grounded ? 2.25 * mods.turn * (this.surf === 1 ? 0.8 : this.surf === 3 ? 0.9 : 1) : 0.8) / (1 + this.speed / 75);
      let st = steer;
      if (this.drifting && this.grounded) {
        // 漂移中转得更急；反打方向可以把弧线放大，但不会反向
        turn *= 1.9;
        st = this.driftDir * clamp(0.55 + 0.45 * steer * this.driftDir, 0.1, 1);
      }
      this.yaw -= st * turn * dt;
    }
    const vel = this.vel;
    vel.y -= G * dt;
    _f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.slip = 0;

    this.liftZ = course.liftZone(this.d, this.pos.x);
    if (this.grounded) {
      const n = this.normal;
      const vn = vel.dot(n);
      // 跳台口 / 断崖边 / 波浪坡：地面让开时保留离地的速度分量，人才飞得出去
      const lift = this.liftZ && vn > 0 ? vn : 0;
      vel.addScaledVector(n, -vn);
      if (this.state === 'tumble') {
        const sp = vel.length();
        const dec = (11 + sp * 0.5) * dt;
        if (sp > dec) vel.multiplyScalar((sp - dec) / sp);
        else vel.set(0, 0, 0);
      } else {
        _fs.copy(_f).addScaledVector(n, -_f.dot(n)).normalize();
        let vF = vel.dot(_fs);
        _lat.copy(vel).addScaledVector(_fs, -vF);
        this.slip = _lat.length();
        const drifting = this.drifting;
        let grip = this.frozenT > 0 ? 1.5 : drifting ? 5.5 : brake ? 4.5 : 8;
        if (this.surf === 1) grip *= 0.45;
        else if (this.surf === 3) grip *= 0.72;
        const sp2 = vF * vF + this.slip * this.slip;
        _lat.multiplyScalar(Math.exp(-grip * dt));
        if (this.driftOutT > 0) this.driftOutT -= dt;
        if ((drifting || this.driftOutT > 0) && vF > 0) {
          // 漂移：横滑磨掉的速度大部分转回前进方向，所以急转也不怎么掉速
          vF += (Math.sqrt(Math.max(0, sp2 - _lat.lengthSq())) - vF) * 0.92;
          if (drifting) {
            this.addNitro(dt * 0.11 * clamp(this.slip / 5, 0, 1));
            this.driftCharge += dt * clamp(this.slip / 5, 0, 1) * mods.drift;
            this.driftPts += dt * 110 * clamp(this.slip / 5, 0, 1) * clamp(vF / 25, 0.5, 1.5);
            this.chain.setLive(this.driftPts);
          }
        }
        let cd = (tuck ? 0.004 : 0.006) * this.cdMul * mods.cd;
        if (this.draftOn) cd *= 0.7;
        if (this.onIce) cd *= 0.55;
        else if (this.surf === 1) cd *= 0.6;
        else if (this.surf === 3) cd *= 0.68;
        let acc = 0;
        if (this.boostT > 0) {
          // 氮气：强推力 + 固定阻力，极速约 55 m/s（200 km/h）
          acc += 20;
          cd = 0.009;
        } else if (this.nitroT > 0 && !this.finished) {
          acc += 19;
          cd = 0.009;
        }
        if (this.turboT > 0) acc += 13;
        acc -= cd * vF * Math.abs(vF);
        acc -= 0.5 * Math.sign(vF);
        if (tuck && vF < 11) acc += 6.5 * mods.acc;
        // 赛道外的深雪减速
        if (off > 0 && vF > 10) acc -= Math.min(off, 14) * (1 - course.openCalm(this.d, off));
        // 道内的深雪区
        if (this.surf === 2 && vF > 8) acc -= 7 * mods.powder;
        if (this.surf === 3 && vF > 6) acc += 6;
        if (this.ride && this.surf !== 3 && vF > 6) acc -= Math.min(5.5, (vF - 6) * 0.5) * this.ride.powder * mods.powder;
        // 冻成冰坨：很快慢下来，只能慢吞吞地往下出溜
        if (this.frozenT > 0 && vF > 8) acc -= 16;
        if (brake) {
          const b = (this.finished ? 22 : 16) * dt;
          if (Math.abs(vF) <= b) vF = 0;
          else vF -= Math.sign(vF) * b;
        }
        vF += acc * dt;
        // 加速带
        if (this.padCool <= 0 && this.state === 'ski' && course.pads.length && course.padAt(this.pos.x, this.d)) {
          this.padCool = 0.6;
          this.turboT = Math.max(this.turboT, 1.2);
          vF += 3;
          game.onPad(this);
        }
        vel.copy(_fs).multiplyScalar(vF).add(_lat);
        // 起跳
        if (controllable && inp.jump && !this.finished) {
          vel.y += 8.5;
          this.grounded = false;
          this.pos.y += 0.06;
          game.fx.snowBurst(this.pos, 3, 3);
        }
      }
      if (lift) vel.addScaledVector(n, lift);
    } else {
      // 空中微调
      const f = Math.exp(-0.08 * dt);
      vel.x *= f;
      vel.z *= f;
      if (controllable) {
        if (spinning) {
          this.spinA -= inp.spin * SPIN_RATE * mods.flip * dt;
        } else {
          vel.x += Math.cos(this.yaw) * steer * 5 * mods.airSteer * dt;
          vel.z += -Math.sin(this.yaw) * steer * 5 * mods.airSteer * dt;
          if (this.spinA !== 0) {
            const e = Math.round(this.spinA / TAU) * TAU - this.spinA;
            if (Math.abs(e) < SPIN_SNAP) this.spinA += clamp(e, -3.2 * dt, 3.2 * dt);
          }
        }
        // 翻跟头
        if (inp.flip && !this.finished) this.flip += inp.flip * FLIP_RATE * mods.flip * dt;
        this.grabbing = !!inp.grab && !this.finished && this.airT > 0.06;
        if (this.grabbing) this.grabT += dt;
      } else {
        this.grabbing = false;
      }
    }
    inp.jump = false;

    // 钩爪牵引
    if (this.hookT > 0 && this.hookTarget) {
      this.hookT -= dt;
      const tg = this.hookTarget;
      _v.copy(tg.pos).sub(this.pos);
      const dist = _v.length();
      if (dist < 3.2 || tg.finished) {
        this.hookT = 0;
        if (dist < 3.2) tg.knock(_v.normalize().multiplyScalar(6).setY(7), 1.3, this, '钩爪');
      } else {
        _v.multiplyScalar(1 / dist);
        // 只在接近速度不足时加速，避免无限叠加
        if (vel.dot(_v) < tg.vel.dot(_v) + 24) vel.addScaledVector(_v, 55 * dt);
        this.yaw = lerp(this.yaw, this.yaw + wrapAngle(Math.atan2(-_v.x, -_v.z) - this.yaw), damp(6, dt));
      }
    }

    // 倒插在雪里：钉在原地
    if (this.plantT > 0) {
      vel.set(0, 0, 0);
      this.pos.y = course.height(this.pos.x, this.pos.z);
    }
    this.pos.addScaledVector(vel, dt);
    this.d = -this.pos.z;
    this.speed = Math.hypot(vel.x, vel.z);

    // 地面
    const h = course.height(this.pos.x, this.pos.z);
    if (this.pos.y <= h) {
      const wasAir = !this.grounded;
      this.pos.y = h;
      course.normal(this.pos.x, this.pos.z, this.normal);
      this.grounded = true;
      if (wasAir) {
        const impact = Math.max(0, -vel.dot(this.normal));
        if (this.state === 'tumble' && impact > 3) {
          game.fx.snowBurst(this.pos, Math.min(10, 3 + impact * 0.4), Math.min(9, impact * 0.5));
          game.sfxAt('thud', this.pos, Math.min(1, impact / 22));
        }
        if (this.state === 'tumble' && impact > PLANT_IMPACT && !this.planted) {
          // 摔得够狠：一头栽进雪里
          this.plant();
        } else if (this.state === 'tumble' && impact > 5) {
          vel.addScaledVector(this.normal, impact * 1.35);
          vel.multiplyScalar(0.8);
          this.grounded = false;
          this.pos.y += 0.05;
          game.sfxAt('boing', this.pos, Math.min(1, impact / 12));
        } else if (this.state === 'ski') {
          this.landAir(this.airT, impact);
          this.speed = Math.hypot(vel.x, vel.z);
        }
        this.airT = 0;
      }
    } else if (this.grounded && this.pos.y - h < (this.liftZ ? 0.03 : 0.05 + this.speed * dt * 0.1)) {
      this.pos.y = h;
      course.normal(this.pos.x, this.pos.z, this.normal);
    } else {
      this.grounded = false;
      this.airT += dt;
    }

    // 障碍碰撞
    if (this.pos.y - h < 2.2) {
      const lists = course.obstacleLists(this.d, 12, _hitLists);
      for (let li = 0; li < lists.length; li++) {
        const arr = lists[li];
        for (let oi = 0; oi < arr.length; oi++) {
          const o = arr[oi];
          const dx = this.pos.x - o.x;
          const dz = this.pos.z - o.z;
          const rr = o.r + 0.45;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const dist = Math.sqrt(d2) || 0.01;
          const nx = dx / dist;
          const nz = dz / dist;
          this.pos.x = o.x + nx * rr;
          this.pos.z = o.z + nz * rr;
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn * 1.4;
            vel.z -= nz * vn * 1.4;
            if (-vn > 9 * this.mods.crash && this.state === 'ski' && !this.finished) {
              vel.multiplyScalar(0.55);
              game.fx.snowBurst(this.pos, 8, 7);
              game.sfxAt('thud', this.pos, 1);
              if (this.invulnT <= 0) {
                _v.set(0, 5, 0);
                this.knock(_v, 1.25, null, o.kind === 'tree' ? '撞树' : '撞岩石');
              }
            } else {
              vel.multiplyScalar(0.85);
            }
          }
        }
      }
    }

    // 翻滚恢复
    if (this.plantT > 0) {
      this.plantT -= dt;
      if (this.plantT <= 0) this.unplant();
    } else if (this.state === 'tumble') {
      this.tumbleT -= dt;
      if ((this.tumbleT <= 0 && this.grounded) || this.tumbleT < -1.6) {
        this.state = 'ski';
        this.invulnT = 1.6;
        if (this.speed > 4) this.yaw = Math.atan2(-vel.x, -vel.z);
        // 尽量朝下坡方向
        const dy = wrapAngle(this.yaw);
        if (Math.abs(dy) > 1.2) this.yaw = Math.sign(dy) * 1.0;
      }
    }

    // 机器人刚离地时，估一下滞空时间，够长就翻跟头
    // 再按难度决定要不要转体、抓板
    if (this.wasGrounded && !this.grounded && !this.isPlayer && this.state === 'ski' && !this.finished) {
      const ai = this.ai;
      const dif = game.rules.difficulty;
      const air = this.predictAir();
      ai.flipN = 0;
      ai.spinN = 0;
      ai.grabEnd = 0;
      if (Math.random() < [0.3, 0.6, 0.9][dif]) {
        ai.flipN = clamp(Math.floor((air - 0.3) / (0.85 / this.mods.flip)), 0, 2);
      }
      if (Math.random() < [0.15, 0.35, 0.6][dif]) {
        ai.spinN = clamp(Math.floor((air - 0.35) / (0.75 / this.mods.flip)), 0, 2);
        ai.spinDir = Math.random() < 0.5 ? -1 : 1;
      }
      if (air > 0.9 && Math.random() < [0.2, 0.4, 0.65][dif]) ai.grabEnd = air - 0.35;
    }
    this.wasGrounded = this.grounded;
    if (!this.finished) this.chain.update(dt);

    // 卡住 / 出界自动复位
    if (this.state === 'ski' && !this.finished) {
      const u = course.offTrack(this.pos.x, this.d);
      if (u > 26) this.offT += dt;
      else this.offT = 0;
      // 玩家主动刹车停下不算卡住
      if (this.speed < 2.5 && !(this.isPlayer && inp.brake)) {
        const before = this.stuckT;
        this.stuckT += dt;
        if (this.isPlayer && before < 2.5 && this.stuckT >= 2.5) game.tip(game.autoTuck ? '卡住了？转个方向，或点右上角复位' : '卡住了？转向后按 W 撑杖，或按 R 复位', 3);
      } else {
        this.stuckT = 0;
      }
      if (this.stuckT > (this.isPlayer ? 6 : 3) || this.offT > (this.isPlayer ? 3.5 : 1.5) || u > 70) this.respawn();
    }

    this.emitJets();

    const vis = this.vis;
    vis.steer = this.drifting ? this.driftDir * 1.5 : steer;
    vis.tuck = tuck || this.flip !== 0 || this.spinA !== 0;
    vis.brake = brake && !this.grabbing;
    this.syncVisual(dt, vis.steer, vis.tuck, vis.brake);
  }

  // 氮气火焰 / 小喷射的蓝色尾焰
  emitJets() {
    const game = this.game;
    _f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    if (this.boostT > 0 || this.nitroT > 0) {
      _v.copy(this.pos).addScaledVector(_f, -0.9);
      _v.y += 0.5;
      game.fx.flame(_v, -_f.x * 8 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, -_f.z * 8 + (Math.random() - 0.5) * 3, 0.3);
    } else if (this.turboT > 0 && game.nearCamera(this.pos, 140)) {
      _v.copy(this.pos).addScaledVector(_f, -0.8);
      game.fx.glow.spawn(_v.x, _v.y + 0.4, _v.z, -_f.x * 7 + (Math.random() - 0.5) * 2, 0.8 + Math.random() * 1.5, -_f.z * 7 + (Math.random() - 0.5) * 2,
        0.16 + Math.random() * 0.12, 0.2, 0.06, COL.ice0, COL.ice1, 0, 0);
    }
  }

  // ---------- 联机：别人负责的角色 ----------
  // 收到一条状态。对方的时间戳是他自己的时钟，这里估一个时钟差：取“最小延迟”，并允许慢慢往上漂
  netPush(s) {
    const S = this.snaps;
    if (S.length && s.ts <= S[S.length - 1].ts) return;
    const off = performance.now() / 1000 - s.ts;
    this.netOff = this.netN ? Math.min(off, this.netOff + 0.002) : off;
    this.netN++;
    S.push(s);
    if (S.length > 24) S.shift();
  }

  // 换了发送方（房主移交）：旧的时间戳作废
  netReset() {
    this.snaps.length = 0;
    this.netN = 0;
  }

  // 这个角色改由本机负责（房主走了自己成了房主 / 断线后转单机 / 真人掉线由机器人顶上）
  takeOver(asBot) {
    if (asBot) this.isBot = true;
    if (this.owned) return;
    this.owned = true;
    this.netReset();
    this.input = { steer: 0, tuck: false, brake: false, jump: false, drift: false, flip: 0, spin: 0, grab: false };
    this.drifting = false;
    this.driftCharge = 0;
    this.driftPts = 0;
    this.clearAir();
    this.chain.reset();
    this.hookT = 0;
    this.stuckT = 0;
    this.offT = 0;
    this.airT = 0;
    this.wasGrounded = this.grounded;
    this.ai.sc = null;
    if (this.state === 'tumble') {
      this.tumbleT = 0.6;
      this.planted = true;
      if (this.plantT > 0) this.plantT = 0.5;
    }
  }

  // 交还给网络那头：掉线的真人连回来了 / 自己重连后，别人的角色不再由本机模拟
  release(asBot) {
    this.isBot = !!asBot;
    this.netReset();
    if (!this.owned) return;
    this.owned = false;
    this.drifting = false;
    this.driftCharge = 0;
    this.clearAir();
    this.chain.reset();
  }

  // 按收到的状态插值，只管画面，不做物理
  updateRemote(dt) {
    const game = this.game;
    const course = game.course;
    const S = this.snaps;
    if (!S.length) {
      this.syncVisual(dt);
      return;
    }
    const rt = performance.now() / 1000 - this.netOff - NET_DELAY;
    const last = S[S.length - 1];
    let a = S[0];
    let b = S[0];
    if (rt >= last.ts) {
      a = b = last;
    } else {
      for (let i = S.length - 1; i > 0; i--) {
        if (S[i - 1].ts <= rt) {
          a = S[i - 1];
          b = S[i];
          break;
        }
      }
    }
    let k = b.ts > a.ts ? clamp((rt - a.ts) / (b.ts - a.ts), 0, 1) : 0;
    // 一下子挪了 20 米以上：是复位，不是滑过去的
    if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 + (b.z - a.z) ** 2 > 400) {
      if (this.tpTs !== b.ts) {
        this.tpTs = b.ts;
        this.trail.reset();
      }
      a = b;
      k = 0;
    }
    const { x: prevVx, y: prevVy, z: prevVz } = this.vel;
    const wasGrounded = this.grounded;
    const wasState = this.state;
    this.pos.set(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
    this.vel.set(lerp(a.vx, b.vx, k), lerp(a.vy, b.vy, k), lerp(a.vz, b.vz, k));
    this.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
    const s = a; // 开关类的状态用已经发生的那一条
    const planted = !!(s.f2 & 4);
    // 后面没有新包了：顺着速度往前推一小段，免得原地顿住
    if (a === b && s.state !== 'ready' && !planted) {
      const ex = clamp(rt - a.ts, 0, NET_EXTRAP);
      if (ex > 0) this.pos.addScaledVector(this.vel, ex);
    }

    if (s.state === 'tumble' && wasState !== 'tumble') {
      const ang = Math.random() * 6.28;
      this.spinAxis.set(Math.cos(ang), (Math.random() - 0.5) * 0.6, Math.sin(ang)).normalize();
      this.spinSpeed = 9 + Math.random() * 7;
    }
    this.state = s.state;
    this.drifting = s.drifting;
    this.driftDir = s.f2 & 8 ? 1 : -1;
    this.driftCharge = s.charge;
    this.boostT = s.f2 & 1 ? 1 : 0;
    this.turboT = s.f2 & 2 ? 1 : 0;
    this.nitroT = s.f2 & 32 ? 1 : 0;
    this.shieldT = s.shield;
    this.invulnT = s.invuln;
    this.flip = s.flip !== 0 && b.flip !== 0 ? lerp(a.flip, b.flip, k) : s.flip;
    this.spinA = s.spin !== 0 && b.spin !== 0 ? lerp(a.spin, b.spin, k) : s.spin;
    this.grabbing = !!(s.f2 & 16);
    if (s.weapon !== this.weapon) {
      this.weapon = s.weapon;
      this.skier.setProp(s.weapon ? WEAPONS[s.weapon].prop : null);
    }
    this.ammo = s.ammo;

    // 地面
    const h = course.height(this.pos.x, this.pos.z);
    if (s.grounded || this.pos.y < h) this.pos.y = h;
    if (s.grounded) course.normal(this.pos.x, this.pos.z, this.normal);
    if (s.grounded && !wasGrounded && wasState !== 'ready') {
      const n = this.normal;
      const impact = -(prevVx * n.x + prevVy * n.y + prevVz * n.z);
      if (wasState === 'ski' && s.state === 'ski' && (impact > 3 || prevVy < -4)) {
        this.showLanding(landingLoad(impact));
      } else if (impact > 3 && game.nearCamera(this.pos, 150)) {
        game.fx.snowBurst(this.pos, Math.min(10, 3 + impact * 0.4), Math.min(9, impact * 0.5));
        game.sfxAt('thud', this.pos, Math.min(1, impact / 22));
      }
    }
    this.grounded = s.grounded;
    this.d = -this.pos.z;
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.slip = s.grounded && s.state === 'ski' ? Math.abs(this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw)) : 0;

    // 栽进雪里 / 拔出来 / 冰坨崩碎：补上动静
    if (planted && this.plantT <= 0) {
      this.plantT = 1;
      game.onPlant(this);
    } else if (!planted && this.plantT > 0) {
      this.plantT = 0;
      game.onUnplant(this);
    }
    if (this.frozenT > 0 && s.frozen <= 0) {
      game.fx.iceShatter(this.pos);
      game.sfxAt(game.sfx.shatter ? 'shatter' : 'freeze', this.pos, 0.9);
    }
    this.frozenT = s.frozen;

    // 钩爪：对方拉到跟前时，被钩的人如果归本机管，就在这里结算
    if (this.hookT > 0 && this.hookTarget) {
      this.hookT -= dt;
      const tg = this.hookTarget;
      _v.copy(tg.pos).sub(this.pos);
      const dist = _v.length();
      if (dist < 3.2 || tg.finished) {
        this.hookT = 0;
        if (dist < 3.2) tg.knock(_v.normalize().multiplyScalar(6).setY(7), 1.3, this, '钩爪');
      }
    }

    this.emitJets();
    this.syncVisual(dt, s.steer, s.tuck, s.brake);
  }

  syncVisual(dt, steer = 0, tuck = false, brake = false) {
    const ride = this.ride;
    const skiing = this.grounded && this.state === 'ski';
    if (ride) {
      const contact = skiing ? clamp(this.speed / 12, 0, 1) : 0;
      const edge = clamp(steer, -1, 1) * contact * (this.drifting || brake ? 0.52 : 1);
      const skid = this.drifting ? this.driftDir * clamp(0.46 + this.slip / 17, 0, 1) : brake ? Math.sign(steer || 1) * 0.48 : 0;
      ride.edge = lerp(ride.edge, edge, damp(Math.sign(ride.edge) === Math.sign(edge) ? 9 : 16, dt));
      ride.skid = lerp(ride.skid, skid * contact, damp(13, dt));
    }
    const g = this.skier.group;
    const tumbling = this.state === 'tumble';
    g.position.copy(this.pos);
    this.up.lerp(this.grounded ? this.normal : Y, damp(this.grounded ? 12 : 2.5, dt)).normalize();
    _f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _z.copy(_f).multiplyScalar(-1);
    _x.crossVectors(this.up, _z).normalize();
    _z.crossVectors(_x, this.up).normalize();
    this.right.copy(_x);
    _m4.makeBasis(_x, this.up, _z);
    g.quaternion.setFromRotationMatrix(_m4);
    const planted = this.plantT > 0;
    this.plantK = lerp(this.plantK, planted ? 1 : 0, damp(planted ? 30 : 16, dt));
    if (this.plantK > 0.01) g.position.addScaledVector(this.up, -PLANT_DEPTH * this.plantK);
    // 名字牌跟着人一起沉下去会挡住腿，抬回原来的高度
    if (this.label) this.label.position.y = 2.0 + (this.plantK * PLANT_DEPTH) / g.scale.y;
    if (planted) {
      // 头朝下插着，身子左右晃
      _q.setFromAxisAngle(XA, Math.PI);
      _q.multiply(_qi.setFromAxisAngle(ZA, Math.sin(this.t * 13) * 0.16));
      this.skier.spin.quaternion.slerp(_q, damp(25, dt));
    } else if (tumbling) {
      _q.setFromAxisAngle(this.spinAxis, this.spinSpeed * dt);
      this.skier.spin.quaternion.premultiply(_q);
      if (this.grounded) this.spinSpeed = Math.max(3.5, this.spinSpeed * Math.exp(-0.9 * dt));
      g.position.y += 0.3;
    } else if (this.flip !== 0 || this.spinA !== 0) {
      const q = this.skier.spin.quaternion.setFromAxisAngle(Y, this.spinA);
      if (this.flip !== 0) q.multiply(_q.setFromAxisAngle(XA, this.flip));
    } else {
      this.skier.spin.quaternion.slerp(_qi.identity(), damp(14, dt));
    }
    // 动作参数每帧填进同一个对象，不再每人每帧新建一个（回放记录读的也是这一帧刚填的值）
    const vis = (this.animState ??= {});
    vis.tuck = tuck;
    vis.steer = steer;
    vis.brake = brake;
    vis.grounded = this.grounded;
    vis.tumbling = tumbling;
    vis.planted = planted;
    vis.speed = this.speed;
    vis.frozen = this.frozenT > 0;
    vis.thaw = this.frozenT;
    vis.hasProp = !!(this.weapon && WEAPONS[this.weapon].prop);
    vis.boost = this.boostT > 0 || this.turboT > 0 || this.nitroT > 0;
    vis.grab = this.grabbing && !tumbling;
    vis.landing = this.grounded && !tumbling ? this.landingPress : 0;
    vis.ride = ride;
    this.skier.update(dt, vis);
    this.landingPress *= Math.exp(-7.5 * dt);
    this.skier.shield.visible = this.shieldT > 0;
    if (this.shieldT > 0) this.skier.shield.material.opacity = this.shieldT < 1 ? 0.12 + 0.2 * Math.abs(Math.sin(this.t * 14)) : 0.28;
    this.skier.ice.visible = this.frozenT > 0;
    g.visible = this.invulnT > 0 && this.state === 'ski' && !this.finished ? Math.floor(this.t * 16) % 2 === 0 : true;

    if (ride) this.practiceSnowFX(dt, skiing);
    else this.trail.add(this.pos, this.right, this.normal, skiing);

    // 溅雪
    if (!ride && skiing && this.speed > 6 && this.game.nearCamera(this.pos, 130)) {
      const amount = this.slip * 0.9 + (brake ? 8 : 0) + this.speed * 0.05;
      this.sprayAcc += amount * dt * 3;
      let n = 0;
      while (this.sprayAcc > 1 && n < 3) {
        this.sprayAcc -= 1;
        n++;
        const side = (Math.random() - 0.5) * 0.7;
        this.game.fx.spray(
          this.pos.x + this.right.x * side - _f.x * 0.5,
          this.pos.y + 0.12,
          this.pos.z + this.right.z * side - _f.z * 0.5,
          this.vel.x * 0.35 + (Math.random() - 0.5) * 3,
          1.5 + Math.random() * 2.5 + this.slip * 0.15,
          this.vel.z * 0.35 + (Math.random() - 0.5) * 3,
          0.07 + Math.min(0.1, this.slip * 0.01)
        );
      }
      if (this.sprayAcc > 3) this.sprayAcc = 3;
    }

    // 漂移火花：蓄力越久颜色越“烫”（白蓝 → 金 → 粉）
    if (this.drifting && skiing && this.driftCharge > 0.12 && this.game.nearCamera(this.pos, 110)) {
      const c = this.driftCharge;
      const c0 = c >= DRIFT_L2 ? COL.pink : c >= DRIFT_L1 ? COL.spark : COL.ice0;
      const c1 = c >= DRIFT_L2 ? COL.fire1 : c >= DRIFT_L1 ? COL.fire1 : COL.ice1;
      const n = c >= DRIFT_L1 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const side = (Math.random() < 0.5 ? -1 : 1) * 0.25;
        this.game.fx.glow.spawn(
          this.pos.x + this.right.x * side - _f.x * 0.7,
          this.pos.y + 0.1,
          this.pos.z + this.right.z * side - _f.z * 0.7,
          -this.vel.x * 0.15 + (Math.random() - 0.5) * 5,
          2 + Math.random() * 4,
          -this.vel.z * 0.15 + (Math.random() - 0.5) * 5,
          0.2 + Math.random() * 0.15, 0.1, 0.03, c0, c1, 12, 1
        );
      }
    }
  }

  practiceSnowFX(dt, skiing) {
    const { board, edge, skid, powder } = this.ride;
    const scraping = Math.abs(skid);
    const cut = Math.abs(edge);
    const riding = skiing && this.speed > 3;
    const broad = Math.max(scraping, powder * 0.85);
    const course = this.game.course;
    _v.copy(this.pos);
    if (board) _v.addScaledVector(this.right, edge * 0.15);
    _v.y = course.surfaceY(_v.x, _v.z);
    this.trail.add(_v, this.right, this.normal, riding && broad < 0.7, board ? 0.26 : 0.36,
      (0.75 + cut * 0.55) * (1 - broad));
    _v.copy(this.pos);
    _v.y = course.surfaceY(_v.x, _v.z);
    _x.set(-this.vel.z, 0, this.vel.x).normalize();
    this.scrapeTrail.add(_v, _x, this.normal, riding && broad > 0.17, 0.3 + broad * 0.7, broad * 1.15);
    if (!riding) return;

    const speed = Math.min(this.speed / 28, 1.3);
    this.sprayAcc += dt * speed * (4 + cut * 8 + scraping * 53 + powder * 73);
    const direction = Math.sign(skid || edge);
    const fx = this.game.fx;
    // 滑痕沿实际速度留下，刮起的雪从受力板刃向外侧甩。
    for (let n = 0; this.sprayAcc >= 1 && n < 7; n++) {
      this.sprayAcc--;
      const soft = powder > Math.random();
      const out = -direction * (1 + Math.random() * 4) * (scraping + powder * 0.75 + cut * 0.1);
      const offset = -direction * (0.12 + Math.random() * broad * 0.5) + (Math.random() - 0.5) * 0.45;
      const x = this.pos.x + this.right.x * offset - _f.x * (soft ? 0.18 : 0.57);
      const z = this.pos.z + this.right.z * offset - _f.z * (soft ? 0.18 : 0.57);
      const vx = this.vel.x * 0.18 + this.right.x * out + Math.random() - 0.5;
      const vz = this.vel.z * 0.18 + this.right.z * out + Math.random() - 0.5;
      const y = _v.y + 0.14;
      if (soft) fx.powder(x, y, z, vx, 1.4 + Math.random() * 2.1, vz, 0.09 + Math.random() * 0.13);
      else fx.spray(x, y, z, vx, 0.52 + Math.random() * (0.8 + scraping), vz, 0.035 + scraping * 0.058);
    }
    this.sprayAcc = Math.min(this.sprayAcc, 3);
  }

  // ---------- 机器人 ----------
  think(dt) {
    const game = this.game;
    const c = game.course;
    const ai = this.ai;
    const inp = this.input;
    inp.drift = false;
    inp.flip = 0;
    inp.spin = 0;
    inp.grab = false;
    if (this.state !== 'ski' || this.frozenT > 0) {
      inp.steer = 0;
      return;
    }
    // 腾空时间够就翻跟头 / 转体 / 抓板（在离地瞬间算好）
    if (!this.grounded) {
      if (ai.flipN > 0 && Math.abs(this.flip) < TAU * ai.flipN - 0.05) inp.flip = 1;
      if (ai.spinN > 0 && Math.abs(this.spinA) < TAU * ai.spinN - 0.05) inp.spin = ai.spinDir;
      if (this.airT > 0.12 && this.airT < ai.grabEnd) inp.grab = true;
    }
    const d = this.d;
    const sp = this.speed;

    // 近道：人在近道里就沿近道走；路过入口时按难度决定要不要冒险切进去
    if (!ai.sc) {
      if (this.inShort) {
        const path = this.inShort.path;
        let bi = 0;
        let bd = 1e9;
        for (let i = 0; i < path.length; i++) {
          const q = (path[i].x - this.pos.x) ** 2 + (path[i].z - this.pos.z) ** 2;
          if (q < bd) {
            bd = q;
            bi = i;
          }
        }
        ai.sc = { b: this.inShort, i: bi, vmax: 22 };
      } else {
        for (const b of c.branches) {
          if (ai.scSeen.has(b) || d < b.path[0].d - 45) continue;
          ai.scSeen.add(b);
          const p0 = b.path[0];
          if (d < p0.d + 4 && Math.abs(this.pos.x - p0.x) < 16 && Math.random() < SHORTCUT_CHANCE[game.rules.difficulty]) {
            ai.sc = { b, i: 0, vmax: 23 + game.rules.difficulty * 2 + Math.random() * 3 };
          }
        }
      }
    }
    let diff = ai.sc ? this.thinkShortcut() : null;
    if (diff === null) diff = this.thinkLane(dt);

    // 难度与橡皮筋
    const diffLv = game.rules.difficulty;
    let mul = [1.32, 1.12, 0.98][diffLv];
    // 参照物是真人玩家（联机时取还在跑的真人的平均进度）
    const pace = game.paceD;
    if (pace !== null && pace !== undefined) {
      const gap = d - pace;
      if (gap > 140) mul *= 1.16;
      else if (gap < -160) mul *= 0.88;
    }
    this.cdMul = mul * (1 + (this.idx % 4) * 0.025);

    // 氮气：直道上贴地、没在漂移、近道里也不放（会冲出去）
    if (this.nitroN > 0 && this.grounded && !this.drifting && !ai.sc && this.boostT <= 0 && this.nitroT <= 0 && Math.abs(diff) < 0.2 && Math.random() < dt * BOT_NITRO[diffLv]) {
      this.useNitro();
    }

    // 用道具
    if (this.weapon) {
      ai.useT -= dt;
      ai.holdT += dt;
      if (ai.useT <= 0 && this.shouldFire(diff)) {
        game.weapons.use(this);
        ai.useT = 0.6 + Math.random() * 1.3;
      }
    }
  }

  // 常规走线：看前方一段的车道目标 + 追道具 + 避障。返回与目标方向的夹角
  thinkLane(dt) {
    const game = this.game;
    const c = game.course;
    const ai = this.ai;
    const inp = this.input;
    const d = this.d;
    const sp = this.speed;
    ai.laneT -= dt;
    if (ai.laneT <= 0) {
      ai.lane = (Math.random() * 2 - 1) * 0.62;
      ai.laneT = 2.5 + Math.random() * 4;
    }
    const look = 22 + sp * 0.75;
    const dl = d + look;
    let tx = c.cx(dl) + ai.lane * c.halfWidth(dl) * 0.85;
    let tz = -dl;
    if (!this.weapon && game.rules.items) {
      const s = game.items.nearestAhead(this.pos, d, 75);
      if (s) {
        tx = s.x;
        tz = Math.min(s.z, this.pos.z - 8);
      }
    }
    const want = Math.atan2(-(tx - this.pos.x), -(tz - this.pos.z));
    const diff = wrapAngle(want - this.yaw);
    let steer = clamp(-diff * 3, -1, 1);

    // 避障
    const range = 14 + sp * 0.85;
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    let best = 1e9;
    let avoid = 0;
    // 人还在雪道里面时，路外的树和石头不用躲：急弯处正前方就是路边的树林，
    // 逐棵去躲会左右乱晃，反而拐不过弯
    const inside = Math.abs(this.pos.x - c.cx(d)) - c.halfWidth(d) < -4;
    // 本来就要大幅转向时，往要转的那一侧躲
    const turnSide = Math.abs(diff) > 0.4 ? Math.sign(-diff) : 0;
    const lists = c.obstacleLists(d + range * 0.5, range * 0.5 + 6, _aimLists);
    for (let li = 0; li < lists.length; li++) {
      const arr = lists[li];
      for (let oi = 0; oi < arr.length; oi++) {
        const o = arr[oi];
        if (inside && o.u > 1.5) continue;
        const rx = o.x - this.pos.x;
        const rz = o.z - this.pos.z;
        const fwd = -sy * rx - cy * rz;
        if (fwd < 0.5 || fwd > range + o.r) continue;
        const lat = cy * rx - sy * rz;
        const clear = o.r + 1.8;
        if (Math.abs(lat) < clear && fwd < best) {
          best = fwd;
          avoid = (turnSide || (lat >= 0 ? -1 : 1)) * (1.25 - 0.6 * (fwd / range));
        }
      }
    }
    if (avoid) steer = clamp(steer * 0.25 + avoid * 2.4, -1, 1);
    ai.steer = lerp(ai.steer, steer, damp(14, dt));
    inp.steer = ai.steer;
    // 速度很低时不管朝向都撑杖，免得横在坡上动不了
    inp.tuck = Math.abs(diff) < 0.55 || sp < 6;
    inp.brake = Math.abs(diff) > 1.15 && sp > 22;
    // 大弯用漂移过：偏差大时进入，基本对正后松开
    ai.drift = this.grounded && sp > 16 && !avoid && Math.abs(diff) > (ai.drift ? 0.16 : 0.5);
    // 漂移方向和想去的方向相反时先松开，否则会越漂越偏
    if (this.drifting && ai.steer * this.driftDir < 0.15) ai.drift = false;
    inp.drift = ai.drift;
    return diff;
  }

  // 沿近道线路走：进场弧线 → 之字入口（收油 + 漂移）→ 冰道。线路走完或被撞出去时返回 null
  thinkShortcut() {
    const ai = this.ai;
    const inp = this.input;
    const sc = ai.sc;
    const b = sc.b;
    const path = b.path;
    const px = this.pos.x;
    const pz = this.pos.z;
    const d2 = (k) => (path[k].x - px) ** 2 + (path[k].z - pz) ** 2;
    let i = sc.i;
    while (i < path.length - 1 && d2(i + 1) <= d2(i)) i++;
    sc.i = i;
    // 走完了；或者已经上了线路却被撞到 14m 以外
    if (i >= path.length - 3 || (i > 2 && d2(i) > 196 && !this.inShort)) {
      ai.sc = null;
      return null;
    }
    const sp = this.speed;
    const inZ = i < b.gateI + b.zEndS + 6;
    const look = inZ ? clamp(4 + sp * 0.22, 6, 11) : 12 + sp * 0.5;
    const t = path[Math.min(path.length - 1, i + Math.round(look))];
    const diff = wrapAngle(Math.atan2(-(t.x - px), -(t.z - pz)) - this.yaw);
    ai.steer = clamp(-diff * 4, -1, 1);
    inp.steer = ai.steer;
    // 偏差大就漂，漂起来以后要基本对正了才松开；方向反了先松开再换边
    inp.drift = inZ && sp > 12 && Math.abs(diff) > (this.drifting ? 0.1 : 0.28) && !(this.drifting && ai.steer * this.driftDir < 0.15);
    inp.brake = inZ && sp > sc.vmax;
    inp.tuck = !inp.brake && Math.abs(diff) < 0.45;
    return diff;
  }

  // 有没有对手满足 test(fwd, lat, r)
  scanFoes(test) {
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    for (const r of this.game.racers) {
      if (r === this || r.finished || r.out || this.isAlly(r)) continue;
      const rx = r.pos.x - this.pos.x;
      const rz = r.pos.z - this.pos.z;
      const fwd = -sy * rx - cy * rz;
      const lat = cy * rx - sy * rz;
      if (test(fwd, lat, r)) return true;
    }
    return false;
  }

  shouldFire(diff) {
    const ai = this.ai;
    const kind = WEAPONS[this.weapon].ai;
    switch (kind) {
      case 'ahead':
        return ai.holdT > 9 || this.scanFoes(FIRE_AHEAD);
      case 'near':
        return ai.holdT > 10 || this.scanFoes(FIRE_NEAR);
      case 'anyAhead':
        return (this.rank > 1 && ai.holdT > 0.8) || ai.holdT > 12;
      case 'behind':
        return ai.holdT > 6 || this.scanFoes(FIRE_BEHIND);
      case 'melee':
        return ai.holdT > 14 || this.scanFoes(FIRE_MELEE);
      case 'self':
        if (this.weapon === 'boost') return Math.abs(diff) < 0.3 && this.grounded;
        return ai.holdT > 1.5;
      default:
        return ai.holdT > 3;
    }
  }

  dispose() {
    this.skier.dispose();
    this.trail.dispose();
    this.scrapeTrail?.dispose();
    if (this.label) this.label.material.dispose();
  }
}
