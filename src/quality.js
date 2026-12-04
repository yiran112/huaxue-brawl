// 画质档位：高 / 中 / 低。选“自动”时从高档开始，比赛里持续掉帧先一点点降分辨率，降到底还掉帧再往下降一档。
// 降档后帧率没明显变好（手机省电模式锁了 30 帧、或者卡在 CPU 上），说明降档没用，退回原来那档，之后不再自动降
// ratio：3D 画面每个 CSS 像素至少画几个真实像素；px：画面总像素的预算。
// 手机屏幕的 CSS 尺寸小、像素比却有 2～3，只按 ratio 画会被拉大 2～3 倍，画面发糊，
// 所以屏幕小的时候在 px 预算内往设备像素比靠（电脑大窗口算出来还是 ratio，和以前一样）
// sparkle：雪面闪光（镜头附近的雪粒迎光一闪一闪，见 look.js）留下多少颗雪粒：高档全开，中档一半，低档关
// treeNear：离镜头多远以内的树用精模（再远换低模，低模不投影）。按 100 米一格算，见 course.js updateScatter
// scatterFar：树林、岩石离镜头超过这么远就不画（Infinity = 一直画到雾里看不见为止）
// terrainLod：地形段离镜头超过这么远，改用隔一行取一行的简化网格（远处一行 6 米和 3 米看不出差别）
// standIn：别的选手离镜头超过这么远，换成一整块合好的替身（一次绘制），走近了再换回完整的人，见 skier.js
export const QUALITY = {
  high: { ratio: 1.5, px: 2_000_000, shadow: 2048, fx: 1, sparkle: 1, treeNear: 300, scatterFar: Infinity, terrainLod: 700, standIn: 46 },
  mid: { ratio: 1, px: 1_200_000, shadow: 1024, fx: 0.6, sparkle: 0.5, treeNear: 170, scatterFar: 1100, terrainLod: 450, standIn: 40 },
  low: { ratio: 0.75, px: 600_000, shadow: 0, fx: 0.35, sparkle: 0, treeNear: 100, scatterFar: 600, terrainLod: 300, standIn: 34 },
};
const ORDER = ['high', 'mid', 'low'];
const WINDOW = 2; // 每多少秒算一次平均帧率
const SLOW_FPS = 45; // 低于这个算掉帧
const SLOW_N = 2; // 连续几个窗口掉帧才动手
const COOL = 6; // 降档后先等这么多秒再看
const TRIAL = 4; // 降档后用多少秒的平均帧率判断降得有没有用
const GAIN = 1.15; // 降档后帧率至少涨这么多倍才算有用
// 动态分辨率：掉帧时先把像素比按 10% 一步往下压（像素数每步少两成左右），压到 MIN_SCALE 还掉帧才降档。
// 每一步也看效果：帧率没涨（瓶颈不在画像素上，比如锁了 30 帧），就退回去，这次打开内不再压分辨率，直接走降档那条路
const SCALE_STEP = 0.1;
const MIN_SCALE = 0.7;
const SCALE_COOL = 1; // 压完等一秒再看（换分辨率那一帧会卡一下，不算进去）
const SCALE_TRIAL = 2;
const SCALE_GAIN = 1.05;
// 持续跑满（≥ 58 帧）这么多个窗口，就把分辨率往回提一步。提上去又掉帧的那一档先记着，CAP_T 秒内不再往上提
const UP_FPS = 58;
const UP_N = 3;
const CAP_T = 30;

export class Quality {
  constructor(game) {
    this.game = game;
    // 触屏设备默认从中档开始
    this.autoLevel = matchMedia('(pointer: coarse)').matches ? 'mid' : 'high';
    this.level = null;
    this.last = 0;
    this.t = 0;
    this.n = 0;
    this.slow = 0;
    this.slowSum = 0;
    this.fast = 0;
    this.cool = 0;
    this.trial = null; // 刚降过（档或分辨率）、还在看效果：{ kind: 'tier' | 'scale', from: 原来的值, fps: 降之前的帧率 }
    this.locked = false; // 降档没用退回来过，这次打开内不再自动降
    this.scale = 1; // 动态分辨率：在档位算出来的像素比上再乘这么多
    this.scaleStuck = false; // 压分辨率没用退回来过，之后掉帧直接降档
    this.cap = 1; // 分辨率最多提到多少（提上去又掉帧的那一步记在这里）
    this.capT = 0;
  }

  get setting() {
    const q = this.game.soloRules.quality;
    return QUALITY[q] ? q : 'auto';
  }

  get spec() {
    return QUALITY[this.level] || QUALITY.high;
  }

  // 阴影开不开：设置里的“实时阴影”和画质档位都同意才开
  get shadows() {
    return this.spec.shadow > 0;
  }

  // 3D 画面的像素比：不超过设备像素比，不低于档位的 ratio，中间按像素预算定；自动档再乘上动态分辨率
  pixelRatio() {
    const q = this.spec;
    const area = Math.max(1, window.innerWidth * window.innerHeight);
    const base = Math.min(window.devicePixelRatio || 1, Math.max(q.ratio, Math.sqrt(q.px / area)));
    return this.setting === 'auto' ? Math.max(0.5, base * this.scale) : base;
  }

  // 换档或窗口大小变了（手机横竖屏、大厅和比赛切换时框的大小会变）都要重算一次
  fit() {
    const g = this.game;
    const ratio = this.pixelRatio();
    if (g.mini) g.mini.display.sceneRatio = ratio;
    else if (g.renderer.getPixelRatio() !== ratio) g.renderer.setPixelRatio(ratio);
  }

  apply() {
    const lv = this.setting === 'auto' ? this.autoLevel : this.setting;
    if (lv === this.level) {
      this.fit(); // 自动 / 手动切换时动态分辨率要生效或撤掉
      return;
    }
    this.level = lv;
    const q = this.spec;
    const g = this.game;
    this.fit();
    const sh = g.sun.shadow;
    if (q.shadow && sh.mapSize.x !== q.shadow) {
      sh.mapSize.set(q.shadow, q.shadow);
      if (sh.map) {
        sh.map.dispose();
        sh.map = null;
      }
    }
    g.fx.lit.cap = Math.round(700 * q.fx);
    g.fx.glow.cap = Math.round(500 * q.fx);
  }

  setScale(s) {
    this.scale = Math.round(s * 100) / 100;
    this.fit();
  }

  // 每出一帧画面调用一次
  sample() {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    const g = this.game;
    const racing = (g.state === 'race' || g.state === 'countdown') && !g.paused;
    if (this.setting !== 'auto' || !racing || dt > 0.25 || dt <= 0) {
      this.t = 0;
      this.n = 0;
      return;
    }
    if (this.capT > 0) {
      this.capT -= dt;
      if (this.capT <= 0) this.cap = 1;
    }
    if (this.cool > 0) {
      this.cool -= dt;
      return;
    }
    this.t += dt;
    this.n++;
    const trial = this.trial;
    if (this.t < (trial ? (trial.kind === 'scale' ? SCALE_TRIAL : TRIAL) : WINDOW)) return;
    const fps = this.n / this.t;
    this.t = 0;
    this.n = 0;
    if (trial) {
      this.trial = null;
      if (trial.kind === 'tier') {
        if (fps < trial.fps * GAIN) {
          this.autoLevel = trial.from;
          this.locked = true;
          this.apply();
          return;
        }
      } else if (fps < trial.fps * SCALE_GAIN) {
        // 少画了两成像素帧率却没动：瓶颈不在这里，退回去，以后掉帧直接降档
        this.scaleStuck = true;
        this.setScale(trial.from);
        return;
      } else if (fps < SLOW_FPS) {
        // 有用但还不够：接着压一步（压到底了就降档），不用再等两个窗口
        this.slow = 0;
        this.slowSum = 0;
        this.fast = 0;
        this.degrade(fps);
        return;
      }
    }
    if (fps >= UP_FPS) {
      this.slow = 0;
      this.slowSum = 0;
      this.fast++;
      if (this.fast >= UP_N && this.scale + SCALE_STEP <= this.cap + 1e-6) {
        this.fast = 0;
        this.setScale(this.scale + SCALE_STEP);
        this.cool = SCALE_COOL;
      }
      return;
    }
    this.fast = 0;
    if (fps >= SLOW_FPS) {
      this.slow = 0;
      this.slowSum = 0;
      return;
    }
    this.slow++;
    this.slowSum += fps;
    if (this.slow < SLOW_N) return;
    const before = this.slowSum / this.slow;
    this.slow = 0;
    this.slowSum = 0;
    this.degrade(before);
  }

  // 掉帧了：能压分辨率先压分辨率，否则降一档
  degrade(before) {
    if (!this.scaleStuck && this.scale > MIN_SCALE + 1e-6) {
      // 从这一步降下来的：一段时间内别再提回这一步
      this.cap = this.scale - SCALE_STEP / 2;
      this.capT = CAP_T;
      this.trial = { kind: 'scale', from: this.scale, fps: before };
      this.setScale(Math.max(MIN_SCALE, this.scale - SCALE_STEP));
      this.cool = SCALE_COOL;
      return;
    }
    if (this.locked) return;
    const i = ORDER.indexOf(this.autoLevel);
    if (i >= ORDER.length - 1) return;
    this.trial = { kind: 'tier', from: this.autoLevel, fps: before };
    this.autoLevel = ORDER[i + 1];
    this.cool = COOL;
    this.apply();
  }
}
