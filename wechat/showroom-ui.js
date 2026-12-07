import {
  BOX_COST, BOX_POOL, BOX_REFUND, BOX_WEIGHT, GEAR, GEAR_KEYS,
  RARITY, RARITY_KEYS, SHOP_GEAR, STAT_KEYS, STAT_MAX, STAT_NAMES, UP_KEYS, UP_MAX, gearStats,
} from '../src/gear.js';
import { ACHIEVEMENTS, CUP_LV, STAT_LABELS } from '../src/profile.js';
import { rarityIcon, rarityToken } from '../src/icon-art.js';
import { CUPS } from '../src/tracks.js';
import { SHOW, cosmeticOf } from '../src/ui/common.js';
import {
  candy, chip, dots, gradient, hit, iconBadge, measure, meter, pageHeader, ribbon, scrim, section, sheet, toggle, well,
  GRAPE, INK, INK2, INK3, MINT, RARITY_FILL, SKY, SUN, SUN_INK, WELL, WELL2,
} from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';
import { drawWardrobe } from './wardrobe-ui.js';
import { drawGarageCatalog } from './garage-catalog-ui.js';
import { garageStep } from '../src/ui/garage-catalog-state.js';
import { drawTune } from './tune-ui.js';

const TITLES = { garage: '车库', growth: '成长', shop: '商城' };
const SHELF_COLUMNS = 2;
const SHELF_TILE_HEIGHT = 111;
const SHELF_GAP = 8;
const SHELF_HEADER = 25;
const SHELVES = RARITY_KEYS.map((rarity) => ({
  rarity, gear: SHOP_GEAR.filter((key) => GEAR[key].rarity === rarity),
})).filter((shelf) => shelf.gear.length);
let shopHeight = 158;
for (const shelf of SHELVES) {
  shelf.y = shopHeight;
  shopHeight += SHELF_HEADER + Math.ceil(shelf.gear.length / SHELF_COLUMNS) * (SHELF_TILE_HEIGHT + SHELF_GAP) + 5;
}

const subOf = (ui) => ui.panelPage || SHOW[ui.tab].subs[0][0];

function showroom(ui, render) {
  const { w, r, l, b, t } = ui;
  const g = ui.game;
  const shop = ui.tab === 'shop';
  const current = subOf(ui);
  const career = ui.tab === 'growth' && current !== 'home';
  // 展厅本身是亮色的派对房间，顶上只压一层很淡的白色，让页头更清楚
  scrim(ui, gradient(ui.ctx, 0, 0, 0, ui.h * .2, 'rgba(255,255,255,.2)', 'rgba(255,255,255,0)'));
  const y = pageHeader(ui, TITLES[ui.tab], () => ui.back(), { parts: ui.tab === 'garage' });
  const rw = shop ? Math.min(w * .365, 640)
    : career ? Math.max(352, Math.min(440, (r - l) * .36))
      : Math.max(300, Math.min(420, w * .24));
  const x = r - rw;
  const items = SHOW[ui.tab].subs;
  const rowH = Math.min(50, (b - y - 12) / items.length);
  const nav = sideNavPanel(ui, { x: l, y, w: Math.min(132, (r - l) * .19), h: items.length * rowH + 14 }, { fill: '#fff' });
  items.forEach(([id, name, en], i) => {
    const row = { ...nav, y: nav.y + i * rowH, h: rowH - 6 };
    sideNavRow(ui, row, name, () => {
      ui.pendingBuy = null;
      ui.page(id);
      if (shop) {
        ui.offsets.set('shop', SHELVES.find((shelf) => shelf.rarity === id)?.y ?? 0);
      }
    }, { active: current === id, detail: en });
  });
  const stage = { x: l + 140, y, w: x - l - 154, h: b - y - (career || ui.tab === 'garage' ? 0 : 147) };
  ui.frame = stage;
  ui.gestures.push({ ...stage, orbit: true });
  render(ui, { x, y, w: rw, h: b - y }, current, t, g);
}

// 彩色小标签：圆角胶囊，白字细描边
function tag(ui, label, x, y, fill = '#8f9bb8', tier = '') {
  const text = tier ? `${rarityToken(tier)} ${label}` : label;
  const w = measure(ui, text, 13) + 22;
  chip(ui, text, { x, y, w, h: 26 }, null, { fill, color: '#fff', size: 13, radius: 13, outline: true });
  return w + 6;
}

// 右边信息面板：信息多，用白底（不用浅蓝面板，字才看得清），顶上一条天蓝色白圆点标题，左边白色方块里放图标
const PAPER = ['#ffffff', '#f3f8ff'];
function infoPanel(ui, box, { badge, small, title, side = '' }) {
  const { x, y, w, h } = box;
  const inner = sheet(ui, box, { radius: 20, fill: PAPER });
  const head = 74;
  const blue = gradient(ui.ctx, 0, inner.y, 0, head, '#6fb2ff', '#3d8bff');
  ui.panel(inner.x, inner.y, inner.w, head + 3, '#1f4fb8', 16, null);
  ui.panel(inner.x, inner.y, inner.w, head, blue, 16, null);
  ui.panel(inner.x, inner.y + head - 20, inner.w, 20, '#3d8bff', 0, null);
  ui.panel(inner.x, inner.y + head, inner.w, 3, '#1f4fb8', 0, null);
  dots(ui, { x: inner.x, y: inner.y, w: inner.w, h: head }, { alpha: .16, radius: 16 });
  candy(ui, { x: inner.x + 12, y: inner.y + 10, w: 54, h: 54 }, ['#ffffff', '#e6f2ff'], { radius: 14, bw: 0, ink: 2.5, drop: 3 });
  ui.text(badge, inner.x + 39, inner.y + 37, { size: 26, center: true, bold: true, color: '#3d8bff', max: 50 });
  ui.text(small, inner.x + 78, inner.y + 21, { size: 14, bold: true, max: inner.w - 92, outline: true });
  const sideW = side ? Math.min(100, measure(ui, side, 14) + 6) : 0;
  ui.text(title, inner.x + 78, inner.y + 49, { size: 24, bold: true, max: inner.w - 92 - sideW, outline: true });
  if (side) ui.text(side, inner.x + inner.w - 10, inner.y + 48, { size: 14, bold: true, right: true, max: sideW, outline: true });
  return { x: x + 16, y: y + head + 16, w: w - 30, h: h - head - 24 };
}

function gearPick(ui, id, fromShop = false) {
  ui.previewGear = id;
  ui.pendingBuy = null;
  ui.game.setShow(fromShop ? 'SHOP' : 'GARAGE', id);
  ui.invalidate();
}

function tryBuy(ui, unlock, key, equip) {
  const p = ui.game.profile;
  const state = p.unlockState(unlock, key);
  if (state === 'locked') return ui.toast(unlock.lv ? `Lv.${unlock.lv} 解锁` : '达成对应成就后解锁', true);
  if (state === 'buy') {
    if (p.coins < unlock.cost) return ui.toast('雪花币不足', true);
    if (ui.pendingBuy !== key) {
      ui.pendingBuy = key;
      return ui.invalidate();
    }
    if (!p.buy(key)) return;
  }
  ui.pendingBuy = null;
  equip();
  ui.invalidate();
}

function gearAttrs(ui, box, gear, id, p) {
  const { x, y, w } = box;
  section(ui, '装备特性', x, y + 12);
  well(ui, { x, y: y + 29, w, h: 70 }, { radius: 14 });
  candy(ui, { x: x + 10, y: y + 41, w: 46, h: 46 }, ['#ffffff', '#dfe9f7'], { radius: 12, bw: 0, ink: 2, drop: 2 });
  ui.text(gear.icon, x + 33, y + 64, { size: 27, center: true });
  const oneLine = measure(ui, gear.desc, 15) <= w - 76;
  ui.paragraph(gear.desc, x + 68, y + (oneLine ? 64 : 53), w - 76, { size: 15, color: INK2, bold: true, lines: 2 });
  section(ui, '属性', x, y + 124, '绿色为改装加成');
  const stats = gearStats(id, p.up(id));
  STAT_KEYS.forEach((k, i) => {
    const yy = y + 153 + i * 27;
    ui.text(STAT_NAMES[k], x, yy, { size: 15, bold: true, color: INK2 });
    meter(ui, x + 62, yy - 5, w - 106, 10, gear.stats[k] / STAT_MAX, SKY.slice(0, 2), '#dbe8f8');
    const plus = stats[k] - gear.stats[k];
    if (plus > 0) ui.panel(x + 62 + (w - 106) * gear.stats[k] / STAT_MAX, yy - 5, (w - 106) * plus / STAT_MAX, 10, MINT[1], 5, null);
    ui.text(stats[k].toFixed(1), x + w, yy, { size: 16, bold: true, right: true, color: INK });
  });
}

function garage(ui, panel) {
  const g = ui.game;
  const p = g.profile;
  const id = ui.previewGear || g.look.gear;
  const gear = GEAR[id];
  const rare = RARITY[gear.rarity];
  const key = 'gear:' + id;
  const owned = p.gearOwned(id);
  const equipped = id === g.look.gear;
  const st = p.unlockState(gear.unlock, key);
  const origin = { ...panel, h: panel.h - 80 };
  const mods = UP_KEYS.reduce((sum, k) => sum + p.up(id)[k], 0);
  const body = infoPanel(ui, origin, { badge: gear.icon, small: `${rarityToken(gear.rarity)} ${rare.name} · ${equipped ? '使用中' : owned ? '已拥有' : st === 'buy' ? '可购买' : '未解锁'}`,
    title: gear.name, side: `改装 ${mods} / ${UP_KEYS.length * UP_MAX}` });
  const x = body.x + tag(ui, rare.name, body.x, body.y, '#8f9bb8', gear.rarity);
  const sorted = STAT_KEYS.slice().sort((a, b) => gear.stats[b] - gear.stats[a]);
  tag(ui, gear.stats[sorted[0]] === gear.stats[sorted[4]] ? '各项均衡' : STAT_NAMES[sorted[0]] + '突出', x, body.y, '#ff8a1f');
  body.y += 40;
  body.h -= 40;
  ui.scrollArea('garage-info', body, 280, (offset) => gearAttrs(ui, { ...body, y: body.y - offset }, gear, id, p));
  const w = (panel.w - 12) / 2;
  ribbon(ui, '改装', { x: panel.x, y: ui.b - 66, w, h: 61 }, () => ui.page('up'), { sub: 'TUNING' });
  const shop = !owned && gear.unlock?.shop;
  const label = equipped ? '使用中' : owned ? '选用' : shop ? '去商城' : st === 'locked' ? '未解锁' : ui.pendingBuy === key ? '确认购买' : '购买';
  const en = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : shop || st === 'buy' ? `❄ ${gear.unlock.cost}` : `Lv.${gear.unlock?.lv || 1}`;
  ribbon(ui, label, { x: panel.x + w + 12, y: ui.b - 66, w, h: 61 }, equipped ? null : () => {
    if (shop) { ui.openTab('shop'); gearPick(ui, id, true); ui.page(gear.rarity); return; }
    tryBuy(ui, gear.unlock, key, () => g.setLook('gear', id));
  }, { sub: en, primary: true, muted: equipped || (!shop && st === 'locked') });
  // 展台左右两个圆按钮：切到目录里的上一件 / 下一件（按目录当前的筛选和排序）
  const step = (dir) => {
    ui.upSel = null;
    gearPick(ui, garageStep(g, ui.garageCatalog || {}, id, dir));
  };
  const size = 50;
  const cy = (ui.t + ui.b) / 2;
  const left = ui.l + 162;
  const right = panel.x - 14 - size;
  for (const [x, glyph, dir] of [[left, '‹', -1], [right, '›', 1]]) {
    iconBadge(ui, x + size / 2, cy, size / 2 - 3, '', { drop: 4 });
    ui.text(glyph, x + size / 2 - 1, cy - 2, { size: 34, center: true, bold: true, color: INK });
    hit(ui, { x, y: cy - size / 2, w: size, h: size }, glyph, () => step(dir));
  }
}

function levelStrip(ui, panel, p) {
  const x = panel.x - Math.min(370, (panel.x - ui.l) * .63);
  const y = ui.b - 107;
  const w = panel.x - x - 15;
  const items = new Map();
  const add = (rule, icon, name) => {
    if (!(rule?.lv > 1)) return;
    if (!items.has(rule.lv)) items.set(rule.lv, []);
    items.get(rule.lv).push({ name, icon, buy: !!rule.cost });
  };
  GEAR_KEYS.forEach((key) => add(GEAR[key].unlock, GEAR[key].icon, GEAR[key].name));
  CUPS.forEach((cup, i) => add({ lv: CUP_LV[i] }, cup.icon, cup.name + '赛道'));
  const rows = [...items].sort((a, b) => a[0] - b[0]);
  const next = rows.find(([lv]) => lv > p.level)?.[0];
  chip(ui, '等级奖励', { x: x + w / 2 - 47, y: y - 45, w: 94, h: 28 }, null, { fill: '#fff', color: INK, radius: 14, ring: 2.5, size: 14 });
  ui.scrollArea('levels', { x, y: y - 14, w, h: 122 }, rows.length * 127 + 6, (offset) => rows.forEach(([lv, gifts], i) => {
    const cell = { x: x + i * 127 - offset + 6, y, w: 113, h: 92 };
    if (cell.x + cell.w < x || cell.x > x + w) return;
    const now = lv === next;
    if (i) ui.panel(cell.x - 13, cell.y + cell.h / 2 - 4, 12, 8, INK, 4, null);
    if (now) ui.panel(cell.x - 7, cell.y - 7, cell.w + 14, cell.h + 14, 'rgba(255,225,77,.6)', 20, null);
    candy(ui, cell, now ? ['#ffffff', '#fff6cf'] : ['#ffffff', '#e8f0fb'], { radius: 15, border: now ? '#ffe14d' : '#fff', bw: 3, ink: 2.5, drop: 4 });
    const lw = 44;
    ui.panel(cell.x + cell.w / 2 - lw / 2 - 2, cell.y - 11, lw + 4, 22, INK, 11, null);
    ui.panel(cell.x + cell.w / 2 - lw / 2, cell.y - 9, lw, 18, now ? gradient(ui.ctx, 0, cell.y - 9, 0, 18, ...SUN) : INK, 9, null);
    ui.text(`Lv.${lv}`, cell.x + cell.w / 2, cell.y, { size: 12, bold: true, center: true, color: now ? SUN_INK : '#ffe14d' });
    ui.text(gifts.slice(0, 2).map((v) => v.icon).join(''), cell.x + cell.w / 2, cell.y + 33, { size: 27, center: true });
    ui.text(gifts[0].name, cell.x + cell.w / 2, cell.y + 60, { size: 14, bold: true, center: true, color: INK, max: 104 });
    ui.text(gifts.length > 1 ? `等 ${gifts.length} 样` : gifts[0].buy ? '解锁后购买' : '直接解锁',
      cell.x + cell.w / 2, cell.y + 78, { size: 12, color: INK2, bold: true, center: true, max: 104 });
    hit(ui, cell, gifts[0].name, () => ui.toast(`Lv.${lv} · ${gifts.map((item) => item.name).join('、')}`));
  }), true);
}

function growth(ui, panel, sub, _, g) {
  const p = g.profile;
  const info = p.levelInfo();
  const body = infoPanel(ui, sub === 'home' ? { ...panel, h: panel.h - 42 } : panel, {
    badge: `Lv.${info.lv}`, small: p.data.title ? `称号「${p.data.title}」` : '未佩戴称号', title: g.playerName, side: `❄ ${p.coins}`,
  });
  const s = p.data.stats;
  if (sub === 'home') {
    const tasks = p.dailyTasks();
    const xp = `经验 ${info.cur} / ${info.need}`;
    const xpW = measure(ui, xp, 14) + 12;
    meter(ui, body.x, body.y + 4, body.w - xpW, 10, info.need ? info.cur / info.need : 1);
    ui.text(xp, body.x + body.w, body.y + 9, { size: 14, bold: true, color: INK2, right: true });
    const first = tag(ui, `成就 ${Object.keys(p.data.ach).length} / ${ACHIEVEMENTS.length}`, body.x, body.y + 24, '#ff8a1f');
    tag(ui, `今日任务 ${tasks.filter((t) => t.done).length} / ${tasks.length}`, body.x + first, body.y + 24, '#3d8bff');
    section(ui, '称号', body.x, body.y + 75, '来自成就');
    let tx = body.x;
    for (const title of ['', ...p.titles()].slice(0, 3)) {
      const w = Math.max(44, measure(ui, title || '无', 14) + 26);
      toggle(ui, title || '无', { x: tx, y: body.y + 92, w, h: 32 }, () => { p.setTitle(title); ui.invalidate(); },
        p.data.title === title, { size: 14, radius: 16, base: WELL });
      tx += w + 7;
    }
    if (!p.titles().length) ui.text('还没有称号', tx + 4, body.y + 108, { size: 14, bold: true, color: INK2 });
    section(ui, '生涯速览', body.x, body.y + 151);
    const items = [['🏁', s.races, '比赛'], ['🏅', s.wins, '冠军'], ['🥈', s.podiums, '前三名'],
      ['💥', s.hits, '击飞'], ['🚀', Math.round(s.maxSpeed || 0), '最高时速'], ['🎖️', p.rankView().name, '段位']];
    const cell = (body.w - 12) / 3;
    items.forEach(([icon, value, label], i) => {
      const x = body.x + (i % 3) * (cell + 6);
      const y = body.y + 168 + Math.floor(i / 3) * 80;
      well(ui, { x, y, w: cell, h: 73 }, { radius: 14 });
      const cx = x + cell / 2;
      ui.text(icon, cx, y + 16, { size: 18, center: true });
      ui.text(value || '0', cx, y + 39, { size: 21, color: '#ff8a1f', bold: true, center: true, max: cell - 8 });
      ui.text(label, cx, y + 61, { size: 14, color: INK2, bold: true, center: true, max: cell - 6 });
    });
    levelStrip(ui, panel, p);
  } else {
    const achievements = sub === 'ach';
    const unlocked = achievements ? ACHIEVEMENTS.filter((a) => p.data.ach[a.id]).length : 0;
    section(ui, achievements ? '成就' : '生涯数据', body.x, body.y + 8,
      achievements ? `${unlocked} / ${ACHIEVEMENTS.length} 已达成` : '');
    body.y += 28;
    body.h -= 28;
    const items = achievements ? ACHIEVEMENTS : STAT_LABELS;
    const columns = body.w >= 400 ? 4 : 3;
    const rows = Math.ceil(items.length / columns);
    const gap = 6;
    const width = (body.w - gap * (columns - 1)) / columns;
    const height = achievements ? 68 : Math.max(36, Math.min(58, Math.floor((body.h - gap * (rows - 1)) / rows)));
    const content = rows * (height + gap) - gap;
    ui.scrollArea('growth-' + sub, body, content, (offset) => items.forEach((item, i) => {
      const x = body.x + (i % columns) * (width + gap);
      const y = body.y + Math.floor(i / columns) * (height + gap) - offset;
      if (y + height <= body.y || y >= body.y + body.h) return;
      const cx = x + width / 2;
      if (achievements) {
        const earned = !!p.data.ach[item.id];
        if (earned) {
          ui.panel(x, y, width, height, '#ffb400', 14, null);
          ui.panel(x + 2.5, y + 2.5, width - 5, height - 5, gradient(ui.ctx, 0, y, 0, height, '#fffbe6', '#ffeeb0'), 12, null);
        } else well(ui, { x, y, w: width, h: height - 2 }, { radius: 14 });
        ui.ctx.globalAlpha = earned ? 1 : .55;
        ui.text(earned ? '🏅' : '🔒', cx, y + 16, { size: 19, center: true });
        ui.ctx.globalAlpha = 1;
        ui.text(item.name, cx, y + 38, { size: 15, bold: true, center: true, color: earned ? INK : INK2, max: width - 10 });
        ui.text(earned ? item.title || '已达成' : '未达成', cx, y + 55,
          { size: 13, bold: true, color: earned ? '#d27a00' : INK2, center: true, max: width - 10 });
        hit(ui, { x, y, w: width, h: height }, item.name, () => { ui.achievement = item; ui.invalidate(); });
      } else {
        const [key, label] = item;
        const [name, unit] = label.split(/[（）]/);
        const value = +Number(s[key] || 0).toFixed(1);
        well(ui, { x, y, w: width, h: height - 2 }, { radius: 14 });
        ui.text(name, cx, y + height * .28, { size: 14, bold: true, center: true, color: INK2, max: width - 10 });
        ui.text(unit ? `${value} ${unit}` : value, cx, y + height * .7,
          { size: 19, bold: true, color: '#ff8a1f', center: true, max: width - 10 });
      }
    }));
    if (ui.achievement) {
      const a = ui.achievement;
      ui.hits = [];
      ui.gestures = [];
      ui.models = [];
      scrim(ui, 'rgba(30,42,90,.45)');
      const x = ui.w / 2 - 200, y = ui.h / 2 - 110;
      const inner = candy(ui, { x, y, w: 400, h: 220 }, ['#ffffff', '#f3f8ff'], { radius: 24, bw: 4, ink: 3, drop: 6 });
      ui.panel(inner.x, inner.y, inner.w, 58, '#c25400', 20, null);
      ui.panel(inner.x, inner.y, inner.w, 55, gradient(ui.ctx, 0, inner.y, 0, 55, '#ffc35a', '#ff8a1f'), 20, null);
      ui.panel(inner.x, inner.y + 34, inner.w, 21, '#ff8a1f', 0, null);
      ui.panel(inner.x, inner.y + 55, inner.w, 3, '#c25400', 0, null);
      dots(ui, { x: inner.x, y: inner.y, w: inner.w, h: 55 }, { alpha: .16, radius: 20 });
      ui.text(a.name, x + 23, y + 32, { bold: true, size: 24, outline: true, max: 354 });
      ui.paragraph(a.desc, x + 23, y + 84, 354, { size: 15, color: INK, bold: true });
      ui.text([p.data.ach[a.id] ? '已达成' : '未达成', a.title && `称号「${a.title}」`].filter(Boolean).join(' · '),
        x + 23, y + 122, { size: 14, color: INK3, bold: true, max: 354 });
      if (a.title && p.data.ach[a.id]) ribbon(ui, '佩戴称号', { x: x + 22, y: y + 148, w: 173, h: 49 }, () => {
        p.setTitle(a.title); ui.achievement = null; ui.invalidate();
      }, { primary: true });
      ribbon(ui, '关闭', { x: x + 207, y: y + 148, w: 171, h: 49 }, () => { ui.achievement = null; ui.invalidate(); });
    }
  }
}

function shop(ui, panel, _, __, g) {
  const p = g.profile;
  const id = ui.previewGear || SHOP_GEAR[0], gear = GEAR[id];
  const key = 'gear:' + id;
  const owned = p.gearOwned(id), canBuy = p.coins >= gear.unlock.cost;
  const { x, y, w, h } = panel;
  const inner = sheet(ui, panel, { radius: 20 });
  const list = { x: inner.x + 10, y: inner.y + 8, w: inner.w - 18, h: inner.h - 12 };
  ui.scrollArea('shop', list, shopHeight, (offset) => {
    const sy = list.y - offset;
    section(ui, '雪花补给箱', list.x + 2, sy + 14);
    const owned = `已收集 ${BOX_POOL.filter(({ key }) => p.boxOwned(key)).length} / ${BOX_POOL.length}`;
    const ow = measure(ui, owned, 11) + 18;
    chip(ui, owned, { x: list.x + list.w - ow - 8, y: sy + 4, w: ow, h: 20 }, null, { fill: WELL, color: INK2, size: 11, radius: 10 });
    // 补给箱横幅：粉橙渐变加白圆点，左边礼盒；右边描边大字，返还和概率放进白色胶囊（和网页一样），底下一条黄色开箱按钮
    const ban = { x: list.x + 3, y: sy + 31, w: list.w - 10, h: 112 };
    const bi = candy(ui, ban, ['#ff4f9a', '#ff8a6a', '#ffb057'], { radius: 18, bw: 3, ink: 2.5, drop: 4, dots: .16 });
    ui.panel(bi.x + 8, bi.y + bi.h / 2 - 32, 64, 64, 'rgba(255,255,255,.35)', 32, null);
    ui.text('🎁', bi.x + 40, bi.y + bi.h / 2, { center: true, size: 44 });
    const bx = bi.x + 82;
    ui.text('外观抽奖', bx, bi.y + 19, { size: 21, bold: true, outline: true });
    const refund = `重复返还 ❄${BOX_REFUND}`;
    const rw = measure(ui, refund, 12) + 18;
    chip(ui, refund, { x: bx + measure(ui, '外观抽奖', 21) + 10, y: bi.y + 8, w: rw, h: 22 }, null,
      { fill: 'rgba(255,255,255,.92)', color: '#b8215f', size: 12, radius: 11 });
    const total = Object.values(BOX_WEIGHT).reduce((sum, n) => sum + n, 0);
    let ox = bx;
    Object.keys(BOX_WEIGHT).reverse().forEach((tier) => {
      const label = `${rarityToken(tier)} ${RARITY[tier].name} ${Math.round(BOX_WEIGHT[tier] / total * 100)}%`;
      const ow = measure(ui, label, 12) + 16;
      const look = tier === 'S' ? { fill: SUN.slice(0, 2), color: SUN_INK } : tier === 'A' ? { fill: GRAPE[1], color: '#fff' } : { fill: 'rgba(255,255,255,.92)', color: INK };
      chip(ui, label, { x: ox, y: bi.y + 36, w: ow, h: 22 }, null, { ...look, size: 12, radius: 11 });
      ox += ow + 5;
    });
    ribbon(ui, '开启', { x: bx, y: bi.y + bi.h - 42, w: bi.w - 82 - 10, h: 36 }, () => {
      const item = p.openBox();
      if (!item) return ui.toast(p.boxDone() ? '补给箱外观已集齐' : '雪花币不足', true);
      ui.boxWin = item;
      const reward = cosmeticOf(item.key);
      g.setShow('SHOP', id, { [reward.slot]: reward.i });
      ui.invalidate();
    }, { primary: true, muted: p.coins < BOX_COST || p.boxDone(), sub: `❄ ${BOX_COST}`, size: 15 });
    const tileW = (list.w - 8 - SHELF_GAP * (SHELF_COLUMNS - 1)) / SHELF_COLUMNS;
    for (const shelf of SHELVES) {
      const shelfY = sy + shelf.y;
      section(ui, `${RARITY[shelf.rarity].name}装备`, list.x + 2, shelfY + 10);
      shelf.gear.forEach((key, i) => {
        const box = {
          x: list.x + 4 + (i % SHELF_COLUMNS) * (tileW + SHELF_GAP),
          y: shelfY + SHELF_HEADER + Math.floor(i / SHELF_COLUMNS) * (SHELF_TILE_HEIGHT + SHELF_GAP),
          w: tileW, h: SHELF_TILE_HEIGHT - 5,
        };
        if (box.y + box.h <= list.y || box.y >= list.y + list.h) return;
        const item = GEAR[key];
        const modelH = 58;
        const modelW = Math.min(box.w - 12, modelH * 5 / 3);
        // 商品卡：按稀有度的底色、深色描边；左上稀有度，右上深色名字，右下一颗黄色价签
        if (key === id) ui.panel(box.x - 6, box.y - 6, box.w + 12, box.h + 12, 'rgba(255,212,59,.65)', 20, null);
        candy(ui, box, RARITY_FILL[item.rarity] || RARITY_FILL.C, { radius: 15, bw: 0, ink: 2.5, drop: 4 });
        ui.icon(rarityIcon(item.rarity), box.x + 4, box.y + 3, 26);
        ui.text(item.name, box.x + box.w - 9, box.y + 14, { size: 12, bold: true, color: INK2, right: true, max: box.w - 40 });
        ui.models.push({ x: box.x + 6, y: box.y + 22, w: modelW, h: modelH, gear: key });
        const own = p.gearOwned(key), poor = !own && p.coins < item.unlock.cost;
        const price = own ? '已拥有' : `❄ ${item.unlock.cost}`;
        const pw = Math.min(box.w - 12, measure(ui, price, 13) + 20);
        const py = box.y + box.h - 28;
        ui.panel(box.x + box.w - pw - 8, py - 2, pw + 4, 25, poor ? INK3 : INK, 12.5, null);
        ui.panel(box.x + box.w - pw - 6, py, pw, 21, gradient(ui.ctx, 0, py, 0, 21, ...(own ? MINT : poor ? ['#eef2f8', '#d4dbe8'] : SUN.slice(1))), 10.5, null);
        ui.text(price, box.x + box.w - pw / 2 - 6, py + 10.5, own ? { size: 12, bold: true, center: true, outline: true, max: pw - 6 }
          : { size: 13, bold: true, center: true, color: poor ? INK3 : SUN_INK, max: pw - 6 });
        hit(ui, box, item.name, () => gearPick(ui, key, true));
      });
    }
  });
  // 展台下面的详情卡：白底，属性放在一条浅蓝凹槽里，字都用深色、不小于 13
  const infoX = ui.l + 142;
  const info = { x: infoX, y: ui.b - 202, w: x - infoX - 14, h: 195 };
  sheet(ui, info, { radius: 20, fill: PAPER });
  candy(ui, { x: info.x + 14, y: info.y + 13, w: 50, h: 50 }, ['#ffffff', '#e6f2ff'], { radius: 13, bw: 0, ink: 2.5, drop: 3 });
  ui.text(gear.icon, info.x + 39, info.y + 38, { size: 27, center: true });
  const tier = `${rarityToken(gear.rarity)} ${RARITY[gear.rarity].name}`;
  ui.text(tier, info.x + 78, info.y + 22, { size: 14, color: INK2, bold: true });
  if (!canBuy && !owned) {
    ui.text(`还差 ❄${gear.unlock.cost - p.coins}`, info.x + 88 + measure(ui, tier, 14), info.y + 22, { size: 14, color: '#e0475e', bold: true });
  }
  ui.text(gear.name, info.x + 78, info.y + 48, { size: 25, bold: true, color: INK, max: info.w - 236 });
  ui.paragraph(gear.desc, info.x + 16, info.y + 85, info.w - 32, { size: 15, color: INK2, bold: true, lines: 2 });
  const actual = gearStats(id, p.up(id));
  const cur = gearStats(g.look.gear, p.up(g.look.gear));
  const strip = { x: info.x + 10, y: info.y + 114, w: info.w - 20, h: 71 };
  well(ui, strip, { radius: 14 });
  const statW = (strip.w - 20) / 5;
  STAT_KEYS.forEach((key, i) => {
    const sx = strip.x + 12 + i * statW;
    const d = actual[key] - cur[key];
    ui.text(STAT_NAMES[key], sx, strip.y + 15, { size: 14, bold: true, color: INK2 });
    const value = actual[key].toFixed(1);
    ui.text(value, sx, strip.y + 39, { size: 22, bold: true, color: INK });
    if (d > 0.01) ui.text('+' + d.toFixed(1), sx + measure(ui, value, 22) + 4, strip.y + 41, { size: 14, color: '#128a4a', bold: true, max: statW - 44 });
    meter(ui, sx, strip.y + 55, statW - 14, 8, actual[key] / STAT_MAX, SKY.slice(0, 2), '#cfe0f5');
  });
  ribbon(ui, owned ? (id === g.look.gear ? '使用中' : '选用') : ui.pendingBuy === key ? '确认购买' : '购买',
    { x: info.x + info.w - 147, y: info.y + 12, w: 133, h: 52 }, id === g.look.gear ? null : () =>
      tryBuy(ui, gear.unlock, key, () => g.setLook('gear', id)), {
      primary: true, muted: id === g.look.gear || (!owned && !canBuy), sub: owned ? 'EQUIP' : `❄ ${gear.unlock.cost}`,
    });
  if (ui.boxWin) {
    const item = cosmeticOf(ui.boxWin.key);
    ui.hits = [];
    ui.gestures = [];
    ui.models = [];
    scrim(ui, 'rgba(30,42,90,.55)');
    const x = ui.w / 2 - 203, y = ui.h / 2 - 131;
    candy(ui, { x, y, w: 406, h: 262 }, ['#ff4f9a', '#ff8a6a', '#ffb057'], { radius: 26, bw: 5, ink: 3, drop: 7, dots: .16 });
    ui.panel(x + 203 - 50, y + 16, 100, 100, 'rgba(255,255,255,.35)', 50, null);
    ui.text(item.icon, x + 203, y + 65, { center: true, size: 55 });
    ui.text(`${rarityToken(ui.boxWin.tier)} ${item.name}`, x + 203, y + 128, { center: true, size: 30, bold: true, outline: true, max: 360 });
    if (ui.boxWin.dup) ui.text(`重复获得，返还 ❄ ${BOX_REFUND}`, x + 203, y + 162, { center: true, size: 15, bold: true, outline: true });
    const close = () => { ui.boxWin = null; g.setShow('SHOP', id); ui.invalidate(); };
    ribbon(ui, '确定', { x: x + 23, y: y + 189, w: 172, h: 49 }, close);
    ribbon(ui, '立即穿戴', { x: x + 211, y: y + 189, w: 172, h: 49 }, () => {
      g.setLook(item.slot, item.i);
      close();
    }, { primary: true });
  }
}

export function drawShowroom(ui) {
  if (ui.tab === 'look') return drawWardrobe(ui);
  if (ui.tab === 'garage' && !ui.previewGear) return drawGarageCatalog(ui, (id) => {
    ui.upSel = null;
    ui.page('attr');
    gearPick(ui, id);
  });
  if (ui.tab === 'garage' && ui.panelPage === 'up') return drawTune(ui, ui.previewGear);
  showroom(ui, { garage, growth, shop }[ui.tab]);
}
