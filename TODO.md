# 待辦事項

尚未完成的項目。狀態標記：🔴 高優先 / 🟡 規劃中 / 🟢 已評估暫緩。已完成的項目移到 [CHANGELOG.md](CHANGELOG.md)。

## 通知與互動體驗

- 🟡 改善全域 toast 元件，讓它能更穩定地承接稍長摘要，例如支援兩行換行或依訊息長度調整顯示時間。（計劃：[toast-resilience.md](docs/todo-references/toast-resilience.md)）

## 導航與頁面架構

- 🟡 強化 `SyncStatusPage` 的互動，例如提供只看失敗 / 只看待同步的篩選，以及更清楚的重試導向操作。待驗收各篩選及整批重試。（計劃：[sync-status-filters-and-retry.md](docs/todo-references/sync-status-filters-and-retry.md)）
- 🟢 評估為非首頁頁面引入共用 page-shell pattern，讓 layout chrome 維持一致，同時讓 `App.tsx` 持續聚焦於 routing 與 shared state。（計劃：[shared-page-shell.md](docs/todo-references/shared-page-shell.md)）
- 🟡 把 `SettingsPage` 剩下的設定資料 state（`defaultCurrency`／`enabledCurrencies`／Gemini key／同步設定）與對應的 db 寫入 handler 抽成 `useSettingsData` hook，container 再瘦一截，邏輯也能獨立測試。風險低，是 SettingsPage 拆解「container／hook 管 db、Section 管 UI」的延伸。計劃書待補。（線索：[settings-page-decomposition.md](docs/completed-references/settings-page-decomposition.md)）
- 🟡 讓 `PreferencesSection` / `AiSection` / `SyncSection` 自管自己的持久化設定，`SettingsPage` 退成近乎純 routing。動工前要先決定「Section 不直接碰 db」的原則怎麼維持：透過 data-access hook 注入（可沿用上一條的 `useSettingsData`），或明確放寬。計劃書待補。（線索：[settings-page-decomposition.md](docs/completed-references/settings-page-decomposition.md)）
- 🟡 消除 `App.tsx` 與 `SettingsPage` 各自從 `db.settings` 載入 currency / payment-method / home-nav / error-banner 的兩份 source of truth，改由單一 settings service 或 context 提供。會動到 `App.tsx`，規模比前兩條大；若先做，前兩條的 hook 設計要跟著它走。計劃書待補。（線索：[settings-page-decomposition.md](docs/completed-references/settings-page-decomposition.md)）

## 統計與交易管理

- 🟡 新增重複事件管理頁，集中查看、新增、編輯、停用與刪除週期性交易規則，並顯示下次執行時間。（[單一執行裝置與雲端規則待驗收](docs/todo-references/recurring-events.md)）
- 🟡 跨裝置確認週期項目的衝突處理（下一階段，驗收前維持單一執行裝置）。
  - 評估同一期別（規則 ID ＋排定日期）使用固定交易 ID 與既有 ID 碰撞、版本衝突判定的相容性。兩機確認同一期須合併為一筆交易，確認與略過衝突時須明訂裁決規則與使用者可見結果。
  - 定義編輯的版本優先順序與刪除標記（tombstone）如何阻擋過期更新，避免重複入帳、已刪規則或已處理期別復活。
  - 雙裝置合成測試須涵蓋離線操作、相反同步順序、延遲送達及重試，確認兩端交易與處理紀錄最終一致。通過上述測試及既有 CSV、GAS 15 欄與版本契約驗證後，才可放寬單一執行裝置限制。
- 🟡 把使用者提供的真實交易資料匯入本機 dev server，檢視真實資料下交易列表項目的實際呈現（名稱與商家長度分布、tag 數量、副標題資訊密度），再據此設計 `TransactionItem` 的版面調整方向；範例資料的長度分布不足以代表真實使用情境。計劃書待檢視後補上。

## Tag、商家與資料維護

- 🟡 評估是否將商家管理改為進頁後直接查 IndexedDB，而不是依賴 App 全量載入的 `transactions` state。三組量測建議保留現有資料來源，待驗收。（計劃：[merchant-management-indexeddb-source.md](docs/todo-references/merchant-management-indexeddb-source.md)）
- 🟡 新增商家詳情頁，從商家管理進入後查看該商家的消費趨勢、常用類別、付款方式分布與最近交易。待驗收多幣別及離線編輯返回。（計劃：[merchant-detail-page.md](docs/todo-references/merchant-detail-page.md)）

## 外觀與 App icon

- 🟢 App icon 維持現行「口袋裡有錢幣」。「錢幣騎在袋口上」的所有變體實機都拿不到 Liquid Glass（錢幣突出輪廓、袋口斷開、縫線改貼底部弧線各自都足以失效）；字母 `C` 那一案通過但要放棄口袋這個視覺資產。（紀錄：[app-icon-redesign-candidates.md](docs/todo-references/app-icon-redesign-candidates.md)）

## 資料安全與 Guardrail

- 🟡 驗收延遲上傳回覆不會標記後續編輯為已同步。（計劃：[sync-upload-ack.md](docs/todo-references/sync-upload-ack.md)）

- 🟡 建立資料風險分區 guardrail（Step 1–2 已完成：AGENTS.md 紅區清單、同步 payload 型別上鎖）。Step 3 離線欄位預檢待驗收，正式索引派生尚未實作。Step 4 重置確認顯示未同步筆數待驗收。Step 5 已加入 CSV 拒收預覽、覆寫保護與交易回滾，待驗收。Step 6 已加入 Vitest 與 CI，待驗收。（計劃：[data-risk-guardrails.md](docs/todo-references/data-risk-guardrails.md)）

## Bundle / Chunk 優化待辦

- 🔴 將非首頁 page 改為 `React.lazy`。（計劃：[lazy-load-non-home-pages.md](docs/todo-references/lazy-load-non-home-pages.md)）
- 🟡 將 `sweetalert2` 改為動態載入。待驗收首次確認及離線行為。（計劃：[dynamic-sweetalert2.md](docs/todo-references/dynamic-sweetalert2.md)）
- 🟡 持續拆薄 `App.tsx`。設定子頁路由對照已抽出，待驗收。（計劃：[app-tsx-decomposition.md](docs/todo-references/app-tsx-decomposition.md)）
- 🟡 建立 bundle size baseline 與驗收門檻。建置後以 `npm run bundle:check` 比對。（計劃：[bundle-size-baseline.md](docs/todo-references/bundle-size-baseline.md)）
- 🟡 評估 PWA precache 對 lazy chunk 的實際影響。（計劃：[pwa-precache-lazy-chunks.md](docs/todo-references/pwa-precache-lazy-chunks.md)）
- 🟡 為 lazy-loaded page / dialog 補上 fallback 或 prefetch 策略。沿用頁面 fallback，確認視窗失敗提示待驗收。（計劃：[lazy-load-fallback-prefetch.md](docs/todo-references/lazy-load-fallback-prefetch.md)）
- 🟢 不優先拆 `HomePage` / `Calendar` 成 lazy chunk。（紀錄：[home-calendar-lazy-chunk-deprioritized.md](docs/todo-references/home-calendar-lazy-chunk-deprioritized.md)）
- 🟢 不優先把 `lucide-react` 再切得更碎。（紀錄：[lucide-react-further-splitting.md](docs/todo-references/lucide-react-further-splitting.md)）
- 🟢 不改走 CDN external 依賴。（紀錄：[cdn-external-dependencies.md](docs/todo-references/cdn-external-dependencies.md)）
