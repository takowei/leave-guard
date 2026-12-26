/**
 * Calibration：比較「不動」與「做指定動作」兩段時間，找出這支手機特有的訊號。
 * run(onStage) 回傳學到的訊號名稱；沒有差異時回傳空陣列。
 */
(function () {
  const STILL_MS = 4000;
  const ACTION_MS = 8000;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // 手指碰到網頁本來就會有的訊號，不能拿來判斷動作。
  const FROM_TOUCH =
    /touchstart|touchend|pointer(down|up|enter|leave)|mouse|click|contextmenu|key|focusin|取得焦點|焦點變成 true|恢復$/;
  // 捲動或卡頓也會造成，只有找不到其他訊號時才用。
  const WEAK = /改變$|停住$|resize$|pointercancel$/;

  function pickSignals(still, acted) {
    const fresh = [...acted].filter((key) => !still.has(key) && !FROM_TOUCH.test(key));
    const strong = fresh.filter((key) => !WEAK.test(key));
    return strong.length > 0 ? strong : fresh;
  }

  class Calibration {
    constructor() {
      this.bucket = null;
    }

    add(key) {
      this.bucket?.add(key);
    }

    async run(onStage) {
      const still = new Set();
      const acted = new Set();
      onStage("still");
      await wait(500); // 略過按下按鈕本身產生的事件
      this.bucket = still;
      await wait(STILL_MS);
      this.bucket = acted;
      onStage("action");
      await wait(ACTION_MS);
      this.bucket = null;
      return pickSignals(still, acted);
    }
  }

  window.Calibration = Calibration;
})();
