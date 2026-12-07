// 微信画布界面的公共画法，配色和网页 index.html 里 :root 的变量一一对应：
// 白色糖果卡片（白边 + 深色描边 + 底下一层硬投影）、天蓝底白圆点、黄色主按钮、白字深色描边，不斜切不用斜体。
export const INK = '#1e2a5a';
export const INK2 = '#3a4470';
export const INK3 = '#67739a';
export const EDGE = '#7fc8fd';
export const WELL = '#eaf4ff';
export const WELL2 = '#d3e6ff';
export const SKY = ['#6fb2ff', '#3d8bff', '#2f6be8'];
export const SUN = ['#fff27e', '#ffe14d', '#ffb400'];
export const SUN_INK = '#5a2e00';
export const ORANGE = ['#ffc061', '#ff8a1f'];
export const RED = ['#ff8291', '#ff4d64'];
export const MINT = ['#5fe39b', '#22b965'];
export const GRAPE = ['#c08cff', '#8a4dff'];
export const PINK = ['#ff8cc6', '#ff4f9a'];
export const MUTED = ['#eef2f8', '#cfd8e6'];
// 大面板的浅蓝底（网页 --board），白色卡片放在上面才分得出层次
export const BOARD = ['#cfe6ff', '#a9d1ff'];
// 物品卡按稀有度的底色：上浅下深（网页 .scard.rX / .garage-tile / .wardrobe-tile 同一套）
export const RARITY_FILL = {
  C: ['#eef6ff', '#b9dbff'], B: ['#eafbf1', '#a6eac4'], A: ['#f3ebff', '#cdb2ff'], S: ['#fff6d6', '#ffd45e'],
};

export function gradient(c, x, y, w, h, ...colors) {
  const g = c.createLinearGradient(x, y, x + w, y + h);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

// 数组就是从上到下的渐变
function paint(c, fill, y, h) {
  return Array.isArray(fill) ? gradient(c, 0, y, 0, h, ...fill) : fill;
}

// 一层白色小圆点，盖在彩色卡片和天蓝底上。画布不支持裁剪时（测试里的假画布）就不画
export function dots(ui, { x, y, w, h }, { alpha = .16, step = 22, size = 3, radius = 0 } = {}) {
  const c = ui.ctx;
  if (typeof c.clip !== 'function' || typeof c.arc !== 'function' || !alpha) return;
  c.save();
  ui.rounded(x, y, w, h, radius);
  c.clip();
  c.beginPath();
  for (let row = 0, yy = y + step / 2; yy < y + h + size; row++, yy += step) {
    for (let xx = x + (row % 2 ? step : step / 2); xx < x + w + size; xx += step) {
      c.moveTo(xx + size, yy);
      c.arc(xx, yy, size, 0, Math.PI * 2);
    }
  }
  c.fillStyle = `rgba(255,255,255,${alpha})`;
  c.fill();
  c.restore();
}

// 糖果卡片：底下一层深色硬投影、深色描边、白边，里面是底色（数组是竖向渐变）
export function candy(ui, { x, y, w, h }, fill, {
  radius = 16, border = '#fff', bw = 3, ink = 2.5, drop = 4, dots: dotAlpha = 0, gloss = 0, line = INK,
} = {}) {
  const c = ui.ctx;
  if (drop) ui.panel(x - ink, y - ink + drop, w + ink * 2, h + ink * 2, line, radius + ink, null);
  if (ink) ui.panel(x - ink, y - ink, w + ink * 2, h + ink * 2, line, radius + ink, null);
  let inner = { x, y, w, h }, r = radius;
  if (border && bw) {
    ui.panel(x, y, w, h, border, radius, null);
    inner = { x: x + bw, y: y + bw, w: w - bw * 2, h: h - bw * 2 };
    r = Math.max(2, radius - bw);
  }
  ui.panel(inner.x, inner.y, inner.w, inner.h, paint(c, fill, inner.y, inner.h), r, null);
  if (gloss) ui.panel(inner.x + 4, inner.y + 3, inner.w - 8, Math.min(inner.h * .42, 18), `rgba(255,255,255,${gloss})`, Math.max(2, r - 3), null);
  if (dotAlpha) dots(ui, inner, { alpha: dotAlpha, radius: r });
  return inner;
}

// 旧的卡片入口：现在都是不斜切的糖果卡片。stripe 换成白圆点，stroke 是白边颜色（null 不要白边）
export function card(ui, box, colors, { radius = 16, stripe = 0, stroke = '#fff', width = 3, shadow = 4, ink = 2.5 } = {}) {
  return candy(ui, box, colors, { radius, border: stroke, bw: stroke ? width : 0, ink, drop: shadow, dots: stripe });
}

// 大面板：网页 .panel / .room 的样子，浅蓝底铺淡淡的白圆点，白边、深色描边加硬投影。白色卡片放在上面
export function sheet(ui, box, { radius = 22, fill = BOARD, width = 4 } = {}) {
  ui.panel(box.x, box.y + 14, box.w, box.h, 'rgba(20,44,120,.16)', radius, null);
  return candy(ui, box, fill, { radius, border: '#fff', bw: width, ink: 3, drop: 6, dots: fill === BOARD ? .45 : 0 });
}

// 浅蓝凹槽：白板里分组用
export function well(ui, { x, y, w, h }, { radius = 14, fill = WELL, lip = WELL2 } = {}) {
  if (lip) ui.panel(x, y + 2, w, h, lip, radius, null);
  ui.panel(x, y, w, h, fill, radius, null);
}

// 整屏天蓝底加白圆点（模式选择、任务这类没有 3D 场景的页面）
export function skyPage(ui, colors = ['#2f7cf0', '#4aa8ff', '#6fc4ff'], alpha = .16) {
  const c = ui.ctx;
  c.fillStyle = gradient(c, 0, 0, 0, ui.h, ...colors);
  c.fillRect(0, 0, ui.w, ui.h);
  dots(ui, { x: 0, y: 0, w: ui.w, h: ui.h }, { alpha, step: 34, size: 4 });
}

export function hit(ui, box, label, action, primary = false) {
  if (action) ui.addHit({ ...box, label, action, primary });
}

// 小胶囊按钮。默认白底深色字，active 是天蓝底白字描边；fill / color 自己指定时就照着画
export function chip(ui, label, box, action, { active = false, fill, color, size = 14, radius = 10, ring = active && !fill ? 2 : 0, outline } = {}) {
  const { x, y, w, h } = box;
  if (ring) {
    ui.panel(x - ring, y - ring + 2, w + ring * 2, h + ring * 2, INK, radius + ring, null);
    ui.panel(x - ring, y - ring, w + ring * 2, h + ring * 2, INK, radius + ring, null);
  }
  const bg = fill || (active ? SKY : '#fff');
  ui.panel(x, y, w, h, paint(ui.ctx, bg, y, h), radius, null);
  const ink = color || (active && !fill ? '#fff' : INK2);
  ui.text(label, x + w / 2, y + h / 2, {
    color: ink, center: true, bold: true, size, max: w - 7, outline: outline ?? (active && !fill && !color),
  });
  hit(ui, box, label, action);
}

// 一组二选一 / 多选一的胶囊：选中是天蓝描边胶囊，没选中是浅色胶囊下面压一道浅蓝边
export function toggle(ui, label, box, action, on, { size = 12, radius = 14, base = '#fff' } = {}) {
  if (!on) ui.panel(box.x, box.y + 2, box.w, box.h, WELL2, radius, null);
  chip(ui, label, box, action, on ? { active: true, size, radius } : { fill: base, color: INK2, size, radius });
}

// 白色圆形图标底座：深色描边加硬投影，里面放图标
export function iconBadge(ui, cx, cy, r, icon, { fill = ['#ffffff', '#e6f2ff'], size = r * 1.1, ink = 2.5, drop = 4 } = {}) {
  ui.panel(cx - r - ink, cy - r - ink + drop, (r + ink) * 2, (r + ink) * 2, INK, r + ink, null);
  ui.panel(cx - r - ink, cy - r - ink, (r + ink) * 2, (r + ink) * 2, INK, r + ink, null);
  ui.panel(cx - r, cy - r, r * 2, r * 2, paint(ui.ctx, fill, cy - r, r * 2), r, null);
  if (icon) ui.text(icon, cx, cy, { size, center: true, color: INK, bold: true });
}

// 量一段标签文字的宽度（测试里的假画布没有 measureText 时按字数估）
export function measure(ui, text, size, bold = true) {
  const c = ui.ctx;
  if (typeof c.measureText !== 'function') return String(text).length * size;
  if (typeof ui.textWidth === 'function') return ui.textWidth(text, size, bold);
  c.font = ui.font(size, bold);
  return c.measureText(String(text)).width;
}

// 糖果按钮：primary 黄色，muted 灰色，默认白色。sub 是按钮下半的小字
export function ribbon(ui, label, box, action, { sub = '', primary = false, muted = false, colors, ink, size = 21 } = {}) {
  const fill = colors || (muted ? MUTED : primary ? SUN : ['#ffffff', '#ffffff', '#dfeaff']);
  candy(ui, box, fill, { radius: Math.min(18, box.h / 2.6), drop: 5, gloss: muted ? 0 : .35 });
  const { x, y, w, h } = box;
  const color = ink || (muted ? INK3 : primary ? SUN_INK : INK);
  ui.text(label, x + w / 2, y + h * (sub ? .42 : .5), { color, size, bold: true, center: true, max: w - 14 });
  if (sub) ui.text(sub, x + w / 2, y + h * .74, { color: muted ? INK3 : primary ? '#8a5200' : INK3, size: 11, bold: true, center: true, max: w - 14 });
  hit(ui, box, label, action, primary);
}

// 白色货币胶囊：深色描边，左边图标，右边数字
export function coinPill(ui, label, box) {
  const { x, y, w, h } = box;
  ui.panel(x - 2, y, w + 4, h + 4, INK, h / 2 + 2, null);
  ui.panel(x - 2, y - 2, w + 4, h + 4, INK, h / 2 + 2, null);
  ui.panel(x, y, w, h, gradient(ui.ctx, 0, y, 0, h, '#ffffff', '#ffffff', '#dbe7fa'), h / 2, null);
  ui.text(label, x + w / 2, y + h / 2 + 1, { color: INK, center: true, bold: true, size: 17, max: w - 12 });
}

// 页面左上角：白色「返回」胶囊 + 橙色标题胶囊；右上角是货币
export function pageHeader(ui, title, back = () => ui.back(), { sub = '', parts = false, action = null, meta = null } = {}) {
  const { l, t } = ui;
  const p = ui.game.profile;
  const button = { x: l, y: t + 6, w: 96, h: 35 };
  ui.panel(button.x - 2, button.y + 1, button.w + 4, button.h + 4, INK, 20, null);
  ui.panel(button.x - 2, button.y - 2, button.w + 4, button.h + 4, INK, 20, null);
  ui.panel(button.x, button.y, button.w, button.h, gradient(ui.ctx, 0, button.y, 0, button.h, '#ffffff', '#ffffff', '#dbe7fa'), 18, null);
  ui.panel(l + 6, t + 12, 30, 23, SKY[1], 12, null);
  ui.text('‹', l + 21, t + 22, { size: 20, center: true, bold: true, color: '#fff' });
  ui.text('返回', l + 64, t + 24, { size: 15, center: true, bold: true, color: INK });
  hit(ui, button, '‹  返回', back);
  const w = Math.max(96, title.length * 23 + 44) + (sub ? sub.length * 12 + 16 : 0);
  candy(ui, { x: l + 112, y: t + 1, w, h: 43 }, ORANGE, { radius: 15, drop: 4, gloss: .3 });
  ui.text(title, l + 134, t + 23, { bold: true, size: 23, max: w - 30, outline: true });
  if (sub) ui.text(sub, l + 140 + title.length * 23, t + 26, { bold: true, size: 13, max: sub.length * 12 + 10, color: '#7a3300' });
  const right = ui.headerRight(t + 23);
  const coins = { x: right - 85, y: t + 7, w: 85, h: 33 };
  coinPill(ui, `❄ ${p.coins}`, coins);
  const partsX = right - 197;
  if (parts) coinPill(ui, `⬢ ${p.parts}`, { ...coins, x: partsX, w: 89 });
  let actionsLeft = parts ? partsX : coins.x;
  if (action) {
    const width = 86;
    actionsLeft -= width + 12;
    chip(ui, action.label, { ...coins, x: actionsLeft, w: width }, action.onClick, { size: 14, radius: 17, ring: 2, color: INK });
  }
  if (meta) {
    const x = l + 112 + w + 16;
    const max = Math.max(0, actionsLeft - x - 12);
    ui.text(meta.title, x, t + 14, { size: 16, bold: true, max, outline: true });
    ui.text(meta.detail, x, t + 34, { size: 12, bold: true, max, outline: true });
  }
  return t + 55;
}

// 分节标题：左边一根黄色短条，深色字，后面跟一句灰色小字
export function section(ui, label, x, y, note = '', { color = INK, size = 16 } = {}) {
  ui.panel(x, y - 10, 5, 20, '#ffb400', 3, null);
  ui.text(label, x + 13, y, { size, bold: true, color });
  if (note) ui.text(note, x + 18 + measure(ui, label, size), y + 1, { size: 13, bold: true, color: INK2 });
}

export function scrim(ui, color) {
  ui.ctx.fillStyle = color;
  ui.ctx.fillRect(0, 0, ui.w, ui.h);
}

export function meter(ui, x, y, w, h, ratio, fill = SKY.slice(0, 2), track = WELL2) {
  ui.panel(x, y, w, h, track, h / 2, null);
  if (ratio > 0) ui.panel(x, y, Math.max(h, w * Math.min(1, ratio)), h, paint(ui.ctx, fill, y, h), h / 2, null);
}
