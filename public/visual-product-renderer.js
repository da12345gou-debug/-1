(() => {
  "use strict";
  if (!document.documentElement.dataset.product) return;
  window.gtmRenderProduct = async () => {
    if (typeof ready === "undefined" || !ready || hdrBusy || exporting) throw Error("请等待产品和灯光加载完成。");
    const [width, height] = document.getElementById("size").value.split(/\s*[×x]\s*/).map(Number);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || Math.max(width, height) > 4096) throw Error("请选择 4096 像素以内的输出尺寸。");
    exporting = true;
    cancelAnimationFrame(raf);
    try {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (Math.max(width, height) > Math.min(g.getParameter(g.MAX_RENDERBUFFER_SIZE), g.getParameter(g.MAX_TEXTURE_SIZE))) throw Error("显卡不支持该尺寸，请降低输出分辨率。");
      const rendered = cleanProduct(width, height, true);
      const output = document.createElement("canvas");
      output.width = width; output.height = height;
      const ctx = output.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height); ctx.drawImage(rendered, 0, 0);
      const blob = await new Promise(resolve => output.toBlob(resolve, "image/png"));
      if (!blob) throw Error("白底图生成失败，请降低输出分辨率后重试。");
      return { blob, width, height, product: document.documentElement.dataset.product };
    } finally { exporting = false; update(); }
  };
})();
