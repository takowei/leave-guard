// 診斷用：監聽瀏覽器提供的所有事件，並定時比對畫面狀態，不做任何判斷。
(function () {
  const POLL_MS = 100;
  const GAP_MS = 300;
  // 這些會連續觸發，洗掉其他紀錄。
  const NOISY =
    /move$|rawupdate$|^scroll|^device|^animation|^transition|^selection|^(mouse|pointer)(over|out)$/;
  const LABELS = { blur: "blur 失去焦點", focus: "focus 取得焦點" };
  const $ = (id) => document.getElementById(id);
  const log = $("log");
  let startedAt = performance.now();
  let lastFrame = startedAt;
  let lastPoll = startedAt;
  let snapshot = readState();

  function readState() {
    return {
      焦點: document.hasFocus(),
      顯示: document.visibilityState,
      內高: window.innerHeight,
      外高: window.outerHeight,
      可視高: Math.round(window.visualViewport?.height ?? 0),
      可用高: screen.availHeight,
      視窗Y: window.screenY,
      全螢幕: Boolean(document.fullscreenElement),
    };
  }

  function add(text) {
    const item = document.createElement("li");
    item.textContent = `${((performance.now() - startedAt) / 1000).toFixed(1)} 秒　${text}`;
    log.append(item);
    $("empty").hidden = true;
  }

  function eventNames(target) {
    const names = new Set();
    for (const key in target) if (key.startsWith("on")) names.add(key.slice(2));
    return [...names].filter((name) => !NOISY.test(name));
  }

  function listenAll(target, label, extra = []) {
    if (!target) return;
    for (const name of new Set([...eventNames(target), ...extra])) {
      target.addEventListener(
        name,
        (event) => {
          if (event.target === target) add(`${label} ${LABELS[name] ?? name}`);
        },
        { passive: true },
      );
    }
  }

  listenAll(window, "視窗", ["pagehide", "pageshow"]);
  listenAll(document, "文件", ["visibilitychange", "freeze", "resume"]);
  listenAll(window.visualViewport, "可視區");
  listenAll(screen.orientation, "方向");
  for (const name of ["touchstart", "touchend", "touchcancel", "pointercancel"]) {
    document.addEventListener(name, () => add(`觸控 ${name}`), { passive: true, capture: true });
  }

  setInterval(() => {
    const now = performance.now();
    if (now - lastPoll > GAP_MS) add(`計時器停住 ${Math.round(now - lastPoll)} 毫秒`);
    lastPoll = now;
    const next = readState();
    for (const [key, value] of Object.entries(next)) {
      if (value !== snapshot[key]) add(`${key}：${snapshot[key]} 變成 ${value}`);
    }
    snapshot = next;
  }, POLL_MS);

  requestAnimationFrame(function onFrame(now) {
    if (now - lastFrame > GAP_MS) add(`畫面停住 ${Math.round(now - lastFrame)} 毫秒`);
    lastFrame = now;
    requestAnimationFrame(onFrame);
  });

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
