/**
 * Client-side file download utilities and zero-dependency ZIP archive builder.
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Generate a safe resized filename without overwriting the original.
 * Example: "photo.jpg" -> "photo_resized.jpg"
 * @param {string} originalName
 * @param {string} extension
 * @returns {string}
 */
export function buildOutputFilename(originalName, extension) {
  const rawName = String(originalName || "image").trim();
  const lastDot = rawName.lastIndexOf(".");
  const base = (lastDot > 0 ? rawName.slice(0, lastDot) : rawName)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .trim();
  const safeBase = base || "image";
  const cleanStem = safeBase.endsWith("_resized") ? safeBase : `${safeBase}_resized`;
  const cleanExt = String(extension || "png").replace(/^\./, "").toLowerCase();
  return `${cleanStem}.${cleanExt}`;
}

/**
 * Trigger a browser download for a Blob and revoke the temporary Object URL cleanly.
 * @param {Blob} blob
 * @param {string} filename
 */
export function downloadBlob(blob, filename) {
  if (!blob) {
    throw new Error("No processed image data is available to download.");
  }

  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

/**
 * Deduplicate filenames inside a ZIP archive (e.g., "a_resized.jpg", "a_resized (2).jpg").
 * @param {string} filename
 * @param {Set<string>} usedNames
 * @returns {string}
 */
function ensureUniqueName(filename, usedNames) {
  if (!usedNames.has(filename)) {
    usedNames.add(filename);
    return filename;
  }
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : "";
  let counter = 2;
  let candidate = `${stem} (${counter})${ext}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${stem} (${counter})${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

/**
 * Build an uncompressed (Store method) ZIP Blob completely in browser memory.
 * @param {Array<{ filename: string, blob: Blob }>} entries
 * @returns {Promise<Blob>}
 */
export async function buildZipBlob(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("No processed images to include in ZIP.");
  }

  const encoder = new TextEncoder();
  const usedNames = new Set();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const uniqueName = ensureUniqueName(entry.filename, usedNames);
    const nameBytes = encoder.encode(uniqueName);
    const dataBytes = new Uint8Array(await entry.blob.arrayBuffer());
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + filename)
    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression: 0 (store)
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra length
    new Uint8Array(localHeader, 30).set(nameBytes);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(centralHeader);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // store
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(centralHeader, 46).set(nameBytes);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + size;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.byteLength;
  }

  // End of central directory record (22 bytes)
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], {
    type: "application/zip",
  });
}

/**
 * Package multiple processed images into a single ZIP file and download it.
 * @param {Array<{ filename: string, blob: Blob }>} entries
 * @param {string} [zipFilename]
 */
export async function downloadBatchAsZip(entries, zipFilename = "resized_images.zip") {
  const zipBlob = await buildZipBlob(entries);
  downloadBlob(zipBlob, zipFilename);
}
