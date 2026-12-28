# GitHub Pages 發布與復原

正式站維持 /Cozy-Pocket/。一個公開 Pages 站台，每次部署整站，pages-state 分支只保存生成檔和發布紀錄。選 Actions → Pages → Run workflow，分支一律 main。每次都開新 run。禁止 Re-run jobs，新流程只接受第一次執行，也只查第一次的結果。

## 首次啟用（會更新正式站）

1. 先暫停發布，確認舊工作流程沒有排隊、等待批准或執行中的部署。記錄目前成功的正式 Pages run ID、commit、deployment URL。趁 artifact 未過期下載該 run 的 github-pages，解開 artifact.tar，保存完整目錄和逐檔 SHA-256 清單到私人安全位置。比對線上 index.html、sw.js、manifest.json 及所有靜態檔的雜湊，在本機 /Cozy-Pocket/ 測試離線啟動。若無法取得，須以線上 worker 的預快取清單加上 worker 和 runtime 下載並核對完整性，無法證實完整就停止。不要以重新 build 代替既有位元組。
2. 保留 main 保護。Settings → Pages → Source 選 GitHub Actions。github-pages 環境限 main，確認 Actions 可執行官方 actions，允許 build 讀內容、compose 讀 Actions/PR 和寫 contents、deploy 讀內容/PR 並取得 Pages write 與 OIDC。pages-state 初始不存在，允許工作流程建立與正常推送，禁止強推和刪除，限制其他寫入者。不設 PAT、Sheet 或 AI secrets。
3. 新流程合併後首次 staging 會因尚無 pages-state 停止，正式站維持原狀。確認舊版 run 已無法被重新執行才啟用，例如保存上述可復原副本後，由管理員另外授權移除仍可重跑的舊部署 run 或等重跑期限過去。只限制 main 不會阻止舊版 main run，舊流程會蓋掉整站。不要用舊流程回滾。
4. 本機驗證含新 SW 的 main 版本，取得 **Gene 明確核准首次正式發布**，選 bootstrap，value 填該版本完整 40 位 SHA。成功後執行 staging。首次 bootstrap 沒有前一筆成功紀錄，若失敗且候選不安全，停止發布，由負責人核准獨立的受控修復流程，僅部署已核對的備份目錄並重新核對線上雜湊，勿先發布錯誤候選。未對齊分支與線上內容前不要恢復自動更新。
5. 連線開正式站更新舊 SW，關閉所有分頁與 PWA 後重開確認新版。舊 SW 可能在子路徑首次導航送回正式畫面。確認標題及「開發工具」版本才測試，若不符立即停止。不要清除整個 origin 的網站資料。

## 日常操作

- main push 更新 /Cozy-Pocket/staging/。手動 staging 留空 value。若 main 已前進，過時建置停止。
- PR 自動跑只讀 guardrails。審查來源後選 preview，填開啟中的同 repo PR 編號 N，網址為 /Cozy-Pocket/preview/pr-N/。舊 PR（例如 #11、#16）先由維護者將新 main 正常合入 feature branch，再預覽。缺少建置模式會停止，不改寫原始碼。
- 同 repo PR 關閉後，無權限的 Preview closed 工作流程以執行名稱傳遞編號。main 上的 Pages 工作流程重新查詢 PR，確認已關閉且有預覽目錄後才清理。失敗時選 remove 填已關閉編號。這不會刪除裝置已安裝的離線副本。發布前會重查來源，若檢查後狀態才改變，以排隊的清理或新 preview 更新。
- 負責人驗收 staging 後選 production，填目前 staging 對應的完整 main SHA（pages-state 的 staged-sha）。限 main 第一父系。發布以正式設定重建。已成功發布後若要回退，請在 main revert 後重新驗收發布。

## 部署中斷

推送 pages-state 前的失敗不影響站台，排除原因後開新 run。若推送後部署失敗，後續更新會停止。檢查 pages-state 的 run、site 和 Actions 第一次執行的結果。只有已確定 failure 且 run ID 相符才接受以下操作。

- rollback 填失敗 run ID。以新 fast-forward commit 還原 last-good 指向的上一次成功整站及 staged-sha，再部署。系統在建立下一個候選時才記錄已確認的成功 revision，回復時再次確認其成功紀錄。無須先部署失敗候選。
- recover 填失敗 run ID。只在已確認要重送該候選整站時使用，可能包括正式變更。重新驗證檔案與來源後部署。
- 未知、取消、紀錄遺失、樹驗證失敗或沒有可回復版本時停止，由維護者確認站台內容與歷史後處理。不要手動編輯或強推 pages-state。保留新流程的 Actions 紀錄。

## 測試資料與驗證

同 origin 的 JS 可讀其他版本的資料。只預覽可信任程式，使用乾淨的瀏覽器設定檔和合成資料，不要在同一設定檔存放正式憑證。測試版關閉 AI、分析及設定備份還原。PR 預覽只能用本機 mock。

Staging 預設使用 mock。若要連線，僅在獨立 Staging PWA 的「同步設定」確認測試用途，勾選後手動填入測試專用 https://script.google.com/macros/s/&lt;deployment-id&gt;/exec 與權杖。系統只能驗證格式，**不能證明連到哪張 Sheet**。務必先向部署管理者確認用途。儲存後立即同步，以後開機也會同步。取消勾選再儲存才會清除連線。不得使用正式備份、正式網址或真實資料，也不要把權杖放進對話、repo、CI 或公開檔案。CSP 只額外允許 script.google.com 和 script.googleusercontent.com。

本機執行 npm ci、npm test、node scripts/check-gas-columns.mjs、npm run docs:check、npm run build、npm run bundle:check，再執行 node scripts/pages/test.mjs。最後一項重建四版，以本機 bare repo 和模擬 API 測試發布流程，dist 最後為 PR 2。可用 PAGES_CHANNEL=staging npm run build 或 PAGES_CHANNEL=pr-11 npm run build 單獨建置，正式版不設 PAGES_CHANNEL。

實機依序安裝正式、staging、兩個 preview，核對名稱、網址及版本。等待安裝完成後關閉網路，分別重新啟動。用一個 preview 的「開發工具」重置，確認其餘三版資料仍在。正式 SW 更新後再測一次。
