(() => {
  "use strict";
  const input = document.getElementById("productImage");
  const button = document.getElementById("choose3dProduct");
  const status = document.getElementById("productSourceStatus");
  if (!input || !button || !status) return;
  const productNames = { ROCK: "ROCK 音箱", C800: "C800 摄像机", GM32: "32寸闺蜜机", X9: "X9 ultra", X10: "X10 ultra", MOON: "MOON Pro MAX", C1200: "灵光 C1200" };
  const creatorMode = new URLSearchParams(location.search).get("from3d") === "1" && window.parent !== window;
  const dialog = document.createElement("dialog");
  dialog.className = "product-3d-dialog";
  dialog.setAttribute("aria-labelledby", "product3dTitle");
  dialog.innerHTML = '<div class="product-3d-layout"><div class="product-3d-head"><div><h2 id="product3dTitle">哲文 3D 引擎</h2><p>选择产品 → 调整角度和灯光 → 使用这张白底图</p></div><button class="product-3d-close" type="button">返回</button></div><iframe class="product-3d-frame" title="哲文 3D 产品图工作台"></iframe></div>';
  document.body.append(dialog);
  const frame = dialog.querySelector("iframe");
  let requestId = "", accepting = false, applying3d = false, pendingCreatorMessage = null, importedRevision = 0, manualRevision = 0;
  const targetLabel = location.pathname.includes("/copy/") ? "一键换品" : "产品海报";
  if (creatorMode) {
    button.hidden = true;
    status.textContent = "正在接收左侧 3D 产品图；也可以自己上传图片。";
    window.parent.postMessage({ type: "gtm-3d:ready" }, location.origin);
    const results = document.querySelector(".preview-panel, .result-panel");
    let lastResult = "";
    if (results) new MutationObserver(() => {
      const image = [...results.querySelectorAll("#resultImage, #batchResults img, .result-image-button img")].find(image => image.getAttribute("src"));
      if (!image || image.src === lastResult) return;
      lastResult = image.src;
      window.parent.postMessage({type:"gtm-3d:result", requestId}, location.origin);
      if (window.frameElement?.offsetParent) results.scrollIntoView({behavior:"smooth",block:"start"});
    }).observe(results, {childList:true,subtree:true,attributes:true,attributeFilter:["src"]});
  }

  function initializeFrame() {
    if (!dialog.open || !requestId) return;
    frame.contentWindow.postMessage({ type: "gtm-3d:init", requestId, targetLabel }, location.origin);
  }
  function close() { dialog.close(); }
  button.addEventListener("click", () => {
    requestId = crypto.randomUUID();
    frame.src = "/tools/visual-engine/";
    dialog.showModal();
  });
  dialog.querySelector(".product-3d-close").addEventListener("click", close);
  dialog.addEventListener("close", () => {
    requestId = "";
    frame.removeAttribute("src");
    button.focus();
  });
  frame.addEventListener("load", initializeFrame);
  input.addEventListener("change", () => {
    if (!applying3d && input.files?.[0]) status.textContent = `已选择本地图片：${input.files[0].name}`;
    if (creatorMode && !applying3d && input.files?.[0]) {
      manualRevision++; pendingCreatorMessage = null;
      window.parent.postMessage({ type:"gtm-3d:manual", requestId, filename:input.files[0].name }, location.origin);
    }
  });

  async function receive(event) {
    if (event.origin !== location.origin || event.source !== (creatorMode ? window.parent : frame.contentWindow) || (!creatorMode && !dialog.open)) return;
    if (creatorMode && event.data?.type === "gtm-3d:init" && typeof event.data.requestId === "string") {
      if (requestId !== event.data.requestId) importedRevision = 0;
      requestId = event.data.requestId;
      return;
    }
    if (event.data?.type === "gtm-3d:ready") { initializeFrame(); return; }
    const data = event.data;
    if (data?.type !== "gtm-3d:product" || data.requestId !== requestId) return;
    if (accepting) { if (creatorMode) pendingCreatorMessage = event; return; }
    const recipient = creatorMode ? window.parent : frame.contentWindow;
    if (creatorMode && data.revision <= importedRevision) {
      recipient.postMessage({type:"gtm-3d:accepted",requestId,revision:data.revision},location.origin); return;
    }
    const startedManualRevision = manualRevision;
    accepting = true;
    try {
      if (creatorMode && (document.getElementById("posterForm")?.dataset.generating || document.getElementById("generateBtn")?.disabled)) throw Error("当前任务正在生成，完成后再更新产品角度。");
      if (!productNames[data.product] || !(data.blob instanceof Blob) || data.blob.type !== "image/png" || data.blob.size > 32 * 1024 * 1024) throw Error("产品图片格式无效，请重试。");
      const bytes = new Uint8Array(await data.blob.slice(0, 24).arrayBuffer());
      const view = new DataView(bytes.buffer);
      if (bytes.length < 24 || ![137,80,78,71,13,10,26,10].every((value, index) => bytes[index] === value) || view.getUint32(16) !== data.width || view.getUint32(20) !== data.height || data.width < 1 || data.height < 1 || data.width > 4096 || data.height > 4096) throw Error("产品图片尺寸无效，请重试。");
      if ((!creatorMode && !dialog.open) || data.requestId !== requestId || (creatorMode && startedManualRevision !== manualRevision)) return;
      const file = new File([data.blob], `${data.product}_3D_white_${data.width}x${data.height}.png`, { type: "image/png" });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      applying3d = true;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      applying3d = false;
      status.textContent = `已使用 3D 白底图：${productNames[data.product]} · ${data.width} × ${data.height}；也可上传自己的图片替换`;
      if (creatorMode) importedRevision = data.revision;
      recipient.postMessage({ type: "gtm-3d:accepted", requestId, revision:data.revision }, location.origin);
      if (!creatorMode) close();
    } catch (error) {
      applying3d = false;
      status.textContent = error.message || "产品图接收失败，请重试。";
      recipient.postMessage({ type: "gtm-3d:error", requestId, revision:data.revision, message: status.textContent }, location.origin);
    } finally {
      accepting = false;
      if (pendingCreatorMessage) { const next = pendingCreatorMessage; pendingCreatorMessage = null; receive(next); }
    }
  }
  window.addEventListener("message", receive);
})();
