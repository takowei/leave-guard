// 診斷頁：列出 SignalCollector 收到的所有訊號。
(function () {
  const $ = (id) => document.getElementById(id);
  const log = $("log");
  let startedAt = performance.now();

  function add(text) {
    const item = document.createElement("li");
    item.textContent = `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒　${text}`;
    log.append(item);
    $("empty").hidden = true;
  }

  new window.SignalCollector((_key, text) => add(text));

  $("clear").addEventListener("click", () => {
    log.replaceChildren();
    $("empty").hidden = false;
    startedAt = performance.now();
  });
  $("full").addEventListener("click", () => {
    const root = document.documentElement;
    if (!root.requestFullscreen) add("不支援全螢幕");
    else root.requestFullscreen().catch(() => add("無法進入全螢幕"));
  });
  $("copy").addEventListener("click", async () => {
    const lines = [...log.children].map((item) => item.textContent);
    try {
      await navigator.clipboard.writeText([navigator.userAgent, ...lines].join("\n"));
      $("copy").textContent = "已複製";
    } catch {
      $("copy").textContent = "無法複製，請改用截圖";
    }
  });
  $("device").textContent = navigator.userAgent;
})();
