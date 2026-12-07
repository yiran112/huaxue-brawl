import { LENGTHS, MODE_KEYS, MODES, THEMES, THEME_KEYS } from '../src/config.js';
import { CUP_LV, seasonNow, seasonLeftText, rankSeasonNow } from '../src/profile.js';
import { RANK_LV } from '../src/rank.js';
import { CUPS, TRACKS, TRACK_MAP, medalTimes } from '../src/tracks.js';
import { MODE_STYLE, THEME_ICON, hex } from '../src/ui/common.js';
import { FEAT, trackFeats } from '../src/ui/trackArt.js';
import { clamp, fmtTime } from '../src/util.js';
import {
  candy, chip, dots, gradient, hit, iconBadge, measure, meter, pageHeader, ribbon, sheet, skyPage, toggle, well,
  GRAPE, INK, INK2, INK3, MINT, ORANGE, SKY, SUN, SUN_INK, WELL, WELL2,
} from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';
import { drawTrackArt } from './track-art.js';

const TABS = [['growth', '成长', 'trophy'], ['garage', '车库', 'skis'], ['shop', '商城', 'gift'], ['set', '设置', 'settings']];
const BOARD = [['points', '积分'], ['hits', '击飞'], ['tt', '计时'], ['rank', '段位']];
const CUP_COLORS = ['#42a8fb', '#39cb9c', '#a27af6', '#f9ad42', '#e85d4c'];
const MEDAL = ['#ffd43b', '#c9d6e3', '#e89a5b'];
const WHITE = ['#ffffff', '#ffffff', '#dfeaff'];

function showHall(ui) {
  ui.page('');
  if (ui.game.mini.online) ui.game.openHall();
  else {
    ui.racePick = 'hall';
    ui.invalidate();
  }
}

// 一个字一个字摆开，模仿网页大按钮上的字间距
function spaced(ui, text, cx, cy, size, gap, options) {
  const chars = [...text];
  const widths = chars.map((ch) => measure(ui, ch, size));
  let x = cx - (widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1)) / 2;
  chars.forEach((ch, i) => {
    ui.text(ch, x + widths[i] / 2, cy, { ...options, size, center: true, max: widths[i] + 2 });
    x += widths[i] + gap;
  });
}

// 圆头像：白边深色描边，橙色底上一个名字的头一个字
function avatar(ui, cx, cy, r, name, fill = ORANGE) {
  ui.panel(cx - r - 2.5, cy - r - 2.5 + 3, (r + 2.5) * 2, (r + 2.5) * 2, INK, r + 2.5, null);
  ui.panel(cx - r - 2.5, cy - r - 2.5, (r + 2.5) * 2, (r + 2.5) * 2, INK, r + 2.5, null);
  ui.panel(cx - r, cy - r, r * 2, r * 2, '#fff', r, null);
  const inner = r - Math.max(2, r * .1);
  ui.panel(cx - inner, cy - inner, inner * 2, inner * 2,
    Array.isArray(fill) ? gradient(ui.ctx, 0, cy - inner, 0, inner * 2, ...fill) : fill, inner, null);
  ui.text(String(name).slice(0, 1), cx, cy + 1, { size: inner * 1.05, bold: true, center: true, outline: true });
}

function profileBar(ui, box) {
  const g = ui.game;
  const p = g.profile;
  const info = p.levelInfo();
  const { x, y, w, h } = box;
  const d = h + 10;
  candy(ui, { x: x + d / 2, y, w: w - d / 2, h }, WHITE, { radius: h / 2, bw: 0, ink: 2.5, drop: 4 });
  avatar(ui, x + d / 2, y + h / 2, d / 2, g.playerName);
  const nameX = x + d + 8;
  const coinW = 76;
  const coinsX = x + w - coinW - 8;
  ui.text(g.playerName, nameX, y + 14, { bold: true, size: 15, color: INK, max: coinsX - nameX - 8 });
  const lv = { x: nameX, y: y + h - 19, w: 40, h: 15 };
  ui.panel(lv.x - 1.5, lv.y - 1.5, lv.w + 3, lv.h + 3, INK, 9, null);
  ui.panel(lv.x, lv.y, lv.w, lv.h, gradient(ui.ctx, 0, lv.y, 0, lv.h, ...SUN), 8, null);
  ui.text(`Lv.${info.lv}`, lv.x + lv.w / 2, lv.y + lv.h / 2 + .5, { bold: true, size: 11, color: SUN_INK, center: true, max: lv.w - 4 });
  const meterX = lv.x + lv.w + 7;
  const bw = coinsX - meterX - 46;
  meter(ui, meterX, lv.y + 4, bw, 7, info.need ? info.cur / info.need : 1);
  ui.text(info.need ? `${info.cur}/${info.need}` : 'MAX', coinsX - 6, lv.y + lv.h / 2, { right: true, bold: true, size: 11, color: INK3, max: 40 });
  well(ui, { x: coinsX, y: y + (h - 28) / 2, w: coinW, h: 28 }, { radius: 14 });
  ui.text(`❄ ${p.coins}`, coinsX + coinW / 2, y + h / 2, { center: true, bold: true, size: 15, color: INK, max: coinW - 8 });
  hit(ui, { x, y, w: coinsX - x, h }, '玩家头像', () => ui.openTab('look'));
}

// 首页右上角的白色方块入口：图标在上，白字描边的名字在下
function tabTile(ui, box, label, icon) {
  const { x, y, w, h } = box;
  candy(ui, box, WHITE, { radius: 16, bw: 0, ink: 2.5, drop: 4 });
  const size = Math.min(34, h * .55);
  ui.icon(icon, x + (w - size) / 2, y + 4, size);
  ui.text(label, x + w / 2, y + h - 12, { size: 14, bold: true, center: true, outline: true, max: w - 4 });
}

// 首页顶栏：左边档案卡，右边一排方块入口；空间不够时入口换到第二行
function homeHeader(ui) {
  const { l, t, r } = ui;
  const scale = ui.scale || 1;
  const left = l + 6;
  const rowH = 44 / scale + 4;
  const capsuleBottom = (ui.capsule?.bottom ?? 0) / scale;
  const capsuleTop = (ui.capsule?.top ?? 0) / scale;
  const hasCapsule = ui.capsule?.left > 0 && capsuleBottom > t && capsuleTop < t + rowH;
  const rowRight = hasCapsule ? Math.min(r, (ui.capsule.left - 8) / scale) : r;
  const profileW = clamp((r - l) * .3, 250, 310);
  const y = rowRight - 14 - left < profileW ? Math.max(t, capsuleBottom + 6 / scale) : t;
  const tileW = 66, tileGap = 9;
  const tabsW = TABS.length * tileW + (TABS.length - 1) * tileGap;
  const rowEnd = (y === t ? rowRight : r) - 4;
  const wrap = rowEnd - (left + profileW + 18) < tabsW;
  const tabsY = wrap ? Math.max(y + rowH, capsuleBottom + 6 / scale) : y;
  const bottom = tabsY + rowH;
  profileBar(ui, { x: left, y: y + (rowH - 4 - 46) / 2, w: profileW, h: 46 });
  const x = (wrap ? r - 4 : rowEnd) - tabsW;
  TABS.forEach(([key, label, icon], i) => {
    const box = { x: x + i * (tileW + tileGap), y: tabsY, w: tileW, h: rowH - 4 };
    tabTile(ui, box, label, icon);
    hit(ui, box, label, () => ui.openTab(key));
  });
  return bottom + 8;
}

function boardEntries(ui, key) {
  const g = ui.game;
  const p = g.profile;
  const mine = p.data.season?.id === seasonNow().id ? p.data.season : {};
  const rank = p.rankState();
  const me = { ...mine, name: g.playerName, jacket: g.look.jacket, title: p.data.title, rankPts: rank.pts, rankGames: rank.sg, me: true };
  const rows = [...(ui.boardRows || []).filter((r) => !r.me), me];
  const score = key === 'rank' ? 'rankPts' : key;
  return rows.filter((r) => key === 'tt' ? r.tt > 0 : key === 'rank' ? r.rankGames > 0 : r.me || r[score] > 0)
    .sort((a, b) => key === 'tt' ? a.tt - b.tt : (b[score] || 0) - (a[score] || 0));
}

// 左边赛季榜：白板，橙色标题条，浅蓝凹槽里的分段页签，一行行浅蓝名次条
function drawBoard(ui, x, y, w, available) {
  const key = ui.boardKey || 'points';
  const season = key === 'rank' ? rankSeasonNow() : seasonNow();
  const rows = boardEntries(ui, key);
  // 榜单最多露 4 行，多的在框里滚动，不把左栏撑满
  const ROW = 40;
  const listTop = 104;
  const bottomPad = 12;
  const maxListH = Math.min(ROW * 4 + 6, available - listTop - bottomPad);
  const listH = Math.max(34, Math.min(Math.max(58, rows.length * ROW + 6), maxListH));
  const h = listTop + listH + bottomPad;
  const inner = sheet(ui, { x, y, w, h }, { radius: 20 });
  const head = 54;
  const orange = gradient(ui.ctx, 0, inner.y, 0, head, '#ffc35a', '#ff8a1f');
  ui.panel(inner.x, inner.y, inner.w, head, '#c25400', 16, null);
  ui.panel(inner.x, inner.y, inner.w, head - 4, orange, 16, null);
  ui.panel(inner.x, inner.y + head - 22, inner.w, 18, orange, 0, null);
  ui.panel(inner.x, inner.y + head - 4, inner.w, 4, 'rgba(194,84,0,.55)', 0, null);
  dots(ui, { x: inner.x, y: inner.y, w: inner.w, h: head - 4 }, { alpha: .16, radius: 16 });
  ui.text(`第 ${season.id} 赛季`, inner.x + 14, inner.y + 19, { size: 21, bold: true, outline: true });
  ui.text(seasonLeftText(season.left), inner.x + 14, inner.y + 39, { color: '#7a3300', size: 11, bold: true });
  const tabs = { x: x + 12, y: y + 64, w: w - 24, h: 30 };
  ui.panel(tabs.x, tabs.y, tabs.w, tabs.h, WELL2, 15, null);
  ui.panel(tabs.x, tabs.y + 2, tabs.w, tabs.h - 2, WELL, 15, null);
  const slot = (tabs.w - 6) / BOARD.length;
  BOARD.forEach(([id, label], i) => {
    const box = { x: tabs.x + 3 + i * slot, y: tabs.y + 3, w: slot - 2, h: tabs.h - 6 };
    if (key === id) {
      ui.panel(box.x, box.y, box.w, box.h, '#1f4fb8', 12, null);
      ui.panel(box.x, box.y, box.w, box.h - 3, gradient(ui.ctx, 0, box.y, 0, box.h, '#62a6ff', '#2f6be8'), 12, null);
    }
    ui.text(label, box.x + box.w / 2, box.y + box.h / 2, { size: 13, bold: true, center: true, color: key === id ? '#fff' : INK2, outline: key === id });
    hit(ui, { x: box.x, y: tabs.y - 6, w: box.w, h: tabs.h + 12 }, label, () => {
      ui.boardKey = id;
      ui.offsets.delete('board');
      ui.invalidate();
      ui.refreshBoard();
    });
  });
  const list = { x: x + 10, y: y + listTop, w: w - 20, h: listH };
  ui.scrollArea('board', list, rows.length * ROW, (offset) => {
    if (!rows.length) ui.text('本赛季暂无成绩', list.x + 7, list.y + 14, { size: 13, bold: true, color: INK3 });
    rows.forEach((row, index) => {
      const yy = list.y + index * ROW - offset;
      if (yy + ROW - 2 < list.y || yy >= list.y + list.h) return;
      const box = { x: list.x + 1, y: yy + 1, w: list.w - 8, h: ROW - 5 };
      if (row.me) {
        ui.panel(box.x, box.y, box.w, box.h, '#d27a00', 12, null);
        ui.panel(box.x, box.y, box.w, box.h - 3, gradient(ui.ctx, 0, box.y, 0, box.h, '#fff3a6', '#ffd23c'), 12, null);
      } else {
        ui.panel(box.x, box.y, box.w, box.h, WELL2, 12, null);
        ui.panel(box.x, box.y, box.w, box.h - 2, WELL, 12, null);
      }
      const cy = box.y + box.h / 2;
      ui.text(index + 1, box.x + 16, cy, {
        size: 18, bold: true, center: true, color: index < 3 ? MEDAL[index] : INK3, outline: index < 3,
      });
      avatar(ui, box.x + 46, cy, 13, row.name, row.jacket ? hex(row.jacket) : ORANGE);
      ui.text(row.name, box.x + 66, cy - (row.title ? 7 : 0), { size: 13, bold: true, color: INK, max: box.w - 122 });
      if (row.title) ui.text(row.title, box.x + 66, cy + 9, { size: 11, bold: true, color: INK3, max: box.w - 122 });
      ui.text(key === 'tt' ? fmtTime(row.ttTime) : (row[key === 'rank' ? 'rankPts' : key] || 0), box.x + box.w - 10,
        cy, { size: 16, bold: true, right: true, color: INK, max: 56 });
    });
  });
  return h;
}

export function taskResetText() {
  const now = new Date();
  const minutes = Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 60000);
  const h = Math.floor(minutes / 60);
  return `${h ? h + ' 小时 ' : ''}${minutes % 60} 分钟后刷新`;
}

// 每日任务：奶黄色糖果卡，左边白底图标，三个小圆圈是今天的三个任务
function daily(ui, box) {
  candy(ui, box, ['#fff4c4', '#ffd35c'], { radius: 18, bw: 4, ink: 3, drop: 5, dots: .18 });
  const tasks = ui.game.profile.dailyTasks();
  const { x, y, h } = box;
  const icon = Math.min(44, h - 18);
  candy(ui, { x: x + 14, y: y + (h - icon) / 2 - 1, w: icon, h: icon }, ['#ffffff', '#e6f2ff'], { radius: 12, bw: 0, ink: 2, drop: 3 });
  ui.icon('tasks', x + 14 + icon * .15, y + (h - icon) / 2 - 1 + icon * .15, icon * .7);
  const tx = x + icon + 28;
  ui.text('每日任务', tx, y + h * .36, { color: '#fff', size: 18, bold: true, outline: true });
  tasks.forEach((t, i) => {
    const cx = tx + 92 + i * 22, cy = y + h * .36;
    ui.panel(cx - 8, cy - 8, 16, 16, INK, 8, null);
    ui.panel(cx - 6, cy - 6, 12, 12, t.done ? gradient(ui.ctx, 0, cy - 6, 0, 12, ...ORANGE) : '#fff', 6, null);
  });
  ui.text(tasks.every((t) => t.done) ? '已全部完成' : taskResetText(), tx, y + h * .72, { size: 12, color: SUN_INK, bold: true });
  hit(ui, box, '每日任务', () => ui.page('tasks'));
}

// 首页大卡片：彩色渐变、白边深色描边、一层白圆点、上半截一道高光
function homeCard(ui, box, colors) {
  const inner = candy(ui, box, colors, { radius: 20, bw: 4, ink: 3, drop: 5, dots: .16 });
  ui.panel(inner.x, inner.y, inner.w, inner.h * .42, gradient(ui.ctx, 0, inner.y, 0, inner.h * .42, 'rgba(255,255,255,.28)', 'rgba(255,255,255,0)'), 16, null);
  return inner;
}

// 当前玩法卡：赛道、人数、场景，下面是玩法大字；右边圆按钮切玩法
function raceCard(ui, box) {
  const g = ui.game;
  const r = g.soloRules;
  const m = MODES[r.mode];
  const { x, y, w, h } = box;
  const k = clamp(h / 92, .75, 1.25);
  homeCard(ui, box, MODE_STYLE[r.mode].c);
  const c = ui.ctx;
  const old = c.globalAlpha ?? 1;
  c.globalAlpha = old * .32;
  ui.text(m.icon, x + w - 128 * k, y + h / 2, { size: 76 * k, center: true, max: 96 * k });
  c.globalAlpha = old;
  const track = TRACK_MAP[r.track];
  const solo = r.mode === 'tt';
  const scene = r.theme === 'random' ? '随机场景' : THEMES[r.theme].name;
  const tx = x + 18;
  const name = solo && track ? track.name : '随机赛道';
  const nameSize = Math.max(14, 16 * k);
  ui.text(name, tx, y + 21 * k, { size: nameSize, bold: true, outline: true, max: w * .4 });
  let px = tx + Math.min(w * .4, measure(ui, name, nameSize)) + 10;
  for (const label of [solo ? '单人' : '8 人', solo ? (track ? THEMES[track.theme].name : scene) : '随机场景']) {
    const pw = measure(ui, label, 12) + 18;
    ui.panel(px, y + 21 * k - 9, pw, 18, 'rgba(255,255,255,.92)', 9, null);
    ui.text(label, px + pw / 2, y + 21 * k, { size: 12, bold: true, center: true, color: INK, max: pw - 6 });
    px += pw + 6;
  }
  ui.text(m.name, tx, y + h * .64, { size: Math.min(36 * k, h * .4), bold: true, outline: true, max: w - 110 });
  const sw = Math.min(54, h * .58);
  iconBadge(ui, x + w - sw / 2 - 18, y + h / 2, sw / 2, '⇄', { size: sw * .5 });
  hit(ui, box, '切换玩法', () => ui.page('mode'));
}

// 开始比赛：大黄按钮；排队时变橙色，「匹配中」后面跟等待时间
function goButton(ui, go) {
  const g = ui.game;
  const r = g.soloRules;
  const queue = !!ui.queue;
  const inner = candy(ui, go, queue ? ['#ffb03a', '#ff6a2a'] : SUN, {
    radius: 22, border: queue ? '#ffe0b8' : '#fff7c7', bw: 4, ink: 3, drop: 6, line: queue ? '#6a2200' : SUN_INK, dots: .14,
  });
  ui.panel(inner.x + 6, inner.y + 3, inner.w - 12, inner.h * .36, 'rgba(255,255,255,.32)', 14, null);
  const label = queue ? '匹配中' : '开始比赛';
  const size = Math.min(39, go.w / 5.1, go.h * .5);
  const cy = go.y + go.h / 2 + 1;
  if (queue) {
    // 和网页一样：大字「匹配中」后面跟小号的等待时间，整组居中，放不下就一起缩
    const clock = ui.queueClock();
    const fit = Math.min(1, go.w * .84 / (measure(ui, label, size) + size * .26 + measure(ui, clock, size * .62)));
    const big = size * fit, small = big * .62, gap = big * .26;
    const a = measure(ui, label, big);
    const lx = go.x + go.w / 2 - (a + gap + measure(ui, clock, small)) / 2;
    ui.text(label, lx, cy, { size: big, color: '#fff', bold: true, outline: '#6a2200' });
    ui.text(clock, lx + a + gap, cy, { size: small, color: '#fff', bold: true, outline: '#6a2200' });
  } else {
    spaced(ui, label, go.x + go.w / 2, cy, size, size * .22, { color: SUN_INK, bold: true });
  }
  hit(ui, go, label, () => g.mini.online && r.mode !== 'tt' ? g.startMatch() : g.startTournament(), true);
}

// 排位赛 / 开房间：左边白色圆图标，中间白字描边，右边箭头
function midCard(ui, box, title, icon, colors, action, sub = '') {
  homeCard(ui, box, colors);
  const { x, y, w, h } = box;
  const k = clamp(h / 82, .7, 1.2);
  const r = Math.min(24 * k, h * .32);
  iconBadge(ui, x + 16 + r, y + h / 2, r, icon, { size: r * 1.15, drop: 3 });
  const tx = x + 30 + r * 2;
  ui.text(title, tx, y + h * (sub ? .4 : .5), { size: Math.max(17, 22 * k), bold: true, outline: true, max: w - (tx - x) - 30 });
  if (sub) ui.text(sub, tx, y + h * .7, { size: Math.max(11, 12 * k), bold: true, outline: true, max: w - (tx - x) - 30 });
  ui.text('›', x + w - 16, y + h / 2, { size: 28 * k, right: true, bold: true, outline: true });
  hit(ui, box, title, action);
}

// 赛道卡：天蓝色，顶上白胶囊，中间白圆图标，下面赛道名和场景
function homeTrack(ui, box) {
  const g = ui.game;
  const r = g.soloRules;
  const t = TRACK_MAP[r.track];
  const theme = t?.theme || r.theme;
  const { x, y, w, h } = box;
  homeCard(ui, box, ['#7cc8ff', '#3d8bff']);
  const cx = x + w / 2;
  const k = clamp(h / 176, .75, 1.2);
  const tagW = Math.min(w - 20, 86);
  ui.panel(cx - tagW / 2, y + 10, tagW, 20, 'rgba(255,255,255,.92)', 10, null);
  ui.text('赛道 · 场景', cx, y + 20, { center: true, color: INK, bold: true, size: 11, max: tagW - 8 });
  const rr = Math.min(28 * k, w * .2);
  iconBadge(ui, cx, y + h * .38, rr, t ? THEME_ICON[theme] : '🎲', { size: rr * 1.2, drop: 3 });
  ui.text(t ? t.name : '随机生成', cx, y + h * .64, { center: true, bold: true, size: Math.max(15, 18 * k), max: w - 16, outline: true });
  ui.text(theme === 'random' ? '随机场景' : THEMES[theme].name, cx, y + h * .76, { center: true, bold: true, size: 11, outline: true, max: w - 16 });
  const len = t ? `${(t.length / 1000).toFixed(1)} km` : LENGTHS[r.length].name;
  const lw = Math.min(w - 16, measure(ui, len, 11) + 18);
  ui.panel(cx - lw / 2, y + h * .88 - 9, lw, 18, 'rgba(255,255,255,.92)', 9, null);
  ui.text(len, cx, y + h * .88, { center: true, color: INK, bold: true, size: 11, max: lw - 6 });
  hit(ui, box, '赛道 · 场景', () => ui.page('track'));
}

export function drawHome(ui) {
  const g = ui.game;
  const p = g.profile;
  const c = ui.ctx;
  c.fillStyle = gradient(c, 0, 0, 0, ui.h * .3, 'rgba(255,255,255,.22)', 'rgba(255,255,255,0)');
  c.fillRect(0, 0, ui.w, ui.h * .3);
  const y = homeHeader(ui);
  const scale = ui.scale || 1;
  const safeW = ui.r - ui.l;
  const bw = clamp(safeW * .28, 252, 340);
  const taskH = Math.max(62, 44 / scale);
  const boardH = drawBoard(ui, ui.l + 3, y, bw - 3, ui.b - y - 16 - taskH);
  daily(ui, { x: ui.l + 4, y: y + boardH + 12, w: bw - 6, h: taskH });
  const h = clamp(154 + (ui.h - 360 / scale) * .18, 44 / (.41 * scale), 196);
  const rowW = Math.min(safeW - bw - 31, 880);
  const x = ui.r - 8 - rowW;
  const gap = 14;
  const large = (rowW - gap * 2) * 1.5 / 3.14;
  const mid = (rowW - gap * 2) / 3.14;
  const track = rowW - large - mid - gap * 2;
  const by = ui.b - h - 6;
  const goH = Math.max(44 / scale + 2, h * .44);
  raceCard(ui, { x, y: by, w: large, h: h - goH - 12 });
  goButton(ui, { x, y: by + h - goH, w: large, h: goH });
  const mx = x + large + gap;
  const mh = (h - 12) / 2;
  const rank = p.rankOpen() ? p.rankView().line : `Lv.${RANK_LV} 开启`;
  midCard(ui, { x: mx, y: by, w: mid, h: mh }, '排位赛', '🏅', GRAPE, () => { ui.rankSection = 'rank'; ui.page('rank'); }, rank);
  midCard(ui, { x: mx, y: by + mh + 12, w: mid, h: mh }, '开房间', '🏠', MINT, () => showHall(ui));
  homeTrack(ui, { x: mx + mid + gap, y: by, w: track, h });
  ui.frame = { x: ui.l + bw, y, w: ui.r - ui.l - bw, h: by - y - 4 };
}

// 模式选择：天蓝底白圆点，中间一排竖着的糖果大卡片
export function drawModePicker(ui) {
  const g = ui.game;
  // 整屏不透明的天蓝底，首页不用再画在下面
  skyPage(ui);
  pageHeader(ui, '模式选择', () => ui.page(''));
  const gap = 16;
  const h = Math.min(390, ui.b - ui.t - 120);
  const left = ui.l + 21;
  const w = (ui.r - left - 20 - (MODE_KEYS.length - 1) * gap) / MODE_KEYS.length;
  const y = Math.max(ui.t + 70, (ui.h - h) * .56);
  MODE_KEYS.forEach((id, i) => {
    const m = MODES[id], style = MODE_STYLE[id];
    const x = left + i * (w + gap);
    const box = { x, y, w, h };
    const selected = g.soloRules.mode === id;
    const cx = x + w / 2;
    if (selected) ui.panel(x - 11, y - 11, w + 22, h + 22, 'rgba(255,225,77,.6)', 36, null);
    const inner = candy(ui, box, style.c, { radius: 26, border: selected ? '#ffe14d' : '#fff', bw: 5, ink: 3, drop: 8, dots: .16 });
    ui.panel(inner.x, inner.y, inner.w, inner.h * .36, gradient(ui.ctx, 0, inner.y, 0, inner.h * .36, 'rgba(255,255,255,.3)', 'rgba(255,255,255,0)'), 22, null);
    const iconY = y + h * .3;
    const ir = Math.min(40, w * .3);
    ui.panel(cx - ir - 9, iconY - ir - 9, (ir + 9) * 2, (ir + 9) * 2, 'rgba(255,255,255,.25)', ir + 9, null);
    iconBadge(ui, cx, iconY, ir, m.icon, { size: ir * 1.15, ink: 3.5, drop: 6 });
    if (selected) {
      const cw = 64;
      ui.panel(cx - cw / 2 - 2, y + 12, cw + 4, 22, INK, 11, null);
      ui.panel(cx - cw / 2, y + 14, cw, 18, '#ffe14d', 9, null);
      ui.text('上次玩的', cx, y + 23, { size: 11, bold: true, center: true, color: SUN_INK, max: cw - 6 });
    }
    if (style.rec) {
      const rw = 52, ry = iconY + ir + 2;
      ui.panel(cx - rw / 2 - 2, ry - 2, rw + 4, 24, INK, 12, null);
      ui.panel(cx - rw / 2 - 2, ry, rw + 4, 24, INK, 12, null);
      ui.panel(cx - rw / 2, ry, rw, 20, gradient(ui.ctx, 0, ry, 0, 20, '#ff8291', '#ff4d64'), 10, null);
      ui.text('推荐', cx, ry + 10, { size: 13, bold: true, center: true, outline: true });
    }
    ui.text(m.name, cx, y + h * .6, { center: true, bold: true, size: Math.min(28, w * .2), max: w - 16, outline: true });
    ui.text(style.en, cx, y + h * .6 + 25, { center: true, size: 10, bold: true, max: w - 14, outline: true });
    const lines = measure(ui, m.desc, 12) > w - 28 ? 2 : 1;
    const descH = lines * 18 + 12;
    const descY = y + h - 16 - descH;
    const descW = Math.min(w - 20, lines > 1 ? w - 20 : measure(ui, m.desc, 12) + 24);
    ui.panel(cx - descW / 2, descY, descW, descH, 'rgba(255,255,255,.92)', 12, null);
    ui.paragraph(m.desc, cx, descY + 6 + 9, descW - 12, { center: true, size: 12, lines: 2, color: INK, bold: true });
    hit(ui, box, m.name, () => { g.setRule('mode', id); ui.page(''); });
  });
}

function choices(ui, label, box, values, value, onChoose, { base = '#fff', labelColor = INK3, size = 12, h = 27 } = {}) {
  ui.text(label, box.x, box.y + h / 2, { size, bold: true, color: labelColor });
  let x = box.x + size * 2 + 10;
  for (const [key, name] of values) {
    const w = Math.min(140, size * 2 + measure(ui, name, size));
    toggle(ui, name, { x, y: box.y, w, h }, () => onChoose(key), value === key, { base, size, radius: h / 2 });
    x += w + 8;
  }
}

// 赛道卡：上面是赛道画，下面一条白底写名字和长度；选中时外面一圈黄光
function trackTile(ui, box, def, theme, isSelected) {
  const g = ui.game, r = g.soloRules, p = g.profile;
  const { x, y, w, h } = box;
  const selected = isSelected;
  const cup = def ? CUPS.findIndex((c) => c.tracks.includes(def.id)) : -1;
  const open = !def || p.trackUnlocked(def.id);
  const scene = def?.theme || theme || r.theme;
  const seed = def?.seed || 901 + THEME_KEYS.indexOf(scene) * 37;
  if (selected) ui.panel(x - 8, y - 8, w + 16, h + 16, 'rgba(255,225,77,.6)', 24, null);
  const inner = candy(ui, box, '#fff', { radius: 18, border: selected ? '#ffe14d' : '#fff', bw: 4, ink: 3, drop: 5 });
  const foot = 42;
  const art = { x: inner.x, y: inner.y, w: inner.w, h: inner.h - foot };
  const c = ui.ctx;
  c.save();
  ui.rounded(inner.x, inner.y, inner.w, inner.h, 14);
  c.clip();
  drawTrackArt(ui, art, scene, seed);
  if (!open) {
    ui.panel(art.x, art.y, art.w, art.h, 'rgba(30,42,90,.5)', 0, null);
    ui.text(`🔒 Lv.${CUP_LV[cup]} 解锁`, art.x + art.w / 2, art.y + art.h / 2, { size: 19, bold: true, center: true, outline: true });
  }
  c.restore();
  // 左上角的组别 / 随机标签：彩色胶囊，深色描边
  const tag = cup >= 0 ? CUPS[cup].name : '随机';
  const tw = measure(ui, tag, 13) + 20;
  const tagFill = cup >= 0 ? CUP_COLORS[cup] : gradient(c, 0, inner.y + 8, 0, 22, ...SUN);
  ui.panel(inner.x + 7, inner.y + 7, tw + 4, 26, INK, 13, null);
  ui.panel(inner.x + 9, inner.y + 9, tw, 22, tagFill, 11, null);
  ui.text(tag, inner.x + 9 + tw / 2, inner.y + 20, cup >= 0
    ? { size: 13, bold: true, center: true, outline: true } : { size: 13, bold: true, center: true, color: SUN_INK });
  if (selected) {
    const sw = 50;
    ui.panel(inner.x + 7, inner.y + 37, sw + 4, 22, INK, 11, null);
    ui.panel(inner.x + 9, inner.y + 39, sw, 18, '#ffe14d', 9, null);
    ui.text('已选择', inner.x + 9 + sw / 2, inner.y + 48, { size: 11, bold: true, center: true, color: SUN_INK });
  }
  if (!def) {
    ui.text(scene === 'random' ? '🎲  全部随机' : '🎲  随机生成', art.x + art.w * .56, art.y + art.h * .45, { size: 24, center: true, outline: true, bold: true });
    ui.text('RANDOM', art.x + art.w * .56 + 10, art.y + art.h * .45 + 22, { size: 11, center: true, bold: true, outline: true });
  } else {
    ui.text('★'.repeat(cup + 1), inner.x + inner.w - 10, inner.y + 18, { size: 17, right: true, color: '#ffe14d', bold: true, outline: true });
    const feats = trackFeats(def);
    feats.forEach((f, i) => {
      const cx = inner.x + inner.w - 20 - (feats.length - 1 - i) * 28, cy = inner.y + 47;
      ui.panel(cx - 13, cy - 13, 26, 26, INK, 13, null);
      ui.panel(cx - 11, cy - 11, 22, 22, '#fff', 11, null);
      ui.text(FEAT[f][0], cx, cy, { size: 13, center: true });
    });
  }
  const fy = inner.y + inner.h - foot;
  ui.panel(inner.x, fy, inner.w, 2, WELL2, 0, null);
  ui.text(def ? '🏆' : (THEME_ICON[scene] || '🎲'), inner.x + 20, fy + foot / 2 + 1, { center: true, size: 18 });
  const lenText = ((def?.length || LENGTHS[r.length].length) / 1000).toFixed(1);
  const kmW = measure(ui, 'km', 12);
  const numW = measure(ui, lenText, 24);
  ui.text('km', inner.x + inner.w - 10, fy + foot / 2 + 4, { size: 12, bold: true, right: true, color: INK3 });
  ui.text(lenText, inner.x + inner.w - 14 - kmW, fy + foot / 2 + 1, { size: 24, bold: true, right: true, color: '#ff8a1f' });
  const nameMax = inner.w - 52 - kmW - numW - 14;
  ui.text(def?.name || (THEMES[scene]?.name || '随机场景'), inner.x + 38, fy + (def ? 14 : foot / 2 + 1), { size: 16, bold: true, color: INK, max: nameMax });
  if (def) ui.text(p.data.best[def.id] ? `最好 ${fmtTime(p.data.best[def.id])}` : THEMES[scene].name, inner.x + 38, fy + 31, { size: 11, bold: true, color: INK3, max: nameMax });
  hit(ui, box, def?.name || '随机生成', () => {
    if (!open) return ui.toast(`Lv.${CUP_LV[cup]} 解锁`, true);
    if (selected) return ui.racePick === 'room' ? ui.page('') : g.startTournament();
    if (!def && theme) g.setRule('theme', theme);
    if (r.track !== (def?.id || 'random')) g.setRule('track', def?.id || 'random');
    ui.invalidate();
  });
}

export function drawTrackMenu(ui) {
  const g = ui.game, r = g.soloRules, p = g.profile;
  const def = TRACK_MAP[r.track];
  const y = pageHeader(ui, '赛道大厅');
  const x = ui.l, w = ui.r - x, h = ui.b - y;
  sheet(ui, { x, y, w, h });
  const active = ui.trackGroup || 'all';
  const options = [['all', '🗺️', '全部赛道', `${TRACKS.length} 条固定 + 随机`],
    ['random', '🎲', '随机生成', ''],
    ...CUPS.map((cup, i) => {
      const locked = !p.trackUnlocked(cup.tracks[0]);
      const detail = locked ? `Lv.${CUP_LV[i]} 解锁` : `奖牌 ${cup.tracks.filter((id) => p.data.medals[id]).length} / ${cup.tracks.length}`;
      return [cup.id, locked ? '🔒' : cup.icon, cup.name, detail, locked];
    })];
  const rowH = 48;
  const navH = Math.min(h - 28, options.length * rowH + 12);
  const nav = sideNavPanel(ui, { x: x + 14, y: y + 14, w: 165, h: navH });
  const content = options.length * rowH;
  const navW = nav.w - (content > nav.h ? 6 : 0);
  ui.scrollArea('track-categories', nav, content, (offset) => {
    options.forEach(([id, icon, label, detail, locked], i) => {
      const row = { ...nav, y: nav.y + i * rowH - offset, w: navW, h: rowH - 6 };
      sideNavRow(ui, row, label, () => { ui.trackGroup = id; ui.offsets.delete('tracks'); ui.invalidate(); },
        { active: id === active, icon, detail, locked });
    });
  });
  const bx = x + 192, by = y + 14, bw = w - 206;
  well(ui, { x: bx, y: by, w: bw, h: 112 }, { radius: 16 });
  const tag = def ? '固定' : '随机';
  ui.panel(bx + 12, by + 10, 48, 24, INK, 12, null);
  ui.panel(bx + 14, by + 12, 44, 20, gradient(ui.ctx, 0, by + 12, 0, 20, ...SUN), 10, null);
  ui.text(tag, bx + 36, by + 22, { size: 12, bold: true, center: true, color: SUN_INK });
  ui.text(def?.name || '随机生成', bx + 70, by + 22, { size: 21, bold: true, color: INK });
  if (def) {
    ui.text(def.desc, bx + 82 + measure(ui, def.name, 21), by + 23, { size: 12, bold: true, color: INK3, max: bw - 96 - measure(ui, def.name, 21) });
    const times = medalTimes(def.length);
    ui.text(times.map((time, i) => `${['🥇', '🥈', '🥉'][i]} ${fmtTime(time)}`).join('   '), bx + 15, by + 57, { size: 14, bold: true, color: INK });
    if (def.id === 'cedar') {
      toggle(ui, '🎿 双板试滑', { x: bx + 13, y: by + 76, w: 111, h: 26 }, () => g.startPractice('ski'), true, { size: 13 });
      toggle(ui, '🏂 单板试滑', { x: bx + 133, y: by + 76, w: 111, h: 26 }, () => g.startPractice('learner'), true, { size: 13 });
    }
  } else {
    choices(ui, '场景', { x: bx + 13, y: by + 42 }, [...THEME_KEYS.map((key) => [key, THEME_ICON[key] + ' ' + THEMES[key].name]), ['random', '🎲 随机']],
      r.theme, (value) => { g.setRule('theme', value); ui.invalidate(); });
    choices(ui, '长度', { x: bx + 13, y: by + 76 }, Object.entries(LENGTHS).map(([id, item]) => [id, item.name]), r.length,
      (value) => { g.setRule('length', value); ui.invalidate(); });
  }
  const cells = active === 'random' ? ['random', ...THEME_KEYS].map((theme) => ({ theme })) : [
    ...(active === 'all' ? [{}] : []),
    ...(active === 'all' ? TRACKS : CUPS.find((cup) => cup.id === active)?.tracks.map((id) => TRACK_MAP[id]) || []).map((def) => ({ def })),
  ];
  // 卡片四周留出描边、投影和选中黄光的位置
  const list = { x: bx, y: by + 124, w: bw, h: ui.b - by - 218 };
  const pad = 10;
  const cols = Math.max(2, Math.floor((list.w - pad * 2) / 320));
  const gapX = 18, gapY = 20;
  const cw = (list.w - pad * 2 - 6 - (cols - 1) * gapX) / cols;
  const ch = Math.max(136, cw * .46);
  ui.scrollArea('tracks', list, Math.ceil(cells.length / cols) * (ch + gapY) + pad, (offset) => {
    cells.forEach(({ def, theme }, i) => {
      const cy = list.y + pad + Math.floor(i / cols) * (ch + gapY) - offset;
      if (cy + ch + 12 < list.y || cy - 12 > list.y + list.h) return;
      const selected = def ? r.track === def.id : r.track === 'random' && (!theme || theme === r.theme);
      trackTile(ui, { x: list.x + pad + (i % cols) * (cw + gapX), y: cy, w: cw, h: ch }, def, theme, selected);
    });
  });
  const fromRoom = ui.racePick === 'room';
  if (!fromRoom) ribbon(ui, '开房间', { x: ui.r - 432, y: ui.b - 78, w: 164, h: 58 }, () => showHall(ui), { sub: '房间列表' });
  ribbon(ui, fromRoom ? '用这条开始' : '开始这场', { x: ui.r - 250, y: ui.b - 78, w: 228, h: 58 }, () => fromRoom ? ui.page('') : g.startTournament(),
    { primary: true, sub: `${MODES[r.mode].icon} ${MODES[r.mode].name}` });
}

export function drawHall(ui) {
  const g = ui.game;
  const y = pageHeader(ui, '开房间', () => ui.back());
  const x = ui.l, w = ui.r - x;
  sheet(ui, { x, y, w, h: ui.b - y });
  const filters = [['all', '全部'], ...MODE_KEYS.filter((key) => key !== 'tt').map((key) => [key, MODES[key].icon + ' ' + MODES[key].name])];
  let fx = x + 18;
  for (const [key, name] of filters) {
    const fw = Math.min(150, 30 + measure(ui, name, 15));
    toggle(ui, name, { x: fx, y: y + 16, w: fw, h: 38 }, () => {
      ui.hallMode = key;
      ui.offsets.delete('hall');
      ui.invalidate();
    }, ui.hallMode === key, { base: '#eaf4ff', size: 15, radius: 19 });
    fx += fw + 9;
  }
  const rooms = ui.hallRooms.filter((item) => ui.hallMode === 'all' || item.mode === ui.hallMode);
  if (!rooms.length) {
    const cy = y + 150;
    ui.panel(x + w / 2 - 40, cy - 40, 80, 80, WELL2, 40, null);
    ui.panel(x + w / 2 - 40, cy - 42, 80, 80, WELL, 40, null);
    ui.icon('room', x + w / 2 - 26, cy - 28, 52);
    ui.text(g.mini.online ? '还没有人开房' : '联机服务暂不可用', x + w / 2, cy + 66, { center: true, bold: true, size: 17, color: INK3 });
  }
  const list = { x: x + 18, y: y + 62, w: w - 36, h: ui.b - y - 156 };
  const gap = 18;
  const cw = (list.w - 6 - gap * 2) / 3;
  const ch = 146;
  ui.scrollArea('hall', list, Math.ceil(rooms.length / 3) * (ch + gap) + 8, (offset) => rooms.forEach((room, i) => {
    const box = { x: list.x + 4 + i % 3 * (cw + gap), y: list.y + 6 + Math.floor(i / 3) * (ch + gap) - offset, w: cw, h: ch };
    if (box.y + box.h < list.y || box.y > list.y + list.h) return;
    const track = TRACK_MAP[room.track];
    const mode = MODES[room.mode] || MODES.race;
    const inner = candy(ui, box, '#fff', { radius: 18, bw: 4, ink: 3, drop: 5 });
    const foot = 46;
    const c = ui.ctx;
    c.save();
    ui.rounded(inner.x, inner.y, inner.w, inner.h, 14);
    c.clip();
    drawTrackArt(ui, { x: inner.x, y: inner.y, w: inner.w, h: inner.h - foot }, track?.theme || (THEMES[room.theme] ? room.theme : 'random'), track?.seed || 701);
    c.restore();
    const label = mode.icon + ' ' + mode.name;
    const mw = measure(ui, label, 12) + 22;
    ui.panel(inner.x + 7, inner.y + 7, mw + 4, 26, INK, 13, null);
    ui.panel(inner.x + 9, inner.y + 9, mw, 22, '#fff', 11, null);
    ui.text(label, inner.x + 9 + mw / 2, inner.y + 20, { size: 12, bold: true, center: true, color: INK, max: mw - 6 });
    const fy = inner.y + inner.h - foot;
    ui.panel(inner.x, fy, inner.w, 2, WELL2, 0, null);
    ui.text(track?.name || '全部随机', inner.x + 12, fy + 15, { bold: true, size: 16, color: INK, max: inner.w - 90 });
    ui.text(room.host || '房主', inner.x + 12, fy + 33, { color: INK3, bold: true, size: 12, max: inner.w - 90 });
    ui.text(`${room.players}/${room.max}`, inner.x + inner.w - 12, fy + foot / 2, { size: 22, color: '#ff8a1f', right: true, bold: true });
    hit(ui, box, '加入房间', () => g.joinListed(room.id));
  }));
  const online = (fn) => () => g.mini.online ? fn() : ui.toast('联机服务暂不可用', true);
  ribbon(ui, '快速进房', { x: ui.r - 438, y: ui.b - 76, w: 178, h: 55 }, online(() => g.quickListed()),
    { sub: MODES[ui.hallMode]?.name || '' });
  ribbon(ui, '创建房间', { x: ui.r - 242, y: ui.b - 76, w: 214, h: 55 }, () => {
    ui.racePick = 'room';
    ui.page('');
  }, { primary: true });
}

export function drawRoom(ui) {
  const g = ui.game, r = g.soloRules;
  const y = pageHeader(ui, '创建房间');
  const x = ui.l, w = ui.r - x;
  const sw = Math.min(w - 40, 780);
  const sheetH = Math.min(ui.b - y - 96, 330);
  const box = { x: x + (w - sw) / 2, y: y + Math.max(10, (ui.b - y - 96 - sheetH) / 2), w: sw, h: sheetH };
  const inner = sheet(ui, box);
  const left = inner.x + 18;
  ui.text('玩法', left, inner.y + 20, { size: 15, bold: true, color: INK2 });
  let mx = left;
  for (const key of MODE_KEYS.filter((id) => id !== 'tt')) {
    const name = MODES[key].icon + ' ' + MODES[key].name;
    const mw = Math.min(140, 28 + measure(ui, name, 14));
    toggle(ui, name, { x: mx, y: inner.y + 36, w: mw, h: 36 }, () => g.setRule('mode', key), r.mode === key, { base: WELL, size: 14, radius: 18 });
    mx += mw + 8;
  }
  const def = TRACK_MAP[r.track];
  const track = { x: left, y: inner.y + 86, w: inner.w - 36, h: 64 };
  well(ui, track, { radius: 16 });
  ui.text(def?.name || '随机生成', track.x + 16, track.y + 22, { size: 19, bold: true, color: INK, max: track.w - 150 });
  ui.text(def ? `${THEMES[def.theme].name} · ${(def.length / 1000).toFixed(1)} km`
    : `${THEMES[r.theme]?.name || '随机场景'} · ${LENGTHS[r.length].name}`, track.x + 17, track.y + 44, { size: 12, bold: true, color: INK3, max: track.w - 150 });
  toggle(ui, '选赛道 ›', { x: track.x + track.w - 118, y: track.y + 14, w: 104, h: 36 }, null, true, { size: 15, radius: 18 });
  hit(ui, track, '选赛道', () => ui.page('track'));
  let yy = track.y + track.h + 16;
  if (r.mode !== 'team' && r.mode !== 'tt') {
    choices(ui, '人数', { x: left, y: yy }, [4, 6, 8].map((n) => [n, `${n} 人`]), r.seats || 8,
      (n) => { g.setRule('seats', n); ui.invalidate(); }, { base: WELL, labelColor: INK2, size: 15, h: 36 });
    yy += 46;
  }
  if (r.mode !== 'tt') {
    choices(ui, '难度', { x: left, y: yy }, [[0, '简单'], [1, '普通'], [2, '困难']], r.difficulty,
      (n) => g.setRule('difficulty', n), { base: WELL, labelColor: INK2, size: 15, h: 36 });
    yy += 46;
  }
  ui.text(r.mode === 'tt' ? '计时赛不能开房' : r.mode === 'team' ? '团队赛固定 4 对 4' : '开始时空位由机器人补齐',
    left, Math.min(yy + 8, inner.y + inner.h - 16), { color: INK3, size: 14, bold: true, max: inner.w - 36 });
  ribbon(ui, '创建', { x: ui.r - 246, y: ui.b - 74, w: 218, h: 56 }, () => {
    if (g.mini.online) g.createListedRoom();
    else ui.toast('联机服务暂不可用', true);
  }, { primary: true, sub: MODES[r.mode].icon + ' ' + MODES[r.mode].name });
}
