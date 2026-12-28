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

**保留現行 Workbox 預快取。** 首頁可少載入約 20.1% 的壓縮 JS，安裝時仍會預快取分割檔案。排除這些檔案會讓使用者離線時無法首次開啟尚未用過的功能。

### 同基準建置比較

兩版均使用 2bc9875 的 lockfile、Node 24.22.3、相同建置版號與 /Cozy-Pocket/ 路徑，均含已合併的 SweetAlert2 動態匯入、Toast 動畫及開發工具。本次只比較頁面分割的增量，舊版 936f226 四組實驗另含 SweetAlert2 獨立變因，不沿用其數值。

| 指標（除項數外均為 bytes） | main 2bc9875 | 加入頁面分割 | 差異 |
| --- | ---: | ---: | ---: |
| 主 JS | 211,708 | 78,782 | −132,926 |
| 主 JS gzip | 60,385 | 25,784 | −34,601 |
| 首頁五支 JS | 583,801 | 450,875 | −132,926 |
| 首頁五支 JS gzip | 171,733 | 137,133 | −34,600 |
| 預快取項數 | 20 | 27 | +7 |
| 預快取解壓後大小 | 1,049,477 | 1,053,262 | +3,785 |

兩版分別執行 `npm run build` 和 `npm run bundle:check`。首頁統計取 dist/index.html 的入口與四支 modulepreload，逐檔使用 Node gzipSync 預設值後加總，不含 Workbox 註冊程式。主 JS 已包含在首頁合計內。預快取依 dist/sw.js 清單加總檔案大小，與首頁資源重疊。這些數字無法推算首次安裝實際傳輸量或 iPhone 延遲。

### 離線驗證

Chromium 320 與 390 px 各用全新環境，僅線上開啟首頁，等候 Service Worker 接管，確認 Cache Storage 有 27 項且涵蓋六個分割元件。斷網並關閉分頁後，從新分頁冷開首頁、進入統計、重新載入並返回搜尋。另經資料與設定開啟同步狀態、同步紀錄、開發工具，測試 Toast 與離線首次開啟插入範例資料確認框後取消，再開啟新增項目。未呼叫 AI 或實際同步。

仍需以 iPhone 主畫面模式驗證首次搜尋鍵盤、表單切換及飛航模式冷開。未涵蓋舊版升級、部分安裝失敗或長期快取淘汰。
