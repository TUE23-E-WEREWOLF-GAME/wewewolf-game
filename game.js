/* 狼人殺 4 人版：遊戲邏輯（由 werewolf_4p.py 翻譯，不含任何 DOM）
 * 與 Python 版的差異：女巫首夜可以自救（已移除首夜不能自救的限制）。
 */
(function (root) {
  'use strict';

  const WOLF = '狼人', WITCH = '女巫', VILL = '平民';
  const GOOD_WIN = '正義陣營', EVIL_WIN = '邪惡陣營';

  function shuffle(arr, rnd) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ───── A. 初始化 ─────
  function create(names, rnd) {
    rnd = rnd || Math.random;
    const roles = shuffle([WOLF, WITCH, VILL, VILL], rnd);
    return {
      players: names.map((n, i) => ({ id: i + 1, name: n, role: roles[i], alive: true })),
      antidote: true,
      poison: true,
      round: 0,
      chat: [],
      phase: 'role-hand',
      idx: 0,
      ctx: {},
      winner: null
    };
  }

  // ───── B. 狀態查詢 ─────
  const byId = (S, id) => S.players.find(p => p.id === id) || null;
  const alive = S => S.players.filter(p => p.alive);
  const aliveRole = (S, r) => alive(S).filter(p => p.role === r);
  const countWolves = S => aliveRole(S, WOLF).length;
  const countGood = S => alive(S).length - countWolves(S);

  // ───── E. 勝負判定 ─────
  function checkWinner(S) {
    const w = countWolves(S), g = countGood(S);
    if (w === 0) return GOOD_WIN;
    if (w >= g) return EVIL_WIN;
    return null;
  }

  function finish(S, winner) {
    S.winner = winner;
    S.phase = 'end';
  }

  // ───── 身分顯示 ─────
  function currentRolePlayer(S) { return S.players[S.idx]; }
  function roleShow(S) { S.phase = 'role-show'; }
  function roleDone(S) {
    if (S.idx < S.players.length - 1) {
      S.idx++;
      S.phase = 'role-hand';
    } else {
      startNight(S);
    }
  }

  // ───── C. 夜晚流程 ─────
  function startNight(S) {
    S.round++;
    S.ctx = {};
    S.phase = 'night-wolf-hand';
  }

  function wolfPlayer(S) { return aliveRole(S, WOLF)[0]; }
  function wolfTargets(S) {
    const w = wolfPlayer(S);
    return alive(S).filter(p => p.id !== w.id);
  }
  function wolfEnter(S) { S.phase = 'night-wolf'; }

  function wolfConfirm(S, targetId) {
    if (!wolfTargets(S).some(p => p.id === targetId)) throw new Error('invalid wolf target');
    S.ctx.killed = targetId;
    if (aliveRole(S, WITCH).length === 0) {
      resolveNight(S, false, null);
    } else {
      S.phase = 'night-witch-hand';
    }
  }

  function witchPlayer(S) { return aliveRole(S, WITCH)[0]; }
  function witchEnter(S) { S.phase = 'night-witch'; }

  // 女巫首夜可以自救：只要解藥還在，就能對任何被刀的人（含自己）使用
  function witchInfo(S) {
    const witch = witchPlayer(S);
    return {
      witch,
      killed: byId(S, S.ctx.killed),
      canAntidote: S.antidote,
      canPoison: S.poison,
      poisonTargets: alive(S).filter(p => p.id !== witch.id)
    };
  }

  // choice: 'none' | 'antidote' | 'poison'（同一夜只能用一瓶）
  function witchConfirm(S, choice, targetId) {
    const info = witchInfo(S);
    let saved = false, poisoned = null;
    if (choice === 'antidote') {
      if (!info.canAntidote) throw new Error('no antidote');
      S.antidote = false;
      saved = true;
    } else if (choice === 'poison') {
      if (!info.canPoison) throw new Error('no poison');
      if (!info.poisonTargets.some(p => p.id === targetId)) throw new Error('invalid poison target');
      S.poison = false;
      poisoned = targetId;
    } else if (choice !== 'none') {
      throw new Error('invalid choice');
    }
    resolveNight(S, saved, poisoned);
  }

  function resolveNight(S, saved, poisonedId) {
    const deaths = [];
    if (S.ctx.killed != null && !saved) deaths.push(S.ctx.killed);
    if (poisonedId != null && !deaths.includes(poisonedId)) deaths.push(poisonedId);
    deaths.forEach(id => { byId(S, id).alive = false; });
    S.ctx.deaths = deaths;
    S.phase = 'dawn';
  }

  // ───── D. 白天流程 ─────
  function dawnNext(S) {
    const w = checkWinner(S);
    if (w) return finish(S, w);
    S.ctx.speakers = alive(S).map(p => p.id);
    S.ctx.si = 0;
    S.ctx.tieIds = null;
    S.ctx.tstage = 'hand';
    S.phase = 'talk';
  }

  function talkNext(S) {
    S.ctx.si++;
    S.ctx.tstage = 'hand';
    if (S.ctx.si >= S.ctx.speakers.length) {
      if (S.ctx.tieIds) voteStart(S, S.ctx.tieIds, true);
      else voteStart(S, alive(S).map(p => p.id), false);
    }
  }

  // ───── 發言：先交接裝置（hand），再由發言者私下選句子（compose），送出後公開 ─────
  function talkCompose(S) { S.ctx.tstage = 'compose'; }

  function say(S, text) {
    const id = S.ctx.speakers[S.ctx.si];
    const t = Array.from(String(text == null ? '' : text).replace(/\s+/g, ' ').trim()).slice(0, 60).join('');
    if (!t) throw new Error('empty statement');
    (S.chat = S.chat || []).push({ round: S.round, id, text: t, tie: !!S.ctx.tieIds });
    talkNext(S);
  }

  // 依角色與局勢產生 4 個可直接點選的發言（發言不一定是真話：狼人可以假扮）
  function talkOptions(S, id) {
    const me = byId(S, id), role = me.role;
    const others = alive(S).filter(p => p.id !== id);
    const pick = k => others[(S.round * 3 + id + k) % others.length];
    const tied = S.ctx.tieIds ? S.ctx.tieIds.filter(x => x !== id).map(x => byId(S, x)) : null;
    const dead = (S.ctx.deaths || []).map(i => byId(S, i).name);
    const lastNight = dead.length ? '昨晚' + dead.join('、') + '死了' : '昨晚是平安夜';
    const potion = () => {
      if (S.antidote && S.poison) return '我是女巫，解藥和毒藥都還在手上。';
      if (!S.antidote && S.poison) return '我是女巫，解藥已經用掉了，毒藥還在手上。';
      if (S.antidote && !S.poison) return '我是女巫，毒藥已經用掉了，解藥還在手上。';
      return '我是女巫，解藥和毒藥都已經用完了。';
    };
    if (tied) {
      return [
        '我是好人，請大家不要投我。',
        role === WITCH ? potion() : role === WOLF ? '我是平民，投我只會讓狼人得利，請再想想。' : '我是平民，沒有任何特殊能力，請相信我。',
        tied.length ? '我覺得' + tied[0].name + '比我更可疑，請大家投他。' : '請大家再想一想，不要冤枉好人。',
        '我尊重大家的決定，但請想清楚再投。'
      ];
    }
    if (role === WOLF) {
      return [
        '我是平民，沒有特殊能力，只能靠大家的發言找出狼人。',
        lastNight + '，我是好人，請大家一起找出真正的狼人。',
        '我覺得' + pick(0).name + '有點可疑，請說說你的身分。',
        '我是女巫！我手上還有藥，請大家相信我。'
      ];
    }
    if (role === WITCH) {
      return [
        potion(),
        '我是平民，沒有特殊能力。',
        '我是好人，但現在先不透露身分，請大家看發言找狼人。',
        '我懷疑' + pick(1).name + '，請大家多注意他。'
      ];
    }
    return [
      '我是平民，沒有任何特殊能力，會認真聽大家的發言。',
      dead.length ? lastNight + '，女巫如果還在，請站出來說明有沒有用藥。' : '昨晚是平安夜，應該是女巫用了解藥，請女巫表明身分。',
      '我懷疑' + pick(0).name + '，請你說說自己的身分。',
      '我沒有任何線索，這輪想棄票，不想冤枉好人。'
    ];
  }

  function voteStart(S, candidateIds, isTie) {
    S.ctx.vCands = candidateIds.slice();
    S.ctx.voters = alive(S).map(p => p.id);
    S.ctx.votes = {};
    S.ctx.vi = 0;
    S.ctx.isTie = !!isTie;
    S.phase = 'vote-hand';
  }

  const currentVoter = S => byId(S, S.ctx.voters[S.ctx.vi]);
  function voteEnter(S) { S.phase = 'vote'; }
  function voteOptions(S) {
    const v = currentVoter(S);
    return S.ctx.vCands.filter(id => id !== v.id).map(id => byId(S, id));
  }

  function countVotes(votes) {
    const tally = {};
    Object.values(votes).forEach(t => { if (t) tally[t] = (tally[t] || 0) + 1; });   // 0 = 棄票，不計票
    const vals = Object.values(tally);
    if (!vals.length) return { tally, top: [] };
    const max = Math.max(...vals);
    const top = Object.keys(tally).filter(k => tally[k] === max).map(Number);
    return { tally, top };
  }

  function voteCast(S, targetId) {
    if (targetId !== 0 && !voteOptions(S).some(p => p.id === targetId)) throw new Error('invalid vote');   // 0 = 棄票
    S.ctx.votes[currentVoter(S).id] = targetId;
    S.ctx.vi++;
    if (S.ctx.vi < S.ctx.voters.length) {
      S.phase = 'vote-hand';
      return;
    }
    const { tally, top } = countVotes(S.ctx.votes);
    S.ctx.tally = tally;
    S.ctx.top = top;
    if (top.length === 0) {
      S.ctx.outcome = 'none';         // 全員棄票：本輪無人出局
    } else if (top.length === 1) {
      byId(S, top[0]).alive = false;
      S.ctx.outcome = 'out';
      S.ctx.out = top[0];
    } else if (!S.ctx.isTie) {
      S.ctx.outcome = 'tie';          // 平票：僅平票者再發言並重新投票
    } else {
      S.ctx.outcome = 'tie2';         // 再次平票：本輪無人出局
    }
    S.phase = 'vote-result';
  }

  function resultNext(S) {
    if (S.ctx.outcome === 'tie') {
      S.ctx.tieIds = S.ctx.top.slice();
      S.ctx.speakers = S.ctx.top.slice();
      S.ctx.si = 0;
      S.ctx.tstage = 'hand';
      S.phase = 'talk';
      return;
    }
    const w = checkWinner(S);
    if (w) return finish(S, w);
    startNight(S);
  }

  const Game = {
    WOLF, WITCH, VILL, GOOD_WIN, EVIL_WIN,
    create, byId, alive, aliveRole, countWolves, countGood, checkWinner,
    currentRolePlayer, roleShow, roleDone,
    startNight, wolfPlayer, wolfTargets, wolfEnter, wolfConfirm,
    witchPlayer, witchEnter, witchInfo, witchConfirm,
    dawnNext, talkNext, talkCompose, say, talkOptions, voteStart, currentVoter, voteEnter, voteOptions, voteCast, resultNext
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Game;
  else root.Game = Game;
})(typeof window !== 'undefined' ? window : globalThis);
