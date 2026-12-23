(function () {
  'use strict';

  const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const POS = { you: '你', right: '右家', top: '对家', left: '左家' };
  const WINDS = { east: '东', south: '南', west: '西', north: '北' };
  const AI_NAME_POOL = ['老陈', '阿岚', '小满', '大刘', '阿青', '老周', '桂枝', '春生', '阿福', '月娥'];
  const QUERY = new URLSearchParams(window.location.search);
  const FAST = QUERY.has('fast');
  const SEED_PARAM = QUERY.get('seed');
  const FAN_ALIAS = {
    '四风会': '大四喜（四风会）',
    '小四风会': '小四喜（小四风会）',
    '抢杠和': '抢杠胡',
    '单调将': '单钓将',
  };
  const HONORS = {
    E: { main: '東', foot: '风', cls: 'honor-wind', label: '东风' },
    S: { main: '南', foot: '风', cls: 'honor-wind', label: '南风' },
    W: { main: '西', foot: '风', cls: 'honor-wind', label: '西风' },
    N: { main: '北', foot: '风', cls: 'honor-wind', label: '北风' },
    C: { main: '中', foot: '箭', cls: 'honor-dragon-c', label: '红中' },
    F: { main: '發', foot: '箭', cls: 'honor-dragon-f', label: '发财' },
    P: { main: '白', foot: '板', cls: 'honor-dragon-p', label: '白板' },
  };
  const FLOWERS = {
    spring: { main: '春', label: '春', foot: '花' },
    summer: { main: '夏', label: '夏', foot: '花' },
    autumn: { main: '秋', label: '秋', foot: '花' },
    winter: { main: '冬', label: '冬', foot: '花' },
    plum: { main: '梅', label: '梅', foot: '花' },
    orchid: { main: '蘭', label: '兰', foot: '花' },
    chrysanthemum: { main: '菊', label: '菊', foot: '花' },
    bamboo: { main: '竹', label: '竹', foot: '花' },
  };

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const ui = {
    startScreen: $('startScreen'), gameScreen: $('gameScreen'), startBtn: $('startBtn'), startRulesBtn: $('startRulesBtn'),
    rulesBtn: $('rulesBtn'), historyBtn: $('historyBtn'), newGameBtn: $('newGameBtn'), resultBtn: $('resultBtn'),
    soundBtn: $('soundBtn'), soundPanel: $('soundPanel'), musicToggle: $('musicToggle'), sfxToggle: $('sfxToggle'),
    roundInfo: $('roundInfo'), seatTop: $('seatTop'), seatLeft: $('seatLeft'), seatRight: $('seatRight'),
    wallCount: $('wallCount'), turnChip: $('turnChip'), riverBoard: $('riverBoard'),
    playerDock: $('playerDock'), myWind: $('myWind'), playerCount: $('playerCount'), playerPrompt: $('playerPrompt'),
    actionBar: $('actionBar'), myStrip: $('myStrip'), hand: $('hand'), modalLayer: $('modalLayer'), toast: $('toast'),
  };

  const state = {
    screen: 'start', modalKind: null, modalClosable: true, modalReturn: null,
    selectedTileId: null, claimOptions: [], claimWindowKind: null, kongKind: null, kongOptions: [],
    history: [], rivers: { you: [], right: [], top: [], left: [] }, historyTab: 'all',
    historyReturn: null, aiTimer: null, resultDismissed: false, resultLogged: false,
    toastTimer: null, previousAINames: [],
  };
  let engine = null;
  let sound = null;

  // ── 牌面 ─────────────────────────────────────────────────────────────────
  function faceMeta(face) {
    if (FLOWERS[face]) return { main: FLOWERS[face].main, rank: '', foot: FLOWERS[face].foot, cls: 'flower ' + face, label: FLOWERS[face].label };
    if (HONORS[face]) return { main: HONORS[face].main, rank: '', foot: HONORS[face].foot, cls: HONORS[face].cls, label: HONORS[face].label };
    const m = /^([1-9])([mps])$/.exec(face);
    if (!m) return { main: '?', rank: '', foot: '', cls: '', label: face };
    const n = Number(m[1]);
    const s = m[2];
    const suitMeta = {
      m: { main: '萬', foot: '万', cls: 'suit-m', name: '万' },
      p: { main: '筒', foot: '筒', cls: 'suit-p', name: '筒' },
      s: { main: '條', foot: '条', cls: 'suit-s', name: '条' },
    }[s];
    return { main: suitMeta.main, rank: CN_NUM[n], foot: suitMeta.foot, cls: suitMeta.cls, label: `${CN_NUM[n]}${suitMeta.name}` };
  }
  function faceLabel(face) { return faceMeta(face).label; }
  function faceOfTileId(tileId) { return String(tileId || '').split(':')[0]; }
  function tileHtml(face, opts) {
    opts = opts || {};
    const meta = faceMeta(face);
    if (opts.back) return '<span class="mj-tile back" aria-hidden="true"></span>';
    const classes = ['mj-tile', meta.cls];
    if (opts.selected) classes.push('selected');
    if (opts.drawn) classes.push('drawn');
    const body = `<span class="tile-rank">${esc(meta.rank)}</span><span class="tile-main">${esc(meta.main)}</span><span class="tile-foot">${esc(meta.foot)}</span>`;
    if (opts.button) {
      return `<button type="button" class="${classes.join(' ')}" data-tile-id="${esc(opts.tileId || '')}" data-face="${esc(face)}" aria-label="${esc(meta.label)}" aria-pressed="${opts.selected ? 'true' : 'false'}" draggable="false">${body}</button>`;
    }
    return `<span class="${classes.join(' ')}" data-face="${esc(face)}" aria-hidden="true">${body}</span>`;
  }
  function backTiles(count) { let html = ''; for (let i = 0; i < count; i += 1) html += '<span class="mj-tile back" aria-hidden="true"></span>'; return html; }
  function meldHtml(meld, opts) {
    if (!meld) return '';
    if (meld.kind === 'concealed-kong' || meld.kind === 'concealedKong') return `<span class="mj-meld">${backTiles(meld.tileCount || 4)}</span>`;
    const tiles = (meld.tiles || []).map((t) => tileHtml(t.face)).join('');
    return `<span class="mj-meld" aria-label="${esc(meldLabel(meld))}">${tiles}</span>`;
  }
  function meldLabel(meld) {
    if (!meld) return '';
    if (meld.kind === 'chow') return '吃';
    if (meld.kind === 'pung') return '碰';
    if (meld.kind === 'kong' || meld.kind === 'concealed-kong') return meld.exposure === 'concealed' || meld.kind === 'concealed-kong' ? '暗杠' : '杠';
    return '';
  }
  function seatLabel(id) { if (id === 'you') return '你'; return `${POS[id]} · ${engine ? engine.displayName(id) : id}`; }
  function shortLabel(id) { return POS[id] || id; }

  // ── 音频 ─────────────────────────────────────────────────────────────────
  function initSound() {
    try {
      if (window.MahjongAudio && window.MahjongAudio.AudioManager) sound = new window.MahjongAudio.AudioManager();
    } catch (err) { sound = null; }
    updateSoundUI();
  }
  function sfx(name) { if (!sound) return; try { sound.playSfx(name); } catch (err) { /* 无音频时保持安静 */ } }
  function updateSoundUI() {
    if (!ui.musicToggle) return;
    const has = !!sound;
    const musicOn = !!(sound && sound.musicEnabled);
    const sfxOn = !!(sound && sound.sfxEnabled);
    ui.musicToggle.textContent = musicOn ? '开' : '关';
    ui.musicToggle.setAttribute('aria-checked', musicOn ? 'true' : 'false');
    ui.musicToggle.classList.toggle('on', musicOn);
    ui.musicToggle.disabled = !has;
    ui.sfxToggle.textContent = sfxOn ? '开' : '关';
    ui.sfxToggle.setAttribute('aria-checked', sfxOn ? 'true' : 'false');
    ui.sfxToggle.classList.toggle('on', sfxOn);
    ui.sfxToggle.disabled = !has;
  }
  function openSoundPanel() { ui.soundPanel.hidden = false; ui.soundBtn.setAttribute('aria-expanded', 'true'); updateSoundUI(); }
  function closeSoundPanel() { if (!ui.soundPanel || ui.soundPanel.hidden) return; ui.soundPanel.hidden = true; ui.soundBtn.setAttribute('aria-expanded', 'false'); }

  // ── 提示与弹层 ──────────────────────────────────────────────────────────
  function toast(text, ms) {
    if (!ui.toast) return;
    if (state.toastTimer != null) clearTimeout(state.toastTimer);
    ui.toast.textContent = text;
    ui.toast.classList.add('show');
    state.toastTimer = setTimeout(() => { ui.toast.classList.remove('show'); state.toastTimer = null; }, ms || 2600);
  }
  function showModal(html, kind, opts) {
    opts = opts || {};
    clearTimer();
    state.modalKind = kind;
    state.modalClosable = opts.closable !== false;
    state.modalReturn = opts.returnTo || null;
    ui.modalLayer.innerHTML = html;
    ui.modalLayer.hidden = false;
  }
  function hideModal() {
    state.modalKind = null;
    state.modalClosable = true;
    state.modalReturn = null;
    ui.modalLayer.hidden = true;
    ui.modalLayer.innerHTML = '';
  }
  function closeModal() {
    const kind = state.modalKind;
    if (!kind) return;
    const historyReturn = state.historyReturn;
    if (kind === 'claim') return; // 必须选择要或过
    hideModal();
    if (kind === 'history' && historyReturn === 'result') {
      state.historyReturn = null;
      openResult();
      return;
    }
    if (kind === 'result') {
      state.resultDismissed = true;
      render();
      return;
    }
    state.historyReturn = null;
    render();
    schedule(400);
  }
  function closeButton() { return '<button type="button" class="modal-close" data-modal-action="close" aria-label="关闭">×</button>'; }

  // ── 结果与记录 ──────────────────────────────────────────────────────────
  function groupFans(analysis) {
    const map = new Map();
    for (const occ of analysis.occurrences || []) {
      const key = occ.fanCode + '|' + occ.name + '|' + occ.points;
      if (!map.has(key)) map.set(key, { name: FAN_ALIAS[occ.name] || occ.name, points: occ.points, count: 0 });
      map.get(key).count += 1;
    }
    return [...map.values()].sort((a, b) => b.points - a.points);
  }
  function hasFan(analysis, name) { return (analysis.occurrences || []).some((occ) => occ.name === name); }
  function fanListHtml(analysis) {
    return `<div class="mj-fan-list">${groupFans(analysis).map((fan) => `<div class="mj-fan-row"><span>${esc(fan.name)}${fan.count > 1 ? ` ×${fan.count}` : ''}</span><b>${fan.points * fan.count} 番</b></div>`).join('')}</div>`;
  }
  function resultWinTag(win, result) {
    if (result.multi) return hasFan(win.analysis, '抢杠和') ? '一炮多响 · 抢杠胡' : '一炮多响';
    if (win.winMethod === 'self-draw') return '自摸';
    if (hasFan(win.analysis, '抢杠和')) return '抢杠胡';
    return '点炮';
  }
  function scoreDeltaHtml(value) {
    if (value > 0) return `<span class="plus">+${value}</span>`;
    if (value < 0) return `<span class="minus">${value}</span>`;
    return '<span>0</span>';
  }
  function resultHtml() {
    const result = engine.result;
    if (!result) return '';
    const dealer = engine.displayName(engine.dealerId);
    const kicker = `第 ${engine.handNo} 局 · ${engine.roundWind === 'E' ? '东风圈' : engine.roundWind + '风圈'} · 庄：${esc(dealer)}`;
    if (result.kind === 'draw') {
      return `<div class="modal result-modal mj-result-modal">${closeButton()}<div class="modal-kicker">${kicker}</div><h2>荒局</h2>
        <div class="mj-draw-big">牌墙已尽，无人和牌</div>
        <p class="modal-text">本局不结算分数。下一局轮庄：<strong>${esc(engine.displayName(engine.order[(engine.dealerIndex + 1) % 4]))}</strong>。</p>
        <div class="modal-actions"><button type="button" class="btn" data-modal-action="open-history">查看记录</button><button type="button" class="btn btn-primary" data-modal-action="next-hand">再来一局</button></div></div>`;
    }
    const winnersHtml = result.winners.map((win) => {
      const tags = [resultWinTag(win, result)];
      return `<div class="mj-winner-card">
        <div class="mj-winner-head"><span class="mj-winner-name">${esc(seatLabel(win.playerId))}</span><span class="mj-winner-tag">${esc(tags.join(' · '))}</span></div>
        ${win.winMethod === 'discard' && win.sourcePlayerId ? `<p class="mj-claim-lead">和牌张：${esc(faceLabel(result.winningTileFace || ''))} · 点炮者：${esc(engine.displayName(win.sourcePlayerId))}</p>` : `<p class="mj-claim-lead">和牌张：${esc(faceLabel(result.winningTileFace || ''))}</p>`}
        ${fanListHtml(win.analysis)}
        <div class="mj-fan-total"><span>起和番 <strong>${win.analysis.nonFlowerTotal}</strong></span><span>花牌 ${win.analysis.flowerPoints} 番</span><span>番种合计 <strong>${win.analysis.total}</strong></span></div>
      </div>`;
    }).join('');
    const scoreRows = engine.order.map((id) => {
      const delta = result.deltas[id] || 0;
      const payment = result.payments[id] || 0;
      const isWinner = result.winners.some((win) => win.playerId === id);
      return `<tr><td>${esc(seatLabel(id))}${isWinner ? ' <span class="mj-role-tag">和</span>' : ''}</td><td class="num">${scoreDeltaHtml(delta)}</td><td class="num">${payment ? '付 ' + payment : (delta > 0 ? '收' : '—')}</td></tr>`;
    }).join('');
    const nextDealer = engine.displayName(engine.order[(engine.dealerIndex + 1) % 4]);
    let note;
    if (result.multi) {
      note = `一炮多响：点炮者包付。每家赢家各得 3×底分（24）+ 番，点炮者分别向每个赢家支付这笔全额；另外两家不付。<br>底分按国标 8 分，花牌每张 1 番且不计入 8 番起和；下一局：${esc(nextDealer)} 坐庄。`;
    } else if (result.winMethod === 'self-draw') {
      note = `自摸：三家各付底分（8）+ 番。花牌每张 1 番且不计入 8 番起和；下一局：${esc(nextDealer)} 坐庄。`;
    } else {
      note = `点炮：点炮者付底分（8）+ 番，另外两家各付 8 分底分。花牌每张 1 番且不计入 8 番起和；下一局：${esc(nextDealer)} 坐庄。`;
    }
    return `<div class="modal result-modal mj-result-modal">${closeButton()}<div class="modal-kicker">${kicker}</div>
      <h2>${result.multi ? '一炮多响' : '和牌'}</h2>
      ${winnersHtml}
      <table class="mj-score-table"><thead><tr><th>座位</th><th class="num">本局分数</th><th class="num">支付</th></tr></thead><tbody>${scoreRows}</tbody></table>
      <p class="mj-result-note">${note}</p>
      <div class="modal-actions"><button type="button" class="btn" data-modal-action="open-history">查看记录</button><button type="button" class="btn btn-primary" data-modal-action="next-hand">再来一局</button></div></div>`;
  }
  function openResult() {
    if (!engine || !engine.result) return;
    state.resultDismissed = false;
    state.historyReturn = null;
    showModal(resultHtml(), 'result', { closable: true });
  }
  function maybeOpenResult() {
    if (!engine || !engine.result || state.screen !== 'game') return;
    if (state.modalKind || state.resultDismissed) return;
    openResult();
  }

  function historyEntryHtml(entry) {
    const who = entry.playerId ? esc(seatLabel(entry.playerId)) : '牌桌';
    const tiles = (entry.tiles || []).map((face) => tileHtml(face)).join('');
    return `<div class="history-action"><div class="history-meta"><span class="history-who">${who}</span><span class="history-what">${esc(entry.text || '')}</span></div>${tiles ? `<div class="history-cards">${tiles}</div>` : ''}</div>`;
  }
  function historyHtml() {
    const tabs = [['all', '全部'], ['you', '你'], ['right', '右家'], ['top', '对家'], ['left', '左家']];
    const list = state.history.filter((entry) => state.historyTab === 'all' || entry.playerId === state.historyTab);
    const kicker = engine ? `第 ${engine.handNo} 局 · ${engine.roundInfo || '东风圈'}` : '牌局记录';
    return `<div class="modal history-modal">${closeButton()}<div class="modal-kicker">出牌记录 · 默认开启</div><h2>本局记录</h2>
      <p class="history-note">打开记录时电脑暂停；下一局自动清空。可按座位筛选当前局：</p>
      <div class="history-tabs" role="tablist">${tabs.map(([key, label]) => `<button type="button" class="history-tab${state.historyTab === key ? ' on' : ''}" data-history-tab="${key}" role="tab" aria-selected="${state.historyTab === key}">${label}</button>`).join('')}</div>
      <div class="history-list">${list.length ? `<div class="history-trick"><div class="history-trick-head"><span>第 ${engine ? engine.handNo : 1} 局</span><span class="${engine && engine.result ? 'history-ended' : 'history-live'}">${engine && engine.result ? '已结束' : '进行中'}</span></div>${list.map(historyEntryHtml).join('')}</div>` : '<p class="history-empty">本局还没有出牌记录。</p>'}</div>
      <div class="modal-actions"><button type="button" class="btn" data-modal-action="close">关闭</button></div></div>`;
  }
  function openHistory(returnTo) {
    if (!engine) return;
    state.historyTab = 'all';
    if (returnTo === 'result') {
      state.historyReturn = 'result';
      showModal(historyHtml(), 'history', { closable: true });
    } else {
      state.historyReturn = null;
      showModal(historyHtml(), 'history', { closable: true });
    }
  }

  // ── 规则 ────────────────────────────────────────────────────────────────
  function rulesHtml() {
    return `<div class="modal rules-modal" role="dialog" aria-modal="true" aria-labelledby="rulesTitle">${closeButton()}<div class="modal-kicker">牌桌规矩</div><h2 id="rulesTitle">国标 144 张 · 八番起和</h2>
      <table class="mj-rules-table">
        <tr><td>牌具</td><td>144 张：万、条、筒各 1–9 共 108 张；东南西北中发白 28 张；春夏秋冬梅兰竹菊 8 张花牌。</td></tr>
        <tr><td>四人</td><td>你与三名 AI；每家 13 张，庄家 14 张。庄家按座次轮换，圈风固定东风；吃只吃上家，碰杠可来自任意家。</td></tr>
        <tr><td>花牌</td><td>摸到花牌自动补花，每张 1 番，不计入 8 番起和；本作不提供打出花牌。</td></tr>
        <tr><td>胡牌</td><td>四面子一将；七对、十三幺、全不靠等特殊牌型按国标 81 番识别。吃、碰、明杠、暗杠、补杠；杠后补摸；牌墙摸完荒局。</td></tr>
        <tr><td>番名</td><td>完整 81 番；界面把四风会/小四风会显示为“大四喜/小四喜”，把抢杠和显示为“抢杠胡”，单调将显示为“单钓将”，番值不变。</td></tr>
        <tr><td>抢杠胡</td><td>只可抢补杠，不可抢暗杠、明杠；抢杠和按国标 8 番计。</td></tr>
        <tr><td>一炮多响</td><td>多家同时胡时均成立；点炮者包付：每个赢家各得 3×底分（24）+ 番，点炮者分别向每个赢家支付这笔全额，其余两家不付。</td></tr>
        <tr><td>单响/自摸</td><td>按国标：自摸三家各付 8+番；点炮时赢家得 3×8+番，点炮者付 8+番、另两家各付 8 分底分。底分为 8 分。</td></tr>
        <tr><td>计分</td><td>完整国标 81 番表，取 8 番起和；花牌另计。分数只用于本局结算，不设目标分、不累计。</td></tr>
        <tr><td>AI</td><td>会胡、碰杠、吃、补花与基础舍牌；不读取其他玩家暗牌。</td></tr>
      </table>
      <p class="rule-note">本作使用 MIT 许可的 miaoda MCR 规则/分析库（见 README 与 THIRD_PARTY_LICENSES.md）；一炮多响与多赢家结算是外层补充层，不在原库的单赢家解析内。</p>
      <div class="modal-actions"><button type="button" class="btn" data-modal-action="close">知道了</button></div></div>`;
  }
  function openRules() { showModal(rulesHtml(), 'rules', { closable: true }); }

  // ── 顶栏、座位、牌河、手牌 ───────────────────────────────────────────────
  function renderTopbar() {
    if (!engine) return;
    const info = `第 <b>${engine.handNo}</b> 局<span class="mj-divider"></span><span class="mj-wind">东风圈</span><span class="mj-divider"></span><span>庄 <span class="mj-dealer">${esc(engine.displayName(engine.dealerId))}</span></span>`;
    ui.roundInfo.innerHTML = info;
    ui.resultBtn.hidden = !engine.result;
  }
  function seatHtml(id) {
    const st = engine.state;
    const v = engine.view('you');
    const player = st.players[id];
    const name = engine.displayName(id);
    const handCount = v.otherHandCounts[id] || 0;
    const melds = v.melds[id] || [];
    const flowers = v.otherFlowerCounts[id] || 0;
    const isDealer = engine.dealerId === id;
    const active = st.phase === 'claim' ? st.claimWindow && st.claimWindow.sourcePlayerId === id : st.activePlayerId === id && st.phase !== 'finished';
    const wind = engine.getSeatWind(id);
    const open = melds.map((meld) => meldHtml(meld)).join('') + (flowers ? `<span class="mj-flower-count">花 ×${flowers}</span>` : '');
    return `<div class="seat-main"><span class="avatar">${esc(name.slice(0, 1))}</span><div class="seat-text"><span class="seat-name">${esc(name)}${isDealer ? ' <span class="seat-mark">庄</span>' : ''}</span><span class="seat-meta">${POS[id]} · ${wind} · 手牌 ${handCount} 张</span></div></div>${open ? `<div class="seat-open">${open}</div>` : ''}`;
  }
  function renderSeats() {
    const map = { right: ui.seatRight, top: ui.seatTop, left: ui.seatLeft };
    const st = engine.state;
    for (const id of ['right', 'top', 'left']) {
      const el = map[id];
      if (!el) continue;
      el.innerHTML = seatHtml(id);
      const active = st.phase === 'claim' ? st.claimWindow && st.claimWindow.sourcePlayerId === id : st.activePlayerId === id && st.phase !== 'finished';
      el.classList.toggle('turn', active);
    }
  }
  function renderRivers() {
    const st = engine.state;
    const order = ['you', 'right', 'top', 'left'];
    ui.riverBoard.innerHTML = order.map((id) => {
      const river = state.rivers[id] || [];
      const source = st.claimWindow && st.claimWindow.sourcePlayerId === id;
      return `<div class="mj-river${source ? ' source' : ''}"><div class="mj-river-head"><b>${esc(shortLabel(id))}</b><span>${esc(engine.displayName(id))} · ${river.length} 张</span></div><div class="mj-river-tiles">${river.length ? river.map((face) => tileHtml(face)).join('') : '<span class="mj-river-empty">·</span>'}</div></div>`;
    }).join('');
  }
  function canSelectTile() {
    return !!engine && state.screen === 'game' && !state.modalKind && engine.state.phase === 'discard' && engine.state.activePlayerId === 'you';
  }
  function renderHand() {
    if (!engine) return;
    const v = engine.view('you');
    const allow = canSelectTile();
    const tiles = v.ownHand.map((tile) => {
      const selected = state.selectedTileId === tile.id;
      const drawn = v.lastDrawnTileId === tile.id;
      const body = `<span class="tile-rank">${esc(faceMeta(tile.face).rank)}</span><span class="tile-main">${esc(faceMeta(tile.face).main)}</span><span class="tile-foot">${esc(faceMeta(tile.face).foot)}</span>`;
      return `<button type="button" class="mj-tile ${faceMeta(tile.face).cls}${selected ? ' selected' : ''}${drawn ? ' drawn' : ''}" data-tile-id="${esc(tile.id)}" data-face="${esc(tile.face)}" aria-label="${esc(faceMeta(tile.face).label)}" aria-pressed="${selected}" draggable="false">${body}</button>`;
    }).join('');
    ui.hand.innerHTML = tiles;
    ui.hand.classList.toggle('locked', !allow);
  }
  function renderMyStrip() {
    const v = engine.view('you');
    const melds = v.melds.you || [];
    const flowers = v.ownFlowers || [];
    const parts = melds.map((meld) => `<span class="my-group"><span class="my-group-label">${esc(meldLabel(meld).replace('暗杠', '暗杠'))}</span>${meldHtml(meld)}</span>`);
    if (flowers.length) parts.push(`<span class="my-group"><span class="my-group-label">花</span>${flowers.map((tile) => tileHtml(tile.face)).join('')}</span>`);
    ui.myStrip.innerHTML = parts.join('');
  }
  function claimTileFace() {
    const st = engine.state;
    const cw = st.claimWindow;
    if (!cw) return '';
    if (cw.kind === 'discard') {
      const tile = st.discardPile.find((t) => t.id === cw.tileId);
      return tile ? tile.face : '';
    }
    const tile = st.hands[cw.sourcePlayerId].find((t) => t.id === cw.tileId);
    return tile ? tile.face : '';
  }
  function currentClaimWindow() { return engine.state.claimWindow; }
  function humanClaimState() {
    if (!engine || engine.state.phase !== 'claim') return null;
    const cw = engine.state.claimWindow;
    if (!cw || cw.sourcePlayerId === 'you') return null;
    if (Object.prototype.hasOwnProperty.call(cw.responses, 'you')) return null;
    const legal = engine.legal('you');
    if (!legal || !legal.canPassClaim) return null;
    return { legal, claimWindow: cw, view: engine.view('you') };
  }
  function renderPrompt() {
    if (!engine) return;
    const st = engine.state;
    let text = '';
    if (st.phase === 'finished') text = '本局结束。';
    else if (st.phase === 'claim') {
      const cw = st.claimWindow;
      if (cw && cw.sourcePlayerId !== 'you' && !Object.prototype.hasOwnProperty.call(cw.responses, 'you')) text = '有人在等你回应。';
      else text = '等待其他家回应…';
    } else if (st.activePlayerId === 'you') {
      if (st.phase === 'draw') text = '轮到你摸牌。';
      else if (st.phase === 'replacement') text = '轮到你补摸。';
      else if (st.phase === 'flower') text = '补花中…';
      else if (st.phase === 'discard') {
        const legal = engine.legal('you');
        text = legal && legal.selfDrawAnalysis ? '可以胡牌，也可以继续打。' : '轮到你出牌。';
      }
    } else {
      text = `等待 ${esc(engine.displayName(st.activePlayerId))}…`;
    }
    ui.playerPrompt.innerHTML = text;
    const active = st.phase === 'claim' ? st.claimWindow && st.claimWindow.sourcePlayerId : (st.phase === 'finished' ? null : st.activePlayerId);
    let turn = '';
    if (st.phase === 'finished') turn = '终局';
    else if (st.phase === 'claim') turn = '等回应';
    else if (active) turn = `${engine.getSeatWind(active)} · ${engine.displayName(active)}`;
    ui.turnChip.textContent = turn;
    ui.turnChip.classList.toggle('warn', active === 'you' && st.phase !== 'claim');
  }
  function renderActionBar() {
    if (!engine) return;
    const st = engine.state;
    const v = engine.view('you');
    const legal = v.legalActions;
    let html = '';
    if (state.modalKind || st.phase === 'finished') { ui.actionBar.innerHTML = ''; return; }
    if (st.phase === 'claim') { ui.actionBar.innerHTML = ''; return; }
    if (st.activePlayerId !== 'you') { ui.actionBar.innerHTML = ''; return; }
    if (st.phase === 'draw' && legal.canDraw) html += '<button type="button" class="btn btn-primary" data-action="draw">摸牌</button>';
    if (st.phase === 'replacement' && legal.canDrawReplacement) html += '<button type="button" class="btn btn-primary" data-action="draw-replacement">补摸</button>';
    if (st.phase === 'flower') html = '';
    if (st.phase === 'discard') {
      if (legal.selfDrawAnalysis) html += '<button type="button" class="btn btn-primary" data-action="self-draw">胡</button>';
      if (legal.concealedKongOptions.length) html += '<button type="button" class="btn" data-action="concealed-kong">暗杠</button>';
      if (legal.addedKongOptions.length) html += '<button type="button" class="btn" data-action="added-kong">补杠</button>';
      html += '<button type="button" class="btn btn-ghost" data-action="hint">提示</button>';
      html += `<button type="button" class="btn btn-primary" data-action="discard"${state.selectedTileId ? '' : ' disabled'}>出牌</button>`;
    }
    ui.actionBar.innerHTML = html;
  }
  function renderOwnInfo() {
    if (!engine) return;
    const st = engine.state;
    const ownCount = engine.view('you').ownHand.length;
    ui.playerCount.textContent = `${ownCount} 张`;
    const wind = engine.getSeatWind('you');
    const dealer = engine.dealerId === 'you';
    ui.myWind.textContent = `${wind}${dealer ? ' · 庄' : ''}`;
    ui.playerDock.classList.toggle('my-turn', st.activePlayerId === 'you' && st.phase !== 'finished');
    const v = engine.view('you');
    const last = v.lastDrawnTileId;
    if (state.selectedTileId && !v.ownHand.some((t) => t.id === state.selectedTileId)) state.selectedTileId = null;
  }
  function render() {
    if (!engine || state.screen !== 'game') return;
    renderTopbar();
    const view = engine.view('you');
    ui.wallCount.textContent = view.wallCount;
    renderSeats();
    renderRivers();
    renderHand();
    renderMyStrip();
    renderOwnInfo();
    renderPrompt();
    renderActionBar();
    ui.resultBtn.hidden = !engine.result;
  }

  // ── 记录/事件 ───────────────────────────────────────────────────────────
  function pushHistory(entry) {
    state.history.push(entry);
  }
  function addRiver(playerId, face) {
    if (!state.rivers[playerId]) state.rivers[playerId] = [];
    state.rivers[playerId].push(face);
  }
  function removeRiver(playerId, tileId) {
    const river = state.rivers[playerId];
    if (!river) return;
    const face = faceOfTileId(tileId);
    const index = river.lastIndexOf(face);
    if (index >= 0) river.splice(index, 1);
  }
  function meldText(kind, exposure) {
    if (kind === 'chow') return '吃';
    if (kind === 'pung') return '碰';
    if (kind === 'kong') return exposure === 'concealed' ? '暗杠' : '杠';
    return '副露';
  }
  function processEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'tile-drawn':
          if (ev.playerId === 'you') pushHistory({ playerId: ev.playerId, kind: 'draw', text: '摸牌', tiles: [faceOfTileId(ev.tileId)] });
          else pushHistory({ playerId: ev.playerId, kind: 'draw', text: '摸牌', tiles: [] });
          break;
        case 'tile-discarded': {
          const face = faceOfTileId(ev.tileId);
          addRiver(ev.playerId, face);
          pushHistory({ playerId: ev.playerId, kind: 'discard', text: '打出', tiles: [face] });
          break;
        }
        case 'flower-replaced':
          pushHistory({ playerId: ev.playerId, kind: 'flower', text: '补花', tiles: ev.flowerTileId ? [faceOfTileId(ev.flowerTileId)] : [] });
          break;
        case 'flower-discarded':
          pushHistory({ playerId: ev.playerId, kind: 'discard', text: '打出花牌', tiles: [faceOfTileId(ev.tileId)] });
          addRiver(ev.playerId, faceOfTileId(ev.tileId));
          break;
        case 'meld-declared':
          pushHistory({ playerId: ev.playerId, kind: 'meld', text: meldText(ev.kind, ev.exposure), tiles: ev.tileIds.map(faceOfTileId) });
          break;
        case 'claim-resolved':
          if (ev.claim !== 'none' && ev.kind === 'discard') removeRiver(ev.sourcePlayerId, ev.tileId);
          break;
        case 'hand-won':
        case 'hand-drawn':
          break;
        default:
          break;
      }
    }
  }
  function logResult() {
    if (!engine || !engine.result || state.resultLogged) return;
    const r = engine.result;
    if (r.kind === 'draw') {
      pushHistory({ playerId: null, kind: 'draw', text: '荒局', tiles: [] });
      state.resultLogged = true;
      return;
    }
    for (const win of r.winners) {
      const tag = win.winMethod === 'self-draw' ? '自摸' : (hasFan(win.analysis, '抢杠和') ? '抢杠胡' : '胡牌');
      pushHistory({ playerId: win.playerId, kind: 'win', text: r.multi ? `${tag}（一炮多响）` : tag, tiles: r.winningTileFace ? [r.winningTileFace] : [] });
    }
    state.resultLogged = true;
  }
  function playResultSfx() {
    if (!engine || !engine.result) return;
    if (engine.result.kind === 'win' && engine.result.winners.some((w) => w.playerId === 'you')) sfx('roundWin');
    else sfx('roundLose');
  }
  function playActionSfx(action) {
    if (!action) return;
    if (action.type === 'draw' || action.type === 'draw-replacement') return;
    if (action.type === 'discard') { sfx('select'); return; }
    if (action.type === 'pass-claim') { sfx('pass'); return; }
    if (action.type === 'declare-concealed-kong' || action.type === 'declare-added-kong') { sfx('bomb'); return; }
    if (action.type === 'replace-flower') { sfx('click'); return; }
  }

  // ── 动作与 AI ───────────────────────────────────────────────────────────
  function clearTimer() { if (state.aiTimer != null) { clearTimeout(state.aiTimer); state.aiTimer = null; } }
  function schedule(ms) {
    clearTimer();
    if (!engine || state.screen !== 'game' || state.modalKind || engine.state.phase === 'finished') return;
    state.aiTimer = setTimeout(tick, ms == null ? (FAST ? 12 : 430) : ms);
  }
  function doAction(action, opts) {
    opts = opts || {};
    if (!engine) return false;
    const wasResult = !!engine.result;
    const res = engine.apply(action);
    if (!res.ok) {
      sfx('invalid');
      if (!opts.silent) toast('这一步做不了：' + (res.rejection && res.rejection.message ? res.rejection.message : '无效操作'));
      schedule(500);
      return false;
    }
    state.selectedTileId = null;
    state.claimOptions = [];
    state.claimWindowKind = null;
    processEvents(res.events || []);
    if (!wasResult && engine.result) {
      logResult();
      playResultSfx();
    } else {
      playActionSfx(action);
    }
    render();
    maybeOpenResult();
    schedule();
    return true;
  }
  function autoFlower() {
    if (!engine || engine.state.phase !== 'flower') return;
    const id = engine.state.activePlayerId;
    const legal = engine.legal(id);
    if (legal && legal.canReplaceFlower) {
      if (doAction({ type: 'replace-flower', playerId: id }, { silent: true })) sfx('click');
    } else {
      schedule(500);
    }
  }
  function tick() {
    state.aiTimer = null;
    if (!engine || state.modalKind || state.screen !== 'game') return;
    const st = engine.state;
    if (st.phase === 'finished') { maybeOpenResult(); return; }
    if (st.phase === 'flower') { autoFlower(); return; }
    if (st.phase === 'claim') {
      const hc = humanClaimState();
      if (hc) {
        if (hc.legal.claimOptions.length) { openClaimModal(); return; }
        doAction({ type: 'pass-claim', playerId: 'you' }, { silent: true });
        return;
      }
      for (const id of engine.order) {
        if (id === 'you') continue;
        const v = engine.view(id);
        if (!v || v.phase !== 'claim' || !v.legalActions.canPassClaim) continue;
        const act = engine.aiAction(id);
        if (act) { doAction(act, { silent: true }); return; }
      }
      return;
    }
    if (st.activePlayerId === 'you') return;
    const act = engine.aiAction(st.activePlayerId);
    if (act) doAction(act, { silent: true });
    else schedule(600);
  }
  function openClaimModal() {
    const hc = humanClaimState();
    if (!hc) return;
    const { legal, claimWindow, view } = hc;
    const source = engine.displayName(claimWindow.sourcePlayerId);
    const tileFace = claimTileFace();
    const ownFaceById = Object.fromEntries(view.ownHand.map((t) => [t.id, t.face]));
    const type = claimWindow.kind === 'added-kong' ? '抢杠胡' : '要牌';
    const title = claimWindow.kind === 'added-kong' ? `${esc(source)} 补杠 ${esc(faceLabel(tileFace))}` : `${esc(source)} 打出 ${esc(faceLabel(tileFace))}`;
    const optionsHtml = legal.claimOptions.map((option, index) => {
      let label = '';
      let tiles = '';
      if (option.kind === 'win') {
        label = claimWindow.kind === 'added-kong' ? '抢杠胡' : '胡';
        tiles = tileHtml(tileFace);
      } else {
        label = option.kind === 'kong' ? '杠' : option.kind === 'pung' ? '碰' : '吃';
        const handFaces = option.handTileIds.map((id) => ownFaceById[id]).filter(Boolean);
        tiles = handFaces.map((face) => tileHtml(face)).join('') + tileHtml(tileFace);
      }
      const extra = option.kind === 'win' && option.analysis ? `<span class="mj-points-hint">${option.analysis.total} 番</span>` : '';
      return `<button type="button" class="claim-option" data-claim-index="${index}"><span class="claim-label">${label}</span><span class="claim-tiles">${tiles}</span>${extra}</button>`;
    }).join('');
    const html = `<div class="modal mj-claim-modal" role="dialog" aria-modal="true" aria-labelledby="claimTitle"><div class="modal-kicker">${esc(type)}</div><h2 id="claimTitle">${title}</h2>
      <p class="mj-claim-lead">你可以选择要牌，或者<b>过</b>。多家同时要胡时，一炮多响按点炮者包付结算。</p>
      <div class="mj-claim-options">${optionsHtml}<button type="button" class="claim-option pass" data-modal-action="pass-claim"><span class="claim-label">过</span></button></div>
      <p class="rule-note">吃只吃上家；碰、杠可来自任意家。胡牌优先级最高。</p></div>`;
    state.claimOptions = clone(legal.claimOptions);
    state.claimWindowKind = claimWindow.kind;
    showModal(html, 'claim', { closable: false });
  }
  function submitClaim(index) {
    const option = state.claimOptions[index];
    if (!option) return;
    const cwKind = state.claimWindowKind;
    hideModal();
    const action = cwKind === 'added-kong'
      ? { type: 'claim-added-kong-win', playerId: 'you', option }
      : { type: 'claim-discard', playerId: 'you', option };
    doAction(action, { silent: true });
  }
  function passClaim() {
    hideModal();
    doAction({ type: 'pass-claim', playerId: 'you' }, { silent: true });
  }
  function openKongModal(kind) {
    const legal = engine.legal('you');
    const options = kind === 'concealed' ? legal.concealedKongOptions : legal.addedKongOptions;
    if (!options || !options.length) return;
    const ownById = Object.fromEntries(engine.view('you').ownHand.map((t) => [t.id, t.face]));
    const html = `<div class="modal mj-kong-modal">${closeButton()}<div class="modal-kicker">${kind === 'concealed' ? '暗杠' : '补杠'}</div><h2>选择要杠的牌</h2><div class="mj-kong-list">${options.map((option, index) => {
      const faces = kind === 'concealed' ? option.tileIds.map((id) => ownById[id]).filter(Boolean) : [ownById[option.tileId]].filter(Boolean);
      return `<button type="button" class="kong-option" data-kong-index="${index}">${faces.map((face) => tileHtml(face)).join('')}</button>`;
    }).join('')}</div><div class="modal-actions"><button type="button" class="btn" data-modal-action="close">取消</button></div></div>`;
    state.kongKind = kind;
    state.kongOptions = clone(options);
    showModal(html, 'kong', { closable: true });
  }
  function submitKong(index) {
    const option = state.kongOptions[index];
    if (!option) return;
    const kind = state.kongKind;
    hideModal();
    if (kind === 'concealed') doAction({ type: 'declare-concealed-kong', playerId: 'you', tileIds: [...option.tileIds] }, { silent: true });
    else doAction({ type: 'declare-added-kong', playerId: 'you', meldIndex: option.meldIndex, tileId: option.tileId }, { silent: true });
  }
  function discardSelected() {
    if (!state.selectedTileId) return;
    const tileId = state.selectedTileId;
    state.selectedTileId = null;
    doAction({ type: 'discard', playerId: 'you', tileId }, { silent: true });
  }
  function selfDraw() { doAction({ type: 'declare-self-draw', playerId: 'you' }, { silent: true }); }
  function hint() {
    if (!engine) return;
    const legal = engine.legal('you');
    if (!legal || engine.state.phase !== 'discard') return;
    try {
      const advice = window.MahjongEngine.createMcrPlayerAdvice(engine.view('you'));
      const cand = advice && advice.ok && advice.advice.discardCandidates && advice.advice.discardCandidates[0];
      if (cand && legal.discardTileIds.includes(cand.tileId)) {
        state.selectedTileId = cand.tileId;
        sfx('hint');
        renderHand();
        renderActionBar();
        toast(`提示：打出 ${faceLabel(faceOfTileId(cand.tileId))}`);
        return;
      }
    } catch (err) { /* 忽略 */ }
    toast('暂时没有可用的出牌提示。');
  }

  // ── 开桌与下一局 ────────────────────────────────────────────────────────
  function pickNames() {
    let pool = AI_NAME_POOL.filter((name) => !state.previousAINames.includes(name));
    if (pool.length < 3) pool = [...AI_NAME_POOL];
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const chosen = shuffled.slice(0, 3);
    state.previousAINames = chosen;
    return { you: '你', right: chosen[0], top: chosen[1], left: chosen[2] };
  }
  function resetHandState() {
    state.history = [];
    state.rivers = { you: [], right: [], top: [], left: [] };
    state.selectedTileId = null;
    state.claimOptions = [];
    state.claimWindowKind = null;
    state.kongKind = null;
    state.kongOptions = [];
    state.historyTab = 'all';
    state.historyReturn = null;
    state.resultDismissed = false;
    state.resultLogged = false;
    clearTimer();
  }
  function startNewMatch() {
    clearTimer();
    hideModal();
    resetHandState();
    const names = pickNames();
    const seedBase = SEED_PARAM && /^\d+$/.test(SEED_PARAM) ? Number(SEED_PARAM) : (Date.now() & 0xffffffff) >>> 0;
    engine = window.MahjongApp.createEngine(window.MahjongEngine, { names, seedBase });
    engine.startMatch();
    state.screen = 'game';
    ui.startScreen.hidden = true;
    ui.gameScreen.hidden = false;
    if (sound) { try { sound.startMatchMusic(); } catch (err) { /* ignore */ } }
    sfx('deal');
    render();
    schedule(350);
  }
  function nextHand() {
    if (!engine) return;
    hideModal();
    resetHandState();
    engine.nextHand();
    sfx('deal');
    render();
    schedule(350);
  }
  function openNewGameConfirm() {
    const html = `<div class="modal confirm-modal">${closeButton()}<div class="modal-kicker">重开</div><h2>重开整场？</h2><p>当前这局与分数不会保留，会重新发牌、重新分庄家。</p><div class="modal-actions"><button type="button" class="btn" data-modal-action="close">取消</button><button type="button" class="btn btn-primary" data-modal-action="confirm-new-match">重开</button></div></div>`;
    showModal(html, 'confirm', { closable: true });
  }

  // ── 事件绑定 ────────────────────────────────────────────────────────────
  ui.startBtn.addEventListener('click', () => { if (state.screen === 'start') startNewMatch(); });
  ui.startRulesBtn.addEventListener('click', openRules);
  ui.rulesBtn.addEventListener('click', openRules);
  ui.historyBtn.addEventListener('click', () => openHistory('game'));
  ui.resultBtn.addEventListener('click', openResult);
  ui.newGameBtn.addEventListener('click', openNewGameConfirm);
  ui.actionBar.addEventListener('click', (ev) => {
    const button = ev.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'draw' && engine) doAction({ type: 'draw', playerId: 'you' });
    else if (action === 'draw-replacement') doAction({ type: 'draw-replacement', playerId: 'you' });
    else if (action === 'self-draw') selfDraw();
    else if (action === 'concealed-kong') openKongModal('concealed');
    else if (action === 'added-kong') openKongModal('added');
    else if (action === 'hint') hint();
    else if (action === 'discard') discardSelected();
  });
  ui.hand.addEventListener('click', (ev) => {
    const button = ev.target.closest('.mj-tile');
    if (!button || !canSelectTile()) return;
    const id = button.dataset.tileId;
    if (!id) return;
    state.selectedTileId = state.selectedTileId === id ? null : id;
    sfx(state.selectedTileId ? 'select' : 'deselect');
    renderHand();
    renderActionBar();
  });
  ui.modalLayer.addEventListener('click', (ev) => {
    if (ev.target === ui.modalLayer && state.modalClosable && state.modalKind !== 'claim') { closeModal(); return; }
    const claimButton = ev.target.closest('[data-claim-index]');
    if (claimButton) { submitClaim(Number(claimButton.dataset.claimIndex)); return; }
    const kongButton = ev.target.closest('[data-kong-index]');
    if (kongButton) { submitKong(Number(kongButton.dataset.kongIndex)); return; }
    const tab = ev.target.closest('[data-history-tab]');
    if (tab) {
      state.historyTab = tab.dataset.historyTab;
      showModal(historyHtml(), 'history', { closable: true });
      return;
    }
    const actionButton = ev.target.closest('[data-modal-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.modalAction;
    if (action === 'close') closeModal();
    else if (action === 'next-hand') nextHand();
    else if (action === 'open-history') openHistory('result');
    else if (action === 'pass-claim') passClaim();
    else if (action === 'confirm-new-match') startNewMatch();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.modalKind && state.modalClosable && state.modalKind !== 'claim') closeModal();
  });
  ui.soundBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ui.soundPanel.hidden) openSoundPanel(); else closeSoundPanel();
  });
  ui.soundPanel.addEventListener('click', (ev) => ev.stopPropagation());
  document.addEventListener('click', () => { if (ui.soundPanel && !ui.soundPanel.hidden) closeSoundPanel(); });
  ui.musicToggle.addEventListener('click', () => {
    if (!sound) return;
    sound.setMusicEnabled(!sound.musicEnabled);
    updateSoundUI();
    sfx('click');
  });
  ui.sfxToggle.addEventListener('click', () => {
    if (!sound) return;
    sound.setSfxEnabled(!sound.sfxEnabled);
    updateSoundUI();
    sfx('click');
  });
  window.addEventListener('resize', () => { if (engine && state.screen === 'game') renderHand(); });

  initSound();
  ui.startScreen.hidden = false;
  ui.gameScreen.hidden = true;
})();
