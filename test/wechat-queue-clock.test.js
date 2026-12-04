import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RULES, LOOK_PRESETS } from '../src/config.js';
import { Profile } from '../src/profile.js';
import { MiniUI } from '../wechat/ui.js';

function makeLobby(queue) {
  const drawn = [];
  const target = {
    font: '',
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: (text) => ({ width: [...String(text)].length * 8 }),
    fillText(text, x, y) { drawn.push({ text, x, y, font: target.font }); },
  };
  const ctx = new Proxy(target, { get: (t, key) => t[key] ?? (() => {}) });
  const game = {
    state: 'menu', soloRules: { ...DEFAULT_RULES }, look: LOOK_PRESETS[0], profile: new Profile(),
    playerName: '滑雪客5495',
    mini: { online: true, window: { innerWidth: 838, innerHeight: 393 }, insets: { left: 0, right: 0, top: 0, bottom: 0 } },
    renderer: { domElement: { width: 838 * 2, height: 393 * 2 } },
  };
  const ui = Object.assign(Object.create(MiniUI.prototype), {
    game, ctx, canvas: {}, texture: {}, offsets: new Map(), queue,
    menuVisible: true, tab: 'race', racePick: 'home', dirty: true,
    icon() {},
    renderOverlay() {},
  });
  ui.draw();
  return { ui, drawn };
}

const px = (font) => Number(/([\d.]+)px/.exec(font)[1]);

test('微信首页匹配中的按钮带上等待时间', () => {
  const { ui, drawn } = makeLobby({ label: '竞速赛', at: Date.now() - 75_000, info: '' });
  const go = ui.hits.find((hit) => hit.label === '匹配中');
  assert.ok(go, '排队时首页大按钮是「匹配中」');
  const title = drawn.find((d) => d.text === '匹配中');
  const clock = drawn.find((d) => d.text === '01:15');
  assert.ok(title && clock, '「匹配中」后面画出 01:15');
  assert.ok(clock.x > title.x && Math.abs(clock.y - title.y) < 1e-6, '时间跟在「匹配中」右边同一行');
  assert.ok(px(clock.font) < px(title.font), '时间比「匹配中」小一号');
  assert.ok(title.x >= go.x && clock.x + 5 * 8 <= go.x + go.w, '整组文字在按钮里');
});

test('没在排队时首页按钮还是「开始比赛」，不画时间', () => {
  const { ui, drawn } = makeLobby(null);
  assert.ok(ui.hits.some((hit) => hit.label === '开始比赛'));
  assert.ok(!drawn.some((d) => /^\d\d:\d\d$/.test(d.text)));
});

test('匹配计时按 mm:ss 显示', () => {
  const ui = Object.create(MiniUI.prototype);
  ui.queue = null;
  assert.equal(ui.queueClock(), '00:00');
  ui.queue = { at: Date.now() };
  assert.equal(ui.queueClock(), '00:00');
  ui.queue = { at: Date.now() - 9_500 };
  assert.equal(ui.queueClock(), '00:09');
  ui.queue = { at: Date.now() - 754_000 };
  assert.equal(ui.queueClock(), '12:34');
});
