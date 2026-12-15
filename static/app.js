(() => {
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const dropEmpty = document.getElementById("drop-empty");
  const fileSummary = document.getElementById("file-summary");
  const fileNameEl = document.getElementById("file-name");
  const fileSpecsEl = document.getElementById("file-specs");
  const changeFileBtn = document.getElementById("change-file-btn");

  const form = document.getElementById("resize-form");
  const maxKbInput = document.getElementById("max-kb");
  const presetChips = document.querySelectorAll(".preset-chip[data-kb]");
  const clearKbBtn = document.getElementById("clear-kb-btn");
  const widthInput = document.getElementById("width-input");
  const heightInput = document.getElementById("height-input");
  const lockAspectCheckbox = document.getElementById("lock-aspect");
  const formatSelect = document.getElementById("format-select");
  const resizeBtn = document.getElementById("resize-btn");
  const resizeBtnText = document.getElementById("resize-btn-text");
  const errorBanner = document.getElementById("error-banner");

  const previewHeading = document.getElementById("preview-heading");
  const viewToggle = document.getElementById("view-toggle");
  const tabResized = document.getElementById("tab-resized");
  const tabOriginal = document.getElementById("tab-original");
  const previewPlaceholder = document.getElementById("preview-placeholder");
  const previewImg = document.getElementById("preview-img");

  const resultPanel = document.getElementById("result-panel");
  const statOriginal = document.getElementById("stat-original");
  const statResized = document.getElementById("stat-resized");
  const savingsBadge = document.getElementById("savings-badge");
  const resultNote = document.getElementById("result-note");
  const downloadBtn = document.getElementById("download-btn");
  const downloadBtnText = document.getElementById("download-btn-text");

  let selectedFile = null;
  let originalMeta = null;
  let originalObjectUrl = null;
  let resizedResult = null;

  function formatKB(bytes) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function showError(msg) {
    errorBanner.textContent = msg;
    errorBanner.classList.remove("hidden");
  }

  function clearError() {
    errorBanner.textContent = "";
    errorBanner.classList.add("hidden");
  }

  function updatePresetHighlight() {
    const val = maxKbInput.value.trim();
    presetChips.forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.kb === val);
    });
    clearKbBtn.classList.toggle("hidden", !val);
  }

  function setPreviewMode(mode) {
    if (!resizedResult) {
      viewToggle.classList.add("hidden");
      return;
    }
    viewToggle.classList.remove("hidden");
    const showResized = mode === "resized";
    tabResized.classList.toggle("active", showResized);
    tabResized.setAttribute("aria-selected", String(showResized));
    tabOriginal.classList.toggle("active", !showResized);
    tabOriginal.setAttribute("aria-selected", String(!showResized));
    previewImg.src = showResized ? resizedResult.data_url : originalObjectUrl;
    previewHeading.textContent = showResized ? "Resized Preview" : "Original Preview";
  }

  async function handleFileSelected(file) {
    if (!file || !file.type.startsWith("image/")) {
      showError("Please choose a valid image file (PNG, JPG, WEBP, BMP, etc.).");
      return;
    }

    clearError();
    selectedFile = file;
    resizedResult = null;
    resultPanel.classList.add("hidden");
    viewToggle.classList.add("hidden");

    if (originalObjectUrl) {
      URL.revokeObjectURL(originalObjectUrl);
    }
    originalObjectUrl = URL.createObjectURL(file);

    previewPlaceholder.classList.add("hidden");
    previewImg.src = originalObjectUrl;
    previewImg.classList.remove("hidden");
    previewHeading.textContent = "Original Preview";

    dropEmpty.classList.add("hidden");
    fileSummary.classList.remove("hidden");
    dropZone.classList.add("has-file");
    fileNameEl.textContent = file.name;
    fileSpecsEl.textContent = `${formatKB(file.size)} · Inspecting...`;
    resizeBtn.disabled = false;

    const formData = new FormData();
    formData.append("file", file);

    try {
      const resp = await fetch("/api/inspect", { method: "POST", body: formData });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Failed to read image.");
      }
      originalMeta = data;
      fileSpecsEl.textContent = `${data.width} × ${data.height} px · ${formatKB(data.size_bytes)} · ${data.format}`;
    } catch (err) {
      originalMeta = null;
      fileSpecsEl.textContent = formatKB(file.size);
      showError(err.message);
    }
  }

  // Click & drag-drop handlers
  dropZone.addEventListener("click", (e) => {
    if (e.target === changeFileBtn || selectedFile) return;
    fileInput.click();
  });

  changeFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  dropZone.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && !selectedFile) {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files[0]) {
      handleFileSelected(fileInput.files[0]);
      fileInput.value = "";
    }
  });

  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("drag-over");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelected(file);
  });

  // Paste image from clipboard
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) handleFileSelected(file);
        break;
      }
    }
  });

  // Presets
  presetChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      maxKbInput.value = chip.dataset.kb;
      updatePresetHighlight();
      clearError();
    });
  });

  clearKbBtn.addEventListener("click", () => {
    maxKbInput.value = "";
    updatePresetHighlight();
  });

  maxKbInput.addEventListener("input", () => {
    updatePresetHighlight();
    clearError();
  });

  // Aspect ratio sync
  widthInput.addEventListener("input", () => {
    clearError();
    if (!lockAspectCheckbox.checked || !originalMeta) return;
    const w = parseInt(widthInput.value, 10);
    if (!widthInput.value.trim()) {
      heightInput.value = "";
      return;
    }
    if (Number.isFinite(w) && w > 0) {
      heightInput.value = String(Math.max(1, Math.round(originalMeta.height * (w / originalMeta.width))));
    }
  });

  heightInput.addEventListener("input", () => {
    clearError();
    if (!lockAspectCheckbox.checked || !originalMeta) return;
    const h = parseInt(heightInput.value, 10);
    if (!heightInput.value.trim()) {
      widthInput.value = "";
      return;
    }
    if (Number.isFinite(h) && h > 0) {
      widthInput.value = String(Math.max(1, Math.round(originalMeta.width * (h / originalMeta.height))));
    }
  });

  // Toggle compare
  tabResized.addEventListener("click", () => setPreviewMode("resized"));
  tabOriginal.addEventListener("click", () => setPreviewMode("original"));

  // Form submit
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      showError("Please upload an image first.");
      return;
    }

    const maxKb = maxKbInput.value.trim();
    const width = widthInput.value.trim();
    const height = heightInput.value.trim();
    const format = formatSelect.value;

    if (!maxKb && !width && !height && format === "auto") {
      showError("Enter a target size (KB) or optional width/height to resize.");
      return;
    }

    clearError();
    resizeBtn.disabled = true;
    resizeBtnText.textContent = "Resizing...";

    const formData = new FormData();
    formData.append("file", selectedFile);
    if (maxKb) formData.append("max_kb", maxKb);
    if (width) formData.append("width", width);
    if (height) formData.append("height", height);
    formData.append("format", format);

    try {
      const resp = await fetch("/api/resize", { method: "POST", body: formData });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || "Failed to resize image.");
      }

      resizedResult = data;
      setPreviewMode("resized");

      statOriginal.textContent = `${formatKB(data.original_size_bytes)} · ${data.original_width}×${data.original_height}`;
      const qualityStr = data.quality != null ? ` · Q${data.quality}` : "";
      statResized.textContent = `${formatKB(data.size_bytes)} · ${data.width}×${data.height} · ${data.format}${qualityStr}`;

      const diffPct = Math.round((1 - data.size_bytes / data.original_size_bytes) * 100);
      if (diffPct > 0) {
        savingsBadge.textContent = `-${diffPct}%`;
        savingsBadge.classList.remove("hidden");
      } else if (diffPct < 0) {
        savingsBadge.textContent = `+${Math.abs(diffPct)}%`;
        savingsBadge.classList.remove("hidden");
      } else {
        savingsBadge.classList.add("hidden");
      }

      if (data.note) {
        resultNote.textContent = data.note;
        resultNote.classList.remove("hidden");
      } else {
        resultNote.classList.add("hidden");
      }

      downloadBtn.href = data.data_url;
      downloadBtn.download = data.filename;
      downloadBtnText.textContent = `Download ${data.filename}`;
      resultPanel.classList.remove("hidden");
    } catch (err) {
      showError(err.message);
    } finally {
      resizeBtn.disabled = false;
      resizeBtnText.textContent = "Resize Image";
    }
  });
})();
