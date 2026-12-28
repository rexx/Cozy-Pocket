# 商家管理 IndexedDB 資料來源評估

本次只評估資料來源，建議保留記憶體中的交易陣列。以下列出原提案，量測與決策見後半部。

## 摘要

- 評估是否將商家管理改為進頁後直接查 IndexedDB，而不是依賴 `App` 全量載入的 `transactions` state。
- 目標是降低商家管理對全域 state 的耦合，並為大量交易資料做準備。
- 若評估後實作，商家管理頁需自行載入摘要與商家交易列表。

## 原提案的變更範圍（未採用）

- 在 `services/merchantService.ts` 新增 IndexedDB 查詢版本，例如 `getMerchantUsageSummariesFromDb` 與 `getTransactionsByMerchantFromDb`。
- 將 `MerchantManagementSection`（目前由 `SettingsPage` 在 `settings-merchant` 子頁掛載）的資料來源從 `App.tsx` 全量 `transactions` state 改成進子頁時 useEffect 載入。
- 更名成功後由 Section 重新載入商家摘要與選取商家的交易列表，再通知 `App` refresh shared state。
- 保留從商家交易點入編輯 modal 的 callback。

## 介面與型別

- 可減少 `merchantSummaries` 與相關 callback 對 `App.tsx` 全量 transactions 的依賴；若其他流程仍需要，可在過渡期保留可選。
- 新增 service 函式應回傳現有 `MerchantUsageSummary` 與 `Transaction[]`。

## 原提案的測試計劃

- 執行 `npm run build`。
- 手動驗證進入商家管理頁時顯示 loading、空狀態與摘要列表。
- 驗證更名後商家列表與交易列表即時更新，返回首頁後資料也一致。
- 驗證大量交易資料下切換商家不會造成明顯 UI 卡頓。

## 假設

- 本項目不改 IndexedDB schema，只改查詢與元件資料來源。

## 評估結論與待驗收決策

建議保留現有 transactions state。App 仍需為首頁等功能載入全表，也已用 useMemo 依交易陣列計算商家摘要。現有 transactions 索引沒有 merchant，且商家比較需忽略大小寫和多餘空白。若進頁或切換商家再全表讀取，會重複載入與反序列化，未能省下原始陣列。這次不改正式程式、Schema 或同步行為。

## 量測與重現

基準 936f226。以 Vite 開發模式在 /Cozy-Pocket/ 開啟全新 Chromium context，禁止非本機連線並確認無同步憑證。用 500 個商家、大小寫和空白變體建立合成資料。每個資料量暖身 2 回合，交錯順序量測 15 回合，逐次核對摘要、選取結果及排序完全相同。以下為 performance.now() 中位數，單位 ms。

| 交易數 | 記憶體重算摘要 | Dexie 讀取後摘要 | 記憶體選取 | Dexie 讀取後選取 |
| ---: | ---: | ---: | ---: | ---: |
| 1000 | 0.3 | 8.4 | 0.1 | 7.7 |
| 10000 | 2.2 | 58.8 | 0.7 | 57.8 |
| 50000 | 11.8 | 320.9 | 8.8 | 300.2 |

記憶體組先取一次 db.transactions.toArray()，計時只含 getMerchantUsageSummaries 或 getTransactionsByMerchant。Dexie 組每次在計時內重新 toArray() 後呼叫相同函式。每回合更換選取商家。此比較不含資料初始化、React 渲染、DOM 或裝置冷啟動。實際重用摘要時可略過重算。沒有測試其他索引或快取設計。

## UI 細節與驗收

原基準交接包內的 merchant-db-benchmark.py 可搭配 npm run dev -- --port 4342 --strictPort 重測。以下為原基準的驗證紀錄。三組均驗證空狀態、載入更多、搜尋及切換商家。千筆組另驗證同名更名錯誤、離線更名兩筆、列表與首頁更新及 pending 狀態。沒有實作新的載入畫面。若日後首頁改成只載入局部交易，或 iPhone 實測顯示摘要計算拖慢啟動，再比較延後計算與索引方案，並重新驗證名稱正規化、編輯和更名後的一致性。

## 基準 2bc9875 複測

本輪以 Linux 雲端環境、Chromium 156.0.8078.79、Vite 開發版重建上述量測。下表為第二次完整量測的中位數（ms）。使用全新瀏覽器環境，阻擋非本機網路與 service worker，先確認沒有同步設定，再寫入合成交易。

| 交易數 | 記憶體重算摘要 | Dexie 讀取後摘要 | 記憶體選取 | Dexie 讀取後選取 |
| ---: | ---: | ---: | ---: | ---: |
| 1000 | 1.0 | 18.2 | 0.2 | 20.3 |
| 10000 | 7.3 | 264.9 | 2.6 | 255.5 |
| 50000 | 26.9 | 776.5 | 7.2 | 677.3 |

每組從空交易表開始，第 i 筆從 0 起算，商家編號為 i 除以 500 的餘數，每 500 筆交替使用 `Shop ` 和 `  SHOP   ` 前綴。交易時間每筆遞增一分鐘。依序查詢 shop 0 至 shop 16，先暖身兩次，再量測十五次，每回合交換記憶體與 Dexie 的先後順序。使用原基準相同的計時範圍。逐回合比對摘要與選取陣列，含排序皆相同，摘要均為 500 家，單家各有 2、20、100 筆交易。

兩次完整量測各資料量均以記憶體版本較快。雲端資源與其他程序負載會影響耗時，僅比較同一回合的兩種策略，不能由跨基準差值判定版本退化或推算 iPhone 效能。此次只重測資料來源，未重跑原評估的整套 UI 驗收。
