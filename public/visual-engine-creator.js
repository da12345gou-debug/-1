(() => {
  "use strict";
  if (window.__gtmCreatorInstalled) return;
  window.__gtmCreatorInstalled = true;
  const product = document.documentElement.dataset.product;
  if (!product) {
    if (window.parent === window && location.pathname.match(/visual-engine\/(?:index\.html)?$/)) {
      const note = document.createElement("div");
      note.className = "gtm-library-note";
      note.innerHTML = '<span>选择产品，调好角度后可在 3D 工作台内生成海报或 DEMO。</span><a href="/" target="_blank" rel="noopener">GTM 运营工作台 ↗</a>';
      document.querySelector("main")?.prepend(note);
    }
    return;
  }
  const entry = document.createElement("div");
  entry.id = "gtmCreatorEntry";
  entry.innerHTML = '<h2>GTM 创作</h2><p>当前产品角度直接带入，使用已有生图服务。</p><div class="gtm-entry-actions"><button type="button" data-create-tool="aggregate">生成海报</button><button type="button" data-create-tool="copy">生成 DEMO</button></div>';
  document.querySelector("aside")?.prepend(entry);
  const loading = setInterval(() => {
    const available = typeof ready !== "undefined" && ready && !hdrBusy && !exporting;
    entry.querySelectorAll("button").forEach(button => { button.disabled = !available; });
  }, 250);
  window.addEventListener("pagehide", () => clearInterval(loading), {once:true});
  const panel = document.createElement("section");
  panel.id = "gtmCreatorPanel";
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", "gtmCreatorTitle");
  panel.innerHTML = '<div class="gtm-creator-head"><div><h2 id="gtmCreatorTitle">GTM 创作</h2><p>左侧调产品，右侧填文案和查看生成结果。</p></div><button id="gtmCreatorClose" type="button">返回 3D 调节</button></div><div class="gtm-creator-toolbar"><div class="gtm-creator-tabs" role="tablist" aria-label="创作工具"><button type="button" role="tab" id="gtmTabAggregate" aria-controls="gtmFrameAggregate" aria-selected="true" tabindex="0" data-creator-tab="aggregate">产品海报</button><button type="button" role="tab" id="gtmTabCopy" aria-controls="gtmFrameCopy" aria-selected="false" tabindex="-1" data-creator-tab="copy">DEMO 生成</button></div><button id="gtmCreatorUpdate" type="button">使用当前角度</button></div><p id="gtmCreatorStatus" role="status">正在准备当前产品图…</p><div class="gtm-creator-frames"></div>';
  document.body.append(panel);
  const status = panel.querySelector("#gtmCreatorStatus"), updateButton = panel.querySelector("#gtmCreatorUpdate");
  const tabs = [...panel.querySelectorAll("[data-creator-tab]")];
  const frames = new Map();
  let activeTool = "aggregate", snapshot = null, revision = 0, capturing = false, trigger = null;

  function initialize(state) {
    state.frame.contentWindow.postMessage({ type: "gtm-3d:init", requestId: state.requestId, targetLabel: state.tool === "copy" ? "DEMO" : "产品海报" }, location.origin);
    const image = state.snapshot || snapshot;
    if (image && state.sentRevision !== image.revision) {
      state.snapshot = image;
      state.sentRevision = image.revision;
      state.frame.contentWindow.postMessage({ type: "gtm-3d:product", requestId: state.requestId, ...image }, location.origin);
    }
  }
  function ensureFrame(tool) {
    if (frames.has(tool)) return frames.get(tool);
    const frame = document.createElement("iframe");
    frame.id = tool === "aggregate" ? "gtmFrameAggregate" : "gtmFrameCopy";
    frame.title = tool === "aggregate" ? "3D 产品海报创作" : "3D DEMO 创作";
    frame.setAttribute("role", "tabpanel");
    frame.setAttribute("aria-labelledby", tool === "aggregate" ? "gtmTabAggregate" : "gtmTabCopy");
    const state = { tool, frame, requestId: crypto.randomUUID(), ready: false, sentRevision: 0 };
    frames.set(tool, state);
    frame.addEventListener("load", () => { state.ready = true; state.sentRevision = 0; initialize(state); });
    frame.src = `/tools/${tool}/?from3d=1`;
    panel.querySelector(".gtm-creator-frames").append(frame);
    return state;
  }
  function select(tool) {
    activeTool = tool;
    for (const tab of tabs) {
      const selected = tab.dataset.creatorTab === tool;
      tab.setAttribute("aria-selected", String(selected)); tab.tabIndex = selected ? 0 : -1;
    }
    const selected = ensureFrame(tool);
    for (const state of frames.values()) state.frame.hidden = state !== selected;
    status.textContent = selected.message || "正在载入创作工具…";
    if (selected.ready && snapshot) initialize(selected);
  }
  async function capture() {
    if (capturing) return;
    capturing = true; updateButton.disabled = true;
    status.textContent = "正在生成当前角度的白底产品图…";
    try {
      snapshot = { ...await window.gtmRenderProduct(), revision: ++revision };
      const state = frames.get(activeTool);
      if (state) state.snapshot = snapshot;
      if (state?.ready) initialize(state);
      else status.textContent = "白底图已就绪，正在载入创作工具…";
    } catch (error) { status.textContent = error.message; }
    finally { capturing = false; updateButton.disabled = false; }
  }
  async function open(tool, button) {
    trigger = button; panel.hidden = false; document.documentElement.classList.add("gtm-creator-open");
    window.dispatchEvent(new Event("resize"));
    select(tool);
    if (!snapshot) await capture();
  }
  function close() {
    panel.hidden = true; document.documentElement.classList.remove("gtm-creator-open");
    window.dispatchEvent(new Event("resize")); update(); trigger?.focus();
  }
  entry.querySelectorAll("[data-create-tool]").forEach(button => button.addEventListener("click", () => open(button.dataset.createTool, button)));
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab.dataset.creatorTab));
    tab.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault(); const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : (index + 1) % 2;
      tabs[next].focus(); select(tabs[next].dataset.creatorTab);
    });
  });
  updateButton.addEventListener("click", capture);
  panel.querySelector("#gtmCreatorClose").addEventListener("click", close);
  panel.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); close(); } });
  window.addEventListener("message", event => {
    if (event.origin !== location.origin) return;
    const state = [...frames.values()].find(item => item.frame.contentWindow === event.source);
    if (!state) return;
    if (event.data?.type === "gtm-3d:ready") { state.ready = true; initialize(state); return; }
    if (event.data?.requestId !== state.requestId) return;
    if (["gtm-3d:accepted", "gtm-3d:error"].includes(event.data.type) && event.data.revision !== state.sentRevision) return;
    if (event.data.type === "gtm-3d:accepted") state.message = `已带入 ${product} · ${state.snapshot.width} × ${state.snapshot.height} 白底图；调整左侧产品后可点击「使用当前角度」。`;
    if (event.data.type === "gtm-3d:manual") state.message = `已使用手动上传的产品图：${event.data.filename}。点击「使用当前角度」可替换为 3D 图。`;
    if (event.data.type === "gtm-3d:result") state.message = "生成完成，可在创作面板内预览和下载。";
    if (event.data.type === "gtm-3d:error") { state.sentRevision = 0; state.message = event.data.message; }
    if (state.tool === activeTool && state.message) status.textContent = state.message;
  });
})();
