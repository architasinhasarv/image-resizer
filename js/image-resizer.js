/**
 * Client-side image resizing calculations and HTML5 Canvas rendering.
 */

export const MAX_DIMENSION = 16384;
export const MAX_CANVAS_PIXELS = 67108864; // 8192 x 8192 browser canvas safety cap
export const VALID_RESIZE_MODES = new Set(["fit", "fill", "stretch"]);

export const DIMENSION_PRESETS = [
  { label: "1920 × 1080", width: 1920, height: 1080, tag: "Full HD" },
  { label: "1280 × 720", width: 1280, height: 720, tag: "HD" },
  { label: "1080 × 1080", width: 1080, height: 1080, tag: "Square" },
  { label: "1080 × 1350", width: 1080, height: 1350, tag: "Portrait" },
  { label: "800 × 600", width: 800, height: 600, tag: "Web" },
  { label: "640 × 480", width: 640, height: 480, tag: "Small" },
];

export const RESIZE_PERCENTAGES = [25, 50, 75, 100];

/**
 * Parse and validate an optional positive integer dimension.
 * @param {number|string|null|undefined} value
 * @param {string} fieldName
 * @returns {number|null}
 */
export function parseDimension(value, fieldName) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > MAX_DIMENSION) {
    throw new Error(`${fieldName} must be a whole number between 1 and ${MAX_DIMENSION} px.`);
  }
  return num;
}

/**
 * Compute Canvas draw layout for Fit, Fill, or Stretch modes without unexpected distortion.
 *
 * - fit: Scales proportionally to fit inside (width x height) without cropping or letterboxing.
 * - fill: Scales proportionally to cover (width x height) completely and center-crops overflow.
 * - stretch: Scales width and height independently to exact (width x height).
 *
 * @param {{
 *   srcWidth: number,
 *   srcHeight: number,
 *   width?: number|string|null,
 *   height?: number|string|null,
 *   mode?: string
 * }} params
 * @returns {{
 *   canvasWidth: number,
 *   canvasHeight: number,
 *   sx: number,
 *   sy: number,
 *   sw: number,
 *   sh: number,
 *   dx: number,
 *   dy: number,
 *   dw: number,
 *   dh: number
 * }}
 */
export function computeCanvasLayout({
  srcWidth,
  srcHeight,
  width = null,
  height = null,
  mode = "fit",
}) {
  if (!srcWidth || !srcHeight || srcWidth < 1 || srcHeight < 1) {
    throw new Error("Source image dimensions are invalid.");
  }

  const normalizedMode = String(mode || "fit").toLowerCase();
  if (!VALID_RESIZE_MODES.has(normalizedMode)) {
    throw new Error(`Unsupported resize mode: ${mode}`);
  }

  const reqW = parseDimension(width, "Width");
  const reqH = parseDimension(height, "Height");

  let targetW = reqW;
  let targetH = reqH;

  if (targetW === null && targetH === null) {
    targetW = srcWidth;
    targetH = srcHeight;
  } else if (targetW !== null && targetH === null) {
    targetH = Math.max(1, Math.round(srcHeight * (targetW / srcWidth)));
  } else if (targetW === null && targetH !== null) {
    targetW = Math.max(1, Math.round(srcWidth * (targetH / srcHeight)));
  }

  let layout;

  if (normalizedMode === "fit") {
    // If only one dimension was supplied, targetW/targetH already preserve aspect ratio.
    // If both were supplied, scale proportionally so the image fits within targetW x targetH.
    const scale = Math.min(targetW / srcWidth, targetH / srcHeight);
    const outW = Math.max(1, Math.round(srcWidth * scale));
    const outH = Math.max(1, Math.round(srcHeight * scale));
    layout = {
      canvasWidth: outW,
      canvasHeight: outH,
      sx: 0,
      sy: 0,
      sw: srcWidth,
      sh: srcHeight,
      dx: 0,
      dy: 0,
      dw: outW,
      dh: outH,
    };
  } else if (normalizedMode === "fill") {
    // Cover targetW x targetH and center-crop source coordinates so nothing distorts.
    const scale = Math.max(targetW / srcWidth, targetH / srcHeight);
    const cropW = Math.min(srcWidth, targetW / scale);
    const cropH = Math.min(srcHeight, targetH / scale);
    const sx = Math.max(0, (srcWidth - cropW) / 2);
    const sy = Math.max(0, (srcHeight - cropH) / 2);
    layout = {
      canvasWidth: targetW,
      canvasHeight: targetH,
      sx,
      sy,
      sw: cropW,
      sh: cropH,
      dx: 0,
      dy: 0,
      dw: targetW,
      dh: targetH,
    };
  } else {
    // Stretch directly to targetW x targetH
    layout = {
      canvasWidth: targetW,
      canvasHeight: targetH,
      sx: 0,
      sy: 0,
      sw: srcWidth,
      sh: srcHeight,
      dx: 0,
      dy: 0,
      dw: targetW,
      dh: targetH,
    };
  }

  if (layout.canvasWidth > MAX_DIMENSION || layout.canvasHeight > MAX_DIMENSION) {
    throw new Error(`Output dimensions cannot exceed ${MAX_DIMENSION} px.`);
  }
  if (layout.canvasWidth * layout.canvasHeight > MAX_CANVAS_PIXELS) {
    throw new Error(
      `Output size (${layout.canvasWidth} × ${layout.canvasHeight}) exceeds safe browser canvas memory limits.`
    );
  }

  return layout;
}

/**
 * Render an image source onto a newly allocated HTML5 Canvas using the computed layout.
 * @param {HTMLImageElement|HTMLCanvasElement} source
 * @param {ReturnType<typeof computeCanvasLayout>} layout
 * @param {{ fillOpaqueWhite?: boolean }} [options]
 * @returns {HTMLCanvasElement}
 */
export function renderToCanvas(source, layout, { fillOpaqueWhite = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context. Browser memory may be full.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (fillOpaqueWhite) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  ctx.drawImage(
    source,
    layout.sx,
    layout.sy,
    layout.sw,
    layout.sh,
    layout.dx,
    layout.dy,
    layout.dw,
    layout.dh
  );

  return canvas;
}
