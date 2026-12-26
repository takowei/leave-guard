// 網址固定不變：開頁時比對 version.txt，有新版就自動重新載入一次。
(async function () {
  const current = new URL(document.currentScript.src).searchParams.get("v");
  try {
    const response = await fetch("version.txt", { cache: "no-store" });
    if (!response.ok) return;
    const latest = (await response.text()).trim();
    const isInUse =
      navigator.userActivation?.hasBeenActive || document.body.dataset.status === "here";
    if (latest === current || isInUse || sessionStorage.getItem("fresh") === latest) return;
    sessionStorage.setItem("fresh", latest); // 每個版本只重新載入一次，避免無限循環
    location.reload();
  } catch {
    // 離線或直接開本機檔案時不檢查
  }
})();
