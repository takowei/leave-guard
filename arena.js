// 攻防頁：題目畫在 canvas 上（網頁裡沒有文字）、一次一題、限時、選項打散、
// 鋪浮水印、離開就遮住。答案不放在網頁裡，所以不計分。
(function () {
  const SECONDS = { student: 120, hard: 45 };
  const SLIT_PX = 64; // 按住時露出的高度，約兩行字
  const LETTERS = ["A", "B", "C", "D"];
  const FONT = '"Noto Sans TC", "PingFang TC", system-ui, sans-serif';
  const QUESTIONS = [
    {
      text: "上圖的二元搜尋樹，前序走訪（preorder）的結果是哪一個？",
      options: [
        "1, 3, 6, 8, 10, 14",
        "8, 3, 1, 6, 10, 14",
        "1, 6, 3, 14, 10, 8",
        "8, 3, 10, 1, 6, 14",
      ],
    },
    {
      text: "在上圖的二元搜尋樹插入 7，它會成為哪個節點的子節點？",
      options: ["節點 3", "節點 6", "節點 8", "節點 10"],
    },
    {
      text: "刪除上圖的節點 8，並用中序後繼者取代，新的根節點是多少？",
      options: ["3", "6", "10", "14"],
    },
  ];
  const LEAVE_NAMES = {
    hidden: "切換分頁或 App",
    blur: "網頁失去焦點",
    panel: "面板或鍵盤蓋住網頁",
    systemui: "觸控中斷或畫面被蓋住",
    unload: "關閉或重新整理",
    back: "按上一頁",
    sleep: "網頁停止執行",
  };

  const $ = (id) => document.getElementById(id);
  const tree = new Image();
  tree.src = "tree.svg";
  let game = null;

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function addLog(text) {
    if (!game) return;
    const time = new Date().toLocaleTimeString("zh-TW", { hour12: false });
    game.log.push(`${time}　${text}`);
  }

  function wrapText(pen, text, maxWidth) {
    const lines = [""];
    for (const char of text) {
      const line = lines.at(-1) + char;
      if (pen.measureText(line).width > maxWidth) lines.push(char);
      else lines[lines.length - 1] = line;
    }
    return lines;
  }

  function drawWatermark(pen, width, height) {
    const stamp = `${game.player} ${new Date().toLocaleTimeString("zh-TW", { hour12: false })}`;
    pen.save();
    pen.font = `700 15px ${FONT}`;
    pen.fillStyle = "rgb(200 32 26 / 22%)";
    pen.rotate(-0.35);
    const step = pen.measureText(stamp).width + 24;
    for (let y = 0; y < height + width; y += 34) {
      for (let x = -height; x < width; x += step) pen.fillText(stamp, x + (y % 68), y);
    }
    pen.restore();
  }

  function drawPaper() {
    const canvas = $("paper");
    const width = canvas.parentElement.clientWidth;
    const { text, options } = game.questions[game.index];
    const pen = canvas.getContext("2d");
    const treeWidth = Math.min(width, 320);
    const treeHeight = (treeWidth * 250) / 360;
    pen.font = `700 18px ${FONT}`;
    const lines = [
      ...wrapText(pen, text, width - 24),
      ...options.flatMap((option, i) => wrapText(pen, `${LETTERS[i]}. ${option}`, width - 24)),
    ];
    const height = treeHeight + lines.length * 30 + 28;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    pen.scale(ratio, ratio);
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, width, height);
    if (game.isCovered) return;
    if (tree.complete && tree.naturalWidth) pen.drawImage(tree, 0, 0, treeWidth, treeHeight);
    pen.font = `700 18px ${FONT}`;
    pen.fillStyle = "#10261e";
    lines.forEach((line, i) => pen.fillText(line, 12, treeHeight + 30 + i * 30));
    drawWatermark(pen, width, height);
    if (game.isHard) drawShutter(pen, width, height);
  }

  // 只留手指上方一條，單張截圖拿不到整題。
  function drawShutter(pen, width, height) {
    const top = game.slitY === null ? height : game.slitY - SLIT_PX;
    pen.fillStyle = "#00573a";
    pen.fillRect(0, 0, width, top);
    pen.fillRect(0, top + SLIT_PX, width, height);
    if (game.slitY !== null) return;
    pen.fillStyle = "#fff";
    pen.fillText("按住這裡並上下移動，才看得到題目", 12, 40);
  }

  function moveSlit(event) {
    if (!game?.isHard || game.isCovered) return;
    // 手指會擋住字，所以露出的位置在手指上方。
    game.slitY = event.clientY - $("paper").getBoundingClientRect().top - 12;
    drawPaper();
  }

  function closeSlit() {
    if (!game || game.slitY === null) return;
    game.slitY = null;
    drawPaper();
  }

  function showStatus() {
    $("status").textContent =
      `第 ${game.index + 1} 題，共 ${game.questions.length} 題。剩 ${game.secondsLeft} 秒，警告 ${game.warnings} 次。`;
  }

  function cover(type) {
    if (!game) return;
    game.warnings += 1;
    game.isCovered = true;
    game.slitY = null;
    addLog(`⚠️ ${LEAVE_NAMES[type]}`);
    $("cover").hidden = false;
    drawPaper();
    showStatus();
  }

  function uncover() {
    if (document.hidden || guard.away) return;
    game.isCovered = false;
    $("cover").hidden = true;
    drawPaper();
  }

  const guard = new window.LeaveGuard({
    isEnabled: (type) => type in LEAVE_NAMES,
    onLeave: ({ type }) => cover(type),
    onEvent: ({ type }) => cover(type),
  });

  function nextQuestion() {
    game.index += 1;
    if (game.index >= game.questions.length) {
      finish();
      return;
    }
    game.secondsLeft = game.isHard ? SECONDS.hard : SECONDS.student;
    game.slitY = null;
    drawPaper();
    showStatus();
  }

  function tick() {
    game.secondsLeft -= 1;
    if (game.secondsLeft > 0) {
      drawPaper(); // 更新浮水印的時間
      showStatus();
      return;
    }
    addLog(`第 ${game.index + 1} 題時間到`);
    nextQuestion();
  }

  function start(event) {
    event.preventDefault();
    document.activeElement?.blur(); // 收起鍵盤，免得影響偵測
    game = {
      player: $("player").value.trim() || "匿名",
      questions: shuffle(QUESTIONS).map((question) => ({
        ...question,
        options: shuffle(question.options),
      })),
      isHard: $("hard").checked,
      index: -1,
      warnings: 0,
      blocked: 0,
      isCovered: false,
      slitY: null,
      log: [],
    };
    $("paper").parentElement.classList.toggle("is-hard", game.isHard);
    $("intro").hidden = true;
    $("result").hidden = true;
    $("round").hidden = false;
    $("cover").hidden = true;
    $("blocked").textContent = "";
    nextQuestion();
    game.timer = setInterval(tick, 1000);
    // 等鍵盤完全收起再開始偵測。
    game.guardTimer = setTimeout(() => guard.start(), 800);
  }

  function finish() {
    clearInterval(game.timer);
    clearTimeout(game.guardTimer);
    const { warnings, blocked, log } = game;
    game = null;
    guard.stop();
    $("round").hidden = true;
    $("result").hidden = false;
    $("summary").textContent =
      `警告 ${warnings} 次，擋下複製 ${blocked} 次。如果你已經把題目文字帶出去，而警告是 0 次，這一局你贏。`;
    const items = log.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    });
    $("log").replaceChildren(...items);
  }

  new window.CopyGuard(document.body, (action) => {
    if (!game) return;
    game.blocked += 1;
    addLog(`擋下：${action}`);
    $("blocked").textContent = `已擋下：${action}`;
  });

  for (const letter of LETTERS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = letter;
    button.addEventListener("click", () => {
      if (!game.isCovered) nextQuestion();
    });
    $("choices").append(button);
  }
  const paperBox = $("paper").parentElement;
  paperBox.addEventListener("pointerdown", moveSlit);
  paperBox.addEventListener("pointermove", (event) => event.buttons && moveSlit(event));
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    paperBox.addEventListener(type, closeSlit);
  }
  $("join").addEventListener("submit", start);
  $("again").addEventListener("click", () => {
    $("result").hidden = true;
    $("intro").hidden = false;
  });
  $("cover").addEventListener("click", uncover);
  window.addEventListener("resize", () => game && drawPaper());
})();
