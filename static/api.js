/* 狼人殺 4 人版：前端與 Python 後端的連線層。
 * 對外維持原本 window.Game 的介面：讀取用的函式同步回傳（資料來自後端回傳的 state.view），
 * 會改變牌局的函式則改為非同步，呼叫後端並把結果寫回同一個 state 物件。
 * 規則本身一行都不在這裡，全部在後端 engine.py。 */
(function (root) {
  'use strict';

  const WOLF = '狼人', WITCH = '女巫', VILL = '平民';
  const GOOD_WIN = '正義陣營', EVIL_WIN = '邪惡陣營';

  // 前後端分開部署時，在 index.html 的 <meta name="api-base" content="https://你的服務.onrender.com"> 填網址
  const meta = document.querySelector('meta[name="api-base"]');
  const BASE = ((meta && meta.content) || '').replace(/\/+$/, '');

  class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function req(method, path, body, opt) {
    const o = Object.assign({ timeout: 15000, retries: 2 }, opt);
    let lastErr;
    for (let attempt = 0; attempt <= o.retries; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), o.timeout);
      try {
        const res = await fetch(BASE + path, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
          signal: ctl.signal,
          cache: 'no-store'
        });
        clearTimeout(timer);
        let data = null;
        try { data = await res.json(); } catch (_) { /* 非 JSON（例如主機剛啟動的錯誤頁） */ }
        if (res.ok && data) return data;
        if (res.status >= 500 && attempt < o.retries) { lastErr = new ApiError('伺服器忙碌中', res.status); await sleep(600 * (attempt + 1)); continue; }
        throw new ApiError((data && data.error) || '伺服器沒有回應，請稍後再試。', res.status);
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof ApiError) throw err;
        lastErr = new ApiError('連線失敗，請檢查網路後再試一次。', 0);
        if (attempt < o.retries) await sleep(600 * (attempt + 1));
      }
    }
    throw lastErr;
  }

  // 後端回傳的新狀態寫回同一個物件，介面層持有的參照不會失效
  function replace(S, next) {
    Object.keys(S).forEach(k => { delete S[k]; });
    Object.assign(S, next);
    return S;
  }
  const strip = S => { const o = Object.assign({}, S); delete o.view; return o; };

  async function act(S, action, args) {
    const d = await req('POST', '/api/action', { state: strip(S), action, args: args || {} });
    return replace(S, d.state);
  }

  const byId = (S, id) => S.players.find(p => p.id === id) || null;
  const list = (S, ids) => (ids || []).map(id => byId(S, id));

  const Game = {
    WOLF, WITCH, VILL, GOOD_WIN, EVIL_WIN,

    // ───── 連線 ─────
    // 喚醒主機：Render 免費方案休眠後，第一次連線可能要等 30–60 秒
    warmup() { return req('GET', '/api/health', null, { timeout: 90000, retries: 0 }); },
    async create(names) { return (await req('POST', '/api/new', { names })).state; },
    async sync(S) {
      const d = await req('POST', '/api/view', { state: strip(S) });
      return replace(S, d.state);
    },

    // ───── 讀取（同步，資料來自後端算好的 state.view） ─────
    byId,
    alive: S => S.players.filter(p => p.alive),
    currentRolePlayer: S => S.players[S.idx],
    wolfPlayer: S => byId(S, S.view.wolfId),
    wolfTargets: S => list(S, S.view.wolfTargets),
    witchPlayer: S => byId(S, S.view.witchId),
    witchInfo(S) {
      const w = S.view.witch;
      return {
        witch: byId(S, w.id), killed: byId(S, w.killed),
        canAntidote: w.canAntidote, canPoison: w.canPoison, poisonTargets: list(S, w.poisonTargets)
      };
    },
    currentVoter: S => byId(S, S.view.voter),
    voteOptions: S => list(S, S.view.voteOptions),
    talkOptions: (S, pid) => (S.view.talkPid === pid ? S.view.talkOptions : []),

    // ───── 動作（非同步，交給後端判斷） ─────
    roleShow: S => act(S, 'role_show'),
    roleDone: S => act(S, 'role_done'),
    wolfEnter: S => act(S, 'wolf_enter'),
    wolfConfirm: (S, target) => act(S, 'wolf_confirm', { target }),
    witchEnter: S => act(S, 'witch_enter'),
    witchConfirm: (S, choice, target) => act(S, 'witch_confirm', { choice, target }),
    dawnNext: S => act(S, 'dawn_next'),
    talkCompose: S => act(S, 'talk_compose'),
    say: (S, text) => act(S, 'say', { text }),
    voteEnter: S => act(S, 'vote_enter'),
    voteCast: (S, target) => act(S, 'vote_cast', { target }),
    resultNext: S => act(S, 'result_next')
  };

  root.Game = Game;
  root.ApiError = ApiError;
})(window);
