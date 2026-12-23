/* 淮上牌局 · 麻将应用层（基于 MIT 的 miaoda MCR 规则/分析库）
 *
 * 库负责：144 张牌墙、发牌/花牌、摸打、吃碰杠、胡牌分析、官方 81 番计分。
 * 本层负责：一炮多响（库的 claim-resolve 只取一个赢家）、多赢家分别结算、
 * AI 选择、庄家轮换、单局计分结果。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MahjongApp = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const PLAYER_ORDER = ['you', 'right', 'top', 'left'];
  const WINDS = { east: '东', south: '南', west: '西', north: '北' };
  const DEFAULT_NAMES = { you: '你', right: '老陈', top: '阿岚', left: '小满' };

  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function zeroRecord(ids) { return Object.fromEntries(ids.map((id) => [id, 0])); }
  function seatDistance(order, from, to) {
    return (order.indexOf(to) - order.indexOf(from) + 4) % 4;
  }
  function claimKey(window) {
    return window ? `${window.kind}:${window.sourcePlayerId}:${window.tileId}:${window.meldIndex == null ? '' : window.meldIndex}` : '';
  }

  function createEngine(lib, options) {
    lib = lib || (typeof MahjongEngine !== 'undefined' ? MahjongEngine : null);
    if (!lib) throw new Error('MahjongEngine 未加载');
    options = options || {};
    const order = [...PLAYER_ORDER];
    const initialDealerIndex = Number.isInteger(options.dealerIndex) ? options.dealerIndex % 4 : 0;
    const seedBase = Number.isFinite(options.seedBase) ? Number(options.seedBase) >>> 0 : Math.floor(Math.random() * 0xffffffff);
    const names = Object.assign({}, DEFAULT_NAMES, options.names || {});
    const roundWind = options.roundWind || 'E';
    let dealerIndex = initialDealerIndex;
    let handNo = 0;
    let state = null;
    let result = null;
    let pendingWinClaims = new Map();
    let aiNames = null;

    function resetPending() { pendingWinClaims = new Map(); }

    function recordWinClaim(action, beforeWindow) {
      if (!beforeWindow) return null;
      let option = null;
      if (action.type === 'claim-discard' && action.option && action.option.kind === 'win') option = action.option;
      else if (action.type === 'claim-added-kong-win') option = action.option;
      if (!option || option.kind !== 'win') return null;
      return {
        option: clone(option),
        sourcePlayerId: beforeWindow.sourcePlayerId,
        windowKind: beforeWindow.kind,
        tileId: beforeWindow.tileId,
      };
    }

    function applyClaimWin(meta) {
      // 多响：将每个赢家的番和分数单独结算。A 炮多响由点炮者挨个支付。
      const winnerId = meta.playerId;
      const analysis = meta.analysis;
      const sourceId = meta.sourcePlayerId;
      const method = sourceId == null ? 'self-draw' : 'discard';
      const winnerIndex = order.indexOf(winnerId);
      const discarderIndex = sourceId == null ? null : order.indexOf(sourceId);
      const settlement = lib.settleMcrWin({
        winner: winnerIndex,
        winMethod: method,
        discarder: discarderIndex,
        nonFlowerFan: analysis.nonFlowerTotal,
        flowerPoints: analysis.flowerPoints,
      });
      if (!settlement) return null;
      return { playerId: winnerId, analysis, settlement, winMethod: method, sourcePlayerId: sourceId };
    }

    function settleWinEntries(entries, stateSnapshot) {
      const isMulti = entries.length > 1;
      const winners = [];
      for (const entry of entries) {
        const settled = applyClaimWin(entry);
        if (!settled) continue;
        if (isMulti && settled.sourcePlayerId) {
          // 一炮多响（含抢杠时的多响）：点炮者/补杠者包付。
          // 每个赢家各得 3×底分 + 番，点炮者分别向每个赢家支付全额；其余两家不再付。
          const winnerIndex = order.indexOf(settled.playerId);
          const discarderIndex = order.indexOf(settled.sourcePlayerId);
          const payout = 24 + settled.analysis.total;
          const multiDeltas = [0, 0, 0, 0];
          const multiPayments = [0, 0, 0, 0];
          if (winnerIndex >= 0) multiDeltas[winnerIndex] = payout;
          if (discarderIndex >= 0) {
            multiDeltas[discarderIndex] = -payout;
            multiPayments[discarderIndex] = payout;
          }
          settled.settlement = {
            totalFan: settled.settlement.totalFan,
            deltas: multiDeltas,
            payments: multiPayments,
          };
        }
        winners.push(settled);
      }
      if (!winners.length) return null;
      const deltas = zeroRecord(order);
      const payments = zeroRecord(order);
      for (const winner of winners) {
        for (let i = 0; i < order.length; i += 1) {
          deltas[order[i]] += winner.settlement.deltas[i];
          payments[order[i]] += winner.settlement.payments[i];
        }
      }
      const winnerIds = winners.map((w) => w.playerId);
      const discarderId = winners[0].sourcePlayerId ?? null;
      const winningTile = stateSnapshot.winResult && stateSnapshot.winResult.winningTile
        ? stateSnapshot.winResult.winningTile.face
        : null;
      return {
        kind: 'win',
        winners,
        winnerIds,
        multi: winners.length > 1,
        discarderId,
        winMethod: winners[0].winMethod,
        winningTileFace: winningTile,
        deltas,
        payments,
      };
    }

    function finalizeResult() {
      if (result) return result;
      if (!state || state.phase !== 'finished') return null;
      if (state.winResult) {
        let entries = [];
        if (pendingWinClaims.size > 0) {
          entries = [...pendingWinClaims.entries()].map(([playerId, meta]) => ({
            playerId,
            analysis: meta.option.analysis,
            sourcePlayerId: meta.sourcePlayerId,
            windowKind: meta.windowKind,
          }));
        } else {
          entries = [{
            playerId: state.winResult.winnerId,
            analysis: state.winResult.analysis,
            sourcePlayerId: state.winResult.discarderId,
            windowKind: null,
          }];
        }
        // 一炮多响的展示顺序：从点炮者下家开始按座次。
        if (entries.length > 1 && entries[0].sourcePlayerId) {
          const source = entries[0].sourcePlayerId;
          entries.sort((a, b) => seatDistance(order, source, a.playerId) - seatDistance(order, source, b.playerId));
        }
        result = settleWinEntries(entries, state);
        if (result) return result;
      }
      if (state.drawResult) {
        result = {
          kind: 'draw',
          reason: state.drawResult.reason || 'wall-exhausted',
          winners: [],
          winnerIds: [],
          multi: false,
          discarderId: null,
          winMethod: null,
          winningTileFace: null,
          deltas: zeroRecord(order),
          payments: zeroRecord(order),
        };
        return result;
      }
      return null;
    }

    function apply(action) {
      if (!state) return { ok: false, rejection: { code: 'no-state', message: '牌局尚未开始。' } };
      const beforeWindow = state.claimWindow;
      const beforeKey = claimKey(beforeWindow);
      const winClaim = recordWinClaim(action, beforeWindow);
      const applied = lib.applyMcrRoundAction(state, action);
      if (!applied.ok) return applied;
      const afterKey = claimKey(applied.state.claimWindow);
      if (applied.state.claimWindow && afterKey !== beforeKey) pendingWinClaims.clear();
      state = applied.state;
      if (winClaim) {
        winClaim.playerId = action.playerId;
        winClaim.analysis = winClaim.option.analysis;
        pendingWinClaims.set(action.playerId, winClaim);
      }
      if (state.phase === 'finished') finalizeResult();
      return { ok: true, state: applied.state, events: applied.events, result };
    }

    function view(playerId) {
      if (!state) return null;
      return lib.createMcrRoundPlayerView(state, playerId);
    }
    function legal(playerId) {
      const v = view(playerId);
      return v ? v.legalActions : null;
    }

    function aiChooseClaim(playerId) {
      const v = view(playerId);
      if (!v || v.phase !== 'claim' || !v.legalActions.canPassClaim) return null;
      const opts = v.legalActions.claimOptions || [];
      if (!opts.length) return { type: 'pass-claim', playerId };
      const win = opts.find((o) => o.kind === 'win');
      if (win) {
        return v.claimWindow && v.claimWindow.kind === 'added-kong'
          ? { type: 'claim-added-kong-win', playerId, option: clone(win) }
          : { type: 'claim-discard', playerId, option: clone(win) };
      }
      const preferred = ['kong', 'pung', 'chow'].map((kind) => opts.find((o) => o.kind === kind)).find(Boolean);
      if (!preferred) return { type: 'pass-claim', playerId };
      return { type: 'claim-discard', playerId, option: clone(preferred) };
    }

    function aiChooseActive(playerId) {
      const v = view(playerId);
      if (!v) return null;
      const a = v.legalActions;
      if (a.canDraw) return { type: 'draw', playerId };
      if (a.canDrawReplacement) return { type: 'draw-replacement', playerId };
      if (a.canReplaceFlower) return { type: 'replace-flower', playerId };
      if (a.selfDrawAnalysis) return { type: 'declare-self-draw', playerId };
      if (a.concealedKongOptions && a.concealedKongOptions.length) {
        return { type: 'declare-concealed-kong', playerId, tileIds: [...a.concealedKongOptions[0].tileIds] };
      }
      if (a.addedKongOptions && a.addedKongOptions.length) {
        const option = a.addedKongOptions[0];
        return { type: 'declare-added-kong', playerId, meldIndex: option.meldIndex, tileId: option.tileId };
      }
      if (v.phase === 'discard' && a.discardTileIds && a.discardTileIds.length) {
        let tileId = null;
        try {
          const advice = lib.createMcrPlayerAdvice(v);
          if (advice && advice.ok && advice.advice.discardCandidates && advice.advice.discardCandidates.length) {
            tileId = advice.advice.discardCandidates[0].tileId;
          }
        } catch (_) { /* fall through */ }
        if (!tileId || !a.discardTileIds.includes(tileId)) tileId = a.discardTileIds[0];
        return { type: 'discard', playerId, tileId };
      }
      return null;
    }

    function aiAction(playerId) {
      const v = view(playerId);
      if (!v) return null;
      if (v.phase === 'claim') return aiChooseClaim(playerId);
      if (v.playerOrder.indexOf(playerId) >= 0) return aiChooseActive(playerId);
      return null;
    }

    function getSeatWind(playerId) {
      if (!state || !state.players[playerId]) return null;
      return WINDS[state.players[playerId].seat] || null;
    }
    function snakeCaseSeat(playerId) {
      return state && state.players[playerId] ? state.players[playerId].seat : null;
    }
    function displayName(playerId) { return names[playerId] || playerId; }

    function startCleanHand() {
      // Create a hand whose seed is seedBase + handNo * 7919. handNo is 1-based.
      state = lib.createMcrRound({
        playerIds: order,
        dealerId: order[dealerIndex],
        roundWind,
        seed: (seedBase + handNo * 7919) >>> 0,
      });
      result = null;
      pendingWinClaims = new Map();
      return state;
    }

    // Replace startHand/startMatch/nextHand with hand-number-correct versions.
    function startFirstHand() {
      dealerIndex = initialDealerIndex;
      handNo = 1;
      return startCleanHand();
    }
    function nextHand() {
      dealerIndex = (dealerIndex + 1) % 4;
      handNo += 1;
      return startCleanHand();
    }

    return {
      order,
      names,
      seedBase,
      roundWind,
      startMatch: startFirstHand,
      nextHand,
      get state() { return state; },
      get result() { return result; },
      get handNo() { return handNo; },
      get dealerIndex() { return dealerIndex; },
      get dealerId() { return order[dealerIndex]; },
      view,
      legal,
      apply,
      aiAction,
      aiChooseClaim,
      aiChooseActive,
      getSeatWind,
      snakeCaseSeat,
      displayName,
      finalizeResult,
      _settleWinners: (entries, snapshot) => settleWinEntries(entries, snapshot),
    };
  }

  return { createEngine, PLAYER_ORDER, WINDS, DEFAULT_NAMES };
});
