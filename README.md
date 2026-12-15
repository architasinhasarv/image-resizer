# IMAGE RESIZER

> Resize, compress and optimize your images instantly. Free, secure and entirely in your browser.

**Live Demo:** [https://architasinhasarv.github.io/image-resizer/](https://architasinhasarv.github.io/image-resizer/)

---

## 1. Project Introduction

**IMAGE RESIZER** is a fast, privacy-first, 100% browser-based image resizing and compression web application. Originally created as a Python desktop/web utility, it has been completely migrated to pure client-side web technologies so it can run directly on **GitHub Pages** with zero backend servers, zero databases, and zero external APIs.

---

## 2. Features

- **Drag-and-Drop & Multi-File Upload**: Drag and drop images, browse files, or paste directly from the clipboard (`Ctrl+V`). Supports `JPG`, `JPEG`, `PNG`, `WebP`, and `BMP`.
- **Custom & Preset Dimensions**:
  - Custom width & height inputs in pixels.
  - Lock / unlock aspect ratio (auto-calculates the paired dimension).
  - One-click presets: `1920 × 1080`, `1280 × 720`, `1080 × 1080`, `1080 × 1350`, `800 × 600`, `640 × 480`.
  - Percentage scaling: `25%`, `50%`, `75%`, `100%`.
- **Smart Resize Modes**:
  - **Fit**: Scales proportionally within your target bounds without cropping or distortion.
  - **Fill**: Scales proportionally to cover exact dimensions and center-crops overflow.
  - **Stretch**: Resizes width and height independently to exact dimensions.
- **Client-Side Compression & Target KB**:
  - Output formats: `JPEG`, `PNG`, and `WebP` via `HTMLCanvasElement.toBlob()`.
  - Interactive quality slider from `10%` to `100%` (with clear note explaining lossless PNG behavior).
  - Optional **Max File Size (KB)** target with quick presets (`20 KB` – `500 KB`) that automatically tunes quality and scales dimensions if necessary.
- **Live Preview & Comparison**:
  - Interactive draggable **Split Compare** slider alongside **Original** and **Resized** views.
  - Real-time original vs. output dimensions, file size reduction, and compression percentage.
- **Batch Processing & ZIP Download**:
  - Upload multiple images, configure individual items or apply settings to all, monitor progress, and handle errors per file independently.
  - Download individual resized images (`photo_resized.jpg`) or package all processed images into a single `.zip` archive in-browser.

---

## 3. Technology Stack

- **HTML5** & **HTML5 Canvas API**
- **CSS3** (Responsive Grid/Flexbox layout, mobile-friendly controls)
- **Vanilla JavaScript (ES6+ Modules)**
- **Browser File API**, **Blob API**, and **URL API**
- Zero backend servers, zero external CDNs, and zero runtime dependencies.

---

## 4. Screenshots

> _Add screenshots of your live deployment in `assets/` (for example `assets/screenshot-desktop.png` and `assets/screenshot-mobile.png`) after publishing to GitHub Pages._

- **Workspace & Split Comparison View**: Drag-and-drop upload, live before/after slider, and compression stats.
- **Batch Queue**: Multi-image configuration, progress tracking, and one-click `.zip` export.

---

## 5. Local Installation & Running Locally

Because the app uses ES6 JavaScript modules (`<script type="module">`), serve the directory over a local static HTTP server rather than opening `index.html` via `file://`:

```bash
# 1. Clone the repository
git clone https://github.com/architasinhasarv/image-resizer.git
cd image-resizer

# 2. Start any static HTTP server (Python built-in example)
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.

---

## 6. How to Use

1. **Upload**: Drag and drop one or more images onto the upload zone, click **Select Images**, or press `Ctrl+V` to paste from clipboard.
2. **Configure Dimensions**: Enter custom width/height, pick a preset (`1920 × 1080`, `1080 × 1080`, etc.), or choose a percentage (`25%` – `100%`), and select **Fit**, **Fill**, or **Stretch**.
3. **Adjust Output & Compression**: Choose `JPEG`, `PNG`, or `WebP`, adjust the quality slider (`10%–100%`), or enter an optional **Max File Size (KB)**.
4. **Preview & Compare**: Drag the **Split Compare** handle or switch between **Resized** and **Original** tabs to inspect clarity and file size savings.
5. **Download**: Click **Download** for the active image, or use **Download All (.zip)** in the Batch Queue for multiple images.

---

## 7. GitHub Pages Deployment Instructions

1. Push the project files (`index.html`, `css/`, `js/`, `assets/`, `README.md`, `LICENSE`) to your GitHub repository (`main` branch).
2. Open your repository on GitHub and go to **Settings** → **Pages**.
3. Under **Build and deployment** → **Source**, select **Deploy from a branch**.
4. Choose branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. Wait 1–2 minutes for GitHub Actions to publish the site, then visit:
   `https://architasinhasarv.github.io/image-resizer/`

All asset links in `index.html` use relative paths (`css/style.css`, `js/app.js`, `assets/icons/...`), so the app works seamlessly under the `/image-resizer/` project path.

---

## 8. Browser Compatibility

| Browser | Minimum Recommended | Support Notes |
| --- | --- | --- |
| Google Chrome / Chromium | 90+ | Full JPEG, PNG, and WebP support |
| Mozilla Firefox | 96+ | Full JPEG, PNG, and WebP support |
| Microsoft Edge | 90+ | Full JPEG, PNG, and WebP support |
| Apple Safari (macOS / iOS) | 16+ | Full JPEG, PNG, and WebP support (older Safari versions fall back to PNG when WebP canvas export is unavailable) |

---

## 9. Privacy Information

> **Your images never leave your device. All resizing and compression happen locally in your browser.**

- No images are uploaded to any server or cloud storage.
- No third-party image APIs, trackers, or analytics are used.
- Object URLs created for previews and downloads are stored temporarily in browser memory and revoked automatically.

---

## 10. Known Limitations

- **PNG Quality Slider**: PNG uses lossless compression in `HTMLCanvasElement.toBlob()`, so changing the quality slider does not alter PNG output size. Use `JPEG` or `WebP` for lossy quality compression, or set a **Max File Size (KB)** target to scale PNG dimensions automatically.
- **Browser Memory Limits**: Very large images (above 50 MB or exceeding 8192 × 8192 canvas pixel limits) are guarded or may fail depending on device RAM, especially on mobile browsers.
- **EXIF Metadata**: Rendering onto an HTML5 Canvas strips original EXIF metadata (such as camera GPS tags), which also improves privacy.
- **ZIP Compression**: Batch `.zip` archives use standard uncompressed ZIP (`Store` mode) for maximum speed and zero external library dependencies, since images are already compressed.

---

## 11. Author

- **Author:** Archita Sinha
- **GitHub:** [https://github.com/architasinhasarv](https://github.com/architasinhasarv)
- **Repository:** [https://github.com/architasinhasarv/image-resizer](https://github.com/architasinhasarv/image-resizer)
- **Live Demo:** [https://architasinhasarv.github.io/image-resizer/](https://architasinhasarv.github.io/image-resizer/)
- **License:** MIT ([LICENSE](LICENSE))
