# 待決策事項

## 2026-12-10：是否啟用 GitHub Pages 公開部署

- **狀態**：待專案擁有者確認。
- **現況**：GitHub Actions 部署工作流程已存在，但最近的執行在 `configure-pages` 收到 `HttpError: Not Found`。執行記錄指出儲存庫尚未啟用或設定 Pages：<https://github.com/310115-eatshit/67676767767/actions/runs/48449209996>。
- **影響**：啟用後，Actions 會將 `main` 分支的靜態網站發布到公開的 GitHub Pages 網址。
- **建議**：按照路線圖，在 Settings → Pages 將 Build and deployment 來源設為 GitHub Actions，完成首次部署並確認公開網址可讀。這是公開發布的帳號設定，應由擁有者在確認後操作。
- **可先進行的工作**：繼續完善原型、測試程式及維護路線圖和經驗紀錄；公開部署前無需更改既有 workflow。
