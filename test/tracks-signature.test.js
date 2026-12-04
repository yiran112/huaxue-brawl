import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = {
  createElement() {
    return {
      width: 0,
      height: 0,
      getContext() {
        const grad = { addColorStop() {} };
        return new Proxy({}, { get: (_, key) => (key === 'createLinearGradient' ? () => grad : () => {}) });
      },
    };
  },
};

const { Course } = await import('../src/course.js');
const { THEMES } = await import('../src/config.js');
const { TRACKS, CUPS } = await import('../src/tracks.js');

function build(id) {
  const def = TRACKS.find((t) => t.id === id);
  return new Course({ seed: def.seed, length: def.length, theme: THEMES[def.theme], def });
}

test('五张名山赛道各自有别的赛道没有的地形', () => {
  const cedar = build('cedar');
  assert.equal(cedar.gaps.length, 0);
  assert.equal(cedar.pipes.length, 0);
  assert.equal(cedar.pins.length, 0);

  const niseko = build('niseko');
  assert.equal(niseko.jumps.length, 0);
  const z = niseko.zones.find((zone) => zone.type === 'float');
  const d = (z.d0 + z.d1) / 2;
  const c = niseko.cx(d);
  const w = niseko.halfWidth(d);
  assert.ok(w < 20, '粉雪林应该收窄，树才会贴到道边');
  assert.equal(niseko.surfaceKind(c, d), 0);
  assert.equal(niseko.surfaceKind(c + w * 0.72, d), 3);

  const corbet = build('corbet');
  assert.ok(corbet.halfWidth(corbet.L * 0.2) > 30);
  const slot = corbet.L * 0.4;
  assert.ok(corbet.halfWidth(slot) < 9);
  const drop = corbet.drops[0];
  assert.ok(drop.h >= 14);
  const before = corbet.height(corbet.cx(drop.d - 40), -(drop.d - 40));
  const after = corbet.height(corbet.cx(drop.d + 24), -(drop.d + 24));
  assert.ok(before - after > 12, '岩缝入口应该是一道真正的断崖');
  const wallD = drop.d + 40;
  const edge = corbet.cx(wallD) + corbet.halfWidth(wallD) + 8;
  const lip = corbet.height(corbet.cx(wallD), -wallD);
  assert.ok(corbet.height(edge, -wallD) - lip > 12, '岩缝两侧应该是陡壁');

  const blanche = build('blanche');
  assert.equal(blanche.gaps.length, 3);
  const gap = blanche.gaps[1];
  const mid = gap.d + 5 + (gap.hole - 5) / 2;
  const bc = blanche.cx(mid);
  const bw = blanche.halfWidth(mid);
  const hole = blanche.height(bc, -mid);
  const side = blanche.height(bc + bw * 0.82, -mid);
  assert.ok(side - hole > 6, '裂缝只裂在中间，旁边能绕');
  const iceD = gap.d - 40;
  assert.equal(blanche.surfaceKind(blanche.cx(iceD), iceD), 1);
  assert.equal(blanche.surfaceKind(blanche.cx(iceD) + blanche.halfWidth(iceD) * 0.8, iceD), 0);
  assert.ok(blanche.slope(blanche.L * 0.4) < 0.26);
  const rim = blanche.cx(iceD) + blanche.halfWidth(iceD);
  assert.ok(blanche.height(rim + 28, -iceD) - blanche.height(rim - 2, -iceD) < 6);
  assert.ok(blanche.height(rim + 120, -iceD) - blanche.height(rim - 2, -iceD) < 20);

  const pipe = build('pipe');
  assert.equal(pipe.pipes.length, 2);
  const p = pipe.pipes[1];
  const pd = p.d + p.len * 0.5;
  const pc = pipe.cx(pd);
  const pw = pipe.halfWidth(pd);
  assert.ok(pipe.height(pc + pw * 0.88, -pd) - pipe.height(pc, -pd) > 5);
  assert.equal(pipe.liftZone(pd, pc), false);
  assert.equal(pipe.liftZone(pd, pc + pw * 0.86), true);

  const streif = build('streif');
  const kicker = streif.jumps.find((j) => j.kicker);
  assert.ok(kicker && kicker.h >= 11);
  assert.ok(streif.slope(streif.L * 0.1) > 0.42);
  assert.ok(streif.zones.some((zone) => zone.type === 'ice'));
  assert.ok(streif.rollers.some((r) => r.amp > 3));

  const cup = CUPS.find((c) => c.id === 'c5');
  for (const id of ['niseko', 'corbet', 'blanche', 'pipe', 'streif']) assert.ok(cup.tracks.includes(id));
});
