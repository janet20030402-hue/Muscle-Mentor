# LiftSync 線上工具版

這是一份獨立的 GitHub／Render 部署包，提供展示、直接 USB 接收、提示音、資料匯入／回放、影片人工標註與匯出。

不包含個人實驗資料、影片、私人模型、Wi-Fi 密碼、裝置韌體、電腦檔案路徑或模型訓練服務。原本的本機量測專案不受影響。

## 部署到 Render

將本資料夾**裡面的內容**上傳至 GitHub 儲存庫根目錄，讓 `app.py` 與 `requirements.txt` 位於第一層。不要上傳整個 ZIP 作為唯一檔案。

建立儲存庫可選 Private；在 Render 的 Git Provider 授權時，只開放此儲存庫即可。注意：GitHub 儲存庫是 Private，不代表 Render 網站也有登入保護；部署後介面是公開網址，本服務不保存使用者影片。

Render 選 New → Web Service → Git Provider → GitHub → 此儲存庫，填：

| 項目 | 值 |
|---|---|
| Name | `liftsync-web`（可自行命名） |
| Branch | `main`（或你實際上傳的分支） |
| Language / Runtime | Python 3 |
| Root Directory | 留空（前提是 app.py 在儲存庫根目錄） |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn -c gunicorn_conf.py app:app` |
| Instance Type | Free |
| Health Check Path | `/healthz` |
| Environment Variable | `PYTHON_VERSION` = `3.12.14`（本次測試版本；也附 .python-version 指定3.12） |

Render 也可用本包的 `render.yaml` 建立 Blueprint；手動 Web Service 設定不會自動讀取 Blueprint，因此仍按上述欄位填寫。

部署後網址由 Render 提供，例如 `https://你的服務名稱.onrender.com`。請使用這個 HTTPS 網址；雲端頁面不需要用電腦上的 `start_demo.py` 啟動。

官方參考：
- https://render.com/docs/web-services
- https://render.com/docs/python-version
- https://render.com/docs/free
- https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository

## 使用範圍

- 首頁：`/`；人工影片標註：`/annotate.html`；操作說明：`/cloud-help.html`。
- 展示資料由程式產生並標示為示意，不當成實驗成果。
- 桌面 Chrome 的 Web Serial 可讓使用者授權 USB 裝置直接傳給該瀏覽器。關閉 Arduino Serial Monitor 與占用序列埠的其他程式；EMG與IMU選不同埠。未實測所有作業系統與瀏覽器。
- IMU：舊 USB 3 欄與新版 9 欄都可接收。70 秒提示、LED 指令和六軸欄位保留。
- M5 Wi-Fi 目前請用既有本機版接收。此服務沒有區域網路代理，也沒有裝置雲端轉送、配對或驗證。
- CSV／Session JSON／標註專案與影片由使用者自行在瀏覽器匯入。這裡的「匯入」是本機選檔，不是傳到服務端。
- 歷史紀錄和標註仍存目前瀏覽器。新的 Render 網址與原本127.0.0.1是不同網站，不會共用本機資料庫。先在舊網站匯出，再到新網站匯入。
- 影片使用瀏覽器暫時檔案連結；重開頁面需重新選取。資料包不含完整原影片，應另外備份。
- 此版沒有帳號、共享資料庫、影片儲存、私有模型、雲端訓練或Auto-Label。相關按鈕停用，私人API也不公開。
- 沒有姿勢正確性或肌力認證。人體量測仍須確認電氣隔離與漏電防護。

Render Free 後端可能休眠／重啟，伺服器檔案也不是永久儲存。本服務不往伺服器寫入使用者資料；仍需自行下載瀏覽器資料備份。

## 本機檢查（非必要上傳步驟）

Python 3.12：`python3 app.py`，預覽網址 `http://127.0.0.1:8770`。`PORT` 可修改預覽埠。

部署用 Gunicorn：`pip install -r requirements.txt`，再 `gunicorn -c gunicorn_conf.py app:app`。Gunicorn 依 Render 的 `PORT` 環境變數綁定 `0.0.0.0`。

測試：`python3 -m unittest discover -s tests -p 'test_*.py'`，以及 `node --test tests/*.test.mjs`。

## 後續無線傳輸

若要讓 M5 不依賴本機接收程式，需要另外實作「M5 主動向雲端傳送」與裝置憑證、Session 配對、緩衝及漏包檢查；不是只改成 Render 網址。本部署包沒有假裝提供這項功能。
