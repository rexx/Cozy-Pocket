# Bundle Size Baseline 與驗收門檻

## 完成紀錄

#4 新增 `scripts/bundle-check.mjs` 及 `npm run bundle:check`。正式建置後，工具讀取 `dist/assets`，列出 JavaScript、CSS 檔名及原始／gzip 大小，並從生成的 Workbox service worker 解析預快取項目，計算檔案總量。若 manifest 格式意外變更則拒絕通過；任一指標超出預算也會以非零結束。#6 後由 CI 執行，已隨正式版本發布。

## 基準與門檻

原始量測基於 936f226、Node 24.22.3；預留約 5% 成長空間，單位為 bytes。

| 指標 | 基準 | 上限 |
| --- | ---: | ---: |
| 主 JS 原始 | 289172 | 304000 |
| 主 JS gzip | 80801 | 84900 |
| 預快取合計（基準 19 項） | 1045120 | 1098000 |

使用 Node 24 執行 `npm run build && npm run bundle:check` 可以重現報表。建置時間與內容雜湊可能造成少量壓縮差異，同一份產物的報表應一致。低於上限表示通過預算，而非單獨證明實際效能改善；後續 lazy chunk 的首屏與離線驗收另由 TODO 追蹤。此工具只讀取建置輸出，不修改 UI、交易資料或同步行為。
