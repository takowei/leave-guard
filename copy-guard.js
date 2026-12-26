/**
 * CopyGuard：擋下選取、複製、長按選單與拖曳。輸入框仍可正常打字。
 * new CopyGuard(element, (action) => {})；要搭配 copy-guard.css。
 */
(function () {
  const ACTIONS = {
    copy: "複製",
    cut: "剪下",
    contextmenu: "右鍵或長按選單",
    dragstart: "拖曳",
    selectstart: "選取文字",
  };
  const isField = (target) => Boolean(target.closest?.("input, textarea"));

  class CopyGuard {
    constructor(element, onBlocked = () => {}) {
      element.classList.add("no-copy");
      for (const [type, name] of Object.entries(ACTIONS)) {
        document.addEventListener(
          type,
          (event) => {
            // 在輸入框裡選字、移動游標是正常作答；複製與剪下仍然擋。
            if (type === "selectstart" && isField(event.target)) return;
            event.preventDefault();
            if (type !== "selectstart") onBlocked(name);
          },
          { capture: true },
        );
      }
    }
  }

  window.CopyGuard = CopyGuard;
})();
