# Bundle Size Baseline 實作計劃

本項目實作時會使用新的 git worktree 進行開發，不直接修改目前 repo 根目錄；建議 worktree 路徑為 `worktrees/bundle-size-baseline`，完成後再由該分支提交與合併。

## 摘要

- 建立 bundle size baseline 與驗收門檻。
- 目標是避免只憑感覺判斷 bundle 優化是否有效。

## 關鍵變更

- 每次優化前後記錄主 `index-*.js` raw / gzip 大小。
- 記錄總 PWA precache 大小與主要 chunk 列表。
- 在 TODO 更新或 PR 描述中列出優化前後數字，並說明變化是否符合預期。
- 評估是否新增輕量 script 或文件化手動流程，讓後續比較方式一致。

## 測試計劃

- 執行 `npm run build`。
- 確認 baseline 可重複產出且欄位清楚。
- 驗證同一次 build 產物的主要 chunk 名稱、raw size、gzip size 與 precache total 都有紀錄。

## 假設

- 第一版可以先用文件化紀錄，不一定要立刻加入 CI gate。

## 介面與型別

使用 Node 24，在專案根目錄執行 `npm run build && npm run bundle:check`。指令只讀取 dist，列出 JS、CSS 檔名與原始、gzip 位元組數，並加總 sw.js 中 Workbox 預快取項目的原始大小。建置時間會改變雜湊及少量壓縮結果，請比較大小。同一份產物重跑應完全一致。

## UI 細節

只輸出終端機報表，沒有新增產品介面或 CI 步驟。

## 建議驗收門檻

以 936f226、Node 24.22.3 實測為基準，預留約 5% 成長空間。單位皆為 bytes。

| 指標 | 基準 | 上限 |
| --- | ---: | ---: |
| 主 JS 原始 | 289172 | 304000 |
| 主 JS gzip | 80801 | 84900 |
| 預快取合計（基準 19 項） | 1045120 | 1098000 |

任一超標回傳非零，先檢查新增 chunk 和靜態相依，再決定是否調整預算。效能優化另需記錄前後差值，低於上限本身無法證明改善。Workbox 輸出格式變更時須先對照建置摘要更新解析器。
