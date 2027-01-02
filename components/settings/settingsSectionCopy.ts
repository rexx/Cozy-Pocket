export const SETTINGS_SECTION_COPY = {
  preferences: {
    title: '偏好設定',
    description: '調整預設幣別、可用幣別與交易列表支付方式顯示。',
  },
  ai: {
    title: 'AI 設定',
    description: '設定 Gemini API key，讓新增交易可使用 AI 快速填寫。',
  },
  sync: {
    title: '同步設定',
    description: '管理連線、交易上傳與年度資料同步。',
  },
  'sync-connection': {
    title: '連線設定',
    description: '管理雲端網址與 Token。',
  },
  tags: {
    title: 'Tag 管理',
    description: '整理 tag 名稱，並查看相關交易。',
  },
  merchant: {
    title: '商家管理',
    description: '整理商家名稱，並查看相關交易。',
  },
  'import-export': {
    title: '匯入匯出',
    description: '匯入匯出交易與設定的備份檔。',
  },
  danger: {
    title: '開發工具',
    description: '建置資訊、測試通知、管理範例及重置本機資料。',
  },
} as const;
