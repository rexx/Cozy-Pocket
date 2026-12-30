# PWA Precache 與 Lazy Chunk 評估計劃

本項目實作時會使用新的 git worktree 進行開發，不直接修改目前 repo 根目錄；建議 worktree 路徑為 `worktrees/pwa-precache-lazy-chunks`，完成後再由該分支提交與合併。

## 摘要

- 評估 PWA precache 對 lazy chunk 的實際影響。
- 目標是釐清 lazy load 對首屏下載與 service worker 安裝快取總量的不同影響。

## 關鍵變更

- 檢查 Workbox precache 清單，確認新拆出的 lazy chunk 是否仍被預快取。
- 分別記錄 initial load chunk 與 precache total。
- 若 lazy chunk 仍被預快取，補充這對首次安裝、離線可用性與後續頁面切換的影響。

## 測試計劃

- 執行 `npm run build`。
- 檢查 build output 中的 service worker / precache manifest。
- 在瀏覽器驗證首次載入與 service worker 安裝後的 network 行為。
- 比較 initial load 下載量與 precache total，避免只看主 bundle 下降。

## 假設

- 專案仍維持 PWA 離線優先策略，因此 lazy load 的收益需要同時看 initial load 與 precache 成本。

## 待驗收評估

**保留現行 Workbox 預快取。** 首頁可少載入約 22.1% 的壓縮 JS，安裝時仍會預快取分割檔案。排除這些檔案會讓使用者離線時無法首次開啟尚未用過的功能。

### 同基準建置比較

兩版均使用 0eb1014 的 lockfile、Node 24.22.3、相同建置識別（GITHUB_SHA=0eb1014，建置時間不同，gzip 可能略有浮動）與 /Cozy-Pocket/ 路徑，均含已合併的 SweetAlert2 動態匯入、Toast 動畫及開發工具。本次只比較頁面分割的增量，舊版 936f226 四組實驗另含 SweetAlert2 獨立變因，不沿用其數值。

| 指標（除項數外均為 bytes） | main 0eb1014 | 加入頁面分割 | 差異 |
| --- | ---: | ---: | ---: |
| 主 JS | 226,158 | 81,220 | −144,938 |
| 主 JS gzip | 66,258 | 26,935 | −39,323 |
| 首頁五支 JS | 598,251 | 453,313 | −144,938 |
| 首頁五支 JS gzip | 177,606 | 138,284 | −39,322 |
| 預快取項數 | 20 | 27 | +7 |
| 預快取解壓後大小 | 1,065,195 | 1,069,022 | +3,827 |

兩版分別執行 `npm run build` 和 `npm run bundle:check`。首頁統計取 dist/index.html 的入口與四支 modulepreload，逐檔使用 Node gzipSync 預設值後加總，不含 Workbox 註冊程式。主 JS 已包含在首頁合計內。預快取依 dist/sw.js 清單加總檔案大小，與首頁資源重疊。這些數字無法推算首次安裝實際傳輸量或 iPhone 延遲。

### 離線與升級驗證

Chromium 320 與 390 px 各用全新環境，在同一本機來源提供三個 production build。先讓正式路徑安裝 0eb1014 的 Service Worker，換上分割版後呼叫 registration.update()，等候新版預快取完成，關閉再開啟分頁，核對新版入口檔與合成的本機儲存標記。

正式版、staging 及 pr-11 各自的 manifest id、start_url、scope 與 Service Worker 控制範圍均對應其 [安裝路徑](../pages.md)。每版建置均預快取 27 項，在 Cache Storage 核對各路徑的六個延遲載入元件。三版共存後離線開新分頁，從首頁進入搜尋及統計，重新載入統計，再由設定進入開發工具確認環境名稱與返回後捲動位置。另核對三個 IndexedDB 名稱。未使用真實資料或外部同步。

另在正式路徑模擬新版 SearchPage 分割檔回應 HTTP 404。兩種寬度均觀察到新版 worker 進入 redundant，原本的 active worker 仍控制頁面。斷網關閉分頁再開後，確認舊版入口和合成標記仍在，統計頁可開啟並重載。這項測試只涵蓋預快取安裝時缺少一支檔案。

仍需在 iPhone 主畫面模式確認鍵盤、觸控與飛航模式冷開。本機升級使用重新建置的 main，未涵蓋正式站既有部署、其他安裝中斷、更新途中手動重載或長期快取淘汰。
