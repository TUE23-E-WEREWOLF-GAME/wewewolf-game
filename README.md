# 狼人殺 4 人版（Python 後端 + 網頁前端）

四位玩家輪流使用同一個螢幕的狼人殺：狼人 ×1、女巫 ×1、平民 ×2。
遊戲規則全部寫在 Python（`engine.py`），由 Flask（`app.py`）提供 API，前端網頁（`static/`）只負責畫面與 3D 場景。

- 女巫解藥、毒藥各一瓶，每晚只能用一瓶，**首夜也可以自救**
- 白天依序發言（4 個依角色產生的預設句 + 自己輸入）、秘密投票、可以棄票
- 平票：只有平票者再發言並重新投票；再次平票或全員棄票，本輪無人出局
- 勝負：狼人全數出局 → 正義陣營獲勝；存活狼人數 ≥ 存活好人數 → 邪惡陣營獲勝

## 專案結構

```
├── app.py                 Flask 後端（API + 提供 static/ 前端檔案）
├── engine.py              遊戲規則（純 Python，無外部依賴）
├── requirements.txt       正式環境套件（Flask、gunicorn）
├── requirements-dev.txt   開發用（多一個 pytest）
├── render.yaml            Render 部署設定（Blueprint）
├── static/                前端：index.html、api.js、ui.js、3D 場景、圖片
└── tests/                 pytest 測試
```

## 本機執行

需要 Python 3.10 以上。

```bash
python -m venv .venv
source .venv/bin/activate          # Windows：.venv\Scripts\activate
pip install -r requirements-dev.txt
python app.py                      # 開啟 http://127.0.0.1:5000
```

執行測試：

```bash
pytest
```

## 部署到 GitHub

```bash
git init
git add .
git commit -m "狼人殺 4 人版：Python 後端 + 網頁前端"
git branch -M main
git remote add origin https://github.com/<你的帳號>/<倉庫名>.git
git push -u origin main
```

## 部署到 Render

### 方法 A：Blueprint（最快）

1. 登入 [Render](https://render.com)，右上角 **New → Blueprint**。
2. 連結剛才的 GitHub 倉庫，Render 會讀取 `render.yaml` 自動建立服務。
3. 按 **Apply**，等建置完成，就會得到 `https://werewolf-4p-xxxx.onrender.com`。

### 方法 B：手動建立 Web Service

1. **New → Web Service**，選你的 GitHub 倉庫。
2. 填寫：

| 欄位 | 值 |
| --- | --- |
| Runtime | Python 3 |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 60` |
| Health Check Path | `/api/health` |
| 環境變數 | `PYTHON_VERSION` = `3.12.8` |

之後每次 `git push` 到 `main`，Render 會自動重新部署。

### 注意事項

- **免費方案會休眠**：閒置約 15 分鐘後主機會休眠，下一次開啟網頁第一次連線要等 30–60 秒。網頁會顯示「伺服器正在喚醒中」，喚醒後就很快。
- **不怕重啟**：後端是無狀態的，牌局狀態由前端保存並隨每個動作送給後端驗證，所以休眠、重啟、多個 worker 都不會讓牌局消失。重新整理網頁也會接著玩。
- **前端與後端分開部署（選用）**：若前端放在 GitHub Pages，後端另外放 Render：
  1. 在 Render 設定環境變數 `CORS_ORIGINS=https://<你的帳號>.github.io`（多個網址用逗號分隔）。
  2. 把 `static/index.html` 裡的 `<meta name="api-base" content="">` 填成 Render 網址。

## API

所有請求與回應都是 JSON。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | 健康檢查（前端也用它喚醒主機） |
| POST | `/api/new` | `{"names": [4 個名稱]}` → 建立新牌局，回傳 `{"state": ...}` |
| POST | `/api/view` | `{"state": ...}` → 驗證並還原牌局 |
| POST | `/api/action` | `{"state": ..., "action": "...", "args": {...}}` → 執行動作，回傳新狀態 |

動作：`role_show`、`role_done`、`wolf_enter`、`wolf_confirm`、`witch_enter`、`witch_confirm`、`dawn_next`、`talk_compose`、`say`、`vote_enter`、`vote_cast`、`result_next`。
不合法的動作會回 `400` 與 `{"error": "原因"}`。

## 這是「同一個螢幕輪流」的版本

目前的設計是四個人共用一台裝置，所以狀態（含每個人的身分）會在前端。
若要改成「每個人用自己的手機連同一場遊戲」，需要加上房間、玩家登入與只回傳各自能看的資訊，後端也要改成有狀態（建議搭配 Redis 或資料庫）。
