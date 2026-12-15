/* 狼人殺 4 人版：介面層。所有畫面由 Game 狀態（S.phase）決定。 */
(function () {
  'use strict';
  const G = window.Game;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const IMG = { '狼人': 'img/wolf.webp', '女巫': 'img/witch.webp', '平民': 'img/villager.webp' };
  const AURA = { '狼人': 'aura-wolf', '女巫': 'aura-witch', '平民': 'aura-vill' };

  let S = null;                       // 遊戲狀態（null = 設定畫面）
  let names = ['', '', '', ''];
  let sel = null;                     // 目前選取的目標（暫存，不屬於遊戲狀態）
  let wChoice = null;                 // 女巫選項：none / antidote / poison
  let talkSel = null;                 // 發言選項：0-3 為預設句，4 為「其他」
  let talkText = '';                  // 「其他」輸入的內容

  // ───────── 共用片段 ─────────
  function handoff(eyebrow, player, lead, btn, act, extra) {
    return `
      <section class="panel center">
        <p class="eyebrow">${esc(eyebrow)}</p>
        <h2>請 <em>${esc(player.name)}</em> 單獨看螢幕</h2>
        <p class="lede">${lead}</p>
        ${extra || ''}
        <button class="btn primary block" data-act="${act}" type="button">${esc(btn)}</button>
      </section>`;
  }

  // 今天的公開發言紀錄
  function chatHtml() {
    const items = (S.chat || []).filter(m => m.round === S.round);
    if (!items.length) return '';
    return `<div class="chat" role="log" aria-label="今天的發言">${items.map(m => {
      const p = G.byId(S, m.id);
      return `<div class="msg"><b>${esc(p ? p.name : '？')}${m.tie ? '<i>平票再發言</i>' : ''}</b><p>${esc(m.text)}</p></div>`;
    }).join('')}</div>`;
  }

  function targetList(list, attr, danger) {
    return `<div class="picks">${list.map(p => `
      <button class="pick${danger ? ' danger' : ''}" data-act="${attr}" data-id="${p.id}" aria-pressed="${sel === p.id}" type="button">
        <span class="no">${p.id}</span><span class="txt">${esc(p.name)}</span>
      </button>`).join('')}</div>`;
  }

  // ───────── 各畫面 ─────────
  function vSetup() {
    return `
      <section class="panel">
        <img class="sigil" src="img/back.webp" alt="">
        <p class="eyebrow center" style="text-align:center">狼人 1　女巫 1　平民 2</p>
        <h2 style="text-align:center">入夜之前，先報上名字</h2>
        <p class="lede" style="text-align:center">四人輪流使用同一個螢幕。輪到誰，只有那個人看畫面。</p>
        <form id="nameForm" class="fields" autocomplete="off">
          ${[1, 2, 3, 4].map(i => `
            <label class="field">玩家${i}<input id="name${i}" maxlength="8" placeholder="玩家${i}" value="${esc(names[i - 1])}"></label>`).join('')}
          <button class="btn primary block" type="submit">開始遊戲</button>
        </form>
      </section>`;
  }

  function vRoleHand() {
    const p = G.currentRolePlayer(S);
    return handoff('分配身分', p, '看身分時，其他人請轉頭或閉眼。', `我是 ${p.name}，看我的牌`, 'role-show');
  }

  const ROLE_TIP = {
    '狼人': '夜晚睜眼，指定擊殺一名玩家。白天要藏好身分。',
    '女巫': '擁有解藥和毒藥各一瓶，夜晚可選擇一項使用，首夜可自救。',
    '平民': '沒有特殊能力，白天靠發言與投票找出狼人。'
  };

  function vRoleShow() {
    const p = G.currentRolePlayer(S);
    if (Scene.ok) {
      return `
      <section class="panel center">
        <p class="eyebrow">${esc(p.name)} 的身分</p>
        <h2 id="roleName">你是誰？</h2>
        <p class="tip" id="roleTip">只有你能看到。準備好就召喚你的身分。</p>
        <button class="btn block" id="revealBtn" data-act="role-reveal" type="button">召喚身分</button>
        <button class="btn primary block" id="hideBtn" data-act="role-done" type="button" disabled>記住了，隱藏畫面</button>
      </section>`;
    }
    return `
      <section class="panel center">
        <p class="eyebrow">${esc(p.name)} 的牌</p>
        <button class="flip ${AURA[p.role]}" id="flip" type="button" aria-label="點擊翻牌">
          <span class="flip-in">
            <span class="face cover"><img src="img/back.webp" alt="牌背"></span>
            <span class="face role"><img src="${IMG[p.role]}" alt="${p.role}牌"></span>
          </span>
        </button>
        <p class="role-name" id="roleName" aria-live="polite">點擊卡牌翻開</p>
        <button class="btn primary block" id="hideBtn" data-act="role-done" type="button" disabled>記住了，隱藏畫面</button>
      </section>`;
  }

  function vWolfHand() {
    const w = G.wolfPlayer(S);
    return handoff(`第 ${S.round} 夜`, w, '天黑請閉眼。狼人睜眼，其他人閉眼。', `我是 ${w.name}，睜眼`, 'wolf-enter');
  }

  function vWolf() {
    return `
      <section class="panel">
        <p class="eyebrow">第 ${S.round} 夜 · 狼人</p>
        <h2>今晚要擊殺誰？</h2>
        ${targetList(G.wolfTargets(S), 'wolf-pick', true)}
        <button class="btn primary block" data-act="wolf-confirm" type="button" ${sel ? '' : 'disabled'}>確認擊殺</button>
      </section>`;
  }

  function vWitchHand() {
    const w = G.witchPlayer(S);
    return handoff(`第 ${S.round} 夜`, w, '女巫睜眼，其他人閉眼。', `我是 ${w.name}，睜眼`, 'witch-enter');
  }

  function vWitch() {
    const i = G.witchInfo(S);
    const selfHit = i.killed.id === i.witch.id;
    const opt = (v, no, label, sub, disabled, danger) => `
      <button class="pick${danger ? ' danger' : ''}" data-act="witch-choice" data-v="${v}" aria-pressed="${wChoice === v}" type="button" ${disabled ? 'disabled' : ''}>
        <span class="no">${no}</span><span class="txt">${label}<small>${sub}</small></span>
      </button>`;
    const ready = wChoice === 'none' || wChoice === 'antidote' || (wChoice === 'poison' && sel);
    return `
      <section class="panel">
        <p class="eyebrow">第 ${S.round} 夜 · 女巫</p>
        <h2>今晚被狼人擊殺的是 <em>${esc(i.killed.name)}</em></h2>
        ${selfHit ? '<p class="muted">被刀的是你自己，可以使用解藥自救。</p>' : ''}
        <div class="picks">
          ${opt('none', '0', '不使用任何藥', '讓夜晚照常結束', false)}
          ${opt('antidote', '1', `使用解藥救 ${esc(i.killed.name)}`, i.canAntidote ? '解藥剩 1 瓶' : '解藥已用完', !i.canAntidote)}
          ${opt('poison', '2', '使用毒藥', i.canPoison ? '毒藥剩 1 瓶' : '毒藥已用完', !i.canPoison, true)}
        </div>
        <p class="muted">每晚只能使用一瓶。</p>
        ${wChoice === 'poison' ? `<h2 style="font-size:1.2rem">要毒殺誰？</h2>${targetList(i.poisonTargets, 'witch-target', true)}` : ''}
        <button class="btn primary block" data-act="witch-confirm" type="button" ${ready ? '' : 'disabled'}>操作完成</button>
      </section>`;
  }

  function vDawn() {
    const d = S.ctx.deaths.map(id => G.byId(S, id).name);
    return `
      <section class="panel center">
        <p class="eyebrow">第 ${S.round} 天</p>
        <h2>天亮了</h2>
        ${d.length
          ? `<p class="death dark">昨晚死亡的玩家：${d.map(esc).join('、')}</p>`
          : '<p class="death calm">昨晚是平安夜，沒有人死亡。</p>'}
        <p class="muted">存活：${G.alive(S).map(p => esc(p.name)).join('、')}</p>
        <button class="btn primary block" data-act="dawn-next" type="button">繼續</button>
      </section>`;
  }

  function vTalk() {
    const c = S.ctx;
    const p = G.byId(S, c.speakers[c.si]);
    const bars = `<div class="turn" style="width:100%" aria-hidden="true">${c.speakers.map((_, k) => `<i class="${k < c.si ? 'done' : k === c.si ? 'now' : ''}"></i>`).join('')}</div>`;
    const eyebrow = c.tieIds ? '平票者再次發言' : '白天發言';
    if ((c.tstage || 'hand') === 'hand') {
      return `
      <section class="panel center">
        <p class="eyebrow">${eyebrow}</p>
        <h2>輪到 <em>${esc(p.name)}</em> 發言</h2>
        ${bars}
        ${chatHtml()}
        <p class="lede">請 ${esc(p.name)} 拿好裝置，選擇要說的話。其他人先不要偷看選項。</p>
        <button class="btn primary block" data-act="talk-compose" type="button">我是 ${esc(p.name)}，開始發言</button>
      </section>`;
    }
    const opts = G.talkOptions(S, p.id);
    const ready = talkSel !== null && (talkSel < 4 || talkText.trim().length > 0);
    return `
      <section class="panel">
        <p class="eyebrow">${eyebrow} · ${esc(p.name)}</p>
        <h2>你要說什麼？</h2>
        ${bars}
        ${chatHtml()}
        <div class="picks">
          ${opts.map((t, k) => `
            <button class="pick say" data-act="talk-pick" data-id="${k}" aria-pressed="${talkSel === k}" type="button">
              <span class="no">${k + 1}</span><span class="txt">${esc(t)}</span>
            </button>`).join('')}
          <button class="pick say" data-act="talk-pick" data-id="4" aria-pressed="${talkSel === 4}" type="button">
            <span class="no">5</span><span class="txt">其他<small>自己輸入想說的話</small></span>
          </button>
        </div>
        ${talkSel === 4 ? `<label class="field-area" for="talkText">你的發言（最多 60 字）
          <textarea id="talkText" maxlength="60" rows="3" placeholder="例如：我昨晚聽到一點動靜，覺得…">${esc(talkText)}</textarea></label>` : ''}
        <button class="btn primary block" id="talkSay" data-act="talk-say" type="button" ${ready ? '' : 'disabled'}>送出發言</button>
      </section>`;
  }

  function vVoteHand() {
    const v = G.currentVoter(S);
    return handoff(S.ctx.isTie ? '重新投票' : '投票', v, '秘密投票，其他人請轉頭。', `我是 ${v.name}，開始投票`, 'vote-enter', chatHtml());
  }

  function vVote() {
    const v = G.currentVoter(S);
    return `
      <section class="panel">
        <p class="eyebrow">${esc(v.name)} 的一票（${S.ctx.vi + 1} / ${S.ctx.voters.length}）</p>
        <h2>要投給誰？</h2>
        ${chatHtml()}
        ${targetList(G.voteOptions(S), 'vote-pick', false)}
        <div class="picks"><button class="pick" data-act="vote-pick" data-id="0" aria-pressed="${sel === 0}" type="button">
          <span class="no">棄</span><span class="txt">棄票<small>不投給任何人</small></span></button></div>
        <button class="btn primary block" data-act="vote-confirm" type="button" ${sel !== null ? '' : 'disabled'}>確認投票</button>
      </section>`;
  }

  function vResult() {
    const c = S.ctx;
    const name = id => { if (id === 0) return '棄票'; const p = G.byId(S, id); return p ? esc(p.name) : '？'; };
    const most = Math.max(1, ...Object.values(c.tally));
    let msg;
    if (c.outcome === 'out') msg = `<p class="death dark">${name(c.out)} 被投票淘汰了。</p>`;
    else if (c.outcome === 'none') msg = '<p class="death calm">所有人都棄票，本輪無人出局。</p>';
    else if (c.outcome === 'tie') msg = '<p class="death calm">平票！平票玩家再次發言後重新投票。</p>';
    else msg = '<p class="death calm">再次平票，本輪無人出局。</p>';
    const btn = c.outcome === 'tie' ? '平票者再次發言' : '繼續';
    return `
      <section class="panel">
        <p class="eyebrow">投票結果</p>
        ${msg}
        <ul class="ballots">${Object.entries(c.votes).map(([v, t]) => `<li><span>${name(+v)}</span><span>→ ${name(t)}</span></li>`).join('')}</ul>
        ${Object.values(c.votes).filter(t => t === 0).length ? `<p class="muted">棄票：${Object.values(c.votes).filter(t => t === 0).length} 人</p>` : ''}
        <div class="bars">${Object.entries(c.tally).map(([id, n]) => `
          <div class="bar"><b>${name(+id)}</b><span><i style="width:${Math.round(n / most * 100)}%"></i></span><em>${n} 票</em></div>`).join('')}</div>
        <button class="btn primary block" data-act="result-next" type="button">${btn}</button>
      </section>`;
  }

  function vEnd() {
    const good = S.winner === G.GOOD_WIN;
    return `
      <section class="panel center">
        <p class="eyebrow">遊戲結束</p>
        <p class="banner ${good ? 'good' : 'evil'}">${S.winner}獲勝</p>
        <p class="lede">${good ? '狼人已全數淘汰。' : '狼人數量追平了好人。'}</p>
        <div class="reveal">${S.players.map(p => `
          <div class="mini ${p.alive ? '' : 'dead'}"><img src="${IMG[p.role]}" alt="${p.role}"><b>${esc(p.name)}</b><small>${p.role} · ${p.alive ? '存活' : '死亡'}</small></div>`).join('')}</div>
        <div class="row">
          <button class="btn primary block" data-act="again" type="button">再玩一局（沿用名稱）</button>
          <button class="btn block" data-act="rename" type="button">更換玩家名稱</button>
        </div>
      </section>`;
  }

  const VIEWS = {
    'role-hand': vRoleHand, 'role-show': vRoleShow,
    'night-wolf-hand': vWolfHand, 'night-wolf': vWolf,
    'night-witch-hand': vWitchHand, 'night-witch': vWitch,
    'dawn': vDawn, 'talk': vTalk,
    'vote-hand': vVoteHand, 'vote': vVote, 'vote-result': vResult, 'end': vEnd
  };

  const MOOD = {
    'night-wolf-hand': 'night', 'night-wolf': 'night', 'night-witch-hand': 'night', 'night-witch': 'night',
    'role-hand': 'night', 'role-show': 'night', 'dawn': 'day', 'talk': 'day', 'vote-hand': 'day', 'vote': 'day', 'vote-result': 'blood'
  };

  // ───────── 繪製 ─────────
  function render() {
    try {
      draw();
    } catch (err) {
      console.error(err);
      try {
        S = null; sceneFor = null; sel = null; wChoice = null;
        draw();
        notice('畫面發生錯誤，已回到設定頁，請重新開始。');
      } catch (err2) {
        fatal();
      }
    }
    save();
  }

  function fatal() {
    $('#stage').innerHTML = '<section class="panel center"><h2>發生錯誤</h2><p class="lede">請重新載入頁面。</p><button class="btn primary block" id="reloadBtn" type="button">重新載入</button></section>';
    const b = $('#reloadBtn');
    if (b) b.addEventListener('click', () => location.reload());
  }

  let toastTimer = 0;
  function notice(msg) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 5000);
  }

  // ───────── 存檔（重新整理或意外中斷後可續玩） ─────────
  const SAVE_KEY = 'ww4p-save-v2', FX_KEY = 'ww4p-3d';
  function save() {
    try {
      if (S && S.phase !== 'end') localStorage.setItem(SAVE_KEY, JSON.stringify({ names, S }));
      else localStorage.removeItem(SAVE_KEY);
    } catch (_) { /* 無法存檔時照常遊玩 */ }
  }
  function validState(s) {
    return !!(s && Array.isArray(s.players) && s.players.length === 4 &&
      s.players.every(p => p && typeof p.name === 'string' && typeof p.id === 'number' && typeof p.alive === 'boolean' && [G.WOLF, G.WITCH, G.VILL].includes(p.role)) &&
      typeof s.phase === 'string' && VIEWS[s.phase] && s.ctx && typeof s.ctx === 'object' && typeof s.round === 'number');
  }
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (d && Array.isArray(d.names) && validState(d.S)) return d;
    } catch (_) { /* 存檔毀損就忽略 */ }
    return null;
  }

  function draw() {
    $('#stage').innerHTML = S ? VIEWS[S.phase]() : vSetup();
    document.body.dataset.mood = S ? (S.phase === 'end' ? (S.winner === G.GOOD_WIN ? 'day' : 'blood') : MOOD[S.phase] || 'night') : 'night';
    syncScene();
    window.scrollTo(0, 0);
    const ch = document.querySelector('#stage .chat');
    if (ch) ch.scrollTop = ch.scrollHeight;
  }

  // ───────── 3D 場景同步 ─────────
  const Scene = window.Scene3D;
  let sceneFor = null;                // 場景目前代表的牌局（S 或 'setup'）

  function sceneDesc() {
    if (!S) return { mood: 'night', shot: 'wide' };
    const c = S.ctx;
    const d = { mood: MOOD[S.phase] || 'night', shot: 'wide', ring: {}, alive: S.players.map(p => p.alive), reveal: [], cheer: [] };
    switch (S.phase) {
      case 'role-hand': d.ring[S.idx] = 'gold'; break;
      case 'role-show': d.shot = { focus: S.idx }; break;
      case 'night-wolf': if (sel) d.ring[sel - 1] = 'red'; break;
      case 'night-witch': {
        const i = G.witchInfo(S);
        d.ring[i.killed.id - 1] = wChoice === 'antidote' ? 'green' : 'red';
        if (wChoice === 'poison' && sel) d.ring[sel - 1] = 'violet';
        break;
      }
      case 'talk': {
        const id = c.speakers[c.si];
        d.ring[id - 1] = 'gold'; d.speak = id - 1;
        d.shot = (c.tstage || 'hand') === 'compose' ? { focus: id - 1, loose: true } : 'wide';
        break;
      }
      case 'vote': if (sel) d.ring[sel - 1] = 'gold'; break;
      case 'end': {
        const goodWin = S.winner === G.GOOD_WIN;
        d.revealAll = true;
        d.mood = goodWin ? 'gold' : 'blood';
        d.cheer = S.players.filter(p => p.alive && (p.role === G.WOLF) !== goodWin).map(p => p.id - 1);
        break;
      }
    }
    if (S.phase === 'talk' || S.phase === 'vote-hand' || S.phase === 'vote' || S.phase === 'vote-result') {
      d.say = {};
      (S.chat || []).forEach(m => { if (m.round === S.round) d.say[m.id - 1] = m.text; });
    }
    return d;
  }

  function syncScene() {
    if (!Scene.ok) return;
    const key = S || 'setup';
    if (sceneFor !== key) {
      sceneFor = key;
      if (S) Scene.setPlayers(S.players.map(p => p.name), S.players.map(p => p.role));
      else Scene.setPlayers([1, 2, 3, 4].map(i => names[i - 1] || '玩家' + i), null);
    }
    Scene.apply(sceneDesc());
  }

  let lastGo = 0;
  let busy = false;
  // 動作交給後端判斷，所以是非同步的；請求進行中不接受新的點擊
  async function go(fn) {
    if (busy) return;
    busy = true;
    const stage = $('#stage');
    stage.classList.add('busy');
    try {
      await fn();
    } catch (err) {
      console.error(err);
      notice((err && err.message) || '操作失敗，請再試一次。');
    } finally {
      busy = false;
      stage.classList.remove('busy');
    }
    sel = null; wChoice = null; talkSel = null; talkText = ''; lastGo = performance.now();
    render();
  }

  // ───────── 事件 ─────────
  $('#stage').addEventListener('click', e => {
    const flip = e.target.closest('#flip');
    if (flip) {
      if (!flip.classList.contains('on')) {
        flip.classList.add('on');
        $('#roleName').textContent = G.currentRolePlayer(S).role;
        $('#hideBtn').disabled = false;
      }
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const a = el.dataset.act;
    const selecting = a === 'wolf-pick' || a === 'vote-pick' || a === 'witch-choice' || a === 'witch-target' || a === 'talk-pick';
    if (!selecting && performance.now() - lastGo < 450) return;   // 連點會誤跳到下一個人的私密畫面
    if (el.dataset.act === 'role-reveal') {
      const p = G.currentRolePlayer(S);
      Scene.reveal(S.idx);
      $('#roleName').innerHTML = `你是 <em>${p.role}</em>`;
      $('#roleTip').textContent = ROLE_TIP[p.role];
      el.disabled = true;
      $('#hideBtn').disabled = false;
      return;
    }
    const id = el.dataset.id ? +el.dataset.id : null;
    switch (el.dataset.act) {
      case 'role-show': return go(() => G.roleShow(S));
      case 'role-done': return go(() => G.roleDone(S));
      case 'wolf-enter': return go(() => G.wolfEnter(S));
      case 'wolf-pick': case 'vote-pick': sel = id; return render2();
      case 'wolf-confirm': { const t = sel; return go(() => G.wolfConfirm(S, t)); }
      case 'witch-enter': return go(() => G.witchEnter(S));
      case 'witch-choice': wChoice = el.dataset.v; sel = null; return render2();
      case 'witch-target': sel = id; return render2();
      case 'witch-confirm': { const c = wChoice, t = sel; return go(() => G.witchConfirm(S, c, t)); }
      case 'dawn-next': return go(() => G.dawnNext(S));
      case 'talk-compose': return go(() => G.talkCompose(S));
      case 'talk-pick': {
        talkSel = id; render2();
        const ta = $('#talkText');
        if (ta) ta.focus({ preventScroll: true });
        return;
      }
      case 'talk-say': {
        const pid = S.ctx.speakers[S.ctx.si];
        const text = talkSel === 4 ? talkText : (G.talkOptions(S, pid)[talkSel] || '');
        return go(() => G.say(S, text));
      }
      case 'vote-enter': return go(() => G.voteEnter(S));
      case 'vote-confirm': { const t = sel; return go(() => G.voteCast(S, t)); }
      case 'result-next': return go(() => G.resultNext(S));
      case 'again': names = S.players.map(p => p.name); return go(async () => { S = await G.create(names); });
      case 'rename': names = S.players.map(p => p.name); return go(() => { S = null; });
    }
  });

  // 選取時保留捲動位置，不跳回頁首
  function render2() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  $('#stage').addEventListener('input', e => {
    if (e.target.id !== 'talkText') return;
    talkText = e.target.value;
    const b = $('#talkSay');
    if (b) b.disabled = !talkText.trim();
  });

  $('#stage').addEventListener('submit', e => {
    if (e.target.id !== 'nameForm') return;
    e.preventDefault();
    const raw = [1, 2, 3, 4].map(i => $('#name' + i).value.trim() || '玩家' + i);
    names = raw.map((n, i) => raw.indexOf(n) === i ? n : n + (i + 1));   // 重名時加編號，避免混淆
    go(async () => { S = await G.create(names); });
  });

  const dlg = $('#rules');
  $('#rulesBtn').addEventListener('click', () => { try { dlg.showModal(); } catch (_) { dlg.setAttribute('open', ''); } });
  $('#rulesClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  // ───────── 3D 開關 / 重開 / 隱私保護 ─────────
  const fxBtn = $('#fxBtn'), winEl = $('#win');
  const fxPref = () => { try { return localStorage.getItem(FX_KEY) !== 'off'; } catch (_) { return true; } };
  const fxSet = on => { try { localStorage.setItem(FX_KEY, on ? 'on' : 'off'); } catch (_) { /* 略過 */ } };
  function fxLabel() {
    const on = !!Scene.ok;
    fxBtn.textContent = on ? '3D 開' : '3D 關';
    fxBtn.setAttribute('aria-pressed', String(on));
  }
  Scene.onDisable = reason => {
    winEl.classList.add('off');
    fxLabel();
    if (reason !== 'user') notice('3D 場景已自動關閉以保持流暢，遊戲照常進行。');
    render();
  };
  fxBtn.addEventListener('click', () => {
    if (Scene.ok) {
      fxSet(false);
      Scene.disable();
    } else {
      winEl.classList.remove('off');
      if (Scene.enable()) { fxSet(true); sceneFor = null; fxLabel(); render(); }
      else { winEl.classList.add('off'); fxLabel(); notice('這個裝置無法使用 3D。'); }
    }
  });

  let resetArm = 0;
  const resetBtn = $('#resetBtn');
  resetBtn.addEventListener('click', () => {
    if (!resetArm) {
      resetBtn.textContent = '確定重開？';
      resetArm = setTimeout(() => { resetArm = 0; resetBtn.textContent = '重開'; }, 3000);
      return;
    }
    clearTimeout(resetArm); resetArm = 0; resetBtn.textContent = '重開';
    S = null; sel = null; wChoice = null; render();
  });

  // 切到別的 App 或分頁時，立刻把私密畫面蓋掉
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && S && (S.phase === 'role-show' || S.phase === 'night-wolf' || S.phase === 'night-witch' || S.phase === 'vote' || (S.phase === 'talk' && S.ctx.tstage === 'compose'))) render();
  });

  // 全域錯誤：不讓整頁無聲當掉
  window.addEventListener('error', e => { console.error(e.error || e.message); notice('發生錯誤，牌局已保留；若畫面異常請重新整理。'); });
  window.addEventListener('unhandledrejection', e => { console.error(e.reason); });

  // ───────── 啟動 ─────────
  if (!(fxPref() && Scene.init(winEl))) winEl.classList.add('off');
  fxLabel();
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ S, names }));
  // 連線到後端：Render 免費方案休眠後第一次要等 30–60 秒，期間顯示等待畫面
  function waitPanel(title, body, retry) {
    $('#stage').innerHTML = `
      <section class="panel center">
        <p class="eyebrow">連線中</p>
        <h2>${title}</h2>
        <p class="lede">${body}</p>
        ${retry ? '<button class="btn primary block" id="retryBtn" type="button">重新連線</button>' : ''}
      </section>`;
    const b = $('#retryBtn');
    if (b) b.addEventListener('click', () => boot());
  }
  async function connect() {
    waitPanel('正在連線到伺服器…', '請稍候。');
    const slow = setTimeout(() => waitPanel('伺服器正在喚醒中…', '免費主機休眠後第一次連線約需 30–60 秒，之後就會很快。'), 2500);
    try {
      await G.warmup();
      return true;
    } catch (err) {
      waitPanel('連不上伺服器', '請確認網路連線，稍後再試一次。你的牌局會保留。', true);
      return false;
    } finally {
      clearTimeout(slow);
    }
  }
  let booting = false;
  const boot = async d => {
    if (booting) return;
    booting = true;
    try {
      if (!(await connect())) return;
      const saved = (d && d.names && validState(d.S)) ? d : load();
      if (saved) {
        names = saved.names; S = saved.S;
        try { await G.sync(S); } catch (err) { S = null; notice('上一局無法還原，已回到設定頁。'); }
      }
      render();
    } finally {
      booting = false;
    }
  };
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
})();
