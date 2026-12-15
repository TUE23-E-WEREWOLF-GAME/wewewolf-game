"""狼人殺 4 人版：遊戲規則（純 Python，沒有任何外部依賴）。

角色：狼人 ×1、女巫 ×1、平民 ×2。
- 女巫有解藥、毒藥各一瓶，每晚只能用一瓶；首夜也可以自救。
- 白天依序發言、秘密投票（可以棄票），平票時只有平票者再發言並重新投票。
- 勝負：狼人全數出局 → 正義陣營獲勝；存活狼人數 >= 存活好人數 → 邪惡陣營獲勝。

遊戲狀態是純 JSON 結構（dict / list / int / str / bool / None）。
每個動作都是「舊狀態 + 動作 → 新狀態」的純函式，所以後端不需要記住任何牌局，
可以安全地跑在多個 worker 或會休眠的主機上。
"""
from __future__ import annotations

import copy
import random
from collections import Counter
from typing import Any

WOLF, WITCH, VILL = "狼人", "女巫", "平民"
GOOD_WIN, EVIL_WIN = "正義陣營", "邪惡陣營"
ROLES = [WOLF, WITCH, VILL, VILL]

PHASES = {
    "role-hand", "role-show",
    "night-wolf-hand", "night-wolf", "night-witch-hand", "night-witch",
    "dawn", "talk", "vote-hand", "vote", "vote-result", "end",
}
MAX_NAME_LEN = 8
MAX_SAY_LEN = 60
MAX_CHAT = 300

State = dict[str, Any]


class GameError(ValueError):
    """動作不合法或狀態毀損。訊息會直接回傳給前端顯示。"""


# ───────────────────────── 建立與驗證 ─────────────────────────
def clean_names(names: Any) -> list[str]:
    if not isinstance(names, list) or len(names) != 4:
        raise GameError("需要 4 位玩家的名稱")
    out: list[str] = []
    for i, raw in enumerate(names, start=1):
        name = " ".join(str(raw if raw is not None else "").split())
        name = "".join(list(name)[:MAX_NAME_LEN]) or f"玩家{i}"
        out.append(name)
    # 重名時加上編號，避免混淆
    result = []
    for i, name in enumerate(out):
        result.append(name if out.index(name) == i else f"{name}{i + 1}")
    return result


def create(names: Any, rng: random.Random | None = None) -> State:
    rng = rng or random.SystemRandom()
    roles = ROLES[:]
    rng.shuffle(roles)
    state: State = {
        "players": [
            {"id": i + 1, "name": n, "role": roles[i], "alive": True}
            for i, n in enumerate(clean_names(names))
        ],
        "antidote": True,
        "poison": True,
        "round": 0,
        "chat": [],
        "phase": "role-hand",
        "idx": 0,
        "ctx": {},
        "winner": None,
    }
    return state


def validate_state(s: Any) -> None:
    """前端會把狀態送回來；先確認格式正確，避免被亂傳的資料弄出 500。"""
    if not isinstance(s, dict):
        raise GameError("狀態格式錯誤")
    players = s.get("players")
    if not isinstance(players, list) or len(players) != 4:
        raise GameError("玩家資料錯誤")
    for i, p in enumerate(players):
        if (not isinstance(p, dict) or type(p.get("id")) is not int or p["id"] != i + 1 or not isinstance(p.get("name"), str)
                or not isinstance(p.get("alive"), bool) or p.get("role") not in (WOLF, WITCH, VILL)):
            raise GameError("玩家資料錯誤")
    if Counter(p["role"] for p in players) != Counter(ROLES):
        raise GameError("角色配置錯誤")
    if s.get("phase") not in PHASES:
        raise GameError("遊戲階段錯誤")
    if type(s.get("idx")) is not int or not 0 <= s["idx"] <= 3:
        raise GameError("狀態錯誤")
    if type(s.get("round")) is not int or s["round"] < 0:
        raise GameError("狀態錯誤")
    if not isinstance(s.get("antidote"), bool) or not isinstance(s.get("poison"), bool):
        raise GameError("狀態錯誤")
    if not isinstance(s.get("ctx"), dict):
        raise GameError("狀態錯誤")
    chat = s.setdefault("chat", [])
    if not isinstance(chat, list) or len(chat) > MAX_CHAT:
        raise GameError("發言紀錄錯誤")
    for m in chat:
        if (not isinstance(m, dict) or not isinstance(m.get("text"), str) or len(m["text"]) > MAX_SAY_LEN
                or not isinstance(m.get("round"), int) or m.get("id") not in (1, 2, 3, 4)):
            raise GameError("發言紀錄錯誤")
    s.setdefault("winner", None)


# ───────────────────────── 狀態查詢 ─────────────────────────
def by_id(s: State, pid: Any) -> dict | None:
    return next((p for p in s["players"] if p["id"] == pid), None)


def alive(s: State) -> list[dict]:
    return [p for p in s["players"] if p["alive"]]


def alive_role(s: State, role: str) -> list[dict]:
    return [p for p in alive(s) if p["role"] == role]


def count_wolves(s: State) -> int:
    return len(alive_role(s, WOLF))


def count_good(s: State) -> int:
    return len(alive(s)) - count_wolves(s)


def check_winner(s: State) -> str | None:
    wolves, good = count_wolves(s), count_good(s)
    if wolves == 0:
        return GOOD_WIN
    if wolves >= good:
        return EVIL_WIN
    return None


def _finish(s: State, winner: str) -> None:
    s["winner"] = winner
    s["phase"] = "end"


def _check_id(target: Any) -> None:
    """玩家編號必須是整數（JSON 的 true/false 在 Python 裡等於 1/0，要擋掉）。"""
    if type(target) is not int:
        raise GameError("目標格式錯誤")


def _need(s: State, phase: str) -> None:
    if s["phase"] != phase:
        raise GameError(f"現在不能執行這個動作（目前階段：{s['phase']}）")


# ───────────────────────── 身分顯示 ─────────────────────────
def role_show(s: State) -> None:
    _need(s, "role-hand")
    s["phase"] = "role-show"


def role_done(s: State) -> None:
    _need(s, "role-show")
    if s["idx"] < len(s["players"]) - 1:
        s["idx"] += 1
        s["phase"] = "role-hand"
    else:
        _start_night(s)


# ───────────────────────── 夜晚 ─────────────────────────
def _start_night(s: State) -> None:
    s["round"] += 1
    s["ctx"] = {}
    s["phase"] = "night-wolf-hand"


def wolf_targets(s: State) -> list[dict]:
    wolf = alive_role(s, WOLF)
    return [p for p in alive(s) if wolf and p["id"] != wolf[0]["id"]]


def wolf_enter(s: State) -> None:
    _need(s, "night-wolf-hand")
    s["phase"] = "night-wolf"


def wolf_confirm(s: State, target: Any) -> None:
    _need(s, "night-wolf")
    _check_id(target)
    if target not in [p["id"] for p in wolf_targets(s)]:
        raise GameError("不能選這個目標")
    s["ctx"]["killed"] = target
    if not alive_role(s, WITCH):
        _resolve_night(s, False, None)
    else:
        s["phase"] = "night-witch-hand"


def witch_enter(s: State) -> None:
    _need(s, "night-witch-hand")
    s["phase"] = "night-witch"


def witch_poison_targets(s: State) -> list[dict]:
    witch = alive_role(s, WITCH)[0]
    return [p for p in alive(s) if p["id"] != witch["id"]]


def witch_confirm(s: State, choice: Any, target: Any = None) -> None:
    """choice: none / antidote / poison。同一夜只能用一瓶。女巫首夜可以自救。"""
    _need(s, "night-witch")
    saved, poisoned = False, None
    if choice == "antidote":
        if not s["antidote"]:
            raise GameError("解藥已經用完了")
        s["antidote"] = False
        saved = True
    elif choice == "poison":
        if not s["poison"]:
            raise GameError("毒藥已經用完了")
        _check_id(target)
        if target not in [p["id"] for p in witch_poison_targets(s)]:
            raise GameError("不能毒這個目標")
        s["poison"] = False
        poisoned = target
    elif choice != "none":
        raise GameError("無效的選擇")
    _resolve_night(s, saved, poisoned)


def _resolve_night(s: State, saved: bool, poisoned: int | None) -> None:
    deaths: list[int] = []
    killed = s["ctx"].get("killed")
    if killed is not None and not saved:
        deaths.append(killed)
    if poisoned is not None and poisoned not in deaths:
        deaths.append(poisoned)
    for pid in deaths:
        by_id(s, pid)["alive"] = False
    s["ctx"]["deaths"] = deaths
    s["phase"] = "dawn"


# ───────────────────────── 白天：發言 ─────────────────────────
def dawn_next(s: State) -> None:
    _need(s, "dawn")
    winner = check_winner(s)
    if winner:
        return _finish(s, winner)
    s["ctx"].update(speakers=[p["id"] for p in alive(s)], si=0, tieIds=None, tstage="hand")
    s["phase"] = "talk"


def talk_compose(s: State) -> None:
    _need(s, "talk")
    if s["ctx"].get("tstage", "hand") != "hand":
        raise GameError("現在不能執行這個動作")
    s["ctx"]["tstage"] = "compose"


def say(s: State, text: Any) -> None:
    _need(s, "talk")
    if s["ctx"].get("tstage") != "compose":
        raise GameError("請先按「開始發言」")
    clean = "".join(list(" ".join(str(text if text is not None else "").split()))[:MAX_SAY_LEN])
    if not clean:
        raise GameError("發言不能是空的")
    speaker = s["ctx"]["speakers"][s["ctx"]["si"]]
    s.setdefault("chat", []).append(
        {"round": s["round"], "id": speaker, "text": clean, "tie": bool(s["ctx"].get("tieIds"))}
    )
    _talk_next(s)


def _talk_next(s: State) -> None:
    c = s["ctx"]
    c["si"] += 1
    c["tstage"] = "hand"
    if c["si"] >= len(c["speakers"]):
        if c.get("tieIds"):
            _vote_start(s, c["tieIds"], True)
        else:
            _vote_start(s, [p["id"] for p in alive(s)], False)


def talk_options(s: State, pid: int) -> list[str]:
    """依角色與局勢產生 4 個可直接點選的發言（發言不一定是真話，狼人可以假扮）。"""
    me = by_id(s, pid)
    role = me["role"]
    others = [p for p in alive(s) if p["id"] != pid]
    ctx = s["ctx"]

    def pick(k: int) -> dict:
        return others[(s["round"] * 3 + pid + k) % len(others)]

    tied = None
    if ctx.get("tieIds"):
        tied = [by_id(s, x) for x in ctx["tieIds"] if x != pid]
    dead = [by_id(s, i)["name"] for i in ctx.get("deaths", [])]
    last_night = ("昨晚" + "、".join(dead) + "死了") if dead else "昨晚是平安夜"

    def potion() -> str:
        if s["antidote"] and s["poison"]:
            return "我是女巫，解藥和毒藥都還在手上。"
        if not s["antidote"] and s["poison"]:
            return "我是女巫，解藥已經用掉了，毒藥還在手上。"
        if s["antidote"] and not s["poison"]:
            return "我是女巫，毒藥已經用掉了，解藥還在手上。"
        return "我是女巫，解藥和毒藥都已經用完了。"

    if tied is not None:
        if role == WITCH:
            second = potion()
        elif role == WOLF:
            second = "我是平民，投我只會讓狼人得利，請再想想。"
        else:
            second = "我是平民，沒有任何特殊能力，請相信我。"
        return [
            "我是好人，請大家不要投我。",
            second,
            f"我覺得{tied[0]['name']}比我更可疑，請大家投他。" if tied else "請大家再想一想，不要冤枉好人。",
            "我尊重大家的決定，但請想清楚再投。",
        ]
    if role == WOLF:
        return [
            "我是平民，沒有特殊能力，只能靠大家的發言找出狼人。",
            f"{last_night}，我是好人，請大家一起找出真正的狼人。",
            f"我覺得{pick(0)['name']}有點可疑，請說說你的身分。",
            "我是女巫！我手上還有藥，請大家相信我。",
        ]
    if role == WITCH:
        return [
            potion(),
            "我是平民，沒有特殊能力。",
            "我是好人，但現在先不透露身分，請大家看發言找狼人。",
            f"我懷疑{pick(1)['name']}，請大家多注意他。",
        ]
    return [
        "我是平民，沒有任何特殊能力，會認真聽大家的發言。",
        f"{last_night}，女巫如果還在，請站出來說明有沒有用藥。" if dead
        else "昨晚是平安夜，應該是女巫用了解藥，請女巫表明身分。",
        f"我懷疑{pick(0)['name']}，請你說說自己的身分。",
        "我沒有任何線索，這輪想棄票，不想冤枉好人。",
    ]


# ───────────────────────── 白天：投票 ─────────────────────────
def _vote_start(s: State, candidate_ids: list[int], is_tie: bool) -> None:
    s["ctx"].update(
        vCands=list(candidate_ids),
        voters=[p["id"] for p in alive(s)],
        votes={},
        vi=0,
        isTie=bool(is_tie),
    )
    s["phase"] = "vote-hand"


def current_voter(s: State) -> dict:
    return by_id(s, s["ctx"]["voters"][s["ctx"]["vi"]])


def vote_options(s: State) -> list[dict]:
    voter = current_voter(s)
    return [by_id(s, i) for i in s["ctx"]["vCands"] if i != voter["id"]]


def vote_enter(s: State) -> None:
    _need(s, "vote-hand")
    s["phase"] = "vote"


def count_votes(votes: dict) -> tuple[dict[str, int], list[int]]:
    """votes: {投票者id: 被投者id}，0 代表棄票（不計票）。JSON 的鍵一律是字串。"""
    tally: dict[str, int] = {}
    for target in votes.values():
        if target:
            tally[str(target)] = tally.get(str(target), 0) + 1
    if not tally:
        return tally, []
    top = max(tally.values())
    return tally, sorted(int(k) for k, n in tally.items() if n == top)


def vote_cast(s: State, target: Any) -> None:
    _need(s, "vote")
    _check_id(target)
    if target != 0 and target not in [p["id"] for p in vote_options(s)]:
        raise GameError("不能投這個人")
    c = s["ctx"]
    c["votes"][str(current_voter(s)["id"])] = target
    c["vi"] += 1
    if c["vi"] < len(c["voters"]):
        s["phase"] = "vote-hand"
        return
    tally, top = count_votes(c["votes"])
    c["tally"], c["top"] = tally, top
    if not top:
        c["outcome"] = "none"              # 全員棄票：本輪無人出局
    elif len(top) == 1:
        by_id(s, top[0])["alive"] = False
        c["outcome"], c["out"] = "out", top[0]
    elif not c["isTie"]:
        c["outcome"] = "tie"               # 平票：僅平票者再發言並重新投票
    else:
        c["outcome"] = "tie2"              # 再次平票：本輪無人出局
    s["phase"] = "vote-result"


def result_next(s: State) -> None:
    _need(s, "vote-result")
    c = s["ctx"]
    if c.get("outcome") == "tie":
        c.update(tieIds=list(c["top"]), speakers=list(c["top"]), si=0, tstage="hand")
        s["phase"] = "talk"
        return
    winner = check_winner(s)
    if winner:
        return _finish(s, winner)
    _start_night(s)


# ───────────────────────── 前端需要的衍生資料 ─────────────────────────
def view(s: State) -> dict:
    """依目前階段算出前端畫面要用的選項（規則都留在後端，前端只負責顯示）。"""
    phase = s["phase"]
    wolf, witch = alive_role(s, WOLF), alive_role(s, WITCH)
    v: dict[str, Any] = {
        "wolfId": wolf[0]["id"] if wolf else None,
        "witchId": witch[0]["id"] if witch else None,
        "wolfTargets": [], "witch": None, "voter": None, "voteOptions": [],
        "talkPid": None, "talkOptions": [],
    }
    if phase == "night-wolf" and wolf:
        v["wolfTargets"] = [p["id"] for p in wolf_targets(s)]
    if phase == "night-witch" and witch:
        v["witch"] = {
            "id": witch[0]["id"],
            "killed": s["ctx"].get("killed"),
            "canAntidote": s["antidote"],      # 女巫首夜也可以自救
            "canPoison": s["poison"],
            "poisonTargets": [p["id"] for p in witch_poison_targets(s)],
        }
    if phase in ("vote-hand", "vote"):
        v["voter"] = current_voter(s)["id"]
        v["voteOptions"] = [p["id"] for p in vote_options(s)]
    if phase == "talk":
        pid = s["ctx"]["speakers"][s["ctx"]["si"]]
        v["talkPid"] = pid
        v["talkOptions"] = talk_options(s, pid)
    return v


# ───────────────────────── 對外入口 ─────────────────────────
ACTIONS = {
    "role_show": lambda s, a: role_show(s),
    "role_done": lambda s, a: role_done(s),
    "wolf_enter": lambda s, a: wolf_enter(s),
    "wolf_confirm": lambda s, a: wolf_confirm(s, a.get("target")),
    "witch_enter": lambda s, a: witch_enter(s),
    "witch_confirm": lambda s, a: witch_confirm(s, a.get("choice"), a.get("target")),
    "dawn_next": lambda s, a: dawn_next(s),
    "talk_compose": lambda s, a: talk_compose(s),
    "say": lambda s, a: say(s, a.get("text")),
    "vote_enter": lambda s, a: vote_enter(s),
    "vote_cast": lambda s, a: vote_cast(s, a.get("target")),
    "result_next": lambda s, a: result_next(s),
}


def with_view(s: State) -> State:
    out = copy.deepcopy(s)
    out["view"] = view(out)
    return out


def apply_action(state: Any, action: Any, args: Any = None) -> State:
    """驗證舊狀態、執行動作，回傳新狀態（含 view）。不會修改傳入的 state。"""
    if not isinstance(state, dict):
        raise GameError("狀態格式錯誤")
    s = copy.deepcopy({k: v for k, v in state.items() if k != "view"})
    validate_state(s)
    if not isinstance(action, str) or action not in ACTIONS:
        raise GameError("未知的動作")
    if args is None:
        args = {}
    if not isinstance(args, dict):
        raise GameError("參數格式錯誤")
    try:
        ACTIONS[action](s, args)
        return with_view(s)
    except GameError:
        raise
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
        raise GameError("牌局狀態不完整，請重新開始") from exc


def refresh(state: Any) -> State:
    """只驗證並補上 view（重新整理或伺服器重啟後還原牌局用）。"""
    if not isinstance(state, dict):
        raise GameError("狀態格式錯誤")
    s = copy.deepcopy({k: v for k, v in state.items() if k != "view"})
    validate_state(s)
    try:
        return with_view(s)
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise GameError("牌局狀態不完整，請重新開始") from exc
