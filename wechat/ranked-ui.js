import { FIRST_WIN_BONUS, RANK_MODES, TIERS } from '../src/rank.js';
import { drawRankCrest, rankedState, RANK_COLORS, RANK_MODE_SUMMARY, RANK_RULES, RANK_SECTIONS } from '../src/ui/ranked-state.js';
import { candy, dots, gradient, meter, pageHeader, ribbon, sheet, INK, INK2, INK3, SUN, WELL } from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';

// 排位背景：紫色天空、白圆点，徽章后面一圈放射光，底下三座雪丘（和网页 ranked.css 一样）
function drawSky(ui, cx, cy) {
  const { ctx: c, w, h } = ui;
  c.fillStyle = gradient(c, 0, 0, 0, h, '#6a3df0', '#9b62ff', '#c89cff');
  c.fillRect(0, 0, w, h);
  const reach = Math.hypot(w, h);
  c.fillStyle = 'rgba(255,255,255,.1)';
  c.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = i * Math.PI / 10, b = a + Math.PI / 20;
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
    c.lineTo(cx + Math.cos(b) * reach, cy + Math.sin(b) * reach);
    c.closePath();
  }
  c.fill();
  dots(ui, { x: 0, y: 0, w, h }, { alpha: .14, step: 32, size: 3 });
  const hill = (x, y, rx, ry, fill) => {
    c.beginPath();
    c.moveTo(x - rx, h + 2);
    c.quadraticCurveTo(x - rx, y, x, y);
    c.quadraticCurveTo(x + rx, y, x + rx, h + 2);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  };
  hill(w * .15, h * .86, w * .5, 0, '#e9f3ff');
  hill(w * .88, h * .86, w * .5, 0, '#e9f3ff');
  hill(w * .5, h * .8, w * .34, 0, '#ffffff');
}

// 右下角的白色小卡：天蓝边，左边标题和说明，右边橙色数字
function drawSummary(ui, box, title, note, value) {
  const { x, y, w, h } = box;
  sheet(ui, box, { radius: 18 });
  ui.text(title, x + 16, y + h * .36, { size: 16, bold: true, color: INK });
  ui.text(note, x + 16, y + h * .68, { size: 12, bold: true, color: INK3, max: w - 100 });
  ui.text(value, x + w - 14, y + h / 2, { size: 22, bold: true, color: '#ff8a1f', right: true, max: 80 });
}

function drawTierList(ui, box, view) {
  const inner = sheet(ui, box);
  ui.text('段位一览', inner.x + 14, inner.y + 20, { size: 20, bold: true, color: INK });
  const cell = (inner.w - 22) / TIERS.length;
  const cardH = Math.min(inner.h - 50, 151);
  TIERS.forEach((tier, i) => {
    const left = inner.x + 11 + i * cell;
    const cy = inner.y + 42 + cardH * .36;
    const now = i === view.index;
    if (now) {
      ui.panel(left - 2, inner.y + 37, cell, cardH + 4, '#ffb400', 16, null);
      ui.panel(left, inner.y + 39, cell - 4, cardH, gradient(ui.ctx, 0, inner.y + 39, 0, cardH, '#fffbe6', '#ffeeb0'), 14, null);
    } else ui.panel(left, inner.y + 39, cell - 4, cardH, WELL, 14, null);
    drawRankCrest(ui.ctx, left + (cell - 4) / 2, cy, Math.min(cell - 12, cardH * .72), i);
    ui.text(tier.name, left + (cell - 4) / 2, inner.y + 37 + cardH * .71, { size: 15, bold: true, center: true, color: INK, max: cell - 8 });
    ui.text(`${tier.min} 分起`, left + (cell - 4) / 2, inner.y + 37 + cardH * .88, { size: 11, bold: true, color: INK3, center: true, max: cell - 8 });
  });
}

export function drawRankMenu(ui) {
  const { game: g, l, r, b, ctx: c } = ui;
  const { view, mode, games, firstWin, season, dates, left, percent, nextPoints } = rankedState(g.profile, ui.rankMode);
  const section = ui.rankSection || 'rank';
  const width = r - l;
  const navW = Math.min(171, width * .14);
  const sideW = Math.min(385, width * .30);
  const mainX = l + navW + 16;
  const center = mainX + (width - navW - 16 - sideW) / 2;
  drawSky(ui, center, ui.h * .4);
  const top = pageHeader(ui, '排位赛', undefined, { meta: { title: season, detail: `${dates} · ${left}` } }) + 2;
  const foot = b - 52;
  const contentH = foot - top - 12;
  const setSection = (id) => { ui.rankSection = id; ui.invalidate(); };
  const showBoard = () => {
    ui.boardKey = 'rank';
    ui.boardRules = false;
    ui.offsets.delete('board');
    ui.racePick = 'home';
    ui.page('');
    ui.refreshBoard();
  };
  const nav = [...RANK_SECTIONS, ['board', '段位榜 ›']];
  const rowH = Math.min(46, (contentH - 14) / nav.length);
  const navBox = sideNavPanel(ui, { x: l, y: top, w: navW, h: rowH * nav.length + 14 }, { fill: '#fff' });
  nav.forEach(([id, name], i) => {
    const box = { ...navBox, y: navBox.y + i * rowH, h: rowH - 6 };
    sideNavRow(ui, box, name, id === 'board' ? showBoard : () => setSection(id), { active: id === section });
  });
  const main = { x: mainX, y: top, w: width - navW - 16, h: contentH };
  if (section === 'tiers') drawTierList(ui, main, view);
  else if (section === 'rules') {
    const inner = sheet(ui, main);
    ui.text('排位规则', inner.x + 14, inner.y + 20, { size: 20, bold: true, color: INK });
    ui.paragraph(RANK_RULES, inner.x + 14, inner.y + 47, inner.w - 28, { size: 14, lines: 3, color: INK2, bold: true });
    ui.text(mode.name, inner.x + 14, inner.y + 101, { size: 17, bold: true, color: '#ff8a1f' });
    ui.paragraph(mode.blurb, inner.x + 14, inner.y + 123, inner.w - 28, { size: 14, lines: 3, color: INK2, bold: true });
  } else {
    const badge = Math.min(234, Math.max(75, contentH - 104), (main.w - sideW) * .72);
    const cy = top + (contentH - (badge + 86)) / 2;
    drawRankCrest(c, center, cy + badge / 2, badge, view.index);
    ui.text(view.name, center, cy + badge + 4, { size: Math.min(34, contentH * .17), bold: true, center: true, color: RANK_COLORS[view.index][0], outline: true });
    ui.text(view.star, center, cy + badge + 27, { size: 15, center: true, color: '#ffe14d', outline: true });
    ui.text(`${view.pts}${nextPoints ? ` / ${nextPoints}` : ' 分'}`, center, cy + badge + 48, { size: 23, bold: true, center: true, outline: true });
    const meterW = Math.min(220, (main.w - sideW) * .8);
    ui.panel(center - meterW / 2 - 3, cy + badge + 62, meterW + 6, 15, INK, 7.5, null);
    meter(ui, center - meterW / 2, cy + badge + 65, meterW, 9, percent / 100, SUN.slice(1), '#fff');
    const next = `${view.next}${nextPoints ? ' 分' : ''}`;
    const nw = Math.min(meterW + 40, String(next).length * 13 + 26);
    ui.panel(center - nw / 2, cy + badge + 82, nw, 22, 'rgba(255,255,255,.92)', 11, null);
    ui.text(next, center, cy + badge + 93, { size: 12, bold: true, center: true, color: INK, max: nw - 8 });
    const hCard = Math.min(66, contentH * .32);
    const side = { x: r - sideW, y: foot - 22 - 2 * hCard, w: sideW, h: hCard };
    drawSummary(ui, side, '今日首胜', firstWin ? '已完成' : '未完成', `+${FIRST_WIN_BONUS} 分`);
    drawSummary(ui, { ...side, y: side.y + hCard + 10 }, '本赛季', `生涯 ${view.wins} 胜 / ${view.games} 场`, `${games} 场`);
  }

  const infoW = Math.min(253, width * .24);
  const goW = Math.min(200, width * .21);
  const modeW = (width - infoW - goW - 36 - (RANK_MODES.length - 1) * 10) / RANK_MODES.length;
  candy(ui, { x: l + 2, y: foot, w: infoW - 4, h: 46 }, ['#ffffff', '#f1f7ff'], { radius: 16, bw: 0, ink: 2.5, drop: 4 });
  ui.text(mode.name, l + 14, foot + 15, { size: 15, bold: true, color: INK, max: infoW - 24 });
  ui.text(RANK_MODE_SUMMARY[mode.id], l + 14, foot + 33, { size: 11, bold: true, color: INK3, max: infoW - 24 });
  RANK_MODES.forEach((spec, i) => {
    const active = spec.id === mode.id;
    const x = l + infoW + 12 + i * (modeW + 10);
    const box = { x, y: foot, w: modeW, h: 46 };
    candy(ui, box, active ? ['#62a6ff', '#2f6be8'] : ['#ffffff', '#ffffff', '#e3eeff'], { radius: 16, bw: 0, ink: 2.5, drop: 4 });
    ui.text(spec.name, x + modeW / 2, foot + 23, { size: 17, bold: true, center: true, color: active ? '#fff' : INK, outline: active, max: modeW - 10 });
    ui.addHit({ ...box, label: spec.name, action: () => {
      if (active) return;
      if (g.netMode && !g.customRoom && g.rankMode) g.leavePublicQueue();
      ui.rankMode = spec.id;
      ui.invalidate();
    } });
  });
  const matching = !!ui.queue && !!g.rankMode;
  ribbon(ui, matching ? `匹配中 ${ui.queueClock()}` : '开始匹配', { x: r - goW, y: foot, w: goW, h: 46 }, () => {
    if (g.mini.online) g.startRank(mode.id);
    else ui.toast('联机服务暂不可用', true);
  }, { primary: true, sub: matching ? '点击取消' : '', size: 20 });
}
