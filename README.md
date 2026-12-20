# Daily Read

每天讀一篇遊戲、AI 或硬體小故事。首頁直接進入最新文章，預設為 OLED 深色模式、M 字級與 0.9 倍語速。沒有測驗、連續天數或補讀提醒。

## 在電腦上預覽

在 Windows PowerShell 執行下列指令。

```powershell
Set-Location D:\gemini\daily-read
python -m http.server 8000 --bind 127.0.0.1 --directory www
```

用 Chrome 開啟 [本機首頁](http://127.0.0.1:8000/) 或 [指定日期的文章](http://127.0.0.1:8000/?article=2026-12-20)。前端是原生 ES 模組，請透過 HTTP 開啟。直接雙擊 HTML 會受瀏覽器的模組與檔案存取限制。網頁版不需要 npm 或編譯。

- **Today** 回到最新一篇。點單字或片語即可看繁中釋義、聽英文發音或展開「看整句解析」。片語優先，長按選取其中的單字可單獨查詢。點工具列的 **Tap to translate** 可以暫停點譯。
- **Listen** 從第一句開始朗讀，播放中可調整速度或停止。瀏覽器使用 Web Speech API。若離線沒有聲音，先在裝置上安裝英文語音。文字查詢不依賴語音服務。
- **Archive** 列出分類、日期、預估秒數與閱讀狀態。捲到文末來源連結會標為已讀。
- **Wordbook** 依原形合併字詞。學習中的字詞顯示琥珀色底線，標記已會後再次點閱仍保留已會狀態。點「留在生字本」可改回學習中。
- **Aa** 快速換主題和字級。齒輪另有語速、點譯、全篇中英對照及選取翻譯設定。

字庫、已讀與設定都存在本機。瀏覽器、不同網址和 APK 各有獨立資料。換機或移除 App 前，從「我的字庫」匯出 JSON。匯入會合併字庫，同一原形以匯入的資料為準。備份不含設定、通行碼或已讀紀錄。

## 發布到 GitHub Pages

1. 建立 GitHub 儲存庫，把本專案根目錄的內容放到預設分支 `main`，包含 `.github/workflows/`。保留 `www/`、`generator/`、`tests/` 和 `fallback_articles/` 的相對位置。
2. 在 **Settings → Pages → Build and deployment** 把 Source 設為 **GitHub Actions**。
3. 在 **Actions → Publish Pages → Run workflow** 執行首次部署。網站只發布 `www/`，網址通常是 `https://帳號.github.io/儲存庫名/`。之後推送 `main` 的網頁變更或成功完成每日工作都會觸發部署。
4. 用 Android Chrome 開啟 HTTPS 網址，選「加到主畫面」或「安裝應用程式」。首次連線時等候 Service Worker 完成安裝，再用飛航模式重新開啟測試。

PWA 會預存介面、封面、索引與最近 14 篇，並快取後來打開的舊文。更新介面檔案時可同步遞增 `www/sw.js` 的快取版本。外部原文、雲端語音與選填的 Worker 需要網路。

## 每日文章與 Gemini

每日工作使用台北時間 **05:15**（前一天 UTC 21:15），實際執行時間可能受 GitHub 排程影響。可從 **Actions → Daily article** 手動啟動。允許 Actions 寫入儲存庫，並確認預設分支規則允許工作流程提交文章。部署流程會在每日工作成功後重新讀取預設分支。

在 **Settings → Secrets and variables → Actions** 設定下列項目。秘密只提供給產生器或通知步驟，請勿寫進網頁、APK 或提交的檔案。

| 類型 | 名稱 | 用途 |
| --- | --- | --- |
| Secret | `GEMINI_API_KEY` | 從 [Google AI Studio](https://aistudio.google.com/apikey) 取得。留空直接用備稿 |
| Variable | `GEMINI_MODEL` | 預設 `gemini-2.5-flash`，可依帳號支援的模型調整 |
| Variable | `SITE_URL` | 網站根網址，含專案路徑。提供通知連結和 APK 的文章更新來源 |
| Secret | `DISCORD_WEBHOOK_URL` | 設定後才傳送 Discord 訊息 |
| Secret | `TELEGRAM_BOT_TOKEN` 與 `TELEGRAM_CHAT_ID` | 兩個都設定才傳送 Telegram 訊息 |

Python 3.10 以上即可執行產生器，不需第三方套件。以下指令在專案根目錄執行。第二行會建立指定日期的文章並更新索引，已存在且索引正確的日期會略過。

```powershell
python -m generator.generate_daily --help
python -m generator.generate_daily --date 2026-12-23 --no-notify
```

- 有 API 金鑰時，程式從 [Ars Technica](https://arstechnica.com/rss-feeds/) 和 [Hugging Face](https://huggingface.co/blog/feed.xml) 取得短摘要，把選中的摘要交給 Gemini。原文標題和網址取自 RSS。
- 每份稿件檢查欄位、75 至 145 詞、超出基礎字彙的比例不高於 15%，以及所有非停用詞都有釋義。模型稿件另檢查標題、停用詞及片語。未通過時最多再試兩次。
- 沒有金鑰、沒有可用的摘要或三次嘗試都失敗時，會從 `fallback_articles/` 先取未刊登的合格稿件。初始池包含 14 篇原稿和 2 篇新備稿。全部用過後從最久沒刊登的標題輪替。可加入符合相同格式、標題不同的 JSON 擴充備稿。
- 先用暫存檔和 `os.replace` 寫入文章，再以相同方式更新索引。兩個檔案各自原子替換。如果中途停止，同日重跑會補回索引。GitHub 工作流程在測試通過後把兩者一起提交。
- 通知只含繁中引言及指定日期的閱讀連結。GitHub 上會在成功推送後發送。若在本機發送，需另外設定 `SITE_URL`。沒有通知憑證時程式不會傳訊息。

## 建立與安裝 Android APK

1. 想要每天讀新文章，先在 Actions 的 Variables 填入公開的 HTTPS `SITE_URL`。網站若使用自訂網域，需允許跨來源讀取 JSON。留空會使用建置時包含的文章。
2. 在 **Actions → Build Android APK → Run workflow** 啟動 Ubuntu 建置。流程使用 Node 22、JDK 21、Android SDK 35 與 Capacitor 7，產生 Android 專案並執行 `assembleDebug`。
3. 下載該次執行的 **daily-read-debug** 成品，解壓縮後把 `app-debug.apk` 傳到手機。從檔案管理員點開，依 Android 提示允許該來源安裝，再完成安裝。
4. 此流程提供個人測試用的 debug APK。不同 runner 的 debug 簽章可能不同，無法直接覆蓋時請先匯出字庫，重新安裝後再匯入。正式發行或長期原地更新時應固定使用自己的簽章金鑰。

若要在 Windows 本機建置，先安裝相同版本的工具、設定 `JAVA_HOME`、`ANDROID_HOME` 並接受 SDK 授權，再執行以下指令。

```powershell
npm.cmd install
npm.cmd run android
Set-Location android
.\gradlew.bat assembleDebug
```

APK 位於 `android/app/build/outputs/apk/debug/app-debug.apk`。產生的 `android/` 不需提交。原生語音和 JSON 存檔使用 `scripts/native/` 的程式，`scripts/android.mjs` 會在同步時複製它們。APK 啟動時優先合併遠端索引，連線失敗會使用內建文章與本機已快取的文章。

## 選取翻譯 Worker v2（選填）

預設只查本機字典與所在句子。若已部署自己的 Worker，可在設定中填入 HTTPS 網址及通行碼。只有按下「翻譯選取內容」、本機查不到整段字詞且選取長度不超過 1,000 字元時，才會以 POST 傳送 `{"text":"selected text","passcode":"..."}`，預期回覆 `{"zh":"繁中翻譯"}`。Worker 應允許網頁來源與 Android 的 `https://localhost` 使用 JSON POST 和 CORS 預檢。請只填信任的端點。通行碼會以明文存在裝置上。服務逾時仍可看本機整句翻譯。

## 測試與檔案

```powershell
python -m unittest
node --test
```

兩套測試只需要 Python 和 Node 22 以上。也可用 `node --test tests/test_frontend_logic.mjs` 指定前端測試檔。網路請求和通知都使用模擬資料，測試不會寄訊息或改動正式文章。另可用含 PySide6 的環境執行 `python tests/visual_check.py`，在 `.cache/` 檢視離線測試頁截圖。此測試用本機資料模擬請求，實機安裝與離線重開請使用 HTTPS 站點。

| 路徑 | 內容 |
| --- | --- |
| `www/index.html`、`styles.css`、`app.js` | 閱讀介面、抽屜、語音、字庫與設定 |
| `www/reader_core.js` | 可直接由 Node 匯入的分詞、查字、字庫狀態 |
| `www/articles/` | 日期索引與每日文章，每篇附原始英文來源 |
| `www/manifest.webmanifest`、`sw.js`、`icon.svg`、`icons/` | PWA 安裝與快取 |
| `www/art/`、`www/landscape.js` | 首篇像素插畫與其他文章的離線風景封面 |
| `generator/` | 產生器、詞形分析、品質檢查與 1,513 個基礎字 |
| `scripts/` | Android 準備程式、原生外掛、封面提示詞及選用的 Pillow 圖示產生器 |
| `tests/`、`.github/workflows/` | 自動測試與發佈流程 |
