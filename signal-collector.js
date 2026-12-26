/**
 * SignalCollector：收集瀏覽器送出的所有事件與畫面狀態變化，不做判斷。
 * new SignalCollector((key, text) => {})；key 用來比對同一種訊號，text 給人看。
 */
(function () {
  const POLL_MS = 100;
  const GAP_MS = 300;
  const PANEL_PX = 100;
  // 這些會連續觸發，或只反映一般操作。
  const NOISY = /move$|rawupdate$|^scroll|^device|^animation|^transition|^selection|over$/;
  const EXTRA_EVENTS = {
    window: ["pagehide", "pageshow"],
    document: ["visibilitychange", "freeze", "resume", "focusin", "focusout"],
  };
  const TOUCH_EVENTS = ["touchstart", "touchend", "touchcancel", "pointercancel"];
  const LABELS = { blur: "blur 失去焦點", focus: "focus 取得焦點" };

  function eventNames(target) {
    const names = [];
    for (const key in target) if (key.startsWith("on")) names.push(key.slice(2));
    return names.filter((name) => !NOISY.test(name));
  }

  // 面板與鍵盤高度不同，保留大致縮減量才能分辨是哪一種。
  function changeKey(name, previous, value) {
    if (typeof value !== "number") return `${name}變成 ${value}`;
    const shrink = previous - value;
    if (name !== "可視高" || Math.abs(shrink) < PANEL_PX) return `${name}改變`;
    return shrink > 0 ? `可視高減少約 ${Math.round(shrink / 20) * 20}` : "可視高恢復";
  }

  class SignalCollector {
    constructor(onSignal) {
      this.onSignal = onSignal;
      this.#listenAll(window, "視窗", EXTRA_EVENTS.window);
      this.#listenAll(document, "文件", EXTRA_EVENTS.document);
      this.#listenAll(window.visualViewport, "可視區");
      this.#listenAll(screen.orientation, "方向");
      for (const name of TOUCH_EVENTS) {
        const report = () => this.#report(`觸控 ${name}`);
        document.addEventListener(name, report, { passive: true, capture: true });
      }
      this.snapshot = this.#readState();
      this.lastPoll = performance.now();
      this.lastFrame = this.lastPoll;
      setInterval(() => this.#poll(), POLL_MS);
      requestAnimationFrame((now) => this.#onFrame(now));
    }

    #report(key, text = key) {
      this.onSignal(key, text);
    }

    #listenAll(target, label, extra = []) {
      if (!target) return;
      for (const name of new Set([...eventNames(target), ...extra])) {
        const isFocusMove = name === "focusin" || name === "focusout";
        const report = (event) => {
          if (event.target === target || isFocusMove) {
            this.#report(`${label} ${LABELS[name] ?? name}`);
          }
        };
        target.addEventListener(name, report, { passive: true });
      }
    }

    #readState() {
      return {
        焦點: document.hasFocus(),
        顯示: document.visibilityState,
        全螢幕: Boolean(document.fullscreenElement),
        內高: window.innerHeight,
        外高: window.outerHeight,
        可視高: Math.round(window.visualViewport?.height ?? 0),
        可用高: screen.availHeight,
        視窗Y: window.screenY,
      };
    }

    #poll() {
      const now = performance.now();
      this.#reportGap("計時器停住", now - this.lastPoll);
      this.lastPoll = now;
      const next = this.#readState();
      for (const [name, value] of Object.entries(next)) {
        const previous = this.snapshot[name];
        if (value === previous) continue;
        this.#report(changeKey(name, previous, value), `${name}：${previous} 變成 ${value}`);
      }
      this.snapshot = next;
    }

    #onFrame(now) {
      this.#reportGap("畫面停住", now - this.lastFrame);
      this.lastFrame = now;
      requestAnimationFrame((next) => this.#onFrame(next));
    }

    #reportGap(key, gap) {
      if (gap > GAP_MS) this.#report(key, `${key} ${Math.round(gap)} 毫秒`);
    }
  }

  window.SignalCollector = SignalCollector;
})();
