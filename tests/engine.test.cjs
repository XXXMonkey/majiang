'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../src/mahjong-engine.js'), 'utf8'));
const lib = globalThis.MahjongEngine;
const { createEngine } = require('../src/engine.js');
const ORDER = ['you', 'right', 'top', 'left'];
const HANDS = {
  a: ['1m', '2m', '3m', '1p', '2p', '3p', '1s', '2s', '3s', '4m', '5m', '6m', '5p'],
  c: ['1m', '2m', '3m', '1m', '2m', '3m', '4s', '5s', '6s', '7p', '8p', '9p', '5p'],
  e: ['1m', '2m', '3m', '1p', '2p', '3p', '1s', '2s', '3s', '7m', '8m', '9m', '5p'],
};
function analysis(hand, seatWind) {
  const result = lib.analyzeMcrHand({
    concealedTilesBeforeWin: hand,
    winningTile: '5p',
    roundWind: 'E',
    seatWind: seatWind || 'S',
    event: { source: 'discard', flowerCount: 0 },
  });
  assert.equal(result.ok, true);
  return result.analysis;
}

function buildClaimState(rightFaces, topFaces, leftFaces) {
  const buckets = new Map();
  for (const tile of lib.createMcrTileSet()) {
    if (!buckets.has(tile.face)) buckets.set(tile.face, []);
    buckets.get(tile.face).push(tile);
  }
  const take = (face) => {
    const arr = buckets.get(face);
    if (!arr || !arr.length) throw new Error('empty pool: ' + face);
    return arr.shift();
  };
  const takeHand = (faces) => faces.map(take);
  const fill = (n) => {
    const out = [];
    while (out.length < n) {
      let moved = false;
      for (const arr of buckets.values()) {
        if (!arr.length) continue;
        out.push(arr.shift());
        moved = true;
        if (out.length === n) break;
      }
      if (!moved) throw new Error('empty pool filling');
    }
    return out;
  };
  const right = takeHand(rightFaces);
  const top = takeHand(topFaces);
  const left = leftFaces ? takeHand(leftFaces) : null;
  const discard = take('5p');
  const source = fill(13);
  const leftFinal = left || fill(13);
  const base = lib.createMcrRound({ playerIds: ORDER, dealerId: 'you', seed: 123, roundWind: 'E' });
  const state = JSON.parse(JSON.stringify(base));
  state.phase = 'claim';
  state.activePlayerId = 'you';
  state.claimWindow = { kind: 'discard', sourcePlayerId: 'you', tileId: discard.id, meldIndex: null, responses: {} };
  state.hands = { you: source, right, top, left: leftFinal };
  state.melds = { you: [], right: [], top: [], left: [] };
  state.flowers = { you: [], right: [], top: [], left: [] };
  state.wall = [...buckets.values()].flat();
  state.discardPile = [discard];
  state.lastDrawnTileId = null;
  state.drewThisTurn = false;
  state.turnSource = 'deal';
  state.pendingFlowerTileId = null;
  state.winResult = null;
  state.drawResult = null;
  state.actionHistory = [];
  return state;
}
function playClaimRound(engine, ids) {
  for (const id of ids) {
    const view = engine.view(id);
    const win = view.legalActions.claimOptions.find((o) => o.kind === 'win');
    const action = win
      ? { type: 'claim-discard', playerId: id, option: win }
      : { type: 'pass-claim', playerId: id };
    const applied = engine.apply(action);
    assert.equal(applied.ok, true, JSON.stringify(applied.rejection || {}));
  }
}
function multiEngine(state) {
  const fakeLib = Object.assign({}, lib, { createMcrRound: () => JSON.parse(JSON.stringify(state)) });
  const engine = createEngine(fakeLib, { seedBase: 1 });
  engine.startMatch();
  return engine;
}

test('外层一炮多响：两家同时胡时引擎同时记录两家并分别结算', () => {
  const state = buildClaimState(HANDS.a, HANDS.c, null);
  const engine = multiEngine(state);
  playClaimRound(engine, ['left', 'right', 'top']);
  assert.equal(engine.state.phase, 'finished');
  assert.ok(engine.result);
  assert.equal(engine.result.multi, true);
  assert.deepEqual([...engine.result.winnerIds].sort(), ['right', 'top']);
  assert.equal(engine.result.payments.you, engine.result.deltas.right + engine.result.deltas.top);
  assert.equal(engine.result.payments.right, 0);
  assert.equal(engine.result.payments.top, 0);
  assert.equal(engine.result.payments.left, 0);
  assert.equal(Object.values(engine.result.deltas).reduce((a, b) => a + b, 0), 0);
});

test('外层一炮多响：三家同时胡时引擎同时记录三家并分别结算', () => {
  const state = buildClaimState(HANDS.a, HANDS.e, HANDS.c);
  const engine = multiEngine(state);
  playClaimRound(engine, ['left', 'right', 'top']);
  assert.equal(engine.state.phase, 'finished');
  assert.ok(engine.result);
  assert.equal(engine.result.multi, true);
  assert.deepEqual([...engine.result.winnerIds].sort(), ['left', 'right', 'top']);
  const prizes = engine.result.winners.map((w) => 24 + w.analysis.total);
  assert.equal(engine.result.deltas.you, -prizes.reduce((a, b) => a + b, 0));
  assert.equal(engine.result.payments.you, prizes.reduce((a, b) => a + b, 0));
  assert.equal(engine.result.payments.right, 0);
  assert.equal(engine.result.payments.top, 0);
  assert.equal(engine.result.payments.left, 0);
  assert.equal(Object.values(engine.result.deltas).reduce((a, b) => a + b, 0), 0);
});

test('AI 能完整打完一局且不产生非法动作', () => {
  const engine = createEngine(lib, { seedBase: 20261223 });
  engine.startMatch();
  let steps = 0;
  while (engine.state.phase !== 'finished' && steps < 3000) {
    steps += 1;
    let action = null;
    if (engine.state.phase === 'claim') {
      for (const id of engine.order) {
        const view = engine.view(id);
        if (!view || !view.legalActions.canPassClaim) continue;
        action = engine.aiAction(id);
        if (action) break;
      }
    } else {
      action = engine.aiAction(engine.state.activePlayerId);
    }
    assert.ok(action, 'AI must produce an action in phase ' + engine.state.phase);
    const applied = engine.apply(action);
    assert.equal(applied.ok, true, JSON.stringify(applied.rejection || {}));
  }
  assert.ok(steps < 3000, 'hand should terminate');
  assert.equal(engine.state.phase, 'finished');
  assert.ok(engine.result);
  if (engine.result.kind === 'win') {
    assert.equal(engine.result.winners.length, 1);
    const total = Object.values(engine.result.deltas).reduce((a, b) => a + b, 0);
    assert.equal(total, 0);
  }
});

test('两家同时胡：点炮者包付每家，另外两家不付', () => {
  const engine = createEngine(lib, { seedBase: 1 });
  engine.startMatch();
  const a = analysis(HANDS.a, 'S');
  const c = analysis(HANDS.c, 'W');
  const entries = [
    { playerId: 'right', analysis: a, sourcePlayerId: 'you' },
    { playerId: 'top', analysis: c, sourcePlayerId: 'you' },
  ];
  const result = engine._settleWinners(entries, { winResult: { winningTile: { face: '5p' } } });
  assert.equal(result.multi, true);
  assert.deepEqual(result.winnerIds, ['right', 'top']);
  assert.equal(result.deltas.you, -(24 + a.total) - (24 + c.total));
  assert.equal(result.deltas.right, 24 + a.total);
  assert.equal(result.deltas.top, 24 + c.total);
  assert.equal(result.deltas.left, 0);
  assert.equal(result.payments.you, 24 + a.total + 24 + c.total);
  assert.deepEqual([...Object.values(result.payments)], [24 + a.total + 24 + c.total, 0, 0, 0]);
  assert.equal(Object.values(result.deltas).reduce((x, y) => x + y, 0), 0);
});

test('三家同时胡：三家分别得 3×8+番，点炮者包三家', () => {
  const engine = createEngine(lib, { seedBase: 2 });
  engine.startMatch();
  const a = analysis(HANDS.a, 'S');
  const e = analysis(HANDS.e, 'W');
  const c = analysis(HANDS.c, 'N');
  const entries = [
    { playerId: 'right', analysis: a, sourcePlayerId: 'you' },
    { playerId: 'top', analysis: e, sourcePlayerId: 'you' },
    { playerId: 'left', analysis: c, sourcePlayerId: 'you' },
  ];
  const result = engine._settleWinners(entries, { winResult: { winningTile: { face: '5p' } } });
  assert.equal(result.multi, true);
  assert.equal(result.winners.length, 3);
  assert.equal(result.deltas.right, 24 + a.total);
  assert.equal(result.deltas.top, 24 + e.total);
  assert.equal(result.deltas.left, 24 + c.total);
  assert.equal(result.deltas.you, -(24 + a.total) - (24 + e.total) - (24 + c.total));
  assert.equal(result.payments.you, 24 + a.total + 24 + e.total + 24 + c.total);
  assert.equal(result.payments.right, 0);
  assert.equal(Object.values(result.deltas).reduce((x, y) => x + y, 0), 0);
});

test('抢杠时的多家同时胡也按点炮者包付口径', () => {
  const engine = createEngine(lib, { seedBase: 3 });
  engine.startMatch();
  const make = (hand, seatWind) => {
    const result = lib.analyzeMcrHand({
      concealedTilesBeforeWin: hand,
      winningTile: '5p',
      roundWind: 'E',
      seatWind,
      event: { source: 'robbed-kong', flowerCount: 0 },
    });
    assert.equal(result.ok, true);
    return result.analysis;
  };
  const h1 = ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '5s', '5s', '3p', '4p'];
  const h2 = ['1m', '2m', '3m', '4s', '5s', '6s', '7m', '8m', '9m', '1m', '1m', '4p', '6p'];
  const a = make(h1, 'S');
  const b = make(h2, 'W');
  const result = engine._settleWinners([
    { playerId: 'right', analysis: a, sourcePlayerId: 'you' },
    { playerId: 'top', analysis: b, sourcePlayerId: 'you' },
  ], { winResult: { winningTile: { face: '5p' } } });
  assert.equal(result.multi, true);
  assert.equal(result.deltas.right, 24 + a.total);
  assert.equal(result.deltas.top, 24 + b.total);
  assert.equal(result.deltas.you, -(24 + a.total) - (24 + b.total));
  assert.equal(result.deltas.left, 0);
  assert.equal(result.payments.you, 24 + a.total + 24 + b.total);
  assert.ok(result.winners.every((w) => w.analysis.occurrences.some((o) => o.name === '抢杠和')));
});

test('庄家按座次轮换、圈风固定东风', () => {
  const engine = createEngine(lib, { seedBase: 9 });
  engine.startMatch();
  assert.equal(engine.dealerId, 'you');
  assert.equal(engine.handNo, 1);
  engine.nextHand();
  assert.equal(engine.dealerId, 'right');
  assert.equal(engine.handNo, 2);
  assert.equal(engine.roundWind, 'E');
  engine.nextHand();
  assert.equal(engine.dealerId, 'top');
});
