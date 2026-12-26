# 離開警報

偵測使用者離開網頁的行為，跳出警告並留下紀錄。純靜態網站，直接開啟 `index.html` 即可。

- `leave-guard.js`：偵測核心，沒有相依套件，可單獨用在其他網站
- `monitor.html`、`app.js`、`style.css`：離開警報，介面、紀錄、警示音與通知
- `signal-collector.js`、`calibration.js`：收集所有瀏覽器訊號，學習這支手機下拉通知欄時的特徵
- `copy-guard.js`、`copy-guard.css`：擋下選取、複製、長按選單、拖曳與列印
- `index.html`、`arena.js`：首頁，攻防戰，題目畫成圖片、限時、浮水印、離開就遮住
- `quiz.html`：測驗實驗頁，警告時寫出觸發的訊號
- `signals.html`：診斷頁，列出手機瀏覽器送出的原始訊號

## 用在其他網站

```html
<script src="leave-guard.js"></script>
<script>
  const guard = new LeaveGuard({
    onLeave: ({ type }) => console.warn("離開", type),
    onReturn: ({ type, duration }) => console.warn("回來", type, duration),
    onEvent: ({ type }) => console.warn("事件", type),
    confirmExit: async () => confirm("確定要離開嗎？"),
  });
  startButton.addEventListener("click", () => guard.start());
</script>
```

## 發布

先執行 `bash release.sh` 更新版本號，再 commit 與 push。使用者的網址固定，網頁會自動換到新版。

## 測試

```bash
bun install
LD_LIBRARY_PATH=~/.cache/pw-libs/root/usr/lib/x86_64-linux-gnu npm test
```

`LD_LIBRARY_PATH` 只有缺 Chromium 系統函式庫的機器需要；瀏覽器位置可用 `CHROME_PATH` 指定。
切分頁與視窗失焦在無頭瀏覽器中以模擬事件測試，改動這部分後請用真的瀏覽器再試一次。
