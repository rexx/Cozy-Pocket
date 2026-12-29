# 非首頁頁面 Lazy Load 實作計劃

本項目實作時會使用新的 git worktree 進行開發，不直接修改目前 repo 根目錄；建議 worktree 路徑為 `worktrees/lazy-load-non-home-pages`，完成後再由該分支提交與合併。

## 摘要

- 將非首頁 page 改為 `React.lazy`。
- 目標是降低初始主 bundle，避免 `App.tsx` 一開始就靜態吃進所有頁面。
- 優先對象包含 `SettingsPage`、`SyncStatusPage`、`SearchPage`、`MonthlyStatsPage`、`PullReportsPage`、`AddTransactionModal`（商家管理已併入 `SettingsPage` 子頁，跟著 `SettingsPage` 一起 lazy 即可）。

## 關鍵變更

- 將非首頁頁面與交易 modal 的靜態 import 改為 `React.lazy`。
- 在 routing / modal render 位置補上符合現有視覺的 `Suspense` fallback。
- 避免把首頁首屏必要元件一起 lazy load，讓首頁仍維持穩定載入。

## 測試計劃

- 執行 `npm run build`。
- 重新比較 build 後的 `index-*.js` raw / gzip 大小，確認主 chunk 明顯下降。
- 手動驗證設定（含商家管理子頁）、同步狀態、搜尋、月統計、同步紀錄與交易 modal 的首次開啟與返回流程正常。
- 確認 lazy chunk 載入期間不會出現空白畫面或 layout shift。

## 假設

- 本項目先處理 page-level code splitting，不同時重構 `App.tsx` 的 shared state。

## 介面與型別

六個 React.lazy 元件共用 LazyPanel。保留原本交易表單與路由狀態。搜尋列抽至同步載入的 SearchHeader，讓 flushSync 在手勢內完成輸入框掛載與聚焦，搜尋結果由 SearchPage 延遲載入。

## UI 細節

等待期間顯示載入提示及返回操作，交易表單使用覆蓋層保留底下頁面。載入失敗可返回並在恢復連線後重新整理。請以 iPhone 主畫面模式確認首次搜尋鍵盤與表單切換。

## 與目前基準比較

以 0eb1014 為基準，兩版均已包含 SweetAlert2 動態匯入。主 JS 從 226,158 降至 81,220 bytes，gzip 從 66,258 降至 26,935 bytes。首頁仍同步載入搜尋列，只有搜尋結果延遲載入。詳見 [PWA 預快取評估](pwa-precache-lazy-chunks.md)。

Chromium 320 與 390 px 測試中，刻意延後搜尋結果下載時仍可直接輸入，載入前後搜尋框位置、尺寸、焦點與輸入內容不變。阻斷統計頁下載時可從錯誤提示返回首頁。React.lazy 會保留失敗結果，恢復連線後須重新整理再試。
