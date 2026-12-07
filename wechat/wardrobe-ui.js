import { WARDROBE_GROUPS, previewWardrobe, wardrobeAction, wardrobeState } from '../src/ui/appearance.js';
import { rarityIcon } from '../src/icon-art.js';
import { hex } from '../src/ui/common.js';
import { candy, gradient, hit, pageHeader, ribbon, section, sheet, INK, INK3, MINT } from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';

// 物品卡按稀有度换浅色底，和车库、商城一样
const TILE_COLORS = {
  C: ['#ffffff', '#d6e9ff'], B: ['#ffffff', '#c7f2dc'], A: ['#ffffff', '#e2d2ff'], S: ['#ffffff', '#ffe3a0'],
};

function wardrobeNav(ui, box, state, select) {
  const rows = WARDROBE_GROUPS.length + (ui.wardrobeCollapsed ? 0 : state.group.parts.length);
  const nav = sideNavPanel(ui, box, { fill: '#fff' });
  const rowH = Math.max(33, Math.min(44, nav.h / rows));
  const content = rowH * rows;
  const width = nav.w - (content > nav.h ? 6 : 0);
  ui.scrollArea('wardrobe-nav', nav, content, (offset) => {
    let y = nav.y - offset;
    for (const group of WARDROBE_GROUPS) {
      const active = group === state.group;
      const expanded = active && !ui.wardrobeCollapsed;
      const row = { x: nav.x, y, w: width, h: rowH - 6 };
      sideNavRow(ui, row, group.title, () => {
        if (!active) return select(group.id === 'acc' ? 'back' : group.parts[0].field);
        ui.wardrobeCollapsed = !ui.wardrobeCollapsed;
        ui.invalidate();
      }, { active, trailing: expanded ? '⌄' : '›' });
      y += rowH;
      if (!expanded) continue;
      for (const part of group.parts) {
        const on = part === state.part;
        const sub = { x: nav.x + 12, y, w: width - 12, h: rowH - 6 };
        ui.panel(nav.x + 5, y - 3, 2, rowH, '#d3e6ff', 1, null);
        sideNavRow(ui, sub, part.title, on ? null : () => select(part.field), { active: on, nested: true });
        y += rowH;
      }
    }
  });
}

function appearanceCard(ui, box, field, option, focused, select) {
  const { x, y, w, h } = box;
  const { ctx: c } = ui;
  if (focused) ui.panel(x - 6, y - 6, w + 12, h + 12, 'rgba(255,212,59,.7)', 20, null);
  candy(ui, box, gradient(c, 0, y, 0, h, ...(TILE_COLORS[option.tier] || TILE_COLORS.C)), { radius: 15, bw: 0, ink: 2.5, drop: 4 });

  if (option.model) {
    const modelW = Math.min(w - 8, (h - 24) * (5 / 3));
    const modelH = modelW * (3 / 5);
    ui.models.push({
      x: x + (w - modelW) / 2, y: y + (h - 21 - modelH) / 2, w: modelW, h: modelH,
      appearance: { field, value: option.value },
    });
  } else if (option.color != null) {
    const size = Math.min(w - 16, h - 32, 55);
    const cx = x + w / 2 - size / 2, cy = y + (h - 21) / 2 - size * .3;
    const swatch = option.color === 'rainbow'
      ? gradient(c, cx, cy, size, 0, '#ff5272', '#ffc348', '#73e99e', '#4d8cff', '#b879ff')
      : hex(option.color);
    ui.panel(cx - 2, cy - 2, size + 4, size * .6 + 4, INK, 8, null);
    ui.panel(cx, cy, size, size * .6, swatch, 6, null);
  } else {
    ui.text(option.icon, x + w / 2, y + (h - 21) / 2, { size: 31, center: true, color: INK });
  }

  if ((option.equipped && h > 70) || !option.owned) {
    const status = option.equipped ? '使用中' : '未解锁';
    ui.panel(x + 5, y + 5, 44, 17, option.equipped ? MINT[1] : INK3, 8.5, null);
    ui.text(status, x + 27, y + 13.5, { size: 11, bold: true, center: true, color: '#fff' });
  }
  if (option.tier) ui.icon(rarityIcon(option.tier), x + w - 32, y + 4, 27);
  ui.text(option.name, x + w / 2, y + h - 12, { size: 15, bold: true, center: true, color: INK, max: w - 10 });
  hit(ui, box, option.name, select);
}

export function drawWardrobe(ui) {
  const { game, l, r, b, t, h, ctx: c } = ui;
  const state = wardrobeState(game, ui.wardrobeSelection);
  const { field, part, options, focused } = state;
  const { label, detail } = wardrobeAction(state);
  const w = r - l;
  const top = t + 58;
  const foot = b - 53;
  const leftW = Math.min(174, w * .145);
  const rightW = Math.min(344, w * .268);
  const shelf = { x: r - rightW, y: top, w: rightW, h: b - top };
  const stage = { x: l + leftW + 12, y: t + 43, w: shelf.x - l - leftW - 24, h: foot - t - 48 };
  ui.frame = stage;
  ui.gestures.push({ ...stage, orbit: true });

  // 展厅是亮色的，顶上压一层很淡的白色让页头清楚
  c.fillStyle = gradient(c, 0, 0, 0, h * .2, 'rgba(255,255,255,.2)', 'rgba(255,255,255,0)');
  c.fillRect(0, 0, ui.w, h * .2);
  pageHeader(ui, '装扮', undefined, { action: { label: '个人资料', onClick: () => game.account.openManage() } });

  const select = (nextField, value) => {
    if (nextField !== field) {
      ui.wardrobeCollapsed = false;
      ui.wardrobeReveal = true;
    }
    ui.wardrobeSelection = { field: nextField, value };
    previewWardrobe(game, wardrobeState(game, ui.wardrobeSelection));
    ui.invalidate();
  };
  wardrobeNav(ui, { x: l, y: top, w: leftW, h: foot - top - 10 }, state, select);

  // 右边货架：白板天蓝边，标题前一根黄色短条
  const board = sheet(ui, shelf, { radius: 20 });
  section(ui, part.title, board.x + 12, board.y + 20, '', { size: 20 });
  const list = { x: board.x + 8, y: board.y + 42, w: board.w - 14, h: board.h - 46 };
  const gap = 8;
  const cols = part.swatches ? 3 : 2;
  const cardW = (list.w - 12 - (cols - 1) * gap) / cols;
  const cardH = part.swatches ? 67 : Math.max(86, Math.min(134, (b - t) * .19));
  const height = Math.ceil(options.length / cols) * (cardH + gap) - gap;
  if (ui.wardrobeReveal) {
    const focusBottom = Math.floor(options.indexOf(focused) / cols) * (cardH + gap) + cardH;
    ui.offsets.set('wardrobe-catalog', Math.max(0, focusBottom - list.h));
    ui.wardrobeReveal = false;
  }
  ui.scrollArea('wardrobe-catalog', list, height + 12, (offset) => {
    options.forEach((option, i) => {
      const y = list.y + Math.floor(i / cols) * (cardH + gap) - offset;
      if (y + cardH <= list.y || y >= list.y + list.h) return;
      const box = { x: list.x + 4 + (i % cols) * (cardW + gap), y: y + 4, w: cardW, h: cardH };
      appearanceCard(ui, box, field, option, option === focused, () => select(field, option.value));
    });
  });

  const detailW = Math.min(185, w * .25);
  candy(ui, { x: l + 2, y: foot + 2, w: detailW - 4, h: 48 }, ['#ffffff', '#eef5ff'], { radius: 16, bw: 0, ink: 2.5, drop: 4 });
  ui.text(focused.name, l + 14, foot + 17, { size: 18, bold: true, color: INK, max: detailW - 24 });
  ui.text(detail, l + 14, foot + 37, { size: 12, bold: true, color: INK3, max: detailW - 24 });
  const action = { x: stage.x + stage.w / 2 - 75, y: foot + 2, w: 150, h: 44 };
  if (focused.equipped) {
    ribbon(ui, label, action, null, { muted: true, size: 17 });
  } else {
    ribbon(ui, label, action, () => {
      if (!focused.owned) return ui.openTab('shop');
      game.setLook(field, focused.value);
      select(field, focused.value);
    }, { primary: true });
  }
}
