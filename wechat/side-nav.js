import { gradient, hit, INK, INK2, INK3, WELL, WELL2 } from './paint.js';

// 竖排子页签：浅蓝凹槽当底，选中的一行是天蓝色糖果按钮（深色描边、白字描边），和网页 side-nav.css 一样
export function sideNavPanel(ui, { x, y, w, h }, { fill = WELL } = {}) {
  if (fill === WELL) {
    ui.panel(x, y + 3, w, h, WELL2, 16, null);
    ui.panel(x, y, w, h, WELL, 16, null);
  } else {
    // 放在 3D 场景上的时候用白卡片，边上一圈浅天蓝
    ui.panel(x, y + 5, w, h, 'rgba(20,44,120,.18)', 18, null);
    ui.panel(x, y, w, h, '#7fc8fd', 18, null);
    ui.panel(x + 3, y + 3, w - 6, h - 6, fill, 15, null);
  }
  return { x: x + 7, y: y + 7, w: w - 14, h: h - 14 };
}

export function sideNavRow(ui, box, title, action, {
  active = false, icon = '', detail = '', trailing = '', nested = false, locked = false,
} = {}) {
  const { x, y, w, h } = box;
  if (active) {
    ui.panel(x - 2, y, w + 4, h + 4, INK, 14, null);
    ui.panel(x - 2, y - 2, w + 4, h + 4, INK, 14, null);
    ui.panel(x, y, w, h, '#1f4fb8', 12, null);
    ui.panel(x, y, w, h - 3, gradient(ui.ctx, 0, y, 0, h, '#6fb2ff', '#3d8bff', '#2f6be8'), 12, null);
    ui.panel(x + 5, y + 3, w - 10, Math.min(10, h * .3), 'rgba(255,255,255,.3)', 6, null);
  }

  const color = active ? '#fff' : locked ? INK3 : INK2;
  const left = x + (icon ? 38 : 12);
  const max = x + w - left - (trailing ? 26 : 10);
  if (icon) ui.text(icon, x + 21, y + h / 2, { size: 22, center: true });
  ui.text(title, left, y + h * (detail ? .36 : .5), { size: nested ? 14 : 16, bold: true, color, max, outline: active });
  if (detail) ui.text(detail, left, y + h * .74, { size: 11, bold: true, color: active ? '#fff' : locked ? '#e0475e' : INK3, max, outline: active ? true : false });
  if (trailing) ui.text(trailing, x + w - 13, y + h / 2, { size: 17, right: true, color, bold: true, outline: active });
  hit(ui, box, title, action);
}
