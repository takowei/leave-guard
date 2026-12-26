// 實驗頁：模擬考試頁面，把所有「不是手指碰網頁造成」的訊號都當成離開，並寫出訊號名稱。
(function () {
  const TOUCH_SETTLE_MS = 700;
  const START_SETTLE_MS = 1500;
  const TOP_EDGE_PX = 40;
  const ANSWERS = { q1: "b", q2: "b", q3: "10" };
  // 回到頁面、觸碰、捲動時本來就會有的訊號，只列入紀錄，不警告。
  const HARMLESS =
    /touchstart|touchend|pointer|mouse|click|key|input|change|submit|focusin|取得焦點|變成 true|變成 visible|恢復$|改變$|resize$|pageshow|resume|invalid|toggle|select|load|progress/;
  const GUARD_REASONS = {
    hidden: "切換分頁或 App（hidden）",
    blur: "網頁失去焦點（blur）",
    panel: "面板或鍵盤蓋住網頁（panel）",
    unload: "關閉或重新整理（beforeunload）",
    back: "按上一頁（popstate）",
    link: "點連結離開",
    sleep: "網頁停止執行（sleep）",
    systemui: "觸控中斷或畫面停止更新（systemui）",
  };

  const $ = (id) => document.getElementById(id);
  let startedAt = null;
  let warnings = 0;
  let isWarning = false;
  let lastTouch = 0;

  const isTyping = () => document.activeElement === $("q3");
  const isTouching = () => performance.now() - lastTouch < TOUCH_SETTLE_MS;

  function addLog(text) {
    const item = document.createElement("li");
    item.textContent = `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒　${text}`;
    $("log").append(item);
  }

  function warn(reason) {
    if (!isWarning) {
      isWarning = true;
      warnings += 1;
      $("reasons").replaceChildren();
      $("count").textContent = `警告 ${warnings} 次`;
      $("warning").showModal();
    }
    const isListed = [...$("reasons").children].some((item) => item.textContent === reason);
    if (isListed) return;
    const item = document.createElement("li");
    item.textContent = reason;
    $("reasons").append(item);
    addLog(`⚠️ 警告：${reason}`);
  }

  function handleSignal(key, text) {
    if (startedAt === null) return;
    addLog(text);
    if (performance.now() - startedAt < START_SETTLE_MS || HARMLESS.test(key)) return;
    if (key.includes("focusout")) {
      // 警告視窗與手指點別處都會讓輸入框失去焦點，不算離開。
      if (!isWarning && !isTouching()) warn("輸入框失去焦點（focusout）");
      return;
    }
    if (key.startsWith("可視高減少") && (isTyping() || isTouching())) return;
    if (key.endsWith("停住") && isTouching()) return;
    warn(text);
  }

  function trackTouch() {
    const options = { passive: true, capture: true };
    const markTouch = () => (lastTouch = performance.now());
    for (const name of ["touchstart", "touchmove", "touchend", "pointerdown", "keydown"]) {
      document.addEventListener(name, markTouch, options);
    }
    let startY = null;
    document.addEventListener("touchstart", (e) => (startY = e.touches[0].clientY), options);
    document.addEventListener(
      "touchmove",
      ({ touches }) => {
        if (startedAt === null || startY === null || startY > TOP_EDGE_PX) return;
        if (touches[0].clientY - startY < TOP_EDGE_PX) return;
        startY = null;
        warn("手指從網頁最上緣往下滑");
      },
      options,
    );
  }

  const guard = new window.LeaveGuard({
    isEnabled: (type) => type in GUARD_REASONS,
    onLeave: ({ type }) => warn(GUARD_REASONS[type]),
    onEvent: ({ type }) => warn(GUARD_REASONS[type]),
  });

  function start() {
    startedAt = performance.now();
    $("intro").hidden = true;
    $("quiz").hidden = false;
    $("record").hidden = false;
    guard.start();
  }

  function submit(event) {
    event.preventDefault();
    const answers = new FormData($("quiz"));
    const correct = Object.keys(ANSWERS).filter(
      (name) => String(answers.get(name) ?? "").trim() === ANSWERS[name],
    );
    $("score").textContent = `答對 ${correct.length} 題，共 3 題。警告 ${warnings} 次。`;
  }

  async function copyLog() {
    const lines = [...$("log").children].map((item) => item.textContent);
    try {
      await navigator.clipboard.writeText([navigator.userAgent, ...lines].join("\n"));
      $("copy").textContent = "已複製";
    } catch {
      $("copy").textContent = "無法複製，請改用截圖";
    }
  }

  function closeWarning() {
    lastTouch = performance.now();
    $("warning").close();
    isWarning = false;
  }

  function reportBlocked(action) {
    $("blocked").textContent = `這份測驗不能複製，已擋下：${action}`;
    if (startedAt !== null) addLog(`已擋下：${action}`);
  }

  trackTouch();
  new window.CopyGuard(document.body, reportBlocked);
  new window.SignalCollector(handleSignal);
  $("start").addEventListener("click", start);
  $("quiz").addEventListener("submit", submit);
  $("copy").addEventListener("click", copyLog);
  $("back").addEventListener("click", closeWarning);
  $("warning").addEventListener("cancel", (event) => event.preventDefault());
})();
