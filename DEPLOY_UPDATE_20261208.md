# 2026-12-08 更新

維持 Render Free，原首頁與USB採集流程保留。

新增：
- `/drive.html`：Google OAuth（PKCE/state）、Google Picker、影片串流、標註專案JSON匯入。
- `/annotate.html`：四階段標註格式、RMS/ADC圖、使用者觀察與排除紀錄、離線模型結果顯示。
- `/results.html`：12/04跨錄製四階段辨識公開彙總，不含原始數據。

提交不包含影片、EMG/IMU CSV或含原始樣本的標註JSON。
Google憑證尚未設定時會顯示待設定，不假裝已連線。
Google新密鑰只在Render Environment填入；不要提交到GitHub。
設定步驟見 `GoogleDrive串接設定.txt`。

Render免費環境尚無持久共享標註後端。`SHARED_STORAGE_ENABLED`預設關閉，避免把臨時SQLite誤認為永久保存。外部持久資料庫完成前，請匯出標註JSON備份。
雲端RF訓練與IMU內網代理未啟用，訓練按鈕停用。
此部署尚未把本機原影片搬到雲端，也尚未完成多人共同編輯保存。

## Drive影片返回工作台修正

- 選取影片後，「帶入影片工作台」與「返回影片工作台」都會帶入連結。
- 可指定套用哪筆錄製；更換不同影片前須確認，並撤回舊影片的同步與審核。
- 影片ID放在各Session的video.drive_file_id，匯出JSON會一併保留。
- 此瀏覽器的IndexedDB保存目前草稿，跨頁與重整可恢復；不保存影片二進位或Google token。
- 純影片可先播放與切段，匯入感測器前明確標為影片模式，不產生假肌電資料。
- 不代表永久共享資料庫已完成。換電腦仍須載入專案JSON及取得Drive存取權。
