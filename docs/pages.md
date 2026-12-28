# GitHub Pages 發布

同一個公開站台，每次部署都包含完整站台。正式版仍在 /Cozy-Pocket/。Actions 的 Pages 工作流程只從 main 執行。Settings → Pages 選 GitHub Actions，github-pages 環境只允許 main。保持 main 保護，限制 pages-state 的寫入者，禁止 force push 與刪除，允許 Actions 一般推送。不要設 PAT、Sheet 或其他建置 secrets。

## 首次啟用

舊部署只有整站 artifact，沒有可靠的長期副本。合併後第一個 staging 在 pages-state 尚未建立時會停止，不會用重建的正式檔案取代線上版本。等舊部署都結束，確認可以更新正式站、已在本機驗證包含新 SW 的 main 版本，再由負責人到 Actions → Pages → Run workflow 選 main、bootstrap，value 填該版本完整 40 位 SHA。這是一次正式發布，會建立 pages-state。成功後手動執行一次 staging。

先連線開正式站讓舊 SW 更新，關閉所有分頁與 PWA，再開啟正式站確認新版。舊 SW 仍可能在子路徑首次導航送回正式畫面。確認子站標題和「開發工具」版本才可測試；若不符，停止輸入並先更新正式版。不要清除整個 origin 的網站資料。

## 日常操作

- main push 自動更新 /Cozy-Pocket/staging/。手動 staging 留空 value。若 main 已前進，過時建置停止。
- PR 自動執行只讀 guardrails。審查來源後選 preview，value 填開啟中的同 repo PR 編號 N，網址為 /Cozy-Pocket/preview/pr-N/。建置前解析 head SHA，發布前重新比對。舊 PR（例如 #11、#16）先由維護者正常合入新版 main 到 feature branch，再預覽。缺少新建置模式會驗證失敗，沒有替換原始碼的步驟。
- PR 關閉會移除其目錄。若清理失敗，選 remove 填已關閉編號。伺服器移除不會遠端刪除裝置已安裝的離線副本。
- 驗收 staging 後選 production，value 填目前 staging 對應的完整 main SHA（pages-state 的 staged-sha）。限 main 第一父系。驗收由發布人確認；發布會以正式設定重建。欲回退可在 main revert 後重新驗收發布。
- 所有更新排隊。pages-state 以一般 fast-forward 推送保存 site 和發布紀錄。若推送後部署失敗，後續更新會停止。比對分支 site、run 和 Actions 紀錄，確認仍要發布該整站才用 recover，value 填分支 run 內的 ID。它會重送整站，可能包括正式變更。之後再重跑受阻的更新。不要重跑舊版部署流程。

## 驗證與資料

同 origin 的 JS 能讀取其他版本的資料，路徑、DB 名稱與 CSP 都無法防範惡意程式。只預覽信任的程式，使用乾淨的瀏覽器設定檔、合成資料及 mock://cloud-sync。禁止匯入真實備份或填入金鑰。子站停用分析，CSP 阻擋跨站連線（含 Sheet、AI）。不要在同一瀏覽器設定檔中存放正式憑證。

本機執行 npm ci、npm test、node scripts/check-gas-columns.mjs、npm run docs:check、npm run build，再執行 node scripts/pages/test.mjs。最後一項重建四版並驗證合成與拒絕條件，dist 最後為 PR 2。可用 PAGES_CHANNEL=staging npm run build 或 PAGES_CHANNEL=pr-11 npm run build 單獨建置，正式版不設 PAGES_CHANNEL。

實機依序安裝正式、staging、兩個 preview，核對各自名稱、啟動網址及版本。連線等待安裝完成後關閉網路，分別重新啟動。用一個 preview 的「開發工具」重置，確認其餘三版資料仍在。更新正式 SW 後再做一次離線測試。
