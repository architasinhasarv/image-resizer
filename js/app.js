/**
 * Main UI controller connecting upload, configuration, preview, batch queue, and download.
 */

import { loadImageFile } from "./image-loader.js";
import {
  DIMENSION_PRESETS,
  RESIZE_PERCENTAGES,
  computeCanvasLayout,
  renderToCanvas,
} from "./image-resizer.js";
import { compressCanvas, OUTPUT_FORMATS } from "./image-compressor.js";
import {
  buildOutputFilename,
  downloadBatchAsZip,
  downloadBlob,
} from "./downloader.js";

const PREVIEW_DEBOUNCE_MS = 160;

const state = {
  items: [], // Array of batch item objects
  activeId: null,
  compareMode: "split", // "split" | "resized" | "original"
  splitPercent: 50,
  isBatchRunning: false,
  debounceTimer: null,
};

let nextItemId = 1;

// DOM references
const els = {
  dropZone: document.getElementById("drop-zone"),
  fileInput: document.getElementById("file-input"),
  browseBtn: document.getElementById("browse-btn"),
  uploadError: document.getElementById("upload-error"),

  activeFileBadge: document.getElementById("active-file-badge"),
  activeFileName: document.getElementById("active-file-name"),
  activeFileSpecs: document.getElementById("active-file-specs"),
  customBadge: document.getElementById("custom-badge"),

  widthInput: document.getElementById("width-input"),
  heightInput: document.getElementById("height-input"),
  lockAspectCheckbox: document.getElementById("lock-aspect"),
  resetDimsBtn: document.getElementById("reset-dims-btn"),
  presetsGrid: document.getElementById("presets-grid"),
  percentRow: document.getElementById("percent-row"),
  modeButtons: document.querySelectorAll("[data-resize-mode]"),
  modeHelp: document.getElementById("mode-help"),

  formatSelect: document.getElementById("format-select"),
  qualitySlider: document.getElementById("quality-slider"),
  qualityValue: document.getElementById("quality-value"),
  qualityGroup: document.getElementById("quality-group"),
  pngQualityNote: document.getElementById("png-quality-note"),
  maxKbInput: document.getElementById("max-kb-input"),
  kbPresets: document.querySelectorAll("[data-kb-preset]"),
  clearKbBtn: document.getElementById("clear-kb-btn"),
  configError: document.getElementById("config-error"),

  applyAllBtn: document.getElementById("apply-all-btn"),
  processAllBtn: document.getElementById("process-all-btn"),

  compareTabs: document.querySelectorAll("[data-compare-mode]"),
  previewStage: document.getElementById("preview-stage"),
  previewPlaceholder: document.getElementById("preview-placeholder"),
  singlePreviewWrap: document.getElementById("single-preview-wrap"),
  singlePreviewImg: document.getElementById("single-preview-img"),
  splitCompareWrap: document.getElementById("split-compare-wrap"),
  splitOriginalImg: document.getElementById("split-original-img"),
  splitResizedLayer: document.getElementById("split-resized-layer"),
  splitResizedImg: document.getElementById("split-resized-img"),
  splitHandle: document.getElementById("split-handle"),
  splitRange: document.getElementById("split-range"),

  statOrigDim: document.getElementById("stat-orig-dim"),
  statOrigSize: document.getElementById("stat-orig-size"),
  statFinalDim: document.getElementById("stat-final-dim"),
  statFinalSize: document.getElementById("stat-final-size"),
  statSavings: document.getElementById("stat-savings"),
  resultNote: document.getElementById("result-note"),
  downloadActiveBtn: document.getElementById("download-active-btn"),
  downloadActiveLabel: document.getElementById("download-active-label"),

  batchSection: document.getElementById("batch-section"),
  batchCount: document.getElementById("batch-count"),
  batchProgressWrap: document.getElementById("batch-progress-wrap"),
  batchProgressBar: document.getElementById("batch-progress-bar"),
  batchProgressText: document.getElementById("batch-progress-text"),
  batchList: document.getElementById("batch-list"),
  downloadAllZipBtn: document.getElementById("download-all-zip-btn"),
  clearAllBtn: document.getElementById("clear-all-btn"),
};

const MODE_DESCRIPTIONS = {
  fit: "Fit: Scales proportionally within your target bounds without cropping or distortion.",
  fill: "Fill: Scales proportionally to cover exact dimensions and center-crops overflow.",
  stretch: "Stretch: Resizes width and height independently to exact dimensions.",
};

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getDefaultConfig(imgMeta) {
  let defaultFmt = "jpeg";
  if (imgMeta.originalFormat === "PNG") defaultFmt = "png";
  else if (imgMeta.originalFormat === "WebP") defaultFmt = "webp";

  return {
    width: String(imgMeta.width),
    height: String(imgMeta.height),
    lockAspect: true,
    mode: "fit",
    format: defaultFmt,
    quality: 85,
    maxKb: "",
    isCustomized: false,
  };
}

function getActiveItem() {
  return state.items.find((item) => item.id === state.activeId) || null;
}

function showBanner(el, message) {
  if (!message) {
    el.textContent = "";
    el.classList.add("hidden");
  } else {
    el.textContent = message;
    el.classList.remove("hidden");
  }
}

function revokeItemUrls(item) {
  if (item.source?.objectUrl) {
    URL.revokeObjectURL(item.source.objectUrl);
  }
  if (item.result?.previewUrl) {
    URL.revokeObjectURL(item.result.previewUrl);
  }
}

function renderPresetButtons() {
  els.presetsGrid.innerHTML = "";
  DIMENSION_PRESETS.forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    btn.dataset.presetW = String(preset.width);
    btn.dataset.presetH = String(preset.height);
    btn.innerHTML = `<span>${preset.label}</span><small>${preset.tag}</small>`;
    btn.addEventListener("click", () => applyPresetDimensions(preset.width, preset.height));
    els.presetsGrid.appendChild(btn);
  });

  els.percentRow.innerHTML = "";
  RESIZE_PERCENTAGES.forEach((pct) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn chip-pct";
    btn.dataset.percent = String(pct);
    btn.textContent = `${pct}%`;
    btn.addEventListener("click", () => applyPercentageResize(pct));
    els.percentRow.appendChild(btn);
  });
}

function syncControlsFromActiveItem() {
  const item = getActiveItem();
  const hasItem = Boolean(item && item.source);

  const controlElements = [
    els.widthInput,
    els.heightInput,
    els.lockAspectCheckbox,
    els.resetDimsBtn,
    els.formatSelect,
    els.qualitySlider,
    els.maxKbInput,
    els.applyAllBtn,
    els.processAllBtn,
  ];
  controlElements.forEach((el) => {
    el.disabled = !hasItem;
  });

  if (!hasItem) {
    els.activeFileBadge.classList.add("hidden");
    els.downloadActiveBtn.disabled = true;
    updatePreviewDisplay();
    return;
  }

  const { source, config } = item;
  els.activeFileBadge.classList.remove("hidden");
  els.activeFileName.textContent = source.name;
  els.activeFileSpecs.textContent = `${source.width} × ${source.height} px · ${formatBytes(source.originalSize)} · ${source.originalFormat}`;
  els.customBadge.classList.toggle("hidden", !config.isCustomized);

  els.widthInput.value = config.width;
  els.heightInput.value = config.height;
  els.lockAspectCheckbox.checked = config.lockAspect;
  els.formatSelect.value = config.format;
  els.qualitySlider.value = String(config.quality);
  els.qualityValue.textContent = `${config.quality}%`;
  els.maxKbInput.value = config.maxKb;

  els.modeButtons.forEach((btn) => {
    const active = btn.dataset.resizeMode === config.mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  els.modeHelp.textContent = MODE_DESCRIPTIONS[config.mode] || "";

  const fmtMeta = OUTPUT_FORMATS[config.format];
  const isPng = fmtMeta && !fmtMeta.supportsQuality;
  els.pngQualityNote.classList.toggle("hidden", !isPng);
  els.qualitySlider.disabled = !hasItem;
  els.qualityGroup.classList.toggle("is-muted", isPng);

  els.kbPresets.forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.kbPreset === String(config.maxKb).trim());
  });
  els.clearKbBtn.classList.toggle("hidden", !String(config.maxKb).trim());

  highlightActiveDimensionChips(config);
  updatePreviewDisplay();
}

function highlightActiveDimensionChips(config) {
  document.querySelectorAll("[data-preset-w]").forEach((btn) => {
    const match =
      btn.dataset.presetW === String(config.width).trim() &&
      btn.dataset.presetH === String(config.height).trim();
    btn.classList.toggle("active", match);
  });

  const item = getActiveItem();
  document.querySelectorAll("[data-percent]").forEach((btn) => {
    if (!item?.source) {
      btn.classList.remove("active");
      return;
    }
    const pct = Number(btn.dataset.percent) / 100;
    const expectedW = String(Math.max(1, Math.round(item.source.width * pct)));
    const expectedH = String(Math.max(1, Math.round(item.source.height * pct)));
    btn.classList.toggle(
      "active",
      String(config.width).trim() === expectedW && String(config.height).trim() === expectedH
    );
  });
}

async function processItem(item) {
  if (!item.source) return;
  item.status = "processing";
  item.error = null;
  renderBatchList();

  try {
    const { source, config } = item;
    const layout = computeCanvasLayout({
      srcWidth: source.width,
      srcHeight: source.height,
      width: config.width.trim() === "" ? null : config.width.trim(),
      height: config.height.trim() === "" ? null : config.height.trim(),
      mode: config.mode,
    });

    const fmtMeta = OUTPUT_FORMATS[config.format] || OUTPUT_FORMATS.jpeg;
    const canvas = renderToCanvas(source.element, layout, {
      fillOpaqueWhite: !fmtMeta.supportsAlpha,
    });

    const compressed = await compressCanvas(canvas, {
      format: config.format,
      qualityPercent: config.quality,
      maxKb: config.maxKb.trim() === "" ? null : config.maxKb.trim(),
    });

    if (item.result?.previewUrl) {
      URL.revokeObjectURL(item.result.previewUrl);
    }

    const previewUrl = URL.createObjectURL(compressed.blob);
    const filename = buildOutputFilename(source.name, compressed.extension);

    item.result = {
      blob: compressed.blob,
      previewUrl,
      filename,
      width: compressed.width,
      height: compressed.height,
      sizeBytes: compressed.blob.size,
      format: compressed.format,
      qualityUsed: compressed.qualityUsed,
      note: compressed.note,
    };
    item.status = "done";
    item.error = null;
  } catch (err) {
    item.status = "error";
    item.error = err?.message || "Failed to process image.";
  }

  if (item.id === state.activeId) {
    showBanner(els.configError, item.error);
    updatePreviewDisplay();
  }
  renderBatchList();
}

function scheduleActiveItemProcess() {
  const item = getActiveItem();
  if (!item || !item.source) return;
  clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => {
    processItem(item);
  }, PREVIEW_DEBOUNCE_MS);
}

function updatePreviewDisplay() {
  const item = getActiveItem();
  if (!item || !item.source) {
    els.previewPlaceholder.classList.remove("hidden");
    els.singlePreviewWrap.classList.add("hidden");
    els.splitCompareWrap.classList.add("hidden");
    els.statOrigDim.textContent = "—";
    els.statOrigSize.textContent = "—";
    els.statFinalDim.textContent = "—";
    els.statFinalSize.textContent = "—";
    els.statSavings.textContent = "";
    els.statSavings.className = "savings-pill hidden";
    showBanner(els.resultNote, null);
    els.downloadActiveBtn.disabled = true;
    els.downloadActiveLabel.textContent = "Download Resized Image";
    return;
  }

  const { source, result } = item;
  els.previewPlaceholder.classList.add("hidden");
  els.statOrigDim.textContent = `${source.width} × ${source.height} px`;
  els.statOrigSize.textContent = formatBytes(source.originalSize);

  if (!result) {
    els.splitCompareWrap.classList.add("hidden");
    els.singlePreviewWrap.classList.remove("hidden");
    els.singlePreviewImg.src = source.objectUrl;
    els.statFinalDim.textContent = item.status === "processing" ? "Processing..." : "—";
    els.statFinalSize.textContent = "—";
    els.statSavings.className = "savings-pill hidden";
    els.downloadActiveBtn.disabled = true;
    return;
  }

  els.statFinalDim.textContent = `${result.width} × ${result.height} px`;
  const qualityText = result.qualityUsed !== null ? ` · Q${result.qualityUsed}%` : "";
  els.statFinalSize.textContent = `${formatBytes(result.sizeBytes)} (${result.format}${qualityText})`;

  const diffBytes = source.originalSize - result.sizeBytes;
  const pct = Math.round((diffBytes / source.originalSize) * 100);
  if (diffBytes > 0) {
    els.statSavings.textContent = `-${pct}% (${formatBytes(diffBytes)} saved)`;
    els.statSavings.className = "savings-pill savings-positive";
  } else if (diffBytes < 0) {
    els.statSavings.textContent = `+${Math.abs(pct)}% larger`;
    els.statSavings.className = "savings-pill savings-neutral";
  } else {
    els.statSavings.textContent = "Same size";
    els.statSavings.className = "savings-pill savings-neutral";
  }

  showBanner(els.resultNote, result.note);
  els.downloadActiveBtn.disabled = false;
  els.downloadActiveLabel.textContent = `Download ${result.filename}`;

  if (state.compareMode === "split") {
    els.singlePreviewWrap.classList.add("hidden");
    els.splitCompareWrap.classList.remove("hidden");
    els.splitOriginalImg.src = source.objectUrl;
    els.splitResizedImg.src = result.previewUrl;
    applySplitPosition(state.splitPercent);
  } else {
    els.splitCompareWrap.classList.add("hidden");
    els.singlePreviewWrap.classList.remove("hidden");
    els.singlePreviewImg.src =
      state.compareMode === "original" ? source.objectUrl : result.previewUrl;
  }
}

function applySplitPosition(percent) {
  const clamped = Math.min(100, Math.max(0, Number(percent)));
  state.splitPercent = clamped;
  els.splitResizedLayer.style.clipPath = `inset(0 0 0 ${clamped}%)`;
  els.splitHandle.style.left = `${clamped}%`;
  els.splitRange.value = String(Math.round(clamped));
}

function renderBatchList() {
  const total = state.items.length;
  els.batchSection.classList.toggle("hidden", total === 0);
  els.batchCount.textContent = `${total} ${total === 1 ? "image" : "images"}`;

  const readyItems = state.items.filter((it) => it.status === "done" && it.result);
  els.downloadAllZipBtn.disabled = readyItems.length === 0 || state.isBatchRunning;
  els.clearAllBtn.disabled = total === 0 || state.isBatchRunning;

  els.batchList.innerHTML = "";
  state.items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "batch-card";
    if (item.id === state.activeId) card.classList.add("is-active");
    if (item.status === "error") card.classList.add("is-error");

    const thumbWrap = document.createElement("div");
    thumbWrap.className = "batch-thumb-wrap";
    if (item.source?.objectUrl) {
      const img = document.createElement("img");
      img.src = item.result?.previewUrl || item.source.objectUrl;
      img.alt = item.source.name;
      img.className = "batch-thumb";
      thumbWrap.appendChild(img);
    } else {
      thumbWrap.innerHTML = `<span class="batch-thumb-err">!</span>`;
    }

    const info = document.createElement("div");
    info.className = "batch-info";
    const title = document.createElement("div");
    title.className = "batch-title";
    title.textContent = item.source ? item.source.name : item.rawName;

    const meta = document.createElement("div");
    meta.className = "batch-meta";
    if (item.status === "error") {
      meta.textContent = item.error || "Processing error";
      meta.classList.add("text-error");
    } else if (item.status === "processing") {
      meta.textContent = "Processing...";
    } else if (item.result && item.source) {
      meta.textContent = `${item.source.width}×${item.source.height} (${formatBytes(
        item.source.originalSize
      )}) → ${item.result.width}×${item.result.height} (${formatBytes(
        item.result.sizeBytes
      )} · ${item.result.format})`;
    } else if (item.source) {
      meta.textContent = `${item.source.width}×${item.source.height} · ${formatBytes(
        item.source.originalSize
      )}`;
    }
    info.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "batch-actions";

    if (item.source) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-sm btn-outline";
      editBtn.textContent = item.id === state.activeId ? "Editing" : "Configure";
      editBtn.addEventListener("click", () => {
        state.activeId = item.id;
        showBanner(els.configError, item.error);
        syncControlsFromActiveItem();
        renderBatchList();
      });
      actions.appendChild(editBtn);

      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.className = "btn-sm btn-success";
      dlBtn.textContent = "Download";
      dlBtn.disabled = item.status !== "done" || !item.result;
      dlBtn.addEventListener("click", () => {
        try {
          downloadBlob(item.result.blob, item.result.filename);
        } catch (err) {
          showBanner(els.uploadError, err.message);
        }
      });
      actions.appendChild(dlBtn);
    }

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-sm btn-danger-ghost";
    removeBtn.title = "Remove image";
    removeBtn.setAttribute("aria-label", `Remove ${title.textContent}`);
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeItem(item.id));
    actions.appendChild(removeBtn);

    card.append(thumbWrap, info, actions);
    els.batchList.appendChild(card);
  });
}

function removeItem(itemId) {
  const index = state.items.findIndex((it) => it.id === itemId);
  if (index === -1) return;
  const [removed] = state.items.splice(index, 1);
  revokeItemUrls(removed);

  if (state.activeId === itemId) {
    const nextValid = state.items.find((it) => it.source) || state.items[0] || null;
    state.activeId = nextValid ? nextValid.id : null;
    syncControlsFromActiveItem();
  }
  renderBatchList();
}

async function handleFilesUpload(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  showBanner(els.uploadError, null);
  const errors = [];
  let firstNewValidId = null;

  for (const file of files) {
    const id = nextItemId++;
    try {
      const loaded = await loadImageFile(file);
      const item = {
        id,
        rawName: file.name || "image",
        source: loaded,
        config: getDefaultConfig(loaded),
        result: null,
        status: "pending",
        error: null,
      };
      state.items.push(item);
      if (firstNewValidId === null) firstNewValidId = id;
    } catch (err) {
      const msg = err?.message || `Failed to load "${file.name}".`;
      errors.push(msg);
      state.items.push({
        id,
        rawName: file.name || "Invalid file",
        source: null,
        config: null,
        result: null,
        status: "error",
        error: msg,
      });
    }
  }

  if (errors.length > 0) {
    showBanner(els.uploadError, errors.join(" "));
  }

  if (firstNewValidId !== null) {
    state.activeId = firstNewValidId;
  }

  syncControlsFromActiveItem();
  renderBatchList();

  // Process newly uploaded valid items automatically so previews and batch downloads are ready
  const pendingValid = state.items.filter((it) => it.source && it.status === "pending");
  if (pendingValid.length > 0) {
    await runBatchProcessing(pendingValid);
  }
}

async function runBatchProcessing(targetItems) {
  const validItems = targetItems.filter((it) => it.source);
  if (validItems.length === 0) return;

  state.isBatchRunning = true;
  els.batchProgressWrap.classList.remove("hidden");
  els.downloadAllZipBtn.disabled = true;

  let completed = 0;
  const total = validItems.length;
  updateProgressBar(0, total);

  for (const item of validItems) {
    await processItem(item);
    completed += 1;
    updateProgressBar(completed, total);
  }

  state.isBatchRunning = false;
  renderBatchList();
  setTimeout(() => {
    if (!state.isBatchRunning) {
      els.batchProgressWrap.classList.add("hidden");
    }
  }, 1400);
}

function updateProgressBar(done, total) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  els.batchProgressBar.style.width = `${pct}%`;
  els.batchProgressText.textContent = `Processed ${done} of ${total} ${
    total === 1 ? "image" : "images"
  }`;
}

function applyPresetDimensions(presetW, presetH) {
  const item = getActiveItem();
  if (!item?.source) return;
  item.config.width = String(presetW);
  item.config.height = String(presetH);
  // Presets have explicit target ratios; unlock aspect ratio if it differs from source
  const sameRatio =
    Math.abs(presetW / presetH - item.source.width / item.source.height) < 0.01;
  if (!sameRatio) {
    item.config.lockAspect = false;
  }
  item.config.isCustomized = true;
  syncControlsFromActiveItem();
  scheduleActiveItemProcess();
}

function applyPercentageResize(percent) {
  const item = getActiveItem();
  if (!item?.source) return;
  const scale = percent / 100;
  item.config.width = String(Math.max(1, Math.round(item.source.width * scale)));
  item.config.height = String(Math.max(1, Math.round(item.source.height * scale)));
  item.config.lockAspect = true;
  item.config.isCustomized = true;
  syncControlsFromActiveItem();
  scheduleActiveItemProcess();
}

function bindEvents() {
  renderPresetButtons();

  // Upload triggers
  els.browseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });

  els.dropZone.addEventListener("click", () => els.fileInput.click());
  els.dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      els.fileInput.click();
    }
  });

  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files?.length) {
      handleFilesUpload(els.fileInput.files);
      els.fileInput.value = "";
    }
  });

  els.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropZone.classList.add("drag-over");
  });

  els.dropZone.addEventListener("dragleave", () => {
    els.dropZone.classList.remove("drag-over");
  });

  els.dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropZone.classList.remove("drag-over");
    if (e.dataTransfer?.files?.length) {
      handleFilesUpload(e.dataTransfer.files);
    }
  });

  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const entry of items) {
      if (entry.type.startsWith("image/")) {
        const f = entry.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) handleFilesUpload(files);
  });

  // Dimension controls
  els.widthInput.addEventListener("input", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.width = els.widthInput.value;
    item.config.isCustomized = true;

    if (item.config.lockAspect) {
      const w = parseInt(els.widthInput.value, 10);
      if (!els.widthInput.value.trim()) {
        item.config.height = "";
        els.heightInput.value = "";
      } else if (Number.isFinite(w) && w > 0) {
        const calcH = Math.max(
          1,
          Math.round(item.source.height * (w / item.source.width))
        );
        item.config.height = String(calcH);
        els.heightInput.value = String(calcH);
      }
    }
    highlightActiveDimensionChips(item.config);
    scheduleActiveItemProcess();
  });

  els.heightInput.addEventListener("input", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.height = els.heightInput.value;
    item.config.isCustomized = true;

    if (item.config.lockAspect) {
      const h = parseInt(els.heightInput.value, 10);
      if (!els.heightInput.value.trim()) {
        item.config.width = "";
        els.widthInput.value = "";
      } else if (Number.isFinite(h) && h > 0) {
        const calcW = Math.max(
          1,
          Math.round(item.source.width * (h / item.source.height))
        );
        item.config.width = String(calcW);
        els.widthInput.value = String(calcW);
      }
    }
    highlightActiveDimensionChips(item.config);
    scheduleActiveItemProcess();
  });

  els.lockAspectCheckbox.addEventListener("change", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.lockAspect = els.lockAspectCheckbox.checked;
    if (item.config.lockAspect && els.widthInput.value.trim()) {
      const w = parseInt(els.widthInput.value, 10);
      if (Number.isFinite(w) && w > 0) {
        const calcH = Math.max(
          1,
          Math.round(item.source.height * (w / item.source.width))
        );
        item.config.height = String(calcH);
        els.heightInput.value = String(calcH);
      }
    }
    scheduleActiveItemProcess();
  });

  els.resetDimsBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.width = String(item.source.width);
    item.config.height = String(item.source.height);
    item.config.lockAspect = true;
    syncControlsFromActiveItem();
    scheduleActiveItemProcess();
  });

  els.modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = getActiveItem();
      if (!item?.source) return;
      item.config.mode = btn.dataset.resizeMode;
      item.config.isCustomized = true;
      syncControlsFromActiveItem();
      scheduleActiveItemProcess();
    });
  });

  // Output settings
  els.formatSelect.addEventListener("change", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.format = els.formatSelect.value;
    item.config.isCustomized = true;
    syncControlsFromActiveItem();
    scheduleActiveItemProcess();
  });

  els.qualitySlider.addEventListener("input", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.quality = Number(els.qualitySlider.value);
    item.config.isCustomized = true;
    els.qualityValue.textContent = `${item.config.quality}%`;
    scheduleActiveItemProcess();
  });

  els.maxKbInput.addEventListener("input", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.maxKb = els.maxKbInput.value;
    item.config.isCustomized = true;
    syncControlsFromActiveItem();
    scheduleActiveItemProcess();
  });

  els.kbPresets.forEach((chip) => {
    chip.addEventListener("click", () => {
      const item = getActiveItem();
      if (!item?.source) return;
      item.config.maxKb = chip.dataset.kbPreset;
      item.config.isCustomized = true;
      syncControlsFromActiveItem();
      scheduleActiveItemProcess();
    });
  });

  els.clearKbBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item?.source) return;
    item.config.maxKb = "";
    syncControlsFromActiveItem();
    scheduleActiveItemProcess();
  });

  // Batch actions
  els.applyAllBtn.addEventListener("click", async () => {
    const active = getActiveItem();
    if (!active?.config) return;
    const template = { ...active.config };
    state.items.forEach((it) => {
      if (it.source && it.id !== active.id) {
        it.config = { ...template, isCustomized: false };
      }
    });
    await runBatchProcessing(state.items);
  });

  els.processAllBtn.addEventListener("click", async () => {
    await runBatchProcessing(state.items);
  });

  // Compare tabs & split slider
  els.compareTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      state.compareMode = tab.dataset.compareMode;
      els.compareTabs.forEach((t) => {
        const isCurrent = t === tab;
        t.classList.toggle("active", isCurrent);
        t.setAttribute("aria-selected", String(isCurrent));
      });
      updatePreviewDisplay();
    });
  });

  els.splitRange.addEventListener("input", () => {
    applySplitPosition(els.splitRange.value);
  });

  let draggingSplit = false;
  const updateSplitFromPointer = (clientX) => {
    const rect = els.splitCompareWrap.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    applySplitPosition(pct);
  };

  els.splitCompareWrap.addEventListener("pointerdown", (e) => {
    if (e.target === els.splitRange) return;
    draggingSplit = true;
    els.splitCompareWrap.setPointerCapture(e.pointerId);
    updateSplitFromPointer(e.clientX);
  });

  els.splitCompareWrap.addEventListener("pointermove", (e) => {
    if (!draggingSplit) return;
    updateSplitFromPointer(e.clientX);
  });

  els.splitCompareWrap.addEventListener("pointerup", () => {
    draggingSplit = false;
  });

  // Downloads
  els.downloadActiveBtn.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item?.result) return;
    try {
      downloadBlob(item.result.blob, item.result.filename);
    } catch (err) {
      showBanner(els.configError, err.message);
    }
  });

  els.downloadAllZipBtn.addEventListener("click", async () => {
    const entries = state.items
      .filter((it) => it.status === "done" && it.result)
      .map((it) => ({ filename: it.result.filename, blob: it.result.blob }));
    if (entries.length === 0) return;

    els.downloadAllZipBtn.disabled = true;
    const prevText = els.downloadAllZipBtn.textContent;
    els.downloadAllZipBtn.textContent = "Preparing ZIP...";
    try {
      await downloadBatchAsZip(entries, "resized_images.zip");
    } catch (err) {
      showBanner(els.uploadError, err.message);
    } finally {
      els.downloadAllZipBtn.textContent = prevText;
      els.downloadAllZipBtn.disabled = false;
    }
  });

  els.clearAllBtn.addEventListener("click", () => {
    state.items.forEach(revokeItemUrls);
    state.items = [];
    state.activeId = null;
    showBanner(els.uploadError, null);
    showBanner(els.configError, null);
    syncControlsFromActiveItem();
    renderBatchList();
  });
}

bindEvents();
syncControlsFromActiveItem();
