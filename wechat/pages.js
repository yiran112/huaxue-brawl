import { WEAPONS, MODES, POINTS } from '../src/config.js';
import { cleanNick, seasonNow, seasonLeftText, seasonReward, TASK_BONUS, TASK_BONUS_PARTS, TASK_COINS, TASK_PARTS, TASK_XP } from '../src/profile.js';
import { clamp, fmtTime } from '../src/util.js';
import { drawHall, drawHome, drawModePicker, drawRoom, drawTrackMenu, taskResetText } from './lobby-ui.js';
import { drawRankMenu } from './ranked-ui.js';
import { drawShowroom } from './showroom-ui.js';
import {
  candy, chip, dots, gradient, iconBadge, measure, meter, pageHeader, ribbon, scrim, section, sheet, skyPage, toggle, well,
  BOARD, GRAPE, INK, INK2, INK3, ORANGE, SKY, WELL, WELL2,
} from './paint.js';
import { sideNavPanel, sideNavRow } from './side-nav.js';

const SETTINGS = [
  ['match', '🎮', '对局', 'MATCH'],
  ['items', '🎁', '道具', 'ITEMS'],
  ['video', '🖥️', '画面声音', 'VIDEO & SOUND'],
  ['keys', '⌨️', '操作', 'CONTROLS'],
  ['guide', '📖', '玩法说明', 'GUIDE'],
];
const TASK_ICONS = {
  race3: '🏁', hit5: '💥', flip10: '🤸', drift8: '💨', short2: '🧱', podium2: '🏅', win1: '🏆',
  modes2: '🎮', pad6: '⚡', cup1: '🏅', chain4: '✨', skill20k: '🤸', spin5: '🌀', grab5: '🏂',
};
const TASK_TIPS = {
  podium2: '至少 3 人参赛', win1: '至少 4 人参赛',
  flip10: '空中按住跳跃，落地前转正', drift8: '漂移蓄力后松手', short2: '从石墙进入，降速连漂两弯',
  pad6: '认准地上闪烁的箭头', cup1: '首页 › 排位赛', chain4: '连做 4 招，别摔',
  skill20k: '空翻、转体、抓板、漂移都算分', spin5: '空中按住漂移 + 方向', grab5: '空中按住刹车，落地前松开',
};

export function drawMenu(ui) {
  if (ui.tab === 'set') {
    drawSettings(ui);
  } else if (ui.tab !== 'race') {
    drawShowroom(ui);
  } else {
    const page = ui.panelPage || ui.racePick;
    const draw = { mode: drawModePicker, track: drawTrackMenu, rank: drawRankMenu, hall: drawHall, room: drawRoom, tasks: drawTasks }[page] || drawHome;
    draw(ui);
  }
  const inRankQueue = ui.tab === 'race' && (ui.panelPage || ui.racePick) === 'rank' && ui.game.rankMode;
  if (ui.queue && !inRankQueue && (ui.tab !== 'race' || ui.panelPage || ui.racePick !== 'home')) {
    const g = ui.game;
    // 排队中：页面顶上一条橙色糖果胶囊，右边白色「取消」
    const x = ui.w / 2 - 139, y = ui.t + 6;
    candy(ui, { x, y, w: 278, h: 36 }, ['#ffb03a', '#ff6a2a'], { radius: 18, border: '#ffe0b8', bw: 3, ink: 2.5, drop: 4 });
    ui.text(ui.queue.info || ui.queue.label, x + 16, y + 18, { size: 14, bold: true, max: 177, outline: '#6a2200' });
    chip(ui, '取消', { x: x + 212, y: y + 5, w: 58, h: 26 }, () => g.cancelMatch(), { size: 13, radius: 13, color: INK, ring: 2 });
  }
}

// 设置的一项：浅蓝凹槽，左边黄点和名字，右边一排胶囊（选中是天蓝色）
function optionGroup(ui, box, title, options, selected, apply) {
  const { x, y, w, h } = box;
  well(ui, box, { radius: 16 });
  ui.panel(x + 15, y + h / 2 - 6, 12, 12, INK, 6, null);
  ui.panel(x + 17, y + h / 2 - 4, 8, 8, '#ffb400', 4, null);
  ui.paragraph(title, x + 34, y + h / 2 - (measure(ui, title, 16) > Math.min(w * .29, 220) ? 10 : 0), Math.min(w * .29, 220),
    { size: 16, color: INK, bold: true, lines: 2 });
  let left = x + Math.min(w * .34, 253);
  const available = x + w - 14;
  const base = (available - left - (options.length - 1) * 8) / options.length;
  for (const [value, label] of options) {
    const width = Math.min(base, Math.max(66, 28 + measure(ui, label, 15)));
    toggle(ui, label, { x: left, y: y + (h - 34) / 2, w: width, h: 34 }, () => apply(value), value === selected, { size: 15, radius: 17 });
    left += width + 8;
  }
}

// 说明条：奶油色底，灰蓝小字
function note(ui, box, text) {
  ui.panel(box.x, box.y, box.w, box.h, '#fff7e6', 12, null);
  ui.paragraph(text, box.x + 14, box.y + 23, box.w - 28, { size: 15, color: INK2, lines: Math.max(1, Math.floor(box.h / 22)), bold: true });
}

function drawSettings(ui) {
  const g = ui.game, r = g.soloRules;
  const category = ui.panelPage || 'match';
  const active = SETTINGS.find(([key]) => key === category) || SETTINGS[0];
  const y = pageHeader(ui, '设置');
  const w = Math.min(ui.r - ui.l, 1180), x = (ui.l + ui.r - w) / 2, h = ui.b - y;
  const inner = sheet(ui, { x, y, w, h });
  const rowH = Math.min(54, (h - 40) / SETTINGS.length);
  const nav = sideNavPanel(ui, { x: inner.x + 10, y: inner.y + 10, w: 220, h: inner.h - 20 });
  SETTINGS.forEach(([key, icon, name, en], i) => {
    const box = { ...nav, y: nav.y + i * rowH, h: rowH - 6 };
    sideNavRow(ui, box, name, () => ui.page(key), { active: key === category, icon, detail: en });
  });
  const body = { x: inner.x + 250, y: inner.y + 70, w: inner.w - 268, h: inner.h - 80 };
  ui.text(active[1], body.x + 12, inner.y + 32, { size: 24, center: true });
  ui.text(active[2], body.x + 32, inner.y + 32, { size: 24, bold: true, color: INK });
  ui.text(active[3], body.x + 44 + measure(ui, active[2], 24), inner.y + 35, { size: 13, bold: true, color: INK3 });
  for (let dx = 0; dx < body.w; dx += 10) ui.panel(body.x + dx, inner.y + 56, 6, 3, '#fff', 1, null);
  const onOff = [[true, '开启'], [false, '关闭']];
  const mode = r.mode;
  let groups = [], notes = [], weapons = false;
  if (category === 'match') {
    if (!['tt', 'team'].includes(mode)) groups.push(['bots', '机器人补位',
      (mode === 'elim' ? [3, 5, 7] : [0, 1, 3, 5, 7]).map((n) => [n, n ? `${n} 个` : '独自练习'])]);
    if (mode !== 'tt') groups.push(['difficulty', '机器人难度', [[0, '简单'], [1, '普通'], [2, '困难']]]);
    if (mode === 'race' || mode === 'speed') {
      groups.push(['rounds', '锦标赛轮数', [[1, '单局'], [3, '3 轮'], [5, '5 轮']]]);
      notes.push(`每轮名次积分 ${POINTS.join(' / ')}`);
    }
    notes.push(`当前玩法 · ${MODES[mode].icon} ${MODES[mode].name}`);
  } else if (category === 'items') {
    groups = [['items', '道具', onOff],
      ['itemRate', '道具箱密度', [[0, '稀少'], [1, '正常'], [2, '密集']]], ['wildlife', '野生动物袭击', onOff]];
    weapons = true;
  } else if (category === 'video') {
    groups = [['quality', '画质', [['auto', '自动'], ['high', '高'], ['mid', '中'], ['low', '低']]],
      ['shadows', '实时阴影', onOff], ['mute', '声音', [[false, '开启'], [true, '静音']]]];
  } else if (category === 'keys') {
    notes = ['◀ / ▶　转向 · 自动俯冲',
      '跳　起跳 · 空中按住后空翻，落地前摆正',
      '漂移 + 方向　急转，松开喷射加速 · 空中转体',
      '刹车　减速 · 空中按住抓板，落地前松开',
      '道具 / 氮气　放道具 · 消耗一格氮气加速'];
  } else {
    notes = ['道具　撞蓝紫色泡泡拿道具',
      '翻跟头　红旗跳台、黄旗断崖、绿旗波浪坡能起飞 · 转满一圈落稳加速',
      '技巧链　空翻、转体、抓板、漂移、命中连起来叠倍率 · 摔倒或被打中作废',
      '近道　大弯旁的石墙窄口 · 降到 100 km/h 以下连漂两弯进入',
      '地形　冰面快但滑 · 深雪减速 · 加速带提速 · 小心雪地摩托、滚石、雪崩'];
  }
  const entries = Object.entries(WEAPONS);
  const total = groups.length * 70 + notes.length * 58 + (weapons ? 34 + Math.ceil(entries.length / 6) * 45 : 0);
  ui.scrollArea('settings-' + category, body, total, (offset) => {
    let yy = body.y - offset;
    for (const [key, title, values] of groups) {
      optionGroup(ui, { x: body.x, y: yy, w: body.w, h: 60 }, title, values, key === 'mute' ? g.sfx.muted : r[key], (value) => {
        if (key === 'mute') {
          g.sfx.setMuted(value);
          wx.setStorageSync('huaxue_wechat_mute', value ? 1 : 0);
        } else g.setRule(key, value);
        ui.invalidate();
      });
      yy += 70;
    }
    for (const text of notes) {
      note(ui, { x: body.x, y: yy, w: body.w, h: 48 }, text);
      yy += 58;
    }
    if (weapons) {
      section(ui, '武器池', body.x + 2, yy + 15, '', { size: 16 });
      const cw = (body.w - 30) / 6;
      entries.forEach(([key, weapon], i) => {
        const banned = r.banned.includes(key);
        const box = { x: body.x + (i % 6) * (cw + 6), y: yy + 33 + Math.floor(i / 6) * 45, w: cw, h: 37 };
        ui.panel(box.x, box.y + 2, box.w, box.h, banned ? '#f3c4cc' : WELL2, 12, null);
        chip(ui, weapon.icon + ' ' + weapon.name, box, () => { g.toggleBan(key); ui.invalidate(); },
          { fill: banned ? '#ffe3e7' : '#fff', color: banned ? '#c0485c' : INK2, size: 14, radius: 12 });
      });
    }
  });
}

// 任务卡的彩色标题条：白圆点、白字描边的大标题、右上角白色计数胶囊，下面一条进度时间线
function taskHeader(ui, box, { name, title, countdown, count, colors, lip, labels }) {
  const { x, y, w, h } = box;
  ui.panel(x, y, w, h, lip, 20, null);
  ui.panel(x, y, w, h - 4, gradient(ui.ctx, 0, y, 0, h, ...colors), 20, null);
  ui.panel(x, y + h - 24, w, 20, gradient(ui.ctx, 0, y + h - 24, 0, 20, colors[1], colors[1]), 0, null);
  ui.panel(x, y + h - 4, w, 4, lip, 0, null);
  dots(ui, { x, y, w, h: h - 4 }, { alpha: .14, radius: 20 });
  ui.text(name, x + 16, y + 15, { size: 13, bold: true, outline: true });
  ui.text(title, x + 16, y + 39, { size: 25, bold: true, outline: true });
  ui.text(countdown, x + 22 + measure(ui, title, 25), y + 42, { size: 14, bold: true, outline: true, max: w - 200 });
  const cw = Math.min(170, measure(ui, count, 14) + 26);
  chip(ui, count, { x: x + w - cw - 14, y: y + 8, w: cw, h: 26 }, null, { fill: '#fff', color: INK, size: 14, radius: 13, ring: 2 });
  const timelineX = x + 34;
  const timelineW = w - 68;
  const timelineY = y + h - 20;
  ui.panel(timelineX, timelineY - 3, timelineW, 6, 'rgba(30,42,90,.35)', 3, null);
  labels.forEach((label, i) => {
    const width = String(label).length > 2 ? 52 : 26;
    const cx = timelineX + timelineW * i / (labels.length - 1);
    const last = i === labels.length - 1;
    ui.panel(cx - width / 2 - 2, timelineY - 13, width + 4, 26, INK, 13, null);
    ui.panel(cx - width / 2, timelineY - 11, width, 22, last ? 'rgba(30,42,90,.45)' : 'rgba(255,255,255,.22)', last ? 7 : 11, null);
    ui.text(label, cx, timelineY, { size: 13, bold: true, center: true, outline: true, max: width - 4 });
  });
}

function taskRow(ui, box, { icon, title, desc, progress, ratio = 0, prize, status, openBoard, ring = '#a8d3ff' }) {
  const { x, y, w, h } = box;
  const top = y + (h - 72) / 2;
  const contentX = x + 58;
  const sideW = Math.min(140, w * .33);
  const sideX = x + w - sideW - 12;
  const contentW = sideX - contentX - 10;
  ui.panel(x + 12, top + 17, 38, 38, ring, 19, null);
  ui.panel(x + 14.5, top + 19.5, 33, 33, WELL, 16.5, null);
  ui.text(icon, x + 31, top + 36, { size: 20, center: true });
  ui.text(title, contentX, top + (desc ? 12 : 26), { size: 17, color: INK, bold: true, max: contentW });
  if (desc) ui.text(desc, contentX, top + 33, { size: 14, color: INK2, bold: true, max: contentW });
  meter(ui, contentX, top + 47, contentW, 17, ratio, SKY.slice(0, 2), INK);
  ui.text(progress, contentX + contentW / 2, top + 55.5, { size: 13, bold: true, center: true, max: contentW - 8 });
  if (openBoard) {
    chip(ui, '看榜单 ›', { x: sideX + sideW - 94, y: top + 20, w: 94, h: 32 }, openBoard, {
      fill: '#e4f0ff', color: '#2f6be8', radius: 16, size: 15,
    });
  } else {
    chip(ui, prize, { x: sideX, y: top + 9, w: sideW, h: 30 }, null, { fill: '#f1ecff', color: INK, size: 15, radius: 15 });
    ui.text(status, sideX + sideW - 4, top + 56, { size: 13, color: INK2, bold: true, right: true, max: sideW });
  }
  for (let dx = 0; dx < w - 24; dx += 9) ui.panel(x + 12 + dx, y + h - 1, 5, 2, '#fff', 1, null);
}

function drawTasks(ui) {
  const p = ui.game.profile;
  const tasks = p.dailyTasks();
  const done = tasks.filter((t) => t.done).length;
  const season = seasonNow();
  const data = p.data.season?.id === season.id ? p.data.season : {};
  const dailyRows = tasks.map((task) => ({
    icon: TASK_ICONS[task.id], title: task.name, desc: TASK_TIPS[task.id],
    progress: `${Math.min(task.prog, task.goal)} / ${task.goal}`, ratio: task.prog / task.goal,
    prize: `❄ +${TASK_COINS}  ⬢ +${TASK_PARTS}`, status: task.done ? '✔ 已到账' : `+${TASK_XP} 经验 · 进行中`,
  }));
  const weeklyRows = [
    ['🏅', '赛季积分', '快速赛、联机赛按名次计分 · 4 人起 · 普通以上难度', `${data.points || 0} 分`, 'points'],
    ['💥', '本周击飞', '', `${data.hits || 0} 次`, 'hits'],
    ['⏱', '计时赛最好成绩', '限固定赛道', data.ttTime ? fmtTime(data.ttTime) : '本周还没有成绩', 'tt'],
  ].map(([icon, title, desc, progress, key]) => ({
    icon, title, desc, progress, ring: '#d3b8ff',
    openBoard: () => {
      ui.boardKey = key;
      ui.page('');
      ui.refreshBoard();
    },
  }));
  const columns = [
    {
      rows: dailyRows, name: '每日任务', title: '今天', countdown: taskResetText(), count: `已完成 ${done} / ${tasks.length}`,
      colors: ['#ffc35a', '#ff8a1f'], lip: '#c25400', labels: [...tasks.map((_, i) => i + 1), '🎁'],
      reward: '🏅  全勤奖励', detail: `❄ +${TASK_BONUS}  ⬢ +${TASK_BONUS_PARTS}`,
      rewardFill: '#fff4d6', rewardStroke: '#ffd98a', rewardInk: '#8a5200',
    },
    {
      rows: weeklyRows, name: `第 ${season.id} 赛季`, title: '本周', countdown: seasonLeftText(season.left),
      count: `我的积分 ${data.points || 0}${ui.game.account.ready ? '' : ' · 离线'}`,
      colors: GRAPE, lip: '#5a2bc0', labels: ['前 50', '前 10', '前 3', '👑'],
      reward: '🏆  赛季奖励', detail: `第 1 名 ❄${seasonReward(1)}  ·  第 2–3 名 ❄${seasonReward(2)}  ·  第 4–10 名 ❄${seasonReward(4)}`,
      rewardFill: '#f3ecff', rewardStroke: '#d3b8ff', rewardInk: '#5a2bc0',
    },
  ];

  skyPage(ui);
  const y = pageHeader(ui, '任务', () => ui.page('')) + 1;
  const width = Math.min(1080, ui.r - ui.l - 8);
  const area = { x: (ui.l + ui.r - width) / 2 - 4, y, w: width + 8, h: ui.b - y };
  const gap = 18;
  const w = (width - gap) / 2;
  const headerH = 94, rewardH = 64, inset = 12;
  const rowCount = Math.max(dailyRows.length, weeklyRows.length);
  const rowH = clamp(Math.floor((area.h - headerH - rewardH - inset * 2 - 12) / rowCount), 72, 84);
  const contentH = headerH + rowH * rowCount + rewardH + inset * 2;
  ui.scrollArea('tasks', area, contentH + 12, (offset) => {
    columns.forEach((column, i) => {
      const x = area.x + 4 + i * (w + gap);
      const top = area.y + 3 - offset;
      // 浅蓝糖果卡：白边、深色描边、底下压一层硬投影，和其他大面板一样
      const inner = candy(ui, { x, y: top, w, h: contentH }, BOARD, { radius: 24, bw: 4, ink: 3, drop: 6, dots: .45 });
      taskHeader(ui, { x: inner.x, y: inner.y, w: inner.w, h: headerH }, column);
      column.rows.forEach((row, index) => taskRow(ui, { x: inner.x, y: inner.y + headerH + index * rowH, w: inner.w, h: rowH }, row));
      const rewardY = inner.y + headerH + rowH * rowCount + inset - 4;
      ui.panel(x + 14, rewardY, w - 28, rewardH, column.rewardStroke, 16, null);
      ui.panel(x + 16.5, rewardY + 2.5, w - 33, rewardH - 5, column.rewardFill, 14, null);
      ui.text(column.reward, x + 28, rewardY + 21, { size: 17, bold: true, color: INK });
      ui.text(column.detail, x + 28, rewardY + 44, { size: 15, bold: true, color: column.rewardInk, max: w - 56 });
    });
  });
}

export function drawMatch(ui) {
  const info = ui.match || {};
  const g = ui.game;
  const y = pageHeader(ui, info.id ? `好友房间 #${info.id}` : '好友房间', () => g.cancelMatch()) + 10;
  const x = ui.l, w = Math.min(440, ui.r - x);
  const players = info.players || [];
  const h = Math.min(ui.b - y, 176 + Math.max(players.length, info.max || 0) * 31);
  sheet(ui, { x, y, w, h });
  const status = info.status || `${players.length} / ${info.max || 8} 人${ui.matchSeconds ? ` · ${ui.matchSeconds} 秒` : ''}`;
  ui.text(status, x + 22, y + 30, { bold: true, size: 17, color: info.error ? '#e0475e' : '#ff8a1f', max: w - 48 });
  const list = { x: x + 20, y: y + 52, w: w - 40, h: h - 126 };
  ui.scrollArea('match', list, (info.max || players.length) * 31, (offset) => {
    for (let i = 0; i < (info.max || players.length); i++) {
      const p = players[i];
      const yy = list.y + i * 31 - offset;
      const me = p && p.id === info.me;
      if (me) {
        ui.panel(list.x, yy, list.w, 27, '#d27a00', 12, null);
        ui.panel(list.x, yy, list.w, 25, gradient(ui.ctx, 0, yy, 0, 27, '#fff3a6', '#ffd23c'), 12, null);
      } else well(ui, { x: list.x, y: yy, w: list.w, h: 25 }, { radius: 12 });
      ui.text(p ? p.name + (me ? '（你）' : '') : '等待玩家加入…', list.x + 13, yy + 13, {
        bold: !!p, size: 14, color: me ? '#5a2e00' : p ? INK : INK3, max: list.w - 24,
      });
    }
  });
  if (info.id && wx.shareAppMessage) ui.button('邀请好友', x + 22, y + h - 54, (w - 54) / 2, 40,
    () => wx.shareAppMessage({ title: '来雪山大乱斗和我比赛', query: `room=${info.id}` }));
  if (info.host) ui.button('立即开始 ▶', x + w / 2 + 6, y + h - 54, (w - 54) / 2, 40, () => g.startMatchNow(), { primary: true });
  ui.frame = { x: x + w, y, w: ui.r - x - w, h: ui.b - y };
}

export function drawAccount(ui) {
  const g = ui.game;
  const account = g.account;
  const w = Math.min(465, ui.r - ui.l);
  scrim(ui, 'rgba(30,42,90,.45)');
  const x = (ui.w - w) / 2, y = (ui.h - 235) / 2;
  // 白色弹窗：天蓝标题条，右上角白色圆形关闭键
  const inner = candy(ui, { x, y, w, h: 235 }, ['#ffffff', '#f3f8ff'], { radius: 24, bw: 4, ink: 3, drop: 6 });
  ui.panel(inner.x, inner.y, inner.w, 58, '#1f4fb8', 20, null);
  ui.panel(inner.x, inner.y, inner.w, 55, gradient(ui.ctx, 0, inner.y, 0, 55, '#6fb2ff', '#3d8bff'), 20, null);
  ui.panel(inner.x, inner.y + 34, inner.w, 21, '#3d8bff', 0, null);
  ui.panel(inner.x, inner.y + 55, inner.w, 3, '#1f4fb8', 0, null);
  dots(ui, { x: inner.x, y: inner.y, w: inner.w, h: 55 }, { alpha: .16, radius: 20 });
  ui.text('个人资料', x + 22, y + 32, { size: 25, bold: true, outline: true });
  iconBadge(ui, x + w - 34, y + 31, 16, '', { drop: 3 });
  ui.text('✕', x + w - 34, y + 31, { size: 17, bold: true, center: true, color: INK });
  ui.addHit({ x: x + w - 56, y: y + 9, w: 44, h: 44, label: '✕', action: () => account.hide() });
  ui.text(`Lv.${g.profile.level} · ${g.playerName}`, x + 22, y + 84, { bold: true, size: 17, color: INK });
  ui.text(account.ready ? '已连接云存档' : '进度保存在本机', x + 22, y + 110, { color: INK3, bold: true, size: 13 });
  const rename = () => wx.showModal({ title: '修改昵称', editable: true, placeholderText: '2–12 位中文、字母或数字',
    success: ({ confirm, content }) => {
      if (!confirm) return;
      if (!cleanNick(content)) return ui.toast('请输入 2–12 位中文、字母或数字', true);
      g.setName(content);
      ui.refreshProfile();
    },
  });
  ui.button('修改昵称', x + 20, y + 145, g.mini.online && !account.ready ? (w - 52) / 2 : w - 40, 48, rename);
  if (g.mini.online && !account.ready) ui.button(account.busy ? '连接中…' : '开启云存档', x + w / 2 + 6, y + 145, (w - 52) / 2, 48,
    () => account.token ? account.boot() : account.onGuest(), { primary: true, disabled: account.busy });
}
