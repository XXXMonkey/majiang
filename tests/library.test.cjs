'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../src/mahjong-engine.js'), 'utf8'));
const lib = globalThis.MahjongEngine;
const ORDER = ['you', 'right', 'top', 'left'];
const H_A = ['1m', '2m', '3m', '1p', '2p', '3p', '1s', '2s', '3s', '4m', '5m', '6m', '5p'];
const H_B = ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '7m', '8m', '9m', '5p'];
const H_C = ['1m', '2m', '3m', '1m', '2m', '3m', '4s', '5s', '6s', '7p', '8p', '9p', '5p'];
const H_E = ['1m', '2m', '3m', '1p', '2p', '3p', '1s', '2s', '3s', '7m', '8m', '9m', '5p'];

function newBase() {
  return lib.createMcrRound({ playerIds: ORDER, dealerId: 'you', seed: 123, roundWind: 'E' });
}
function takePools() {
  const buckets = new Map();
  for (const tile of lib.createMcrTileSet()) {
    if (!buckets.has(tile.face)) buckets.set(tile.face, []);
    buckets.get(tile.face).push(tile);
  }
  const take = (face) => {
    const arr = buckets.get(face);
    if (!arr || !arr.length) throw new Error('tile pool empty: ' + face);
    return arr.shift();
  };
  const takeHand = (faces) => faces.map(take);
  const fill = (count) => {
    const out = [];
    while (out.length < count) {
      let progressed = false;
      for (const arr of buckets.values()) {
        if (!arr.length) continue;
        out.push(arr.shift());
        progressed = true;
        if (out.length === count) break;
      }
      if (!progressed) throw new Error('tile pool empty while filling');
    }
    return out;
  };
  const rest = () => [...buckets.values()].flat();
  return { take, takeHand, fill, rest };
}
function buildClaimState(winnerFaces, leftFaces) {
  const base = newBase();
  const pool = takePools();
  const right = pool.takeHand(winnerFaces[0]);
  const top = pool.takeHand(winnerFaces[1]);
  const left = leftFaces ? pool.takeHand(leftFaces) : null;
  const discard = pool.take('5p');
  const source = pool.fill(13);
  const leftFinal = left || pool.fill(13);
  const state = JSON.parse(JSON.stringify(base));
  state.phase = 'claim';
  state.activePlayerId = 'you';
  state.claimWindow = { kind: 'discard', sourcePlayerId: 'you', tileId: discard.id, meldIndex: null, responses: {} };
  state.hands = { you: source, right, top, left: leftFinal };
  state.melds = { you: [], right: [], top: [], left: [] };
  state.flowers = { you: [], right: [], top: [], left: [] };
  state.wall = pool.rest();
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
function buildRobbingState() {
  const base = newBase();
  const pool = takePools();
  const right = pool.takeHand(['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '5s', '5s', '3p', '4p']);
  const top = pool.takeHand(['1m', '2m', '3m', '4s', '5s', '6s', '7m', '8m', '9m', '1m', '1m', '4p', '6p']);
  const p1 = pool.take('5p');
  const p2 = pool.take('5p');
  const p3 = pool.take('5p');
  const p4 = pool.take('5p');
  const source = [p4, ...pool.fill(10)];
  const left = pool.fill(13);
  const state = JSON.parse(JSON.stringify(base));
  state.phase = 'discard';
  state.activePlayerId = 'you';
  state.drewThisTurn = true;
  state.turnSource = 'wall';
  state.lastDrawnTileId = p4.id;
  state.pendingFlowerTileId = null;
  state.claimWindow = null;
  state.hands = { you: source, right, top, left };
  state.melds = {
    you: [{ kind: 'pung', exposure: 'melded', tiles: [p1, p2, p3], claimedTileId: p1.id, fromPlayerId: 'right' }],
    right: [], top: [], left: [],
  };
  state.flowers = { you: [], right: [], top: [], left: [] };
  state.wall = pool.rest();
  state.discardPile = [];
  state.winResult = null;
  state.drawResult = null;
  state.actionHistory = [];
  return { state, fourth: p4 };
}

test('牌库：144 张、81 番、花牌 8 张', () => {
  const tiles = lib.createMcrTileSet();
  assert.equal(tiles.length, 144);
  assert.equal(tiles.filter((t) => t.face === '5p').length, 4);
  assert.equal(lib.MCR_FAN_CATALOG.length, 81);
  const names = new Set(lib.MCR_FAN_CATALOG.map((f) => f.name));
  assert.ok(names.has('大三元'));
  assert.ok(names.has('七对'));
  assert.ok(names.has('十三幺'));
  assert.ok(names.has('花牌'));
  assert.equal(lib.MCR_FAN_CATALOG.find((f) => f.name === '花牌').points, 1);
  assert.equal(tiles.filter((t) => lib.isMcrFlowerTile(t.face)).length, 8);
});

test('发牌与花牌：庄 14 闲 13，摸到花牌自动补花', () => {
  const state = lib.createMcrRound({ playerIds: ORDER, dealerId: 'you', seed: 5, roundWind: 'E' });
  assert.equal(state.hands.you.length, 14);
  for (const id of ['right', 'top', 'left']) assert.equal(state.hands[id].length, 13);
  const flowers = Object.values(state.flowers).reduce((sum, list) => sum + list.length, 0);
  assert.ok(flowers > 0, 'this seed has initial flowers');
  for (const id of ORDER) assert.equal(state.hands[id].some((t) => lib.isMcrFlowerTile(t.face)), false);
  const view = lib.createMcrRoundPlayerView(state, 'you');
  assert.equal(view.ownHand.some((t) => lib.isMcrFlowerTile(t.face)), false);
  assert.equal(view.ownFlowers.length, state.flowers.you.length);
});

test('完整国标番种：大三元计 88 番以上', () => {
  const result = lib.analyzeMcrHand({
    concealedTilesBeforeWin: ['1m', '2m', '3m', '5s'],
    declaredMelds: [
      { kind: 'triplet', tile: 'C' },
      { kind: 'triplet', tile: 'F' },
      { kind: 'triplet', tile: 'P' },
    ],
    winningTile: '5s',
    roundWind: 'E',
    seatWind: 'S',
    event: { source: 'discard' },
  });
  assert.equal(result.ok, true);
  assert.ok(result.analysis.occurrences.some((o) => o.name === '大三元'));
  assert.ok(result.analysis.total >= 88);
});

test('七对与十三幺：特殊牌型按国标识别', () => {
  const seven = lib.analyzeMcrHand({
    concealedTilesBeforeWin: ['1m', '1m', '2m', '2m', '3m', '3m', '4p', '4p', '5p', '5p', '6p', '6p', '7s'],
    winningTile: '7s',
    roundWind: 'E', seatWind: 'S', event: { source: 'wall' },
  });
  assert.equal(seven.ok, true);
  assert.ok(seven.analysis.occurrences.some((o) => o.name === '七对'));
  assert.ok(seven.analysis.total >= 24);
  const orphans = lib.analyzeMcrHand({
    concealedTilesBeforeWin: ['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'P'],
    winningTile: '1m',
    roundWind: 'E', seatWind: 'S', event: { source: 'wall' },
  });
  assert.equal(orphans.ok, true);
  assert.ok(orphans.analysis.occurrences.some((o) => o.name === '十三幺'));
  assert.ok(orphans.analysis.total >= 88);
});

test('一炮多响：两个赢家都能胡（库只取一个赢家，由外层补多赢家）', () => {
  let state = buildClaimState([H_A, H_C], null);
  const rightView = lib.createMcrRoundPlayerView(state, 'right');
  const topView = lib.createMcrRoundPlayerView(state, 'top');
  assert.ok(rightView.legalActions.claimOptions.some((o) => o.kind === 'win'));
  assert.ok(topView.legalActions.claimOptions.some((o) => o.kind === 'win'));
  for (const id of ['left', 'right', 'top']) {
    const view = lib.createMcrRoundPlayerView(state, id);
    const win = view.legalActions.claimOptions.find((o) => o.kind === 'win');
    const action = win ? { type: 'claim-discard', playerId: id, option: win } : { type: 'pass-claim', playerId: id };
    const applied = lib.applyMcrRoundAction(state, action);
    assert.equal(applied.ok, true, JSON.stringify(applied.rejection || {}));
    state = applied.state;
  }
  assert.equal(state.phase, 'finished');
  assert.ok(state.winResult);
  assert.equal(state.winResult.winnerId, 'right');
  assert.equal(state.winResult.analysis.total, 14);
});

test('一炮多响：三家同时胡时库仍只取一个赢家', () => {
  let state = buildClaimState([H_A, H_E], H_C);
  const options = ['right', 'top', 'left'].map((id) => lib.createMcrRoundPlayerView(state, id).legalActions.claimOptions.some((o) => o.kind === 'win'));
  assert.deepEqual(options, [true, true, true]);
  for (const id of ['left', 'right', 'top']) {
    const view = lib.createMcrRoundPlayerView(state, id);
    const win = view.legalActions.claimOptions.find((o) => o.kind === 'win');
    const applied = lib.applyMcrRoundAction(state, { type: 'claim-discard', playerId: id, option: win });
    assert.equal(applied.ok, true);
    state = applied.state;
  }
  assert.equal(state.phase, 'finished');
  assert.equal(state.winResult.winnerId, 'right');
});

test('抢杠胡：补杠可被抢，双赢家时库只取一个并计抢杠和', () => {
  const { state, fourth } = buildRobbingState();
  const declared = lib.applyMcrRoundAction(state, { type: 'declare-added-kong', playerId: 'you', meldIndex: 0, tileId: fourth.id });
  assert.equal(declared.ok, true, JSON.stringify(declared.rejection || {}));
  assert.equal(declared.state.phase, 'claim');
  assert.equal(declared.state.claimWindow.kind, 'added-kong');
  let s = declared.state;
  const options = ['right', 'top'].map((id) => lib.createMcrRoundPlayerView(s, id).legalActions.claimOptions.some((o) => o.kind === 'win'));
  assert.deepEqual(options, [true, true]);
  for (const id of ['left', 'right', 'top']) {
    const view = lib.createMcrRoundPlayerView(s, id);
    const win = view.legalActions.claimOptions.find((o) => o.kind === 'win');
    const action = win ? { type: 'claim-added-kong-win', playerId: id, option: win } : { type: 'pass-claim', playerId: id };
    const applied = lib.applyMcrRoundAction(s, action);
    assert.equal(applied.ok, true, JSON.stringify(applied.rejection || {}));
    s = applied.state;
  }
  assert.equal(s.phase, 'finished');
  assert.ok(s.winResult);
  assert.equal(s.winResult.winnerId, 'right');
  assert.ok(s.winResult.analysis.occurrences.some((o) => o.name === '抢杠和'));
});

test('单响/自摸结算：8 分底分；自摸每家付 8+番', () => {
  const discard = lib.settleMcrWin({ winner: 0, winMethod: 'discard', discarder: 1, nonFlowerFan: 14, flowerPoints: 1 });
  assert.deepEqual([...discard.deltas], [39, -23, -8, -8]);
  const selfDraw = lib.settleMcrWin({ winner: 0, winMethod: 'self-draw', discarder: null, nonFlowerFan: 14, flowerPoints: 1 });
  assert.deepEqual([...selfDraw.deltas], [69, -23, -23, -23]);
});
