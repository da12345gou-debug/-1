(() => {
  "use strict";
  if (parent === window) return;
  const product = document.documentElement.dataset.product;
  let requestId = "", targetLabel = "当前工具", busy = false, button, note;
  window.addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== parent) return;
    if (event.data?.type === "gtm-3d:init" && typeof event.data.requestId === "string") {
      requestId = event.data.requestId;
      targetLabel = event.data.targetLabel === "DEMO" ? "DEMO" : "产品海报";
      if (note && !busy) note.textContent = `仅传回产品白底图，当前角度和灯光会保留；不带场景背景。`;
    }
    if (event.data?.type === "gtm-3d:error" && event.data.requestId === requestId && note) {
      note.textContent = event.data.message;
    }
  });
  parent.postMessage({ type: "gtm-3d:ready" }, location.origin);
  if (!product) {
    const message = document.createElement("p");
    message.textContent = "选择一款产品，调整后点击「使用这张白底图」，即可传回当前工具。";
    message.style.cssText = "padding:12px 16px;border:1px solid #4b658b;border-radius:10px;color:#dce9ff;background:#202d42";
    document.querySelector("main")?.prepend(message);
    return;
  }
  const panel = document.createElement("div");
  panel.id = "gtmProductTransfer";
  panel.style.cssText = "padding:12px 16px;background:#202d42;border-bottom:1px solid #4b658b;flex:none";
  panel.innerHTML = '<button id="useGtmProduct" type="button" disabled style="width:100%;background:#486bea;color:#fff;border:1px solid #7897ff;font-weight:bold;padding:11px;border-radius:8px;cursor:pointer">正在加载 3D 产品…</button><p role="status" style="font-size:11px;line-height:1.6;color:#d0ddf4;margin:8px 0 0">模型加载完成后，可将当前角度的产品图传回。</p>';
  document.querySelector("aside")?.prepend(panel);
  button = panel.querySelector("button");
  note = panel.querySelector("p");
  const interval = setInterval(() => {
    const available = typeof ready !== "undefined" && ready && !hdrBusy && !exporting && !busy && !!requestId;
    button.disabled = !available;
    if (!busy) button.textContent = available ? `使用这张白底图 → ${targetLabel}` : "等待产品与灯光加载完成…";
  }, 250);
  window.addEventListener("pagehide", () => clearInterval(interval), { once: true });
  button.addEventListener("click", async () => {
    if (busy || !requestId || !ready || hdrBusy || exporting) return;
    busy = true;
    button.disabled = true;
    button.textContent = "正在生成白底产品图…";
    exporting = true;
    cancelAnimationFrame(raf);
    try {
      const [width, height] = document.getElementById("size").value.split(/\s*[×x]\s*/).map(Number);
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || Math.max(width, height) > 4096) throw Error("请选择 4096 像素以内的输出尺寸。");
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (Math.max(width, height) > Math.min(g.getParameter(g.MAX_RENDERBUFFER_SIZE), g.getParameter(g.MAX_TEXTURE_SIZE))) throw Error("显卡不支持该尺寸，请降低输出分辨率。");
      // Reuse the engine's full-resolution, alpha-corrected product rendering.
      // White is composited here, independently of the workbench background/scene.
      const rendered = cleanProduct(width, height, true);
      const output = document.createElement("canvas");
      output.width = width; output.height = height;
      const ctx = output.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(rendered, 0, 0);
      const blob = await new Promise(resolve => output.toBlob(resolve, "image/png"));
      if (!blob) throw Error("白底图生成失败，请降低输出分辨率后重试。");
      parent.postMessage({ type: "gtm-3d:product", requestId, product, width, height, blob }, location.origin);
      note.textContent = "已生成白底图，正在传回…";
    } catch (error) {
      note.textContent = `传图失败：${error.message}`;
      console.error(error);
    } finally {
      exporting = false;
      busy = false;
      update();
    }
  });
})();
