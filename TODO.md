# 待辦事項

狀態標記：🔴 高優先 / 🟡 規劃中或待收尾 / 🟢 已評估暫緩。下列分區區分尚未實作、已開 PR、已合併待驗收或發布；不要把已合併的功能再當成新開發工作。完成驗收且正式發布的項目依專案文件規範移到 [CHANGELOG.md](CHANGELOG.md)，對應計劃文件同步歸檔。

最近核對的 Prod 與 Staging 版本均為 `2be7f30`。PR 與部署狀態以 GitHub 的最新狀態為準；CI 通過不等同實機驗收。

## 尚未實作／待規劃

- 🟡 交易表單控制邏輯抽離：將新增、編輯、複製、取消等 modal orchestration 抽成 hook；已在 [transaction-modal-state](https://github.com/rexx/Cozy-Pocket/tree/transaction-modal-state) 整合 main（`0eb1014`），待開 PR 與驗收。不改變交易資料或使用者可見行為。（計劃：[app-tsx-decomposition.md](docs/todo-references/app-tsx-decomposition.md)）
- 🟡 檢視真實資料分布下的 `TransactionItem` 版面（名稱、商家長度、Tag 數量、副標題密度）；待使用者提供適當的去識別資料或分布摘要，先不修改 UI。
- 🟡 GAS 欄位索引派生：離線欄位契約已加入，正式索引派生尚未實作。先以合成資料和獨立測試 Sheet 驗證，不變更正式 GAS。（計劃：[data-risk-guardrails.md](docs/todo-references/data-risk-guardrails.md)）
- 🟡 週期交易的跨裝置確認／略過衝突解決：先定義期別識別與確認／略過／刪除／編輯的裁決規則、離線雙裝置及重試情境。#24 保留單一執行裝置限制，不在此階段解除。
  - 評估同一期別（規則 ID ＋排定日期）使用固定交易 ID 與既有 ID 碰撞、版本衝突判定的相容性。兩機確認同一期須合併為一筆交易，確認與略過衝突時須明訂裁決規則與使用者可見結果。
  - 定義編輯的版本優先順序與刪除標記（tombstone）如何阻擋過期更新，避免重複入帳、已刪規則或已處理期別復活。
  - 雙裝置合成測試須涵蓋離線操作、相反同步順序、延遲送達及重試，確認兩端交易與處理紀錄最終一致。通過上述測試及既有 CSV、GAS 15 欄與版本契約驗證後，才可放寬單一執行裝置限制。
- 🟡 舊版不支援 Navigation API 的瀏覽器在歷史紀錄遭裁切且僅剩前進紀錄時，頁內返回仍可能停在子頁；#25 的一般重載返回修正不受影響，待另案評估。
- 🟡 設定還原安全與實機驗收。（計劃：[backup-safe-restore.md](docs/todo-references/backup-safe-restore.md)）

## 已開 PR（待整合／審查／驗收）

- 🔴 [#11 非首頁頁面與交易表單 Lazy Loading](https://github.com/rexx/Cozy-Pocket/pull/11)：已整合 0eb1014 並重測首屏及預快取，待實體 iPhone PWA 離線啟動和更新驗收。（計劃：[lazy-load-non-home-pages.md](docs/todo-references/lazy-load-non-home-pages.md)、[pwa-precache-lazy-chunks.md](docs/todo-references/pwa-precache-lazy-chunks.md)、[lazy-load-fallback-prefetch.md](docs/todo-references/lazy-load-fallback-prefetch.md)）
- 🟡 [#16 共用偏好與設定頁草稿](https://github.com/rexx/Cozy-Pocket/pull/16)：處理 `App.tsx` 與 `SettingsPage` 的共用資料來源、抽離設定資料 state 與 handler，並保護載入及儲存失敗。[設定資料 Hook](docs/todo-references/use-settings-data.md) 與[共用偏好](docs/todo-references/shared-preferences.md) 整合演練中；Section 進一步獨立管理持久化設定的設計，在此 PR 收尾後再評估，避免重複拆解。（線索：[settings-page-decomposition.md](docs/completed-references/settings-page-decomposition.md)）
- 🟡 [#23 Tag 詳情與最近交易](https://github.com/rexx/Cozy-Pocket/pull/23)：已整合 #18，待複審及驗收。整合前的 Preview 未包含本次更新。（計劃：[tag-detail-page.md](docs/todo-references/tag-detail-page.md)）
- 🟡 [#24 週期交易管理、逐期確認／略過與規則同步](https://github.com/rexx/Cozy-Pocket/pull/24)：保留單一執行裝置與安全交接；[設計與測試](docs/todo-references/recurring-events.md)待獨立複審、測試 Sheet 與 iPhone 驗收。正式 GAS 尚未更新。

## 已合併（待驗收或發布，不重做）

### 通知與互動體驗

- 🟡 #1、#7 全域 Toast 長訊息、顯示時間及進出動畫已實作並部署；保留長短文案及連續觸發的驗收紀錄。（計劃：[toast-resilience.md](docs/todo-references/toast-resilience.md)）

### 導航與頁面架構

- 🟡 `SyncStatusPage` 已支援各狀態篩選、未完成項目整批重試與離線停用；待驗收各篩選及重試。（計劃：[sync-status-filters-and-retry.md](docs/todo-references/sync-status-filters-and-retry.md)）
- 🟡 #10 已抽出設定子頁路由對照，其餘 App 拆分工作仍在進行，交易表單控制邏輯另列於上方。（計劃：[app-tsx-decomposition.md](docs/todo-references/app-tsx-decomposition.md)）

### Tag、商家與資料維護

- 🟡 #14 商家詳情已發布；多幣別統計與離線編輯返回待專項驗收。（計劃：[merchant-detail-page.md](docs/todo-references/merchant-detail-page.md)）

### 資料安全與 Guardrail

- 🟡 #9 已修復延遲上傳回覆誤標後續編輯為已同步；保留實機／真實同步驗收。（計劃：[sync-upload-ack.md](docs/todo-references/sync-upload-ack.md)）
- 🟡 資料風險分區 guardrail：Step 1–2 紅區清單與 payload 型別已完成；Step 3 離線預檢與 GAS 讀取索引派生已完成，待部署驗收；#12 Step 4 重置未同步筆數提示已完成；#13 Step 5 CSV 拒收預覽、覆寫保護與交易回滾已完成；#6 Step 6 Vitest 與 CI 已加入，保留各項未覆蓋的實機驗收。（計劃：[data-risk-guardrails.md](docs/todo-references/data-risk-guardrails.md)）

### Bundle / Chunk 優化

- 🟡 #5 `sweetalert2` 動態載入與載入失敗時取消危險動作、顯示提示已實作；待首次確認及離線專項驗收。（計劃：[dynamic-sweetalert2.md](docs/todo-references/dynamic-sweetalert2.md)、[lazy-load-fallback-prefetch.md](docs/todo-references/lazy-load-fallback-prefetch.md)）

## 已評估暫緩

- 🟢 評估非首頁共用 page-shell pattern，暫不強制重構。（計劃：[shared-page-shell.md](docs/todo-references/shared-page-shell.md)）
- 🟢 #15 商家管理 IndexedDB 資料來源評估：在目前 App 全量載入交易的前提下，保留記憶體陣列查詢；待有局部載入或實機效能瓶頸時重新評估。（計劃：[merchant-management-indexeddb-source.md](docs/todo-references/merchant-management-indexeddb-source.md)）
- 🟢 App icon 維持現行「口袋裡有錢幣」：不符合 Liquid Glass 的變體與字母 C 方案暫不採用。（紀錄：[app-icon-redesign-candidates.md](docs/todo-references/app-icon-redesign-candidates.md)）
- 🟢 不優先拆 `HomePage` / `Calendar` 成 lazy chunk。（紀錄：[home-calendar-lazy-chunk-deprioritized.md](docs/todo-references/home-calendar-lazy-chunk-deprioritized.md)）
- 🟢 不優先把 `lucide-react` 再切得更碎。（紀錄：[lucide-react-further-splitting.md](docs/todo-references/lucide-react-further-splitting.md)）
- 🟢 不改走 CDN external 依賴。（紀錄：[cdn-external-dependencies.md](docs/todo-references/cdn-external-dependencies.md)）
