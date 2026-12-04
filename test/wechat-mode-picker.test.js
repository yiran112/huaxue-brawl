import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_RULES, MODES, MODE_KEYS } from '../src/config.js';
import { Profile } from '../src/profile.js';
import { drawModePicker } from '../wechat/lobby-ui.js';
import { MiniUI } from '../wechat/ui.js';

// 量字宽：中文按一个字号宽，英文数字约半个字号，和微信上的苹方粗体差不多
function canvasContext() {
  let size = 12;
  const ctx = {
    measureText: (text) => ({ width: [...String(text)].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? size : size * 0.56), 0) }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(ctx, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: (target, key, value) => {
      if (key === 'font') size = parseFloat(String(value).match(/([\d.]+)px/)[1]);
      return true;
    },
  });
}

function render(w, h) {
  const texts = [];
  const look = { skin: 0, jacket: 0xff3d6e, stripe: 0xffd21f, hatColor: 0x2f3fd0, gear: 'ski' };
  const ui = {
    w, h, l: 14, r: w - 14, t: 10, b: h - 12, ctx: canvasContext(),
    hits: [], gestures: [], models: [], icons: [], offsets: new Map(),
    game: { profile: new Profile(), soloRules: { ...DEFAULT_RULES }, rules: { ...DEFAULT_RULES }, mini: { online: false }, look, playerName: '滑雪客' },
    panel() {}, rounded() {}, icon() {}, invalidate() {}, button() {}, page() {},
    headerRight() { return this.r; },
    addHit(hit) { this.hits.push(hit); },
    scrollArea(key, box, size, draw) { draw(0); },
    font: MiniUI.prototype.font, paragraph: MiniUI.prototype.paragraph,
    text(value, x, y, options = {}) { texts.push({ value: String(value), x, y, ...options }); },
  };
  drawModePicker(ui);
  return { ui, texts };
}

test('微信模式选择：玩法说明一行放得下，并且落在斜切卡片里', () => {
  // 1160 宽是 16:9 手机横屏，1299 是刘海屏横屏
  for (const [w, h] of [[1160, 652], [1299, 600]]) {
    const { ui, texts } = render(w, h);
    for (const id of MODE_KEYS) {
      const box = ui.hits.find((hit) => hit.label === MODES[id].name);
      const lines = texts.filter((t) => t.size === 12 && t.center && t.y > box.y + box.h * .6 && t.x > box.x - 40 && t.x < box.x + box.w + 40);
      assert.deepEqual(lines.map((t) => t.value), [MODES[id].desc], `${w} 宽时「${MODES[id].name}」的说明要一行放下`);
      const [line] = lines;
      const half = ui.ctx.measureText(line.value).width / 2;
      const center = box.x + box.w / 2 - .20 * (line.y - box.y - box.h / 2);
      assert.ok(Math.abs(line.x - center) < 1, `「${MODES[id].name}」的说明要沿斜切中线居中`);
      assert.ok(half <= box.w / 2 - 10, `「${MODES[id].name}」的说明离卡片边框太近`);
      assert.ok(line.y + 9 <= box.y + box.h - 16, `「${MODES[id].name}」的说明压到了卡片底边`);
    }
  }
});
