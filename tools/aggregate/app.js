const form = document.querySelector("#posterForm");
const titleColorField = document.querySelector("#titleColorField");
const titleColorInput = form.elements.namedItem("titleColor");
const message = document.querySelector("#message");
const resultImage = document.querySelector("#resultImage");
const emptyState = document.querySelector("#emptyState");
const downloadLink = document.querySelector("#downloadLink");
const previewButton = document.querySelector("#previewButton");
const imageModal = document.querySelector("#imageModal");
const modalImage = document.querySelector("#modalImage");
const modalClose = document.querySelector("#modalClose");
const buttonText = document.querySelector("#buttonText");
const modelInput = document.querySelector("#imageModel");
const modelHint = document.querySelector("#modelHint");
const resultMeta = document.querySelector("#resultMeta");
const imageCountInput = document.querySelector("#imageCount");
const secondModelInput = document.querySelector("#secondImageModel");
const secondModelField = document.querySelector("#secondModelField");
const batchResults = document.querySelector("#batchResults");
imageCountInput.value = "1";
modelInput.value = "gpt-image-2-1K";
let currentBudget = null;
const defaultPrices = { "gpt-image-2-1K": 10, "gpt-image-2.5": 30 };
const formatMoney = fen => `¥${(fen / 100).toFixed(2)}`;
function currentPrice() {
  const prices = currentBudget?.prices || defaultPrices;
  return selectedModels().reduce((sum, model) => sum + prices[model], 0);
}
function selectedModels() {
  return imageCountInput.value === "2" ? [modelInput.value, secondModelInput.value] : [modelInput.value];
}
function updateBudgetUI() {
  const cost = currentPrice();
  if (form.dataset.generating === "true") return;
  const insufficient = currentBudget && !currentBudget.unlimited && currentBudget.remainingFen < cost;
  form.querySelector(".actions .primary-button").disabled = Boolean(insufficient);
  buttonText.textContent = insufficient ? "额度不足" : "生成 KV";
}
async function refreshBudget() {
  try {
    const response = await fetch("/api/budget");
    if (!response.ok) throw new Error("额度暂不可用");
    currentBudget = await response.json();
    updateBudgetUI();
  } catch { /* The server still enforces the limit when balance lookup is unavailable. */ }
}
function updateModelHint() {
  modelHint.textContent = modelInput.value === "gpt-image-2.5"
    ? "实际尺寸以返回为准。"
    : "1k 标准，实际尺寸以返回为准。";
  updateBudgetUI();
}
modelInput.addEventListener("change", updateModelHint);
secondModelInput.addEventListener("change", updateBudgetUI);
imageCountInput.addEventListener("change", () => {
  const two = imageCountInput.value === "2";
  secondModelField.hidden = !two;
  secondModelInput.disabled = !two;
  document.querySelector("#modelLabel").textContent = two ? "第 1 张模型" : "生图模型";
  updateBudgetUI();
});
imageCountInput.disabled = false;
updateModelHint();

const productInput = document.querySelector("#productImage");
const productPreview = document.querySelector("#productPreview");
const resultFrame = document.querySelector(".result-frame");
const layoutInput = document.querySelector("#layoutMode");
const aspectRatioInput = document.querySelector("#aspectRatio");
const lockScreen = document.querySelector("#lockScreen");
const unlockForm = document.querySelector("#unlockForm");
const unlockMessage = document.querySelector("#unlockMessage");

const ratioPreviews = {
  portrait: {
    "2:3": "2 / 3",
    "3:4": "3 / 4",
    "4:5": "4 / 5",
    "1:1": "1 / 1"
  },
  landscape: {
    "16:9": "16 / 9",
    "1:2": "2 / 1"
  }
};

const defaultRatios = {
  portrait: "3:4",
  landscape: "1:2"
};

const ratioOptions = {
  portrait: ["2:3", "3:4", "4:5", "1:1"],
  landscape: ["16:9", "1:2"]
};

const presets = {
  spring: {
    label: "春日",
    mainTone: "嫩绿色",
    titleColor: "白色点缀黄色",
    environmentScene: "春日旷野露营环境",
    mainTitle: "春夏换新季",
    subTitle: "小度家用智能好物分享",
    floatingElement: "花瓣"
  },
  summer: {
    label: "夏日",
    mainTone: "充满生机的渐变蓝色和沙滩的黄色橙色",
    titleColor: "白色点缀黄色",
    environmentScene: "夏日海滩",
    mainTitle: "度粉有奖招募令",
    subTitle: "小度家用智能好物分享",
    floatingElement: "气泡"
  },
  christmas: {
    label: "圣诞",
    mainTone: "圣诞的夜晚的深蓝到紫色渐变天空，圣诞色调，暖色的圣诞光芒。圣诞老人和麋鹿还有礼物盒和圣诞树",
    titleColor: "黄色",
    environmentScene: "圣诞夜",
    mainTitle: "圣诞欢乐购",
    subTitle: "小度家用智能好物分享",
    floatingElement: "雪花"
  }
};

let countdownTimer = null;
let statusTimer = null;
let activeJobId = "";
const activeJobKey = "kv-generator-active-job";

function getFields() {
  const data = new FormData(form);
  return {
    layout: data.get("layout") || "portrait",
    aspectRatio: data.get("aspectRatio") || defaultRatios[data.get("layout")] || "3:4",
    mainTone: data.get("mainTone")?.trim(),
    titleColor: data.get("titleColor")?.trim() || "",
    environmentScene: data.get("environmentScene")?.trim(),
    mainTitle: data.get("mainTitle")?.trim(),
    subTitle: data.get("subTitle")?.trim(),
    floatingElement: data.get("floatingElement")?.trim()
  };
}

function updatePrompt() {
  const hasTitle = Boolean(form.elements.mainTitle.value.trim() || form.elements.subTitle.value.trim());
  titleColorField.hidden = !hasTitle;
  titleColorInput.disabled = !hasTitle;
  form.querySelector(".field-grid").classList.toggle("no-titles", !hasTitle);
  const fields = getFields();
  resultFrame?.classList.toggle("is-landscape", fields.layout === "landscape");
  resultFrame?.style.setProperty("--preview-ratio", ratioPreviews[fields.layout]?.[fields.aspectRatio] || "3 / 4");
}

function syncRatioOptions(layout) {
  const current = aspectRatioInput.value;
  const options = ratioOptions[layout] || ratioOptions.portrait;
  const nextValue = options.includes(current) ? current : defaultRatios[layout];
  aspectRatioInput.innerHTML = options.map((ratio) => `<option value="${ratio}">${ratio}</option>`).join("");
  aspectRatioInput.value = nextValue;
}

function setMessage(text, type = "") {
  message.textContent = text;
  message.className = `message ${type}`.trim();
}

function showQuotaLimitAlert(text) {
  if (String(text || "").includes("今日总额度已用完，可联系管理员")) {
    window.alert("今日总额度已用完，可联系管理员");
  }
}

function normalizeErrorMessage(text) {
  const messageText = String(text || "").trim();
  const lower = messageText.toLowerCase();
  const shouldHideTechnicalError =
    lower.includes("excessive system load") ||
    lower.includes("system load") ||
    lower.includes("overloaded") ||
    lower.includes("temporarily unavailable") ||
    lower.includes("service unavailable") ||
    lower.includes("rate limit") ||
    lower.includes("failed to fetch");

  return shouldHideTechnicalError ? "当前生图服务繁忙，请稍后重试。" : messageText || "生成失败，请稍后重试。";
}

function formatDuration(seconds) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = String(Math.floor(safeSeconds / 60)).padStart(2, "0");
  const restSeconds = String(safeSeconds % 60).padStart(2, "0");
  return `${minutes}:${restSeconds}`;
}

function startCountdown(seconds = 60) {
  const startedAt = Date.now();
  clearCountdown();
  setMessage(formatDuration(seconds));
  countdownTimer = window.setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const remaining = seconds - elapsed;
    if (remaining > 0) {
      setMessage(formatDuration(remaining));
      return;
    }
    setMessage(`仍在生成，可能需要更长时间，请继续等待，已等待 ${formatDuration(elapsed)}`);
  }, 1000);
}

function clearCountdown() {
  if (!countdownTimer) return;
  window.clearInterval(countdownTimer);
  countdownTimer = null;
}

function restoreButton() {
  const button = form.querySelector(".primary-button");
  button.disabled = false;
  buttonText.textContent = "生成 KV";
  delete form.dataset.generating;
  updateBudgetUI();
}

function showResult(result) {
  const images = result.images || [result];
  document.querySelector(".preview-head h2").textContent = `已生成 ${images.length} 张`;
  batchResults.replaceChildren();
  batchResults.hidden = result.requestedCount !== 2;
  resultFrame.hidden = result.requestedCount === 2;
  if (result.requestedCount === 2) {
    downloadLink.hidden = true;
    previewButton.hidden = true;
    resultMeta.hidden = true;
    for (const item of images) {
      const card = document.createElement("figure"); card.className = "batch-result-card";
      const preview = document.createElement("button"); preview.type = "button"; preview.className = "batch-result-preview"; preview.setAttribute("aria-label", `查看第 ${item.index} 张大图`);
      const image = document.createElement("img"); image.alt = `第 ${item.index} 张生成图`; image.src = item.image; preview.append(image);
      preview.onclick = () => { modalImage.src = item.image; imageModal.hidden = false; document.body.classList.add("modal-open"); };
      const meta = document.createElement("figcaption"); meta.className = "result-meta"; meta.textContent = `第 ${item.index} 张 · ${item.modelLabel}`;
      image.onload = () => { meta.textContent = `第 ${item.index} 张 · ${item.modelLabel} · ${image.naturalWidth} × ${image.naturalHeight} px`; };
      const download = document.createElement("a"); download.className = "download-link"; download.href = item.downloadUrl; download.download = `kv-${item.index}.png`; download.textContent = `下载第 ${item.index} 张`;
      card.append(preview, meta, download); batchResults.append(card);
    }
    const failed = (result.errors || []).map(item => `第 ${item.index} 张：${normalizeErrorMessage(item.error)}`).join("；");
    setMessage(failed ? `已生成 ${images.length}/2 张。${failed}` : "2 张 KV 生成完成。", failed ? "error" : "success");
    return;
  }
  resultFrame?.classList.add("has-result");
  const label = result.modelLabel || (result.model === "gpt-image-2.5" ? "image2.5 2k" : "image2 1k");
  resultMeta.hidden = false;
  resultMeta.textContent = label;
  resultImage.onload = () => {
    resultMeta.textContent = `${label} · 实际返回 ${resultImage.naturalWidth} × ${resultImage.naturalHeight} px`;
    const below4K = result.model === "gpt-image-2.5" && Math.max(resultImage.naturalWidth, resultImage.naturalHeight) < 3840;
    resultMeta.dataset.warning = String(below4K);
    if (below4K) resultMeta.textContent += "（接口返回尺寸小于请求尺寸）";
  };
  resultImage.src = result.image;
  modalImage.src = result.image;
  previewButton.hidden = false;
  emptyState.style.display = "none";
  downloadLink.href = result.downloadUrl;
  downloadLink.hidden = false;
  setMessage("KV 生成完成。", "success");
}

function openImageModal() {
  if (!resultImage.src) return;
  imageModal.hidden = false;
  document.body.classList.add("modal-open");
}

function closeImageModal() {
  imageModal.hidden = true;
  document.body.classList.remove("modal-open");
}

previewButton.addEventListener("click", openImageModal);
modalClose.addEventListener("click", closeImageModal);
imageModal.addEventListener("click", (event) => {
  if (event.target === imageModal) closeImageModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !imageModal.hidden) closeImageModal();
});

function stopStatusPolling() {
  if (statusTimer) {
    window.clearInterval(statusTimer);
    statusTimer = null;
  }
  activeJobId = "";
  localStorage.removeItem(activeJobKey);
}

function rememberActiveJob(jobId) {
  activeJobId = jobId;
  localStorage.setItem(activeJobKey, jobId);
}

async function checkJobStatus(jobId) {
  const response = await fetch(`/api/generate/${encodeURIComponent(jobId)}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "生成失败，请稍后重试。");
  if (result.status === "completed") {
    stopStatusPolling();
    clearCountdown();
    showResult(result.result);
    restoreButton();
    await refreshBudget();
    return true;
  }
  if (result.status === "error") {
    stopStatusPolling();
    clearCountdown();
    setMessage(normalizeErrorMessage(result.error), "error");
    restoreButton();
    await refreshBudget();
    return true;
  }
  return false;
}

function startStatusPolling(jobId) {
  rememberActiveJob(jobId);
  if (statusTimer) window.clearInterval(statusTimer);
  statusTimer = window.setInterval(async () => {
    try {
      await checkJobStatus(jobId);
    } catch (error) {
      stopStatusPolling();
      clearCountdown();
      setMessage(normalizeErrorMessage(error.message), "error");
      restoreButton();
    }
  }, 2500);
}

function resumeActiveJob() {
  const jobId = localStorage.getItem(activeJobKey);
  if (!jobId) return;
  form.dataset.generating = "true";
  const button = form.querySelector(".primary-button");
  button.disabled = true;
  buttonText.textContent = "生成中...";
  startCountdown();
  startStatusPolling(jobId);
  checkJobStatus(jobId).catch((error) => {
    stopStatusPolling();
    clearCountdown();
    setMessage(normalizeErrorMessage(error.message), "error");
    restoreButton();
  });
}

function showLock() {
  lockScreen.hidden = false;
  document.querySelector(".app-shell").classList.add("is-locked");
}

function hideLock() {
  lockScreen.hidden = true;
  document.querySelector(".app-shell").classList.remove("is-locked");
}

async function checkAuth() {
  const response = await fetch("/api/auth-status");
  const result = await response.json();
  if (result.locked && !result.authorized) showLock();
  else {
    hideLock();
    await refreshBudget();
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("图片读取失败。"));
    reader.readAsDataURL(file);
  });
}

async function previewFile(input, img) {
  const file = input.files?.[0];
  if (!file) return;
  const dataUrl = await readFileAsDataUrl(file);
  img.src = dataUrl;
  input.closest(".drop-zone").classList.add("has-image");
}

form.addEventListener("input", updatePrompt);

document.addEventListener("click", (event) => {
  const layoutButton = event.target.closest("[data-layout-option]");
  if (layoutButton) {
    layoutInput.value = layoutButton.dataset.layoutOption;
    document.querySelectorAll("[data-layout-option]").forEach((option) => {
      option.classList.toggle("is-active", option === layoutButton);
    });
    syncRatioOptions(layoutInput.value);
    updatePrompt();
  }
});

unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  unlockMessage.textContent = "正在验证...";
  const password = document.querySelector("#accessPassword").value;
  const response = await fetch("/api/unlock", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  const result = await response.json();
  if (!response.ok) {
    unlockMessage.textContent = result.error || "验证失败。";
    unlockMessage.className = "message error";
    return;
  }
  unlockMessage.className = "message success";
  unlockMessage.textContent = "已解锁。";
  hideLock();
  await refreshBudget();
});

const presetButtons = Array.from(document.querySelectorAll("[data-preset]"));

presetButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const preset = presets[button.dataset.preset];
    if (!preset) return;
    presetButtons.forEach((presetButton) => {
      const isActive = presetButton === button;
      presetButton.classList.toggle("is-active", isActive);
      presetButton.setAttribute("aria-pressed", String(isActive));
    });
    Object.entries(preset).forEach(([name, value]) => {
      if (name === "label") return;
      const input = form.elements[name];
      if (input) input.value = value;
    });
    updatePrompt();
    setMessage(`已填入${preset.label}示例，可以继续微调。`, "success");
  });
});

productInput.addEventListener("change", () => previewFile(productInput, productPreview));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (currentBudget && !currentBudget.unlimited && currentBudget.remainingFen < currentPrice()) {
    updateBudgetUI();
    setMessage("今日剩余额度不足以生成当前模型，请更换模型或明天再试。", "error");
    return;
  }
  updatePrompt();
  resultFrame?.classList.remove("has-result");
  resultFrame.hidden = false;
  batchResults.hidden = true;
  previewButton.hidden = true;
  downloadLink.hidden = true;
  resultMeta.hidden = true;
  emptyState.style.display = "";

  const productFile = productInput.files?.[0];

  const data = new FormData(form);
  const button = form.querySelector(".primary-button");
  form.dataset.generating = "true";
  button.disabled = true;
  buttonText.textContent = "生成中...";
  startCountdown();
  stopStatusPolling();

  try {
    const payload = {
      apiKey: data.get("apiKey"),
      apiBaseUrl: data.get("apiBaseUrl"),
      model: data.get("model"),
      imageCount: Number(data.get("imageCount")),
      models: selectedModels(),
      removeRobot: data.get("removeRobot") === "on",
      quality: data.get("quality"),
      outputFormat: data.get("outputFormat"),
      layout: data.get("layout"),
      aspectRatio: data.get("aspectRatio"),
      fields: getFields(),
      productImage: productFile ? await readFileAsDataUrl(productFile) : ""
    };

    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (result.budget) {
      currentBudget = result.budget;
      updateBudgetUI();
    }
    if (!response.ok) throw new Error(result.error || "生成失败。");

    if (!result.jobId) throw new Error("生成任务创建失败，请稍后重试。");
    startStatusPolling(result.jobId);
    await checkJobStatus(result.jobId);
  } catch (error) {
    stopStatusPolling();
    clearCountdown();
    const errorText = normalizeErrorMessage(error.message);
    showQuotaLimitAlert(errorText);
    setMessage(errorText, "error");
    restoreButton();
    await refreshBudget();
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshBudget();
  if (!document.hidden && activeJobId) {
    checkJobStatus(activeJobId).catch((error) => {
      stopStatusPolling();
      clearCountdown();
      const errorText = normalizeErrorMessage(error.message);
      showQuotaLimitAlert(errorText);
      setMessage(errorText, "error");
      restoreButton();
    });
  }
});

syncRatioOptions(layoutInput.value);
updatePrompt();
checkAuth();
resumeActiveJob();
