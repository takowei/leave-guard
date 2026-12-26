/**
 * LeaveGuard：偵測使用者離開網頁的行為。
 * 用一般 <script> 載入（不是 ES module），直接雙擊 HTML 也能執行。
 *
 * const guard = new LeaveGuard({ onLeave, onReturn, onEvent, confirmExit });
 * guard.start(); // 請在點擊事件裡呼叫，瀏覽器才會允許關閉前的確認視窗
 */
(function () {
  const TICK_MS = 1000;
  const BLUR_DELAY_MS = 50;
  const SLEEP_GAP_MS = 5000;
  const POLL_MS = 250;
  const FRAME_STALL_MS = 600;
  const SYSTEM_UI_COOLDOWN_MS = 3000;
  const FULLSCREEN_SETTLE_MS = 1500;
  const TOP_EDGE_PX = 24;
  const BAR_HEIGHT_PX = 20;
  const SHRINK_RATIO = 0.75;
  const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];
  const noop = () => {};

  const windowArea = () => window.outerWidth * window.outerHeight;
  const withoutHash = (url) => url.split("#")[0];

  class LeaveGuard {
    constructor(options = {}) {
      this.onLeave = options.onLeave ?? noop;
      this.onReturn = options.onReturn ?? noop;
      this.onEvent = options.onEvent ?? noop;
      this.confirmExit = options.confirmExit ?? (() => Promise.resolve(false));
      this.isEnabled = options.isEnabled ?? (() => true);
      this.idleMs = options.idleMs ?? 60_000;
      this.running = false;
      this.away = null;
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.exitAllowed = false;
      this.blurred = false;
      this.confirmingUnload = false;
      this.controller = new AbortController();
      this.largestArea = windowArea();
      this.isShrunk = false;
      this.wasFullscreen = Boolean(document.fullscreenElement);
      this.#resetClocks();
      this.#listen();
      this.#armBackButton();
      this.timer = setInterval(() => this.#tick(), TICK_MS);
      this.#watchSystemUi();
      this.#checkSecondScreen();
      if (document.hidden) this.#beginAway("hidden");
    }

    stop() {
      if (!this.running) return;
      this.#endAway();
      this.running = false;
      this.controller.abort();
      clearInterval(this.timer);
      clearInterval(this.pollTimer);
      cancelAnimationFrame(this.frameRequest);
    }

    #listen() {
      const { signal } = this.controller;
      const on = (target, type, handler, options = {}) =>
        target.addEventListener(type, handler, { signal, ...options });

      on(document, "visibilitychange", () =>
        document.hidden ? this.#beginAway("hidden") : this.#checkReturn(),
      );
      on(window, "blur", () => this.#handleBlur());
      on(window, "focus", () => this.#handleFocus());
      on(window, "beforeunload", (event) => this.#handleBeforeUnload(event));
      on(window, "popstate", (event) => this.#handlePopState(event));
      on(window, "resize", () => this.#handleResize());
      on(document, "fullscreenchange", () => this.#handleFullscreen());
      on(document.documentElement, "mouseleave", () => this.#emit("pointer"));
      on(document, "click", (event) => this.#handleLink(event), { capture: true });
      on(document, "auxclick", (event) => this.#handleLink(event), { capture: true });
      if (window.screen.addEventListener) {
        on(window.screen, "change", () => this.#checkSecondScreen());
      }
      on(document, "pointerdown", () => this.#handleTouch(), { capture: true });
      on(document, "keydown", () => this.#handleTouch(), { capture: true });
      for (const type of ACTIVITY_EVENTS) {
        on(document, type, () => this.#markActive(), { passive: true, capture: true });
      }
    }

    #emit(type, detail = {}) {
      if (this.running && this.isEnabled(type)) {
        this.onEvent({ type, at: Date.now(), ...detail });
      }
    }

    // 切分頁會先後觸發 blur 與 visibilitychange，這裡合併成同一次離開。
    #beginAway(type) {
      if (!this.isEnabled(type)) return;
      if (!this.away) {
        this.away = { type, at: Date.now() };
      } else if (type === "hidden" && this.away.type === "blur") {
        this.away.type = "hidden";
      } else {
        return;
      }
      this.onLeave({ ...this.away });
    }

    #endAway() {
      if (!this.away) return;
      const episode = { ...this.away, duration: Date.now() - this.away.at };
      this.away = null;
      this.#resetClocks();
      this.onReturn(episode);
    }

    #checkReturn() {
      if (this.away?.type === "hidden" && !document.hidden && document.hasFocus()) this.#endAway();
    }

    // 有些手機回到頁面時不送 focus，改以觸碰頁面判定已經回來。
    #handleTouch() {
      if (this.away?.type === "blur") this.#handleFocus();
    }

    // 不能用 hasFocus 過濾：手機下拉通知欄時，它可能仍回報有焦點。
    // 只排除點進頁面內 iframe，以及瀏覽器關閉前的確認視窗造成的失焦。
    #handleBlur() {
      this.blurred = true;
      setTimeout(() => {
        const isInsideFrame = document.activeElement?.tagName === "IFRAME";
        if (!this.running || !this.blurred || isInsideFrame || this.confirmingUnload) return;
        this.#beginAway("blur");
      }, BLUR_DELAY_MS);
    }

    #handleFocus() {
      this.blurred = false;
      if (!document.hidden) this.#endAway();
    }

    #handleBeforeUnload(event) {
      if (this.exitAllowed || !this.isEnabled("unload")) return;
      event.preventDefault();
      event.returnValue = true; // 舊版瀏覽器需要
      this.confirmingUnload = true;
      setTimeout(() => (this.confirmingUnload = false), 500); // 視窗開著時計時會暫停
      this.#emit("unload");
    }

    // 先墊一筆歷史紀錄，使用者按上一頁時會落在 base，頁面不會真的離開。
    #armBackButton() {
      const role = history.state?.leaveGuard;
      if (role === "guard") return;
      if (role !== "base") {
        const hasPrevious = history.length > 1;
        history.replaceState({ ...history.state, leaveGuard: "base", hasPrevious }, "");
      }
      history.pushState({ ...history.state, leaveGuard: "guard" }, "");
    }

    async #handlePopState(event) {
      if (event.state?.leaveGuard !== "base" || !this.isEnabled("back")) return;
      const canLeave = event.state.hasPrevious;
      history.pushState({ ...event.state, leaveGuard: "guard" }, "");
      this.#emit("back");
      if (await this.confirmExit({ type: "back", canLeave })) {
        this.#allowExit();
        history.go(-2);
      }
    }

    async #handleLink(event) {
      if (event.defaultPrevented || event.button > 1 || !this.isEnabled("link")) return;
      const link = event.target.closest?.("a[href]");
      if (!link || link.hasAttribute("download")) return;
      if (!/^(https?|file):$/.test(link.protocol)) return;
      const opensNewTab =
        link.target === "_blank" ||
        event.button === 1 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey;
      if (!opensNewTab && withoutHash(link.href) === withoutHash(location.href)) return;

      const url = link.href;
      event.preventDefault();
      this.#emit("link", { url });
      if (!(await this.confirmExit({ type: "link", canLeave: true, url }))) return;
      if (opensNewTab) {
        window.open(url, "_blank", "noopener");
      } else {
        this.#allowExit();
        location.assign(url);
      }
    }

    // 使用者已確認離開就不再跳第二次；若導頁沒成功，稍後恢復保護。
    #allowExit() {
      this.exitAllowed = true;
      setTimeout(() => (this.exitAllowed = false), 3000);
    }

    #handleFullscreen() {
      const isFullscreen = Boolean(document.fullscreenElement);
      this.#settleViewport();
      if (this.wasFullscreen && !isFullscreen) this.#emit("fullscreen");
      this.wasFullscreen = isFullscreen;
    }

    // 手機的通知欄蓋在網頁上，通常不算切走，只能靠各種間接訊號判斷。
    #watchSystemUi() {
      const { signal } = this.controller;
      const options = { signal, passive: true, capture: true };
      const onFrame = () => {
        this.lastFrame = performance.now();
        this.frameRequest = requestAnimationFrame(onFrame);
      };
      this.lastSystemUi = 0;
      this.stalledPolls = 0;
      this.hadFocus = document.hasFocus();
      this.#settleViewport();
      onFrame();
      this.pollTimer = setInterval(() => this.#pollSystemUi(), POLL_MS);
      document.addEventListener("touchcancel", () => this.#emitSystemUi(), options);
      document.addEventListener(
        "touchstart",
        ({ touches }) => {
          if (document.fullscreenElement && touches[0].clientY <= TOP_EDGE_PX) this.#emitSystemUi();
        },
        options,
      );
    }

    #settleViewport() {
      this.settledAt = performance.now() + FULLSCREEN_SETTLE_MS;
      this.viewport = null;
    }

    #emitSystemUi() {
      const now = performance.now();
      const isRepeat = this.lastSystemUi && now - this.lastSystemUi < SYSTEM_UI_COOLDOWN_MS;
      if (this.away || document.hidden || isRepeat) return;
      this.lastSystemUi = now;
      this.#emit("systemui");
    }

    #pollSystemUi() {
      this.#pollFocus();
      if (document.hidden) {
        this.stalledPolls = 0;
        this.lastFrame = performance.now();
        return;
      }
      // 計時器照跑、畫面卻不更新，代表網頁被蓋住；連續兩次才算，排除一時卡頓。
      const isStalled = performance.now() - this.lastFrame > FRAME_STALL_MS;
      this.stalledPolls = isStalled ? this.stalledPolls + 1 : 0;
      if (this.stalledPolls === 2) this.#emitSystemUi();
      this.#pollViewport();
    }

    #pollFocus() {
      const hasFocus = document.hasFocus();
      if (hasFocus === this.hadFocus) return;
      this.hadFocus = hasFocus;
      if (hasFocus) this.#handleFocus();
      else this.#handleBlur();
    }

    // 全螢幕時高度改變，代表系統列被拉出來；轉向和螢幕鍵盤除外。
    #pollViewport() {
      const isTyping = document.activeElement?.matches(
        "input, textarea, select, [contenteditable]",
      );
      if (!document.fullscreenElement || isTyping) {
        this.viewport = null;
        return;
      }
      if (performance.now() < this.settledAt) return;
      const { innerWidth: width, innerHeight: height } = window;
      const previous = this.viewport;
      this.viewport = { width, height };
      if (previous?.width === width && Math.abs(previous.height - height) >= BAR_HEIGHT_PX) {
        this.#emitSystemUi();
      }
    }

    #handleResize() {
      const area = windowArea();
      this.largestArea = Math.max(this.largestArea, area);
      const isShrunk = area < this.largestArea * SHRINK_RATIO;
      if (isShrunk && !this.isShrunk) this.#emit("resize");
      this.isShrunk = isShrunk;
    }

    #checkSecondScreen() {
      if (window.screen.isExtended) this.#emit("screen");
    }

    #resetClocks() {
      this.lastTick = Date.now();
      this.#markActive();
    }

    #markActive() {
      this.lastActive = Date.now();
      this.idleReported = false;
    }

    #tick() {
      const now = Date.now();
      const gap = now - this.lastTick;
      this.lastTick = now;
      if (this.away) {
        this.#checkReturn();
        return;
      }
      if (gap > SLEEP_GAP_MS) {
        this.#emit("sleep", { at: now - gap, duration: gap });
        this.#markActive();
      } else if (!this.idleReported && now - this.lastActive >= this.idleMs) {
        this.idleReported = true;
        this.#emit("idle");
      }
    }
  }

  window.LeaveGuard = LeaveGuard;
})();
