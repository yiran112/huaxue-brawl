import { GEAR, TUNE_PLANS, UP_KEYS, UP_MAX } from '../src/gear.js';
import { tuneView } from '../src/ui/tune-state.js';
import { gradient, hit, measure, pageHeader, ribbon, sheet, skyPage, toggle, well, INK, INK2, INK3, WELL } from './paint.js';

// 科技树：直接画在浅蓝面板上，白色竖分隔线，推荐路线是粗的天蓝线；节点是白色糖果块，没解锁的发灰，选中的变黄
function drawTree(ui, graph, view) {
  const { ctx: c } = ui;
  ui.panel(graph.x, graph.y, graph.w, graph.h, 'rgba(255,255,255,.22)', 16, null);
  for (let i = 1; i < 4; i++) ui.panel(graph.x + graph.w * i / 4 - 1, graph.y + 4, 2, graph.h - 8, 'rgba(255,255,255,.6)', 1, null);
  const x = (p) => graph.x + graph.w * p.x / 100;
  const y = (p) => graph.y + graph.h * p.y / 100;
  for (const { from, to, recommended } of view.lines) {
    c.beginPath();
    c.moveTo(x(from), y(from));
    c.lineTo(x(to), y(to));
    c.strokeStyle = recommended ? '#2f6be8' : 'rgba(255,255,255,.8)';
    c.lineWidth = recommended ? 4 : 3;
    c.stroke();
  }

  const nodeW = Math.min(190, graph.w * .19);
  const nodeH = Math.min(83, graph.h * .27);
  for (const node of view.nodes) {
    const box = { x: x(node) - nodeW / 2, y: y(node) - nodeH / 2, w: nodeW, h: nodeH };
    const line = node.locked && !node.selected ? INK3 : INK;
    if (node.selected) ui.panel(box.x - 6, box.y - 6, box.w + 12, box.h + 12, 'rgba(255,212,59,.7)', 18, null);
    ui.panel(box.x - 2.5, box.y - 2.5 + 4, box.w + 5, box.h + 5, line, 14, null);
    ui.panel(box.x - 2.5, box.y - 2.5, box.w + 5, box.h + 5, line, 14, null);
    const fill = node.selected ? gradient(c, 0, box.y, 0, box.h, '#fffbe0', '#ffe48a')
      : node.locked ? '#eef1f8' : gradient(c, 0, box.y, 0, box.h, '#ffffff', '#ffffff', '#dceaff');
    ui.panel(box.x, box.y, box.w, box.h, fill, 12, null);
    const iconW = Math.min(44, nodeW * .27);
    const iconSize = Math.min(iconW, nodeH * .64);
    if (node.locked && !node.selected) c.globalAlpha = .6;
    ui.icon(node.id, box.x + iconW / 2 + 4 - iconSize / 2, box.y + (nodeH - iconSize) / 2, iconSize);
    c.globalAlpha = 1;
    ui.text(node.name, box.x + iconW + 8, box.y + nodeH * .34,
      { size: Math.min(17, nodeH * .30), color: node.locked && !node.selected ? INK3 : INK, bold: true, max: nodeW - iconW - 14 });
    ui.text(`${node.level} / ${UP_MAX}`, box.x + iconW + 8, box.y + nodeH * .71,
      { size: Math.min(14, nodeH * .27), color: node.full ? '#128a4a' : INK2, bold: true });
    hit(ui, box, node.name, () => { ui.upSel = node.id; ui.invalidate(); });
  }
}

export function drawTune(ui, gear) {
  const { game, l, r, b } = ui;
  const profile = game.profile;
  const view = tuneView(profile, gear, ui.upPlan, ui.upSel);
  const { current, reason } = view;
  ui.frame = null;
  skyPage(ui);
  const top = pageHeader(ui, '改装', () => ui.back(), { parts: true });
  const compact = b - top < 280;
  const width = r - l;
  const inner = sheet(ui, { x: l, y: top, w: width, h: b - top });
  const footH = compact ? 60 : 78;
  const foot = inner.y + inner.h - footH - 6;
  const graphTop = inner.y + (compact ? 44 : 56);
  ui.text(GEAR[gear].name, inner.x + 14, inner.y + (compact ? 13 : 19), { size: compact ? 16 : 21, bold: true, color: INK });
  ui.text(`改装进度 ${view.steps} / ${UP_KEYS.length * UP_MAX}`, inner.x + 14, inner.y + (compact ? 32 : 42), { size: compact ? 13 : 14, bold: true, color: INK2 });
  const planW = Math.min(116, width * .16);
  Object.entries(TUNE_PLANS).forEach(([id, plan], i) => {
    const on = id === view.plan;
    toggle(ui, plan.name, { x: inner.x + inner.w - 12 - (2 - i) * (planW + 8), y: inner.y + 10, w: planW, h: 30 }, () => {
      ui.upPlan = id;
      ui.upSel = null;
      ui.invalidate();
    }, on, { size: 14, radius: 15, base: WELL });
  });
  drawTree(ui, { x: inner.x + 8, y: graphTop, w: inner.w - 16, h: foot - graphTop - 8 }, view);

  const actionW = Math.min(155, width * .24);
  const action = { x: inner.x + inner.w - actionW - 18, y: foot + (footH - 44) / 2, w: actionW, h: 44 };
  const max = action.x - inner.x - 30;
  well(ui, { x: inner.x + 8, y: foot, w: inner.w - 16, h: footH }, { radius: 16 });
  const nameSize = compact ? 15 : 18;
  ui.text(current.name, inner.x + 20, foot + (compact ? 14 : 16), { size: nameSize, bold: true, color: INK, max });
  ui.text(`${current.level} / ${UP_MAX}`, inner.x + 28 + measure(ui, current.name, nameSize), foot + (compact ? 15 : 17), { size: compact ? 13 : 15, bold: true, color: '#e07000' });
  ui.text(`${view.effect} / 级`, inner.x + 20, foot + (compact ? 32 : 39), { size: compact ? 13 : 15, bold: true, color: INK2, max });
  if (reason) ui.text(reason, inner.x + 20, foot + (compact ? 48 : 60), { size: compact ? 13 : 15, bold: true, color: '#e0475e', max });
  ribbon(ui, '改装', action, reason ? null : () => {
    if (!profile.upgrade(gear, current.id)) ui.toast('改装币不足', true);
    else if (profile.up(gear)[current.id] >= UP_MAX) ui.upSel = null;
    ui.invalidate();
  }, { primary: true, sub: reason ? '' : `⬢ ${view.cost}`, muted: !!reason || profile.parts < view.cost, size: 18 });
}
