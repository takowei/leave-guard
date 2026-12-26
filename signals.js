// 診斷用：列出瀏覽器送出的原始訊號，不做任何過濾或合併。
(function () {
  const POLL_MS = 100;
  const FRAME_GAP_MS = 400;
  const SOURCES = [
    [window, ["blur", "focus", "pagehide", "pageshow", "resize"]],
    [document, ["visibilitychange", "freeze", "resume", "fullscreenchange"]],
    [document, ["touchstart", "touchend", "touchcancel", "pointercancel"]],
    [window.visualViewport, ["resize"]],
  ];
  const log = document.getElementById("log");
  const empty = document.getElementById("empty");
  let startedAt = performance.now();
  let hadFocus = document.hasFocus();
  let lastFrame = performance.now();

  const LABELS = { blur: "blur 失去焦點", focus: "focus 取得焦點" };

  function add(name) {
    const item = document.createElement("li");
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    const focus = document.hasFocus() ? "有焦點" : "無焦點";
    item.textContent = `${seconds} 秒　${LABELS[name] ?? name}（${document.visibilityState}，${focus}）`;
    log.append(item);
    empty.hidden = true;
  }

  for (const [target, names] of SOURCES) {
    const prefix = target === window.visualViewport ? "viewport " : "";
    for (const name of names) {
      target?.addEventListener(name, () => add(prefix + name), { passive: true });
    }
  }

  setInterval(() => {
    if (document.hasFocus() === hadFocus) return;
    hadFocus = !hadFocus;
    add("hasFocus 改變");
  }, POLL_MS);

  requestAnimationFrame(function onFrame(now) {
    if (now - lastFrame > FRAME_GAP_MS) add(`畫面停住 ${Math.round(now - lastFrame)} 毫秒`);
    lastFrame = now;
    requestAnimationFrame(onFrame);
  });

  document.getElementById("clear").addEventListener("click", () => {
    log.replaceChildren();
    empty.hidden = false;
    startedAt = performance.now();
  });
  document.getElementById("device").textContent = navigator.userAgent;
})();
