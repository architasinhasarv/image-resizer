"""Flask web server for the Image Resizer UI."""

from __future__ import annotations

import base64
import os
from pathlib import Path
from typing import Optional

from flask import Flask, jsonify, render_template, request
from PIL import UnidentifiedImageError

from resizer import inspect_image, resize_image

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024  # 25 MB max upload


def _parse_optional_int(value: Optional[str], field_name: str) -> Optional[int]:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    try:
        parsed = int(stripped)
    except ValueError as exc:
        raise ValueError(f"{field_name} must be a whole number.") from exc
    if parsed <= 0:
        raise ValueError(f"{field_name} must be greater than 0.")
    return parsed


def _parse_optional_float(value: Optional[str], field_name: str) -> Optional[float]:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    try:
        parsed = float(stripped)
    except ValueError as exc:
        raise ValueError(f"{field_name} must be a valid number.") from exc
    if parsed <= 0:
        raise ValueError(f"{field_name} must be greater than 0.")
    return parsed


@app.errorhandler(413)
def handle_too_large(_err):
    return jsonify({"error": "Uploaded image exceeds the 25 MB limit."}), 413


@app.get("/")
def index():
    return render_template("index.html")


@app.post("/api/inspect")
def api_inspect():
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "Please select an image file."}), 400

    image_bytes = uploaded.read()
    if not image_bytes:
        return jsonify({"error": "Uploaded file is empty."}), 400

    try:
        info = inspect_image(image_bytes)
    except (UnidentifiedImageError, OSError):
        return jsonify({"error": "Could not read that file as a supported image."}), 400

    return jsonify(info)


@app.post("/api/resize")
def api_resize():
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "Please upload an image first."}), 400

    image_bytes = uploaded.read()
    if not image_bytes:
        return jsonify({"error": "Uploaded file is empty."}), 400

    try:
        max_kb = _parse_optional_float(request.form.get("max_kb"), "Max size (KB)")
        width = _parse_optional_int(request.form.get("width"), "Width")
        height = _parse_optional_int(request.form.get("height"), "Height")
        output_format = (request.form.get("format") or "auto").strip().lower()

        if max_kb is None and width is None and height is None and output_format == "auto":
            return (
                jsonify(
                    {
                        "error": "Enter a max size (KB), optional width/height, or choose an output format."
                    }
                ),
                400,
            )

        result = resize_image(
            image_bytes=image_bytes,
            max_kb=max_kb,
            width=width,
            height=height,
            output_format=output_format,
        )
    except (UnidentifiedImageError, OSError):
        return jsonify({"error": "Could not read that file as a supported image."}), 400
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    stem = Path(uploaded.filename).stem or "image"
    download_name = f"resized_{stem}.{result.extension}"
    encoded = base64.b64encode(result.data).decode("ascii")

    return jsonify(
        {
            "filename": download_name,
            "data_url": f"data:{result.mime_type};base64,{encoded}",
            "format": result.format,
            "mime_type": result.mime_type,
            "width": result.width,
            "height": result.height,
            "original_width": result.original_width,
            "original_height": result.original_height,
            "size_bytes": result.size_bytes,
            "original_size_bytes": result.original_size_bytes,
            "quality": result.quality,
            "note": result.note,
        }
    )


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    print(f"Image Resizer UI running at http://{host}:{port}")
    app.run(host=host, port=port, debug=False)
