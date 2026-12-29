# 變更紀錄

已完成並上線的功能與修正，依主題分組（沿用 `TODO.md` 的 section）。精確時間軸以 `git log` 為準；每項的實作細節見連結的 `docs/completed-references/`（少數尚有後續工作的項目連到 `docs/todo-references/`）。

`TODO.md` 只保留尚未完成的項目（🔴 高優先 / 🟡 規劃中 / 🟢 已評估暫緩）；完成的項目搬到此檔。

## 通知與互動體驗

- ✅ 新增全域 toast 計時、CSV 匯入與 Tag 更名通知的 UI 回歸測試。（紀錄：[notification-ui-tests.md](docs/completed-references/notification-ui-tests.md)）
- ✅ 同步設定儲存、CSV 匯入、Tag 異動與商家更名四條流程的通知文案已收斂到 `services/notificationMessageService.ts`：離線、部分同步失敗、全部成功三種結果的措辭與 toast／頁內 status 去向由單一 helper 決定，兩個介面互斥由型別保證；商家與 Tag 的離線提示統一為「目前離線，待恢復連線後再同步」。（紀錄：[notification-message-helper.md](docs/completed-references/notification-message-helper.md)）
- ✅ 設定子頁的頁內 status type 已從 `success | error | idle` 擴充為 `success | error | warning | info | idle`：離線待同步與 mock 設定填入改用 `info`、前置條件提醒改用 `warning`，每個 type 都有對應圖示，預覽卡也不再混用成功綠。（紀錄：[settings-status-types.md](docs/completed-references/settings-status-types.md)）
- ✅ 偏好設定新增「Error Banner (Debug)」顯示／隱藏開關，控制畫面最上方錯誤訊息紅色區塊，預設隱藏；錯誤仍持續捕捉，開啟後可檢視累積的全域錯誤。（紀錄：[error-banner-toggle.md](docs/completed-references/error-banner-toggle.md)）
- ✅ 新增／編輯交易頁面的 Tag 建議項目已改依最後出現時間排序，最近使用的 tag 排在最前面；商家與項目名稱建議排序不變。（紀錄：[tag-suggestion-recency-sort.md](docs/completed-references/tag-suggestion-recency-sort.md)）
- ✅ Tag 建議的 recency 排序已排除未來日期交易：`lastUsedAt` 改為只取「不晚於現在」的交易最大 `timestamp`，只在未來用過的 tag 不再被推到最前。（紀錄：[tag-suggestion-recency-exclude-future.md](docs/completed-references/tag-suggestion-recency-exclude-future.md)）
- ✅ 點下搜尋按鈕進入搜尋畫面時會在同一個點擊事件內同步聚焦搜尋輸入框，iPhone PWA 上會一併彈出虛擬鍵盤。（紀錄：[search-page-auto-focus.md](docs/completed-references/search-page-auto-focus.md)）
- ✅ 新增交易 modal 開啟時不再自動 focus 金額輸入框，避免在 iPhone PWA 上一開啟就彈出虛擬鍵盤；切到 AI tab 仍會自動 focus AI 輸入框。（紀錄：[add-transaction-no-auto-focus.md](docs/completed-references/add-transaction-no-auto-focus.md)）
- ✅ 交易新增 / 修改 / 刪除成功的 swal toast 曾從貼底 pill 改為畫面正中央的圓角方形 modal（紀錄：[alert-toast-center.md](docs/completed-references/alert-toast-center.md)）；此決策已被 toast 系統統一取代，改回底部輕量 toast（紀錄：[unify-toast-system.md](docs/completed-references/unify-toast-system.md)）。
- ✅ 統一 toast 系統：瞬時回饋一律使用底部輕量 toast，`swal2` 只保留互動確認對話框，並移除設定頁與 toast 重複的 inline status。（紀錄：[unify-toast-system.md](docs/completed-references/unify-toast-system.md)）
- ✅ 設定頁在同步部分失敗時，頁內狀態訊息會附帶可直接前往同步狀態頁的「查看同步狀態」按鈕，覆蓋同步設定儲存、Tag 更名、商家更名、CSV 匯入四個場景。（紀錄：[sync-failure-status-link.md](docs/completed-references/sync-failure-status-link.md)）
- ✅ 新增／編輯項目發生驗證錯誤時，錯誤卡會 shake、金額與類別紅框會 pulse，重複按儲存也會重新觸發。（紀錄：[transaction-validation-error-animation.md](docs/completed-references/transaction-validation-error-animation.md)）
- ✅ `AddTransactionModal` 中阻擋式的 `alert()` 驗證已改為 modal 內嵌錯誤提示，並保留低調欄位標示。（紀錄：[add-transaction-inline-validation.md](docs/completed-references/add-transaction-inline-validation.md)）
- ✅ `AddTransactionModal` 刪除確認、設定頁匯入／重置／插入範例資料確認已改用 `swal2` app 內對話框。（紀錄：[app-confirm-dialogs.md](docs/completed-references/app-confirm-dialogs.md)）
- ✅ 交易新增、修改、刪除成功已試用 `swal2` auto-dismiss toast。

## 導航與頁面架構

- ✅ #19、#25 修正設定子頁捲動還原及重新整理後的返回路徑，並在開發工具顯示建置環境。已於 Staging 驗收並隨 Prod `2be7f30` 上線。
- ✅「開發工具」集中顯示建置資訊，提供短訊息、長訊息與連續通知測試，並保留獨立的危險操作警示區。
- ✅ `SettingsPage` 已拆解完成，container 退回 routing / overview / render switch 形狀（約 1168 行降到 483 行）：更名 state 與 inline status 歸各 Section、Pull dialog 獨立成 component、CSV 的解析／映射／匯出字串組裝／下載與 `ImportPreview` 型別集中在 `services/csvService.ts`；db 寫入與同步 orchestration 刻意留在 container。（紀錄：[settings-page-decomposition.md](docs/completed-references/settings-page-decomposition.md)）
- ✅ `TagManagementSection` 與 `MerchantManagementSection` 各自持有更名流程 state（選取、新名稱、預覽、送出、相關交易與 inline status），`SettingsPage` 只負責 routing 與 props 透傳；切換設定子頁再返回會重置選取與預覽。（紀錄：[section-owned-rename-state.md](docs/completed-references/section-owned-rename-state.md)）
- ✅ 年度雲端同步的年份選擇 dialog 已從 `SyncSection` 抽成 `components/settings/PullYearDialog.tsx`，自管選取年份、送出狀態與自己的 inline status；`SyncSection` 只留同步設定表單與入口按鈕。（紀錄：[pull-year-dialog.md](docs/completed-references/pull-year-dialog.md)）
- ✅ `SettingsPage` 共用的 `status` state 已拆解到各 Section（偏好 / AI / 同步 / 匯入匯出 / 危險操作）自管，並抽出共用 `SettingsFeedbackCard`；container 移除 `status`／`renderStatusMessage` 與 `section !== 'merchant'` special case，年度雲端同步 dialog 也移入 `SyncSection`。（紀錄：[section-owned-status-state.md](docs/completed-references/section-owned-status-state.md)）
- ✅ CSV 的純字串層（`CSV_HEADERS`、`splitCSVIntoRows`、`parseCSVLine`）已從 `SettingsPage` 搬到 `services/csvService.ts`，container 改為 import 使用；解析行為與匯出位元組完全不變，row → `Transaction` 映射與 db 寫入仍留在 container。（紀錄：[csv-service-string-layer.md](docs/completed-references/csv-service-string-layer.md)）
- ✅ 交易編輯頁面底部已顯示同步狀態，待同步與同步失敗交易可直接點左側狀態圖示觸發單筆上傳。（紀錄：[transaction-edit-sync-status-retry.md](docs/completed-references/transaction-edit-sync-status-retry.md)）
- ✅ `SettingsPage` 已升級為設定入口清單，偏好設定、AI 設定、同步設定、Tag 管理、匯入匯出與危險操作已各自進入設定子頁。（紀錄：[settings-section-pages.md](docs/completed-references/settings-section-pages.md)）
- ✅ 同步狀態頁已支援返回來源感知：從 `SettingsPage` 進入時返回設定頁，從首頁進入時返回首頁。
- ✅ `SyncStatusPage` 已支援預設隱藏已成功項目的篩選，讓使用者聚焦尚未處理或失敗的資料。
- ✅ 同步狀態頁的交易項目已可直接開啟既有編輯 modal，方便就地修正待同步或失敗資料。
- ✅ `SettingsPage` 已保留設定 section 元件作為各設定子頁的內容元件，並以玻璃感功能子卡牌完成視覺一致化。
- ✅ 商家管理曾從 `SettingsPage` 內嵌區塊拆出以解決長清單撐開設定頁的問題，後續已重新整併為正式設定子頁。
- ✅ 商家管理已重新整併為 `SettingsPage` 的正式設定子頁，與 Tag 管理、同步設定等共用設定首頁卡片、子頁 routing 與返回行為。（紀錄：[merchant-management-settings-subpage.md](docs/completed-references/merchant-management-settings-subpage.md)）

## 首頁與日曆體驗

- ✅ 交易列表項目的 Tag 已移到專屬第三行並允許換行，統計頁明細等窄容器下 tag 也完整顯示；第二行回到次要文字、支付方式與金額，有 tag 的列會比沒有 tag 的列高。（紀錄：[transaction-item-tags-third-row.md](docs/completed-references/transaction-item-tags-third-row.md)）
- ✅ 交易列表項目的 Tag 已改為顯示在第二行、接在次要文字之後，主要文字取回整行寬度；第二行空間不足時由次要文字先截斷，tag 儘量完整，只有單一 tag 超過整行時才截斷。（紀錄：[transaction-item-tags-second-row.md](docs/completed-references/transaction-item-tags-second-row.md)）
- ✅ 交易列表項目的 Tag 已改為小型 pill 顯示在交易名稱（主要文字）右邊，不再附加於次要文字尾端；主要文字太長時截斷並保留空間給 tag，沒有 tag 則不保留空間。（紀錄：[transaction-item-inline-tags.md](docs/completed-references/transaction-item-inline-tags.md)）
- ✅ 偏好設定可一次隱藏首頁的左右導覽按鈕（上半月曆左右、下半日期左右），預設顯示，隱藏後仍可左右滑動切換，週／月切換鈕與新增交易按鈕不受影響。（紀錄：[home-nav-arrow-visibility.md](docs/completed-references/home-nav-arrow-visibility.md)）
- ✅ 新增、複製或編輯交易儲存後，首頁會同步切到該筆交易日期，避免資料已建立但日列表停在舊日期。
- ✅ 首頁月曆已支援左右滑動切換月份，且下方交易列表已支援左右滑動切換前後日。（紀錄：[home-week-calendar.md](docs/completed-references/home-week-calendar.md)）
- ✅ 首頁已支援週／月切換模式，並會記住使用者最後一次選擇；週模式聚焦近期日期與交易，月模式保留整月分布檢視，且導覽手勢會跟隨模式切換。
- ✅ 今天按鈕已移除光暈效果，避免上方出現被截斷的視覺問題。（紀錄：[today-button-glow-clipping.md](docs/completed-references/today-button-glow-clipping.md)）
- ✅ 交易項目的支付方式已支援文字／圖示顯示偏好，預設保留文字並可在偏好設定切換，圖示模式使用與新增／編輯 modal 一致的圖示。（紀錄：[payment-method-icons.md](docs/completed-references/payment-method-icons.md)）

## 設定頁體驗

- ✅ 設定頁（含所有設定子頁）底部顯示建置識別 `v<version> · <commit> · <build 時間>`，值在 build 時烤進 bundle，用來判斷 PWA 是否已換到新的 service worker。（紀錄：[settings-build-version.md](docs/completed-references/settings-build-version.md)）

- ✅ Tag 更名互動已對齊商家更名：預設只顯示預覽按鈕、預覽後才出現黃色預覽卡與確認按鈕、確認送出中顯示旋轉 icon，feedback card 樣式移除 ⚠️ icon、更名完成後直接選到新 tag 編輯畫面，與商家更名共用相同節奏。（紀錄：[tag-rename-confirm-alignment.md](docs/completed-references/tag-rename-confirm-alignment.md)）
- ✅ 危險操作已新增刪除範例資料按鈕，依 `sample-tx-` id prefix 預覽並刪除由範例資料入口建立的交易，不影響使用者自行建立的紀錄。（紀錄：[delete-sample-data-button.md](docs/completed-references/delete-sample-data-button.md)）
- ✅ 共用頁面 header 已對齊 PWA 外框色，並縮減上方留白，讓設定頁與同步狀態等頁面在手機 PWA 上更連續。（紀錄：[settings-header-color.md](docs/completed-references/settings-header-color.md)）

## 商家與資料維護

- ✅ #18 商家大分類篩選、商家與 Tag 收合搜尋和鉛筆編輯已通過 Preview 驗收，隨 Prod `2be7f30` 上線。（紀錄：[management-filters.md](docs/completed-references/management-filters.md)）
- ✅ #21 商家及 Tag 批次修改會在寫入前核對預覽快照，阻擋跨分頁覆寫較新交易。已於 Staging 驗收並隨 Prod `2be7f30` 上線。
- ✅ Tag 管理已支援移除 tag，或將 `Ipass永豐` 拆成獨立的 `Ipass`、`永豐` 兩個 tag；移除入口為預覽鍵右側的垃圾桶按鈕，三種操作共用同一組預覽卡與確認鈕。每筆交易寫回前會對完整 tag 清單去重並依 code point 排序，新增／編輯交易的儲存路徑也共用同一個序列化器。（紀錄：[tag-remove-and-split.md](docs/completed-references/tag-remove-and-split.md)）
- ✅ 新增／修改交易的 tag 建議點擊不再被輸入框 blur 搶先：chip 攔截 pointer/mouse down 保住輸入框 focus，選取建議時只加入點到的建議並清空未確認的輸入片段；Enter、空格分隔與失焦提交的既有路徑不變。（紀錄：[tag-suggestion-click-blur-race.md](docs/completed-references/tag-suggestion-click-blur-race.md)）
- ✅ 商家管理已加入商家搜尋與每次 200 筆的「載入更多」，降低大量商家清單的初次渲染成本。（紀錄：[merchant-management-search-pagination.md](docs/completed-references/merchant-management-search-pagination.md)）
- ✅ 商家名稱調整已補齊正規化驗證、合併提醒、共用 feedback card 與更名後直接選到新商家的 UI 狀態。（紀錄：[merchant-rename-validation.md](docs/completed-references/merchant-rename-validation.md)）
- ✅ 已支援商家更名，並確認既有交易紀錄、搜尋、統計與同步資料都能一致反映新名稱。

## 統計與分析

- ✅ 幣別卡片右上角的篩選徽章改用一般字距、不再轉大寫，中文不再被拉開；組成達三段以上時收合為「N 項篩選」，完整內容保留在 tooltip 與 `aria-label`，避免手機寬度下徽章折成多行。
- ✅ 統計頁篩選面板新增預設開啟的「排除未來交易」選項，排除 `timestamp` 嚴格晚於當下的交易，套用到篩選選項清單、幣別總額、類別彙整、商家彙整、展開明細與趨勢圖；關閉即可重新納入。選項不持久化，離開統計頁再回來回到預設開啟。（紀錄：[stats-exclude-future-toggle.md](docs/completed-references/stats-exclude-future-toggle.md)）
- ✅ 統計頁「依類別／依商家彙整」展開中的那一列會與下方展開面板接成一張連續卡片（父列去掉下緣圓角與下邊框、面板去掉上緣圓角並沿用同一組選中色邊框），面板內再以「<類別名>的子類別」與「<類別名>的交易明細」小標分段，讓子類別卡與交易明細讀得出隸屬於被展開的類別而非同層的另一批卡片。（紀錄：[stats-category-expansion-grouping.md](docs/completed-references/stats-category-expansion-grouping.md)）
- ✅ 趨勢圖的圖例責任移到焦點月分類明細：新增 `單月` / `近 12 月` 兩個數值欄與「顯示所有類別」切換（收合依單月金額排序並保留 5 列上限，展開列出視窗內全部類別、依堆疊順序排序、0 值列降階），底部「類別 · 可多選」chip 列與整個隱藏類別機制一併移除。圖區空狀態因此從三路收成兩路。（紀錄：[stats-trend-legend.md](docs/completed-references/stats-trend-legend.md)）
- ✅ 統計頁篩選面板新增「類別」多選篩選，與既有的 Tag、支付方式並列，採 OR 規則且只列出目前期間出現過的類別；切換期間時仍有效的選取會保留。一併修正趨勢圖空狀態文案的判斷順序，讓「完全沒有資料」不再誤報成「沒有選取任何類別」。（紀錄：[stats-category-filter.md](docs/completed-references/stats-category-filter.md)）
- ✅ 統計頁新增「趨勢」分頁，以近 12 個月滾動視窗的堆疊長條圖呈現每月收支組成，可切換收支、依類別多選篩選並以「全選／取消全選」兩下隔離單一類別；沒有交易的月份保留欄位畫成 0。圖表為手刻 SVG，未引入圖表套件。（紀錄：[stats-monthly-trend-chart.md](docs/completed-references/stats-monthly-trend-chart.md)）
- ✅ 統計頁 Tag 篩選已支援多選，採 AND 規則：交易必須同時具有全部已選 tag 才納入統計。選取 `Ipass` 與 `永豐` 時只保留兩者兼具的交易，`Ipass永豐` 這種相似 tag 不會被誤判。（紀錄：[stats-multi-tag-filter.md](docs/completed-references/stats-multi-tag-filter.md)）
- ✅ 統計頁「依類別彙整」區塊已改為預設收合，點擊標題列才展開內容，維持單頁排版。（紀錄：[stats-collapsible-category.md](docs/completed-references/stats-collapsible-category.md)）
- ✅ 統計頁的子類別摘要已加入沿用主類別顏色的 progress bar 與佔比，可在展開類別後快速比較子類別佔比。（紀錄：[stats-subcategory-progress-bars.md](docs/completed-references/stats-subcategory-progress-bars.md)）
- ✅ 統計頁可從「依照類別分析」的子類別卡牌按下排除按鈕，將該子類別從統計與交易明細移除；已排除清單存於 local storage，並提供清除單一或全部排除條件。（紀錄：[stats-excluded-subcategories.md](docs/completed-references/stats-excluded-subcategories.md)）
- ✅ 統計頁在沒有收入資料時，整段隱藏收入摘要卡、收入明細與收入類別群組，避免空狀態佔用畫面。（紀錄：[stats-hide-empty-income.md](docs/completed-references/stats-hide-empty-income.md)）
- ✅ 統計頁「依照類別分析」的類別卡牌已移除類別名稱旁邊的「支出」／「收入」 pill badge，型別資訊改由上方群組標題單一來源呈現。（紀錄：[stats-category-type-badge-removal.md](docs/completed-references/stats-category-type-badge-removal.md)）
- ✅ 統計頁已加入依類別彙整區塊，支援金額、筆數、子類別摘要與交易展開。（紀錄：[category-stats.md](docs/completed-references/category-stats.md)）
- ✅ 統計頁已加入依商家彙整區塊，支援展開後查看商家交易列表，並可分幣別呈現常去商家與消費分布。（紀錄：[merchant-stats.md](docs/completed-references/merchant-stats.md)）
- ✅ 統計頁交易明細的可見日期已縮短為 `MM-dd`，把橫向空間留給交易名稱；完整的 `yyyy-MM-dd HH:mm` 保留在 title 與 aria-label，其他共用 `TransactionItem` 的頁面維持原格式。（紀錄：[stats-transaction-datetime-compact.md](docs/completed-references/stats-transaction-datetime-compact.md)）
- ✅ 統計卡片顯示多幣別時已改用統一圖示表示，不使用文字。

## 匯入與外部資料

- ✅ 設定備份與還原（JSON）已完成：先把僅存於 localStorage 的兩個偏好（月曆檢視模式、統計排除子類別）以一次性遷移搬進 Dexie `settings`，讓所有設定集中在單一儲存層；「匯入匯出」再新增設定 JSON 的匯出與還原，與既有交易 CSV 併成兩檔備份模型。整張 `settings` 表 dump 因此日後新增的 key 自動納入備份，`geminiApiKey`／`syncToken`／`pullReports` 為預設不勾的選配項，還原採 merge 語意且先預覽後套用。（紀錄：[settings-backup.md](docs/completed-references/settings-backup.md)）
- ✅ 年度雲端同步已完成並端到端驗證：前端入口、年份選擇、mock API、本地同步報告與報告 UI 皆可用；新版 GAS `action: "get"` 已部署，並以真實 Google Sheets 驗證 PUSH 與四種 PULL 分類；過程中發現並修正 `readableDateTime` 被 Sheets coerce 導致的假性同步 churn（conflict detection 排除該衍生欄位、pull 一律重算）。（紀錄：[manual-cloud-pull.md](docs/completed-references/manual-cloud-pull.md)）
- ✅ MOZE 轉檔工具已整理成獨立 private repo `rexx/cozy-migration`，工具程式與個人財務資料分成兩個並列目錄：repo 只追蹤 source（轉檔 script、Swift `realm_exporter`、MOZE 對 Cozy 的類別對照表），realm 匯出、收據照片與各年份 CSV 留在版控外的本機資料目錄。`.gitignore` 採 allow-list（`/*` 全擋再逐路徑放行），不靠列舉排除項，日後新落進來的資料檔預設就不會進版控；`moze_categories.csv` 雖然是類別清單也刻意排除，因為第二欄帶各類別的交易筆數。

## AI 功能

- ✅ 新增交易頁的 AI 快速填寫已改為「支出 / AI / 收入」並列的 tab；AI tab 夾在中間、只顯示 Sparkles icon，切到 AI tab 才會顯示 AI 輸入區並自動 focus，解析成功後 tab 自動切回支出／收入並在表單頂端顯示「AI 已填入欄位」摘要。（紀錄：[add-transaction-ai-tab.md](docs/completed-references/add-transaction-ai-tab.md)）
- ✅ 等待 Gemini API 回應時已新增更明確的 SVG 外框流動動畫，讓使用者知道 AI 正在解析中。（紀錄：[gemini-loading-animation.md](docs/completed-references/gemini-loading-animation.md)）
- ✅ 將目前已存在的 `Gemini` 相關功能打開並接到可用入口，補齊必要的設定、錯誤提示與使用者回饋。（紀錄：[gemini-entrypoint.md](docs/completed-references/gemini-entrypoint.md)）

## PWA 與離線

- ✅ #4 建立 bundle size baseline 與 `npm run bundle:check`；以主 JS 原始／gzip 大小及 Workbox precache 總量作為建置預算，並由 CI 驗證。（紀錄：[bundle-size-baseline.md](docs/completed-references/bundle-size-baseline.md)）

- ✅ 對齊 rexx app 群組的 PWA 設定基準：移除重複的 precache 項目（27 → 19，重複 8 → 0）、清掉與文件矛盾的 `env(safe-area-inset-*)` 用法、manifest 補 `id` 與 `lang`。（紀錄：[pwa-config-alignment.md](docs/completed-references/pwa-config-alignment.md)）

## App icon 與品牌資產

- ✅ App icon 已取得 iOS 26 的 Liquid Glass 系統加工：`icon.svg` 改為透明底的純線稿（口袋輪廓、縫線、實心錢幣、兩顆 AI 星星），由新增的 `npm run icons:generate` 從單一 SVG 來源產出所有 PNG 與 `favicon.ico`，manifest 補上 `purpose` 與 maskable icon。實機確認觸發條件是透明背景，且主體內部不能填滿。（紀錄：[app-icon-ios-liquid-glass.md](docs/completed-references/app-icon-ios-liquid-glass.md)）

## 部署

- ✅ #17、#20 同一儲存庫支援 Prod、Staging 與 PR Preview。Prod 與 Staging 均已核對為 `2be7f30`。關閉 PR 時，無 Preview 的情境已驗證，#18 的既有 Preview 也已自動清理，原網址回傳 HTTP 404。（紀錄：[pages.md](docs/pages.md)）
