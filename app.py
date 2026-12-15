"""狼人殺 4 人版：Flask 後端。

- 遊戲規則全部在 engine.py（Python）。
- 後端是「無狀態」的：前端每次把目前牌局狀態連同動作一起送來，後端驗證、執行後回傳新狀態。
  這樣即使 Render 免費方案休眠、重啟，或同時有多個 worker，牌局都不會遺失。
- 同一個服務也負責提供前端靜態檔（static/）。

本機執行：  python app.py        （預設 http://127.0.0.1:5000）
正式環境：  gunicorn app:app
"""
from __future__ import annotations

import os

from flask import Flask, jsonify, request, send_from_directory

import engine

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")

import mimetypes

# Windows 會讀登錄檔，可能把 .js 判成 text/plain，搭配 nosniff 會讓瀏覽器拒絕執行。
# 這裡固定檔案類型，跨平台行為一致。
for _ext, _type in {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".webp": "image/webp",
    ".json": "application/json",
}.items():
    mimetypes.add_type(_type, _ext)

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024          # 一個牌局狀態遠小於 64 KB
app.json.ensure_ascii = False                          # 回傳的中文不要轉成 \uXXXX

# 前端與後端分開部署時（例如前端放 GitHub Pages）才需要：CORS_ORIGINS=https://你的帳號.github.io
_ALLOWED_ORIGINS = {o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()}


# ───────────────────────── 共用回應設定 ─────────────────────────
@app.after_request
def add_headers(resp):
    path = request.path
    if path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
        origin = request.headers.get("Origin")
        if origin and ("*" in _ALLOWED_ORIGINS or origin in _ALLOWED_ORIGINS):
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
            resp.headers["Access-Control-Max-Age"] = "600"
    elif path.endswith((".webp", ".png", ".jpg", ".svg", ".ico")):
        resp.headers["Cache-Control"] = "public, max-age=86400"
    else:
        resp.headers["Cache-Control"] = "no-cache"   # 每次向伺服器確認有沒有新版，避免前端檔案新舊混用
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


def _body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise engine.GameError("請求內容必須是 JSON 物件")
    return data


# ───────────────────────── 頁面 ─────────────────────────
@app.get("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")


# ───────────────────────── API ─────────────────────────
@app.get("/api/health")
def health():
    """Render 的健康檢查；前端也用它來喚醒休眠中的免費主機。"""
    return jsonify(status="ok")


@app.post("/api/new")
def new_game():
    """建立新牌局。body: {"names": ["玩家1", "玩家2", "玩家3", "玩家4"]}"""
    state = engine.create(_body().get("names"))
    return jsonify(state=engine.with_view(state))


@app.post("/api/view")
def view_state():
    """還原牌局：驗證前端送來的狀態並補上畫面需要的 view。body: {"state": {...}}"""
    return jsonify(state=engine.refresh(_body().get("state")))


@app.post("/api/action")
def action():
    """執行動作。body: {"state": {...}, "action": "wolf_confirm", "args": {"target": 3}}"""
    data = _body()
    return jsonify(state=engine.apply_action(data.get("state"), data.get("action"), data.get("args")))


# ───────────────────────── 錯誤處理（一律回 JSON） ─────────────────────────
@app.errorhandler(engine.GameError)
def handle_game_error(err):
    return jsonify(error=str(err)), 400


@app.errorhandler(404)
def handle_404(err):
    if request.path.startswith("/api/"):
        return jsonify(error="找不到這個 API"), 404
    return err


@app.errorhandler(405)
def handle_405(err):
    return jsonify(error="不支援這個請求方法"), 405


@app.errorhandler(413)
def handle_413(err):
    return jsonify(error="請求內容太大"), 413


@app.errorhandler(Exception)
def handle_unexpected(err):
    from werkzeug.exceptions import HTTPException
    if isinstance(err, HTTPException):
        return err
    app.logger.exception("unexpected error")
    return jsonify(error="伺服器發生錯誤，請稍後再試"), 500


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "5000")),
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )
