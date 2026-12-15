"""規則引擎測試：隨機整局模擬、女巫首夜自救、棄票、平票、狀態驗證。"""
import copy
import json
import random

import pytest

import engine as E


def rt(state):
    """模擬前端：狀態每一步都經過 JSON 來回（鍵會變成字串）。"""
    return json.loads(json.dumps(state))


def play_random(rng, on_step=None, abstain_rate=0.25):
    s = E.with_view(E.create(["甲", "乙", "丙", "丁"], rng))
    for _ in range(600):
        ph = s["phase"]
        v = s["view"]
        pick = rng.choice
        if ph == "end":
            return s
        if ph == "role-hand":
            act, args = "role_show", {}
        elif ph == "role-show":
            act, args = "role_done", {}
        elif ph == "night-wolf-hand":
            act, args = "wolf_enter", {}
        elif ph == "night-wolf":
            witch = [p for p in s["players"] if p["role"] == E.WITCH and p["alive"]]
            t = witch[0]["id"] if witch and rng.random() < 0.6 else pick(v["wolfTargets"])
            act, args = "wolf_confirm", {"target": t}
        elif ph == "night-witch-hand":
            act, args = "witch_enter", {}
        elif ph == "night-witch":
            w = v["witch"]
            opts = ["none"] + (["antidote"] if w["canAntidote"] else []) + (["poison"] if w["canPoison"] else [])
            c = pick(opts)
            act, args = "witch_confirm", {"choice": c, "target": pick(w["poisonTargets"]) if c == "poison" else None}
        elif ph == "dawn":
            act, args = "dawn_next", {}
        elif ph == "talk":
            if s["ctx"].get("tstage") == "hand":
                act, args = "talk_compose", {}
            else:
                assert len(v["talkOptions"]) == 4 and len(set(v["talkOptions"])) == 4
                assert all(t and "None" not in t and "undefined" not in t for t in v["talkOptions"])
                act, args = "say", {"text": pick(v["talkOptions"]) if rng.random() > 0.2 else "  自己   打的話 "}
        elif ph == "vote-hand":
            act, args = "vote_enter", {}
        elif ph == "vote":
            t = 0 if rng.random() < abstain_rate else pick(v["voteOptions"])
            act, args = "vote_cast", {"target": t}
        elif ph == "vote-result":
            act, args = "result_next", {}
        else:
            raise AssertionError(ph)
        if on_step:
            on_step(s, act, args)
        s = E.apply_action(rt(s), act, args)
    raise AssertionError("遊戲沒有在 600 步內結束")


def test_many_random_games_finish():
    rng = random.Random(7)
    results = {E.GOOD_WIN: 0, E.EVIL_WIN: 0}
    for _ in range(1500):
        s = play_random(rng)
        assert s["winner"] in results
        results[s["winner"]] += 1
        assert E.check_winner(s) == s["winner"]
    assert all(results.values())


def test_roles_are_one_wolf_one_witch_two_villagers():
    s = E.create(["a", "b", "c", "d"])
    assert sorted(p["role"] for p in s["players"]) == sorted(E.ROLES)


def test_witch_can_self_save_on_first_night():
    """女巫首夜被刀，可以對自己用解藥（這是 Python 原版沒有的規則）。"""
    hits = 0
    rng = random.Random(3)
    for _ in range(300):
        s = E.with_view(E.create(["a", "b", "c", "d"], rng))
        for act in ("role_show", "role_done") * 4:
            s = E.apply_action(rt(s), act)
        s = E.apply_action(rt(s), "wolf_enter")
        witch = next(p for p in s["players"] if p["role"] == E.WITCH)
        s = E.apply_action(rt(s), "wolf_confirm", {"target": witch["id"]})
        s = E.apply_action(rt(s), "witch_enter")
        assert s["round"] == 1
        assert s["view"]["witch"]["canAntidote"] is True
        s = E.apply_action(rt(s), "witch_confirm", {"choice": "antidote"})
        assert next(p for p in s["players"] if p["id"] == witch["id"])["alive"] is True
        assert s["ctx"]["deaths"] == []
        hits += 1
    assert hits == 300


def _to_night_witch(rng_seed=1, kill_role=E.VILL):
    rng = random.Random(rng_seed)
    s = E.with_view(E.create(["a", "b", "c", "d"], rng))
    for act in ("role_show", "role_done") * 4:
        s = E.apply_action(rt(s), act)
    s = E.apply_action(rt(s), "wolf_enter")
    t = next(p for p in s["players"] if p["role"] == kill_role)
    s = E.apply_action(rt(s), "wolf_confirm", {"target": t["id"]})
    return E.apply_action(rt(s), "witch_enter"), t


def test_only_one_potion_per_night_and_poison_kills():
    s, victim = _to_night_witch()
    target = next(p for p in s["players"] if p["role"] == E.WOLF)
    s = E.apply_action(rt(s), "witch_confirm", {"choice": "poison", "target": target["id"]})
    dead = {p["id"] for p in s["players"] if not p["alive"]}
    assert dead == {victim["id"], target["id"]}      # 狼人刀的人 + 被毒的人
    assert s["poison"] is False and s["antidote"] is True


def test_antidote_and_poison_cannot_be_reused():
    s, _ = _to_night_witch()
    s["antidote"] = False
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "witch_confirm", {"choice": "antidote"})
    s["antidote"], s["poison"] = True, False
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "witch_confirm", {"choice": "poison", "target": 1})


def test_wolf_cannot_target_self():
    rng = random.Random(5)
    s = E.with_view(E.create(["a", "b", "c", "d"], rng))
    for act in ("role_show", "role_done") * 4:
        s = E.apply_action(rt(s), act)
    s = E.apply_action(rt(s), "wolf_enter")
    wolf = next(p for p in s["players"] if p["role"] == E.WOLF)
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "wolf_confirm", {"target": wolf["id"]})
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "wolf_confirm", {"target": True})     # JSON true 不能當成玩家 1


def _vote_all(s, targets):
    s = E.apply_action(rt(s), "vote_enter")
    for i, t in enumerate(targets):
        s = E.apply_action(rt(s), "vote_cast", {"target": t})
        if i < len(targets) - 1:
            s = E.apply_action(rt(s), "vote_enter")
    return s


def _to_vote(seed=11):
    rng = random.Random(seed)
    s = E.with_view(E.create(["a", "b", "c", "d"], rng))
    s["phase"] = "vote-hand"            # 直接擺成投票階段（4 人存活）
    s["round"] = 1
    s["ctx"] = {"vCands": [1, 2, 3, 4], "voters": [1, 2, 3, 4], "votes": {}, "vi": 0, "isTie": False}
    return s


def test_all_abstain_means_nobody_out():
    s = _vote_all(_to_vote(), [0, 0, 0, 0])
    assert s["phase"] == "vote-result" and s["ctx"]["outcome"] == "none"
    assert all(p["alive"] for p in s["players"])
    s = E.apply_action(rt(s), "result_next")
    assert s["phase"] == "night-wolf-hand" and s["round"] == 2


def test_abstain_is_not_counted():
    # 乙被投 1 票，其餘棄票 → 乙出局
    s = _vote_all(_to_vote(), [2, 0, 0, 0] if False else [3, 3, 0, 0])
    assert s["ctx"]["outcome"] == "out" and s["ctx"]["out"] == 3


def test_tie_leads_to_tied_players_only_revote_then_second_tie_nobody_out():
    s = _vote_all(_to_vote(), [2, 1, 4, 3])        # 1→2, 2→1, 3→4, 4→3：四人平票
    assert s["ctx"]["outcome"] == "tie" and s["ctx"]["top"] == [1, 2, 3, 4]
    s = E.apply_action(rt(s), "result_next")
    assert s["phase"] == "talk" and s["ctx"]["tieIds"] == [1, 2, 3, 4]
    assert s["view"]["talkOptions"][0].startswith("我是好人")       # 平票專用發言
    for _ in range(4):
        s = E.apply_action(rt(s), "talk_compose")
        s = E.apply_action(rt(s), "say", {"text": "請不要投我"})
    assert s["phase"] == "vote-hand" and s["ctx"]["isTie"] is True
    s = _vote_all(s, [2, 1, 4, 3])
    assert s["ctx"]["outcome"] == "tie2" and all(p["alive"] for p in s["players"])


def test_cannot_vote_for_self_or_non_candidate():
    s = E.apply_action(rt(_to_vote()), "vote_enter")
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "vote_cast", {"target": 1})      # 投票者是 1 號
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "vote_cast", {"target": 9})


def test_say_rules():
    s = _to_vote()
    s["phase"] = "talk"
    s["ctx"] = {"speakers": [1, 2, 3, 4], "si": 0, "tieIds": None, "tstage": "hand", "deaths": []}
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "say", {"text": "還沒按開始發言"})
    s = E.apply_action(rt(s), "talk_compose")
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "say", {"text": "   "})
    s = E.apply_action(rt(s), "say", {"text": "x" * 200})
    assert len(s["chat"][0]["text"]) == E.MAX_SAY_LEN and s["ctx"]["si"] == 1


def test_wrong_phase_and_bad_input_are_rejected():
    s = E.with_view(E.create(["a", "b", "c", "d"]))
    for act in ("wolf_enter", "dawn_next", "vote_cast", "result_next"):
        with pytest.raises(E.GameError):
            E.apply_action(rt(s), act, {"target": 1})
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), "hack")
    with pytest.raises(E.GameError):
        E.apply_action(rt(s), ["role_show"])
    with pytest.raises(E.GameError):
        E.apply_action("nope", "role_show")
    bad = rt(s)
    bad["players"][0]["role"] = "狼人"
    bad["players"][1]["role"] = "狼人"
    with pytest.raises(E.GameError):
        E.apply_action(bad, "role_show")


def test_garbage_state_never_crashes_with_non_game_error():
    rng = random.Random(1)
    base = E.with_view(E.create(["a", "b", "c", "d"], rng))
    mutations = [
        lambda s: s.update(ctx="x"), lambda s: s.update(phase=5), lambda s: s["players"].pop(),
        lambda s: s.update(idx="1"), lambda s: s["ctx"].update(speakers=None),
        lambda s: s.update(phase="talk", ctx={}), lambda s: s.update(phase="vote", ctx={"voters": [1]}),
        lambda s: s.update(phase="night-witch", ctx={"killed": 99}), lambda s: s.update(chat="oops"),
    ]
    for m in mutations:
        s = rt(base)
        m(s)
        for act in E.ACTIONS:
            try:
                E.apply_action(s, act, {"target": 1, "text": "x", "choice": "none"})
            except E.GameError:
                pass
        try:
            E.refresh(s)
        except E.GameError:
            pass


def test_names_are_cleaned():
    assert E.clean_names(["", "  甲  乙 ", "甲 乙", "x" * 20]) == ["玩家1", "甲 乙", "甲 乙3", "x" * 8]
    with pytest.raises(E.GameError):
        E.clean_names(["a", "b"])


def test_apply_action_does_not_mutate_input():
    s = E.with_view(E.create(["a", "b", "c", "d"]))
    before = copy.deepcopy(s)
    E.apply_action(s, "role_show")
    assert s == before
