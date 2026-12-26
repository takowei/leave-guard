/**
 * LeaveGuard：偵測使用者離開網頁的行為。
 * 用一般 <script> 載入（不是 ES module），直接雙擊 HTML 也能執行。
 *
 * const guard = new LeaveGuard({ onLeave, onReturn, onEvent, confirmExit });
 * guard.start(); // 請在點擊事件裡呼叫，瀏覽器才會允許關閉前的確認視窗
 */
(function () {
  const TICK_MS = 1000;
  const SLEEP_GAP_MS = 5000;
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
      this.controller = new AbortController();
      this.largestArea = windowArea();
      this.isShrunk = false;
      this.wasFullscreen = Boolean(document.fullscreenElement);
      this.#resetClocks();
      this.#listen();
      this.#armBackButton();
      this.timer = setInterval(() => this.#tick(), TICK_MS);
      this.#checkSecondScreen();
      if (document.hidden) this.#beginAway("hidden");
    }

    stop() {
      if (!this.running) return;
      this.#endAway();
      this.running = false;
      this.controller.abort();
      clearInterval(this.timer);
    }

    #listen() {
      const { signal } = this.controller;
      const on = (target, type, handler, options = {}) =>
        target.addEventListener(type, handler, { signal, ...options });

      on(document, "visibilitychange", () =>
        document.hidden ? this.#beginAway("hidden") : this.#checkReturn(),
      );
      on(window, "blur", () => this.#handleBlur());
      on(window, "focus", () => this.#checkReturn());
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
      if (!document.hidden && document.hasFocus()) this.#endAway();
    }

    // 點進頁面內的 iframe 也會讓 window 失焦，延後一拍用 hasFocus 排除。
    #handleBlur() {
      setTimeout(() => {
        if (this.running && !document.hasFocus()) this.#beginAway("blur");
      }, 0);
    }

    #handleBeforeUnload(event) {
      if (this.exitAllowed || !this.isEnabled("unload")) return;
      event.preventDefault();
      event.returnValue = true; // 舊版瀏覽器需要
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
      if (this.wasFullscreen && !isFullscreen) this.#emit("fullscreen");
      this.wasFullscreen = isFullscreen;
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
