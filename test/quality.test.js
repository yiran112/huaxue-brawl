import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality } from '../src/quality.js';

// 手机：横屏 844×390、像素比 3，触屏默认中档
globalThis.window = { innerWidth: 844, innerHeight: 390, devicePixelRatio: 3 };
globalThis.matchMedia = () => ({ matches: true });

function setup(t) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const game = {
    soloRules: { quality: 'auto' },
    state: 'race',
    paused: false,
    renderer: { ratio: 1, getPixelRatio() { return this.ratio; }, setPixelRatio(r) { this.ratio = r; } },
    sun: { shadow: { mapSize: { x: 0, set(x) { this.x = x; } }, map: null } },
    fx: { lit: {}, glow: {} },
  };
  const q = new Quality(game);
  q.apply();
  // 按固定帧率跑若干秒
  const run = (fps, seconds) => {
    for (let i = 0; i < fps * seconds; i++) {
      now += 1000 / fps;
      q.sample();
    }
  };
  return { q, game, run };
}

test('画质：手机屏幕按像素预算渲染，不再是 1 倍', (t) => {
  const { q, game } = setup(t);
  assert.equal(q.level, 'mid');
  assert.ok(game.renderer.ratio > 1.8 && game.renderer.ratio <= 3);
});

test('画质：掉帧先压分辨率，压了有用就留着、不降档', (t) => {
  const { q, game, run } = setup(t);
  const full = game.renderer.ratio;
  run(30, 5);
  assert.equal(q.level, 'mid');
  assert.equal(q.scale, 0.9);
  assert.ok(Math.abs(game.renderer.ratio - full * 0.9) < 1e-6);
  // 帧率涨了但还不够：接着压一步
  run(40, 3.5);
  assert.equal(q.scale, 0.8);
  // 够用了：停在这里
  run(50, 20);
  assert.equal(q.scale, 0.8);
  assert.equal(q.level, 'mid');
});

test('画质：分辨率压到底还掉帧才降档；降档有用就留在低档，跑满了分辨率慢慢提回来', (t) => {
  const { q, run } = setup(t);
  run(30, 5);
  run(33, 3.5);
  run(36.5, 3.5);
  assert.equal(q.scale, 0.7);
  assert.equal(q.level, 'mid');
  run(40.5, 3.5);
  assert.equal(q.level, 'low');
  run(58, 20);
  assert.equal(q.level, 'low');
  assert.equal(q.locked, false);
  // 刚压下来的那几步过一阵才允许提回去，提的时候一步一步来
  run(60, 40);
  assert.ok(q.scale > 0.7);
  run(60, 60);
  assert.equal(q.scale, 1);
  assert.equal(q.level, 'low');
});

test('画质：省电模式锁 30 帧，压分辨率、降档都没用，就退回原样、不再降', (t) => {
  const { q, run } = setup(t);
  run(30, 12);
  assert.equal(q.scaleStuck, true);
  assert.equal(q.scale, 1);
  assert.equal(q.level, 'low');
  run(30, 12);
  assert.equal(q.level, 'mid');
  assert.equal(q.locked, true);
  run(30, 30);
  assert.equal(q.level, 'mid');
  assert.equal(q.scale, 1);
});

test('画质：手动选了档位就不自动改', (t) => {
  const { q, game, run } = setup(t);
  game.soloRules.quality = 'high';
  q.apply();
  run(30, 20);
  assert.equal(q.level, 'high');
  assert.equal(q.scale, 1);
});
