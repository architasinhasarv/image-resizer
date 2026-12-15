/**
 * Client-side image loading and validation using the browser File and URL APIs.
 */

export const SUPPORTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/bmp",
  "image/x-ms-bmp",
]);

export const SUPPORTED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "bmp"]);
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB browser safety guard

/**
 * Infer canonical image format label from MIME type or filename extension.
 * @param {File} file
 * @returns {string}
 */
export function detectFormatLabel(file) {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/jpeg" || mime === "image/jpg") return "JPEG";
  if (mime === "image/png") return "PNG";
  if (mime === "image/webp") return "WebP";
  if (mime === "image/bmp" || mime === "image/x-ms-bmp") return "BMP";

  const ext = getFileExtension(file.name);
  if (ext === "jpg" || ext === "jpeg") return "JPEG";
  if (ext === "png") return "PNG";
  if (ext === "webp") return "WebP";
  if (ext === "bmp") return "BMP";
  return "UNKNOWN";
}

/**
 * Extract lowercase file extension without dot.
 * @param {string} filename
 * @returns {string}
 */
export function getFileExtension(filename) {
  const parts = String(filename || "").split(".");
  if (parts.length < 2) return "";
  return parts.pop().toLowerCase().trim();
}

/**
 * Validate whether a File is a supported non-empty image within memory limits.
 * @param {File} file
 * @returns {string|null} Error message or null when valid
 */
export function validateImageFile(file) {
  if (!file) {
    return "No file was provided.";
  }
  if (file.size === 0) {
    return `"${file.name}" is empty (0 bytes).`;
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `"${file.name}" exceeds the 50 MB browser processing limit.`;
  }

  const mime = (file.type || "").toLowerCase();
  const ext = getFileExtension(file.name);
  const validMime = mime && SUPPORTED_MIME_TYPES.has(mime);
  const validExt = ext && SUPPORTED_EXTENSIONS.has(ext);

  if (!validMime && !validExt) {
    return `"${file.name}" is not a supported image format. Use JPG, JPEG, PNG, WebP, or BMP.`;
  }
  return null;
}

/**
 * Load an image File into an HTMLImageElement and extract dimensions & metadata.
 * @param {File} file
 * @returns {Promise<{
 *   name: string,
 *   originalSize: number,
 *   originalFormat: string,
 *   mimeType: string,
 *   width: number,
 *   height: number,
 *   objectUrl: string,
 *   element: HTMLImageElement
 * }>}
 */
export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const validationError = validateImageFile(file);
    if (validationError) {
      reject(new Error(validationError));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`"${file.name}" could not be decoded as a valid image.`));
        return;
      }

      resolve({
        name: file.name || "image",
        originalSize: file.size,
        originalFormat: detectFormatLabel(file),
        mimeType: file.type || "image/png",
        width: img.naturalWidth,
        height: img.naturalHeight,
        objectUrl,
        element: img,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          `"${file.name}" appears corrupted or uses an unsupported variant in this browser.`
        )
      );
    };

    img.src = objectUrl;
  });
}
