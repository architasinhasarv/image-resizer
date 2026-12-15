/**
 * Client-side image compression and format conversion via Canvas.toBlob().
 */

import { renderToCanvas } from "./image-resizer.js";

export const OUTPUT_FORMATS = {
  jpeg: {
    key: "jpeg",
    mime: "image/jpeg",
    ext: "jpg",
    label: "JPEG",
    supportsQuality: true,
    supportsAlpha: false,
  },
  png: {
    key: "png",
    mime: "image/png",
    ext: "png",
    label: "PNG",
    supportsQuality: false,
    supportsAlpha: true,
  },
  webp: {
    key: "webp",
    mime: "image/webp",
    ext: "webp",
    label: "WebP",
    supportsQuality: true,
    supportsAlpha: true,
  },
};

/**
 * Promisified wrapper around HTMLCanvasElement.toBlob().
 * @param {HTMLCanvasElement} canvas
 * @param {string} mimeType
 * @param {number} [quality]
 * @returns {Promise<Blob>}
 */
export function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error(`Browser failed to encode canvas as ${mimeType}.`));
            return;
          }
          resolve(blob);
        },
        mimeType,
        quality
      );
    } catch (err) {
      reject(new Error(err?.message || "Canvas export failed."));
    }
  });
}

/**
 * Scale a canvas proportionally by a scale factor (0 < scale <= 1).
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {number} scale
 * @param {boolean} fillOpaqueWhite
 * @returns {HTMLCanvasElement}
 */
function scaleCanvas(sourceCanvas, scale, fillOpaqueWhite) {
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));
  return renderToCanvas(
    sourceCanvas,
    {
      canvasWidth: w,
      canvasHeight: h,
      sx: 0,
      sy: 0,
      sw: sourceCanvas.width,
      sh: sourceCanvas.height,
      dx: 0,
      dy: 0,
      dw: w,
      dh: h,
    },
    { fillOpaqueWhite }
  );
}

/**
 * Binary search lossy quality (0.10 to maxQ) to keep blob size <= targetBytes.
 * @param {HTMLCanvasElement} canvas
 * @param {string} mime
 * @param {number} targetBytes
 * @param {number} maxQ
 * @returns {Promise<{ blob: Blob, quality: number } | null>}
 */
async function findLossyQualityForTarget(canvas, mime, targetBytes, maxQ) {
  const minQ = 0.1;
  const highBlob = await canvasToBlob(canvas, mime, maxQ);
  if (highBlob.size <= targetBytes) {
    return { blob: highBlob, quality: maxQ };
  }

  const lowBlob = await canvasToBlob(canvas, mime, minQ);
  if (lowBlob.size > targetBytes) {
    return null;
  }

  let bestBlob = lowBlob;
  let bestQ = minQ;
  let lo = minQ;
  let hi = maxQ;

  for (let i = 0; i < 7; i += 1) {
    const mid = Number(((lo + hi) / 2).toFixed(2));
    if (mid <= lo || mid >= hi) break;
    const candidate = await canvasToBlob(canvas, mime, mid);
    if (candidate.size <= targetBytes) {
      bestBlob = candidate;
      bestQ = mid;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return { blob: bestBlob, quality: bestQ };
}

/**
 * Compress a rendered Canvas to the desired format, quality (10-100), and optional max KB target.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   format?: "jpeg"|"png"|"webp",
 *   qualityPercent?: number,
 *   maxKb?: number|string|null
 * }} options
 * @returns {Promise<{
 *   blob: Blob,
 *   format: string,
 *   mimeType: string,
 *   extension: string,
 *   width: number,
 *   height: number,
 *   qualityUsed: number|null,
 *   note: string|null
 * }>}
 */
export async function compressCanvas(
  canvas,
  { format = "jpeg", qualityPercent = 85, maxKb = null } = {}
) {
  const fmtKey = String(format || "jpeg").toLowerCase();
  const fmt = OUTPUT_FORMATS[fmtKey];
  if (!fmt) {
    throw new Error(`Unsupported output format: ${format}`);
  }

  const clampedPct = Math.min(100, Math.max(10, Number(qualityPercent) || 85));
  const initialQuality = Number((clampedPct / 100).toFixed(2));
  const parsedMaxKb =
    maxKb === null || maxKb === undefined || maxKb === "" ? null : Number(maxKb);

  if (parsedMaxKb !== null && (!Number.isFinite(parsedMaxKb) || parsedMaxKb <= 0)) {
    throw new Error("Max file size (KB) must be greater than 0.");
  }

  const targetBytes = parsedMaxKb !== null ? Math.round(parsedMaxKb * 1024) : null;
  let workingCanvas = canvas;
  let resultBlob = null;
  let qualityUsed = fmt.supportsQuality ? clampedPct : null;
  let note = null;

  if (targetBytes === null) {
    resultBlob = await canvasToBlob(
      workingCanvas,
      fmt.mime,
      fmt.supportsQuality ? initialQuality : undefined
    );
  } else if (fmt.supportsQuality) {
    const found = await findLossyQualityForTarget(
      workingCanvas,
      fmt.mime,
      targetBytes,
      initialQuality
    );

    if (found) {
      resultBlob = found.blob;
      qualityUsed = Math.round(found.quality * 100);
    } else {
      // Quality alone could not reach targetBytes; downscale proportionally.
      const fallbackQ = Math.min(initialQuality, 0.72);
      let lo = 0.05;
      let hi = 0.95;
      let bestScaledCanvas = null;
      let bestScaledBlob = null;

      for (let i = 0; i < 8; i += 1) {
        const mid = (lo + hi) / 2;
        const scaled = scaleCanvas(workingCanvas, mid, !fmt.supportsAlpha);
        const blob = await canvasToBlob(scaled, fmt.mime, fallbackQ);
        if (blob.size <= targetBytes) {
          bestScaledCanvas = scaled;
          bestScaledBlob = blob;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      if (bestScaledBlob && bestScaledCanvas) {
        workingCanvas = bestScaledCanvas;
        resultBlob = bestScaledBlob;
        qualityUsed = Math.round(fallbackQ * 100);
      } else {
        const tinyCanvas = scaleCanvas(workingCanvas, 0.05, !fmt.supportsAlpha);
        workingCanvas = tinyCanvas;
        resultBlob = await canvasToBlob(tinyCanvas, fmt.mime, 0.1);
        qualityUsed = 10;
      }

      note = `Dimensions were scaled to ${workingCanvas.width} × ${workingCanvas.height} px to fit within ${parsedMaxKb} KB.`;
    }
  } else {
    // PNG lossless: downscale proportionally if targetBytes is smaller than initial PNG
    const initialPng = await canvasToBlob(workingCanvas, fmt.mime);
    if (initialPng.size <= targetBytes) {
      resultBlob = initialPng;
    } else {
      let lo = 0.05;
      let hi = 0.95;
      let bestScaledCanvas = null;
      let bestScaledBlob = null;

      for (let i = 0; i < 8; i += 1) {
        const mid = (lo + hi) / 2;
        const scaled = scaleCanvas(workingCanvas, mid, false);
        const blob = await canvasToBlob(scaled, fmt.mime);
        if (blob.size <= targetBytes) {
          bestScaledCanvas = scaled;
          bestScaledBlob = blob;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      if (bestScaledBlob && bestScaledCanvas) {
        workingCanvas = bestScaledCanvas;
        resultBlob = bestScaledBlob;
      } else {
        workingCanvas = scaleCanvas(workingCanvas, 0.05, false);
        resultBlob = await canvasToBlob(workingCanvas, fmt.mime);
      }

      note = `PNG is lossless, so dimensions were scaled to ${workingCanvas.width} × ${workingCanvas.height} px to fit within ${parsedMaxKb} KB.`;
    }
  }

  // Handle browsers that fall back from image/webp to image/png
  let actualFormat = fmt.label;
  let actualExt = fmt.ext;
  let actualMime = resultBlob.type || fmt.mime;
  if (fmt.key === "webp" && actualMime === "image/png") {
    actualFormat = "PNG";
    actualExt = "png";
    qualityUsed = null;
    note =
      "Your browser does not support WebP canvas encoding and fell back to PNG.";
  }

  return {
    blob: resultBlob,
    format: actualFormat,
    mimeType: actualMime,
    extension: actualExt,
    width: workingCanvas.width,
    height: workingCanvas.height,
    qualityUsed,
    note,
  };
}
