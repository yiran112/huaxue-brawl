import { GEAR_KEYS } from '../src/gear.js';
import { rarityIcon, rarityToken } from '../src/icon-art.js';
import { garageEntries, GARAGE_OWNERSHIP, GARAGE_RANKS, GARAGE_SORTS } from '../src/ui/garage-catalog-state.js';
import { candy, chip, hit, pageHeader, sheet, skyPage, well, INK, INK3, MINT, SUN, SUN_INK, WELL2 } from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';

// 装备卡按稀有度换浅色底，和网页 .garage-tile 一样
const RARITY_TINT = { C: '#cfe6ff', B: '#c7f2dc', A: '#e2d2ff', S: '#ffe3a0' };

// 下拉筛选：白底深色描边的胶囊
function filterControl(ui, box, key, list, value, update) {
  const label = list.find(([id]) => id === value)?.[1] || list[0][1];
  chip(ui, `${label} ⌄`, box, () => wx.showActionSheet({
    itemList: list.map(([, name]) => name),
    success: ({ tapIndex }) => { if (list[tapIndex]) update(key, list[tapIndex][0]); },
  }), { fill: '#fff', color: INK, size: 14, radius: 12, ring: 2 });
}

function gearCard(ui, box, entry, inspect) {
  const { id, gear, equipped, owned } = entry;
  const { x, y, w, h } = box;
  const c = ui.ctx;
  if (equipped) ui.panel(x - 7, y - 7, w + 14, h + 14, 'rgba(255,212,59,.7)', 22, null);
  const fill = c.createRadialGradient
    ? (() => {
      const g = c.createRadialGradient(x + w / 2, y + h * .42, 0, x + w / 2, y + h * .42, Math.max(w, h) * .62);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, RARITY_TINT[gear.rarity] || RARITY_TINT.C);
      return g;
    })()
    : RARITY_TINT[gear.rarity] || RARITY_TINT.C;
  candy(ui, box, fill, { radius: 16, bw: 0, ink: 3, drop: 5 });
  // 底下一条白色名字栏
  ui.panel(x, y + h - 30, w, 30, '#fff', 14, null);
  ui.panel(x, y + h - 30, w, 14, '#fff', 0, null);
  ui.panel(x, y + h - 31, w, 2, WELL2, 0, null);
  const status = equipped ? '使用中' : owned ? '已拥有' : '未拥有';
  const sw = 46;
  if (equipped) ui.panel(x + 4, y + 4, sw + 4, 21, INK, 10.5, null);
  ui.panel(x + 6, y + 6, sw, 17, equipped ? SUN[1] : owned ? MINT[1] : INK3, 8.5, null);
  ui.text(status, x + 6 + sw / 2, y + 14.5, { size: 11, bold: true, center: true, color: equipped ? SUN_INK : '#fff', max: sw - 4 });
  const badge = Math.min(36, w * .27);
  ui.icon(rarityIcon(gear.rarity), x + w - badge - 5, y + 4, badge);
  const modelW = Math.min(w - 10, (h - 50) * 5 / 3);
  const modelH = modelW * 3 / 5;
  ui.models.push({ x: x + (w - modelW) / 2, y: y + (h - 30 - modelH) / 2 + 9, w: modelW, h: modelH, gear: id });
  ui.text(gear.name, x + 10, y + h - 14, { size: 15, bold: true, color: INK, max: w - 18 });
  hit(ui, box, gear.name, () => inspect(id));
}

export function drawGarageCatalog(ui, inspect) {
  const { game, l, r, b } = ui;
  const settings = ui.garageCatalog || {};
  const width = r - l;
  skyPage(ui);
  const top = pageHeader(ui, '车库', () => ui.back(), { parts: true });
  const inner = sheet(ui, { x: l, y: top, w: width, h: b - top });

  const update = (key, value) => {
    ui.garageCatalog = { ...ui.garageCatalog, [key]: value };
    ui.offsets.delete('garage-catalog');
    ui.invalidate();
  };
  const navW = Math.min(158, width * .14);
  const nav = sideNavPanel(ui, { x: inner.x + 8, y: inner.y + 8, w: navW, h: inner.h - 16 });
  const row = Math.min(46, nav.h / (GARAGE_RANKS.length + 1));
  ui.text('滑行装备', nav.x + 11, nav.y + row / 2, { color: INK3, size: 13, bold: true, max: nav.w - 20 });
  GARAGE_RANKS.forEach(([id, label], i) => {
    const box = { ...nav, y: nav.y + (i + 1) * row, h: row - 6 };
    sideNavRow(ui, box, label, () => update('rank', id), {
      active: id === (settings.rank || 'all'), icon: id === 'all' ? '' : rarityToken(id),
    });
  });

  const x = inner.x + navW + 20;
  const mainW = inner.x + inner.w - 8 - x;
  well(ui, { x, y: inner.y + 8, w: mainW, h: 44 }, { radius: 16 });
  const control = Math.min(128, mainW * .2);
  const search = Math.min(210, mainW * .28);
  const searchX = x + mainW - search - 10;
  const filtersX = searchX - 2 * (control + 10);
  const owned = GEAR_KEYS.filter((id) => game.profile.gearOwned(id)).length;
  ui.text(`${owned} / ${GEAR_KEYS.length} 已拥有`, x + 14, inner.y + 30, { size: 16, bold: true, color: INK, max: filtersX - x - 20 });
  filterControl(ui, { x: filtersX, y: inner.y + 16, w: control, h: 28 }, 'ownership', GARAGE_OWNERSHIP, settings.ownership, update);
  filterControl(ui, { x: filtersX + control + 10, y: inner.y + 16, w: control, h: 28 }, 'sort', GARAGE_SORTS, settings.sort, update);
  chip(ui, settings.query || '⌕  搜索装备', { x: searchX, y: inner.y + 16, w: search, h: 28 }, () => wx.showModal({
    title: '搜索装备', editable: true, content: settings.query || '', placeholderText: '输入名称，留空显示全部',
    success: (res) => { if (res.confirm) update('query', (res.content || '').trim().slice(0, 24)); },
  }), { fill: '#fff', color: settings.query ? INK : INK3, size: 14, radius: 12, ring: 2 });

  const list = { x: x - 4, y: inner.y + 60, w: mainW + 8, h: inner.h - 64 };
  const columns = mainW >= 780 ? 5 : mainW >= 540 ? 4 : 3;
  const gapX = 16, gapY = 18;
  const cellW = (list.w - 16 - (columns - 1) * gapX) / columns;
  const cellH = Math.max(99, Math.min(215, cellW * 1.08));
  const entries = garageEntries(game, settings);
  if (!entries.length) {
    ui.text('没有符合条件的装备', x + mainW / 2, list.y + 40, { size: 16, bold: true, color: INK3, center: true });
    return;
  }
  const height = Math.ceil(entries.length / columns) * (cellH + gapY) + 10;
  ui.scrollArea('garage-catalog', list, height, (offset) => entries.forEach((entry, i) => {
    const y = list.y + 10 + Math.floor(i / columns) * (cellH + gapY) - offset;
    if (y + cellH + 8 <= list.y || y - 8 >= list.y + list.h) return;
    gearCard(ui, { x: list.x + 8 + (i % columns) * (cellW + gapX), y, w: cellW, h: cellH }, entry, inspect);
  }));
}
