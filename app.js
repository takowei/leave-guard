(function () {
  const STORE_KEY = "leave-guard";
  const LOCK_NAME = "leave-guard-tab";
  const MAX_LOG = 500;
  const TITLE = document.title;

  // alert：跳出警告；notice：只記錄並短暫提示，因為很可能不是真的離開。
  const DETECTORS = {
    hidden: {
      name: "切換分頁、縮到最小",
      hint: "開一個新分頁再回來",
      warning: "你切換了分頁，或把視窗縮到最小",
      level: "alert",
    },
    blur: {
      name: "改用其他視窗或程式",
      hint: "點一下別的視窗，或點網址列",
      warning: "你點到了這個網頁以外的地方",
      level: "alert",
    },
    systemui: {
      name: "下拉手機通知欄、功能列",
      hint: "每支手機不同，請先在下方校準",
      warning: "你可能拉出了手機的通知欄或功能列",
      level: "alert",
    },
    panel: {
      name: "打開 Gemini 等瀏覽器面板",
      hint: "打開「問問 Gemini」，或點網址列打字",
      warning: "瀏覽器面板或鍵盤蓋住了網頁，例如 Gemini、網址列",
      level: "alert",
    },
    unload: {
      name: "關閉、重新整理、改網址",
      hint: "按 F5，會先跳出瀏覽器的確認視窗",
      warning: "你嘗試關閉、重新整理或離開這一頁",
      level: "alert",
    },
    back: {
      name: "按上一頁",
      hint: "按瀏覽器的上一頁",
      warning: "你按了上一頁",
      level: "alert",
    },
    link: {
      name: "點連結離開",
      hint: "點下方的測試連結",
      warning: "這個連結會帶你離開這一頁",
      level: "alert",
    },
    fullscreen: {
      name: "退出全螢幕",
      hint: "進入全螢幕後按 Esc",
      warning: "你退出了全螢幕",
      level: "alert",
    },
    sleep: {
      name: "電腦睡眠或網頁被凍結",
      hint: "讓電腦睡眠再喚醒",
      warning: "電腦睡眠過，或網頁曾停止執行",
      level: "alert",
    },
    idle: {
      name: "60 秒沒有任何操作",
      hint: "放著滑鼠和鍵盤不動",
      warning: "你已經 60 秒沒有任何操作",
      level: "alert",
    },
    pointer: {
      name: "滑鼠移出網頁",
      hint: "把滑鼠移到分頁列",
      warning: "滑鼠移出了網頁",
      level: "notice",
    },
    resize: {
      name: "視窗明顯縮小、分割畫面",
      hint: "把視窗拉到一半大小",
      warning: "視窗明顯縮小，可能正在分割畫面",
      level: "notice",
    },
    screen: {
      name: "接了第二個螢幕",
      hint: "只有部分瀏覽器支援",
      warning: "這台電腦接了第二個螢幕",
      level: "notice",
    },
  };
  // 上次沒有正常停止監看，重新載入後補記的紀錄，不能個別開關。
  const GONE = { warning: "你離開過這一頁，現在才回來", level: "alert" };

  const $ = (id) => document.getElementById(id);
  const describe = ({ type, label }) => {
    const detector = DETECTORS[type] ?? GONE;
    return label ? { ...detector, warning: `偵測到你可能在：${label}` } : detector;
  };
  const formatTime = (ms) => new Date(ms).toLocaleTimeString("zh-TW", { hour12: false });

  function formatDuration(ms) {
    const seconds = Math.max(1, Math.round(ms / 1000));
    if (seconds < 60) return `${seconds} 秒`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
    return `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分`;
  }

  function loadState() {
    const empty = {
      active: false,
      startedAt: null,
      lastSeen: null,
      log: [],
      disabled: [],
      learned: [],
    };
    try {
      return { ...empty, ...JSON.parse(localStorage.getItem(STORE_KEY)) };
    } catch {
      return empty; // 資料損壞或瀏覽器禁用儲存時，從空白開始
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      $("storage-error").hidden = false;
    }
  }

  const state = loadState();
  const calibration = new window.Calibration();
  let audio = null;
  let pendingExit = null;
  let toastTimer = null;

  const guard = new window.LeaveGuard({
    isEnabled: (type) => !state.disabled.includes(type),
    onLeave: handleLeave,
    onReturn: (episode) => {
      document.title = TITLE;
      record(episode);
    },
    onEvent: record,
    confirmExit: askToLeave,
  });

  function handleLeave(episode) {
    state.lastSeen = episode.at;
    saveState();
    document.title = "⚠️ 請回到這一頁";
    beep();
    notify(describe(episode).warning);
    openWarning(episode);
    render();
  }

  function record(entry) {
    state.log = [...state.log, entry].slice(-MAX_LOG);
    saveState();
    if (describe(entry).level === "alert") {
      if (!entry.duration) beep();
      openWarning(entry);
    } else {
      showToast(describe(entry).warning);
    }
    render();
  }

  function openWarning(entry) {
    const isAway = Boolean(guard.away);
    $("warning-reason").textContent = describe(entry).warning;
    $("warning-time").textContent = entry.duration
      ? `離開了 ${formatDuration(entry.duration)}，從 ${formatTime(entry.at)} 開始。`
      : `${formatTime(entry.at)} 偵測到。`;
    $("warning-stay").textContent = isAway ? "回到這一頁" : "留在這一頁";
    $("warning-leave").hidden = true;
    if (!$("warning").open) $("warning").showModal();
  }

  function closeWarning(shouldLeave) {
    $("warning").close();
    pendingExit?.(shouldLeave);
    pendingExit = null;
  }

  function askToLeave({ canLeave, url }) {
    pendingExit?.(false);
    $("warning-leave").hidden = !canLeave;
    if (url) $("warning-time").textContent = url;
    return new Promise((resolve) => (pendingExit = resolve));
  }

  function showToast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("is-visible"), 3000);
  }

  function beep() {
    if (!audio || !$("sound").checked) return;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const end = audio.currentTime + 0.5;
    tone.frequency.setValueAtTime(880, audio.currentTime);
    tone.frequency.setValueAtTime(660, audio.currentTime + 0.2);
    volume.gain.setValueAtTime(0.2, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, end);
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(end);
  }

  function notify(message) {
    if (!$("notify").checked || Notification.permission !== "granted") return;
    try {
      const popup = new Notification("請回到這一頁", { body: message, tag: STORE_KEY });
      popup.onclick = () => window.focus();
    } catch {
      $("notify").checked = false; // Android Chrome 不支援由網頁直接建立通知
    }
  }

  async function toggleNotify() {
    if (!$("notify").checked) return;
    const permission = "Notification" in window ? await Notification.requestPermission() : "denied";
    if (permission === "granted") return;
    $("notify").checked = false;
    showToast("瀏覽器沒有允許通知，請到網站設定開啟");
  }

  // 同時開兩個分頁會互相覆寫紀錄，所以只讓一個分頁監看。
  async function claimTab() {
    if (!navigator.locks) return true;
    return new Promise((resolve) => {
      navigator.locks
        .request(LOCK_NAME, { signal: AbortSignal.timeout(800) }, () => {
          resolve(true);
          return new Promise(() => {}); // 持有到分頁關閉
        })
        .catch(() => resolve(false));
    });
  }

  function startWatching() {
    audio ??= new AudioContext();
    if (!state.active) Object.assign(state, { active: true, startedAt: Date.now(), log: [] });
    state.lastSeen = Date.now();
    saveState();
    guard.start();
    render();
  }

  function enterFullscreen() {
    return document.documentElement.requestFullscreen();
  }

  // 校準期間不監看，免得警告視窗干擾結果。
  async function calibrate() {
    const action = $("action").value;
    const setMessage = (title, detail) => {
      $("calibration-title").textContent = title;
      $("calibration-detail").textContent = detail;
    };
    const stages = {
      still: ["先不要碰螢幕", "手離開螢幕，等 5 秒。"],
      action: [`現在做：${action}`, "停 2 秒，再回到這一頁。8 秒後顯示結果。"],
    };
    $("calibration-close").hidden = true;
    $("calibration").showModal();
    const signals = await calibration.run((stage) => setMessage(...stages[stage]));
    state.learned = { ...state.learned, [action]: signals };
    saveState();
    setMessage(...describeResult(action, signals));
    renderLearned();
    $("calibration-close").hidden = false;
  }

  const actionsFor = (key) =>
    Object.keys(state.learned).filter((action) => state.learned[action].includes(key));

  const findTwins = (action, signals) =>
    Object.keys(state.learned).filter(
      (other) => other !== action && signals.every((key) => actionsFor(key).includes(other)),
    );

  function describeResult(action, signals) {
    if (signals.length === 0) {
      return [
        "沒有收到任何訊號",
        "這個瀏覽器在做這個動作時沒有通知網頁。請確認有在 8 秒內完成，或換一個瀏覽器再試。",
      ];
    }
    const twins = findTwins(action, signals);
    const note =
      twins.length > 0 ? `訊號和「${twins.join("、")}」一樣，只能合併判斷。` : "可以單獨辨認。";
    return ["學會了", `${note}收到的訊號：${signals.join("、")}`];
  }

  function handleSignal(key) {
    calibration.add(key);
    const actions = actionsFor(key);
    if (!state.active || actions.length === 0) return;
    const label = actions.join("或");
    if (key.startsWith("可視高減少")) guard.labelPanel(label);
    else guard.reportSystemUi(label);
  }

  function renderLearned() {
    const items = Object.entries(state.learned).map(([action, signals]) => {
      const item = document.createElement("li");
      const [title, detail] = describeResult(action, signals);
      item.textContent = `${action}：${title}。${signals.length > 0 ? detail : ""}`;
      return item;
    });
    $("learned").replaceChildren(...items);
  }

  function stopWatching() {
    guard.stop();
    if ($("warning").open) closeWarning(false);
    state.active = false;
    state.lastSeen = Date.now();
    saveState();
    if (document.fullscreenElement) document.exitFullscreen();
    render();
  }

  function resumeWatching() {
    const at = state.lastSeen;
    startWatching();
    record({ type: "gone", at, duration: Date.now() - at });
  }

  function heartbeat() {
    if (!state.active) return;
    if (!guard.away) {
      state.lastSeen = Date.now();
      saveState();
    }
    render();
  }

  function exportCsv() {
    const rows = state.log.map(({ type, at, duration, label }) => [
      new Date(at).toLocaleString("zh-TW", { hour12: false }),
      describe({ type, label }).warning,
      duration ? Math.round(duration / 1000) : "",
    ]);
    const lines = [["時間", "行為", "離開秒數"], ...rows].map((row) =>
      row.map((cell) => `"${cell}"`).join(","),
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" }),
    );
    link.download = "離開紀錄.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function render() {
    const status = !state.active ? "off" : guard.away ? "away" : "here";
    const now = state.active ? Date.now() : state.lastSeen;
    const past = state.log.filter(({ duration }) => duration);
    const spans = guard.away ? [...past, { ...guard.away, duration: now - guard.away.at }] : past;
    const awayTotal = spans.reduce((sum, { duration }) => sum + duration, 0);

    document.body.dataset.status = status;
    $("status").textContent = { off: "還沒開始監看", here: "你在這裡", away: "你離開了" }[status];
    $("summary").textContent = state.startedAt
      ? `監看 ${formatDuration(now - state.startedAt)}，共 ${state.log.length} 筆紀錄，離開合計 ${awayTotal ? formatDuration(awayTotal) : "0 秒"}。`
      : "按下開始後，離開這一頁的行為都會跳出警告並留下紀錄。";
    $("toggle").textContent = state.active ? "停止監看" : "開始監看";
    $("fullscreen").hidden = !state.active || !document.fullscreenEnabled;
    $("calibrate").disabled = state.active;
    $("export").hidden = state.log.length === 0;
    renderRibbon(spans, now);
    renderLog();
  }

  function renderRibbon(spans, now) {
    const total = Math.max(1, now - state.startedAt);
    const marks = spans.map(({ at, duration }) => {
      const mark = document.createElement("span");
      mark.style.left = `${((at - state.startedAt) / total) * 100}%`;
      mark.style.width = `${(duration / total) * 100}%`;
      return mark;
    });
    $("ribbon").replaceChildren(...marks);
  }

  function renderLog() {
    if ($("log").childElementCount === state.log.length && state.log.length < MAX_LOG) return;
    const items = state.log.toReversed().map((entry) => {
      const item = document.createElement("li");
      const time = document.createElement("time");
      const text = document.createElement("span");
      const { warning, level } = describe(entry);
      item.dataset.level = level;
      time.textContent = formatTime(entry.at);
      text.textContent = entry.duration
        ? `${warning}（${formatDuration(entry.duration)}）`
        : warning;
      item.append(time, text);
      return item;
    });
    $("log").replaceChildren(...items);
    $("log-empty").hidden = items.length > 0;
  }

  function renderDetectors() {
    const rows = Object.entries(DETECTORS).map(([type, { name, hint }]) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      const title = document.createElement("strong");
      const note = document.createElement("small");
      box.type = "checkbox";
      box.checked = !state.disabled.includes(type);
      box.addEventListener("change", () => {
        state.disabled = state.disabled.filter((other) => other !== type);
        if (!box.checked) state.disabled.push(type);
        saveState();
      });
      title.textContent = name;
      note.textContent = hint;
      label.append(box, title, note);
      return label;
    });
    $("detectors").replaceChildren(...rows);
  }

  async function init() {
    renderDetectors();
    renderLearned();
    render();
    $("toggle").addEventListener("click", () => (state.active ? stopWatching() : startWatching()));
    $("fullscreen").addEventListener("click", () =>
      enterFullscreen().catch(() => showToast("瀏覽器不允許進入全螢幕")),
    );
    $("calibrate").addEventListener("click", calibrate);
    $("calibration-close").addEventListener("click", () => $("calibration").close());
    $("calibration").addEventListener("cancel", (event) => event.preventDefault());
    $("export").addEventListener("click", exportCsv);
    $("notify").addEventListener("change", toggleNotify);
    $("warning-stay").addEventListener("click", () => closeWarning(false));
    $("warning-leave").addEventListener("click", () => closeWarning(true));
    $("warning").addEventListener("cancel", (event) => {
      event.preventDefault();
      closeWarning(false);
    });

    if (!(await claimTab())) {
      $("toggle").disabled = true;
      $("other-tab").hidden = false;
      return;
    }
    Object.assign(state, loadState());
    new window.SignalCollector(handleSignal);
    if (state.active) resumeWatching();
    setInterval(heartbeat, 1000);
    document.body.dataset.ready = "true";
  }

  init();
})();
