import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RULES, LOOK_PRESETS } from '../src/config.js';
import { Profile } from '../src/profile.js';
import { MiniUI } from '../wechat/ui.js';

function makeLobby(w, h, insets) {
  const transform = [];
  const ctx = new Proxy({
    setTransform: (...args) => transform.push(args),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: (text) => ({ width: [...String(text)].length * 8 }),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const game = {
    state: 'menu', soloRules: { ...DEFAULT_RULES }, look: LOOK_PRESETS[0], profile: new Profile(),
    playerName: '滑雪客5495',
    mini: {
      window: { innerWidth: w, innerHeight: h },
      insets: { left: 0, right: 0, top: 0, bottom: 0, ...insets },
    },
    renderer: { domElement: { width: w * 2, height: h * 2 } },
  };
  const ui = Object.assign(Object.create(MiniUI.prototype), {
    game, ctx, canvas: {}, texture: {}, offsets: new Map(),
    menuVisible: true, tab: 'race', racePick: 'home', dirty: true,
    icon() {},
    renderOverlay() {},
  });
  ui.draw();
  return { ui, transform };
}

test('微信大厅按横屏安全区排布，主要入口保持 44 高的点击区', () => {
  for (const { w, h, insets, wrap } of [
    { w: 720, h: 360, insets: { capsule: { left: 614, top: 10, bottom: 42 } } },
    { w: 838, h: 393, insets: { left: 44, right: 44, bottom: 18, capsule: { left: 742, top: 15, bottom: 47 } } },
    { w: 932, h: 430, insets: { left: 48, right: 48, bottom: 21, capsule: { left: 828, top: 16, bottom: 48 } } },
    { w: 568, h: 320, insets: { left: 16, right: 16, bottom: 8, capsule: { left: 458, top: 10, bottom: 42 } } },
    { w: 560, h: 340, insets: { left: 30, right: 20, bottom: 14, capsule: { left: 442, top: 15, bottom: 48 } }, wrap: true },
  ]) {
    const { ui, transform } = makeLobby(w, h, insets);
    const scale = ui.scale;
    assert.equal(scale, .72);
    assert.ok(Math.abs(transform.at(-1)[0] - 2 * scale) < 1e-8);
    assert.ok(Math.abs(transform.at(-1)[3] - 2 * scale) < 1e-8);
    const byLabel = (label) => ui.hits.find((hit) => hit.label === label);
    const tabs = ['成长', '车库', '商城', '设置'].map(byLabel);
    for (const label of ['成长', '车库', '商城', '设置', '切换玩法', '开始比赛', '排位赛', '开房间', '赛道 · 场景', '每日任务']) {
      const hit = byLabel(label);
      assert.ok(hit && hit.w * scale >= 44 - 1e-8 && hit.h * scale >= 44 - 1e-8, `${w}×${h} 的「${label}」需要足够的点击面积`);
      assert.ok(hit.x >= ui.l && hit.x + hit.w <= ui.r && hit.y >= ui.t && hit.y + hit.h <= ui.b,
        `${w}×${h} 的「${label}」需要位于安全区内`);
      assert.equal(ui.hit((hit.x + hit.w / 2) * scale, (hit.y + hit.h / 2) * scale), hit);
    }
    const lastTab = tabs.at(-1);
    if (wrap) assert.ok(lastTab.y * scale >= insets.capsule.bottom);
    else assert.ok((lastTab.x + lastTab.w) * scale <= insets.capsule.left - 8);
    assert.ok(byLabel('每日任务').x + byLabel('每日任务').w < byLabel('切换玩法').x);
    assert.ok(ui.frame.h > 0 && ui.frame.y + ui.frame.h <= byLabel('切换玩法').y);
  }
});

test('首页、模式页和赛中切换时绘制比例与点击坐标同步', () => {
  const { ui, transform } = makeLobby(720, 360, {});
  const homeScale = ui.scale;
  ui.hits.find((hit) => hit.label === '切换玩法').action();
  ui.draw();
  const scale = 360 / 600;
  assert.equal(ui.scale, scale);
  assert.deepEqual(transform.at(-1), [2 * scale, 0, 0, 2 * scale, 0, 0]);
  const back = ui.hits.find((hit) => hit.label.includes('返回'));
  assert.equal(ui.hit((back.x + back.w / 2) * scale, (back.y + back.h / 2) * scale), back);
  back.action();
  ui.draw();
  assert.equal(ui.scale, homeScale);
  assert.ok(ui.hits.some((hit) => hit.label === '开始比赛'));
  ui.game.state = 'run';
  ui.showMenu(false);
  ui.draw();
  assert.equal(ui.scale, 1);
  assert.equal(ui.hits.length, 0);
});
