"""Image inspection, dimension resizing, and target-KB compression utilities."""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Optional

from PIL import Image, ImageOps

MAX_DIMENSION = 16384
SUPPORTED_OUTPUT_FORMATS = {"auto", "jpeg", "png", "webp"}


@dataclass
class ResizeResult:
    """Result of an image resize/compression operation."""

    data: bytes
    format: str
    mime_type: str
    extension: str
    width: int
    height: int
    original_width: int
    original_height: int
    original_size_bytes: int
    size_bytes: int
    quality: Optional[int]
    note: Optional[str] = None


def _has_transparency(img: Image.Image) -> bool:
    """Return True if the image actually uses an alpha channel or transparency."""
    if img.mode in ("RGBA", "LA", "PA"):
        alpha = img.getchannel("A")
        extrema = alpha.getextrema()
        return extrema[0] < 255
    if img.mode == "P" and "transparency" in img.info:
        rgba = img.convert("RGBA")
        extrema = rgba.getchannel("A").getextrema()
        return extrema[0] < 255
    return False


def _canonical_format(raw_format: Optional[str]) -> Optional[str]:
    if not raw_format:
        return None
    upper = raw_format.upper()
    if upper == "JPG":
        return "JPEG"
    if upper in ("JPEG", "PNG", "WEBP"):
        return upper
    return None


def _prepare_for_format(img: Image.Image, fmt: str) -> Image.Image:
    """Convert image mode appropriately for the target output format."""
    if fmt == "JPEG":
        if img.mode in ("RGBA", "LA", "PA") or (
            img.mode == "P" and "transparency" in img.info
        ):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, (255, 255, 255))
            background.paste(rgba, mask=rgba.getchannel("A"))
            return background
        if img.mode != "RGB":
            return img.convert("RGB")
        return img

    if fmt == "WEBP":
        if _has_transparency(img):
            return img.convert("RGBA") if img.mode != "RGBA" else img
        return img.convert("RGB") if img.mode != "RGB" else img

    # PNG
    if img.mode in ("RGB", "RGBA", "L", "LA", "P"):
        return img
    return img.convert("RGBA" if _has_transparency(img) else "RGB")


def _encode_image(img: Image.Image, fmt: str, quality: Optional[int] = None) -> bytes:
    """Encode a PIL image to bytes in the given format."""
    prepared = _prepare_for_format(img, fmt)
    buf = io.BytesIO()
    if fmt == "JPEG":
        q = 92 if quality is None else quality
        prepared.save(buf, format="JPEG", quality=q, optimize=True, progressive=True)
    elif fmt == "WEBP":
        q = 92 if quality is None else quality
        prepared.save(buf, format="WEBP", quality=q, method=4)
    elif fmt == "PNG":
        prepared.save(buf, format="PNG", optimize=True, compress_level=9)
    else:
        raise ValueError(f"Unsupported output format: {fmt}")
    return buf.getvalue()


def _quantize_png(img: Image.Image, colors: int) -> bytes:
    """Encode PNG with adaptive palette quantization to reduce file size."""
    if _has_transparency(img):
        base = img.convert("RGBA")
        quantized = base.quantize(colors=colors, method=Image.Quantize.FASTOCTREE)
    else:
        base = img.convert("RGB")
        quantized = base.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)
    buf = io.BytesIO()
    quantized.save(buf, format="PNG", optimize=True, compress_level=9)
    return buf.getvalue()


def _format_meta(fmt: str) -> tuple[str, str]:
    if fmt == "JPEG":
        return "image/jpeg", "jpg"
    if fmt == "WEBP":
        return "image/webp", "webp"
    return "image/png", "png"


def inspect_image(image_bytes: bytes) -> dict:
    """Read image metadata without modifying the input."""
    with Image.open(io.BytesIO(image_bytes)) as raw:
        img = ImageOps.exif_transpose(raw)
        width, height = img.size
        return {
            "width": width,
            "height": height,
            "format": raw.format or "UNKNOWN",
            "mode": img.mode,
            "has_alpha": _has_transparency(img),
            "size_bytes": len(image_bytes),
        }


def compute_dimensions(
    orig_w: int,
    orig_h: int,
    width: Optional[int],
    height: Optional[int],
) -> tuple[int, int]:
    """Compute target (width, height), preserving aspect ratio when one side is omitted."""
    if width is not None and (width < 1 or width > MAX_DIMENSION):
        raise ValueError(f"Width must be between 1 and {MAX_DIMENSION} px.")
    if height is not None and (height < 1 or height > MAX_DIMENSION):
        raise ValueError(f"Height must be between 1 and {MAX_DIMENSION} px.")

    if width is None and height is None:
        return orig_w, orig_h
    if width is not None and height is not None:
        return width, height
    if width is not None:
        calc_h = max(1, round(orig_h * (width / orig_w)))
        return width, calc_h
    assert height is not None
    calc_w = max(1, round(orig_w * (height / orig_h)))
    return calc_w, height


def _binary_search_lossy_quality(
    img: Image.Image, fmt: str, target_bytes: int, min_q: int = 10, max_q: int = 95
) -> Optional[tuple[bytes, int]]:
    """Find the highest quality in [min_q, max_q] producing <= target_bytes."""
    high_bytes = _encode_image(img, fmt, quality=max_q)
    if len(high_bytes) <= target_bytes:
        return high_bytes, max_q

    low_bytes = _encode_image(img, fmt, quality=min_q)
    if len(low_bytes) > target_bytes:
        return None

    best_bytes = low_bytes
    best_q = min_q
    lo, hi = min_q + 1, max_q - 1

    while lo <= hi:
        mid = (lo + hi) // 2
        candidate = _encode_image(img, fmt, quality=mid)
        if len(candidate) <= target_bytes:
            best_bytes = candidate
            best_q = mid
            lo = mid + 1
        else:
            hi = mid - 1

    return best_bytes, best_q


def _downscale_to_fit_lossy(
    img: Image.Image, fmt: str, target_bytes: int, quality: int = 75
) -> tuple[bytes, int, int, int]:
    """Downscale image proportionally until lossy encode fits within target_bytes."""
    orig_w, orig_h = img.size
    lo, hi = 0.04, 0.96
    best_data: Optional[bytes] = None
    best_size = (orig_w, orig_h)
    best_q = quality

    for q in (quality, 45, 15):
        lo_s, hi_s = lo, hi
        found = False
        for _ in range(10):
            mid = (lo_s + hi_s) / 2
            w = max(1, round(orig_w * mid))
            h = max(1, round(orig_h * mid))
            scaled = img.resize((w, h), Image.Resampling.LANCZOS)
            encoded = _encode_image(scaled, fmt, quality=q)
            if len(encoded) <= target_bytes:
                best_data = encoded
                best_size = (w, h)
                best_q = q
                found = True
                lo_s = mid
            else:
                hi_s = mid
        if found:
            break

    if best_data is None:
        # Extreme fallback: tiny thumbnail at low quality
        tiny = img.resize(
            (max(1, round(orig_w * 0.04)), max(1, round(orig_h * 0.04))),
            Image.Resampling.LANCZOS,
        )
        best_data = _encode_image(tiny, fmt, quality=10)
        best_size = tiny.size
        best_q = 10

    return best_data, best_size[0], best_size[1], best_q


def _downscale_to_fit_png(
    img: Image.Image, target_bytes: int
) -> tuple[bytes, int, int, str]:
    """Downscale PNG (and quantize if needed) until it fits within target_bytes."""
    orig_w, orig_h = img.size

    # First try quantization at current dimensions before downscaling
    for colors in (256, 128, 64):
        q_bytes = _quantize_png(img, colors)
        if len(q_bytes) <= target_bytes:
            return q_bytes, orig_w, orig_h, f"Palette optimized ({colors} colors) to fit target KB."

    # Downscale with lossless PNG first, then quantized PNG if still needed
    for use_quantize in (False, True):
        lo_s, hi_s = 0.05, 0.96
        best_data: Optional[bytes] = None
        best_size = (orig_w, orig_h)
        for _ in range(10):
            mid = (lo_s + hi_s) / 2
            w = max(1, round(orig_w * mid))
            h = max(1, round(orig_h * mid))
            scaled = img.resize((w, h), Image.Resampling.LANCZOS)
            encoded = _quantize_png(scaled, 256) if use_quantize else _encode_image(scaled, "PNG")
            if len(encoded) <= target_bytes:
                best_data = encoded
                best_size = (w, h)
                lo_s = mid
            else:
                hi_s = mid
        if best_data is not None:
            note = (
                f"Scaled to {best_size[0]}×{best_size[1]} px"
                + (" with 256-color palette" if use_quantize else "")
                + " to fit target KB."
            )
            return best_data, best_size[0], best_size[1], note

    tiny = img.resize(
        (max(1, round(orig_w * 0.05)), max(1, round(orig_h * 0.05))),
        Image.Resampling.LANCZOS,
    )
    return (
        _quantize_png(tiny, 64),
        tiny.size[0],
        tiny.size[1],
        f"Scaled to {tiny.size[0]}×{tiny.size[1]} px to fit target KB.",
    )


def resize_image(
    image_bytes: bytes,
    max_kb: Optional[float] = None,
    width: Optional[int] = None,
    height: Optional[int] = None,
    output_format: str = "auto",
) -> ResizeResult:
    """Resize and/or compress an image to fit optional dimensions and max KB."""
    fmt_choice = (output_format or "auto").strip().lower()
    if fmt_choice not in SUPPORTED_OUTPUT_FORMATS:
        raise ValueError(f"Format must be one of: {', '.join(sorted(SUPPORTED_OUTPUT_FORMATS))}.")

    if max_kb is not None and max_kb <= 0:
        raise ValueError("Target size (KB) must be greater than 0.")

    with Image.open(io.BytesIO(image_bytes)) as raw:
        orig_fmt = _canonical_format(raw.format)
        img = ImageOps.exif_transpose(raw)
        orig_w, orig_h = img.size
        has_alpha = _has_transparency(img)

        target_w, target_h = compute_dimensions(orig_w, orig_h, width, height)
        if (target_w, target_h) != (orig_w, orig_h):
            working = img.resize((target_w, target_h), Image.Resampling.LANCZOS)
        else:
            working = img.copy()

    target_bytes = int(max_kb * 1024) if max_kb is not None else None
    note: Optional[str] = None
    quality_used: Optional[int] = None

    if target_bytes is None:
        if fmt_choice == "auto":
            chosen_fmt = orig_fmt or ("PNG" if has_alpha else "JPEG")
        else:
            chosen_fmt = fmt_choice.upper()
        quality_used = 92 if chosen_fmt in ("JPEG", "WEBP") else None
        out_bytes = _encode_image(working, chosen_fmt, quality=quality_used)
        final_w, final_h = working.size
    else:
        if fmt_choice == "auto":
            if orig_fmt in ("JPEG", "WEBP"):
                chosen_fmt = orig_fmt
            else:
                # Preserve PNG if lossless optimization already fits target KB
                png_try = _encode_image(working, "PNG")
                if len(png_try) <= target_bytes:
                    mime, ext = _format_meta("PNG")
                    return ResizeResult(
                        data=png_try,
                        format="PNG",
                        mime_type=mime,
                        extension=ext,
                        width=working.size[0],
                        height=working.size[1],
                        original_width=orig_w,
                        original_height=orig_h,
                        original_size_bytes=len(image_bytes),
                        size_bytes=len(png_try),
                        quality=None,
                        note=None,
                    )
                chosen_fmt = "WEBP" if has_alpha else "JPEG"
                note = f"Converted to {chosen_fmt} to fit within {max_kb:g} KB without shrinking dimensions."
        else:
            chosen_fmt = fmt_choice.upper()

        if chosen_fmt in ("JPEG", "WEBP"):
            found = _binary_search_lossy_quality(working, chosen_fmt, target_bytes)
            if found is not None:
                out_bytes, quality_used = found
                final_w, final_h = working.size
            else:
                # Try lowest quality before downscaling
                low_try = _encode_image(working, chosen_fmt, quality=5)
                if len(low_try) <= target_bytes:
                    out_bytes = low_try
                    quality_used = 5
                    final_w, final_h = working.size
                else:
                    out_bytes, final_w, final_h, quality_used = _downscale_to_fit_lossy(
                        working, chosen_fmt, target_bytes
                    )
                    note = (
                        f"Dimensions scaled to {final_w}×{final_h} px to fit within {max_kb:g} KB."
                    )
        else:
            png_try = _encode_image(working, "PNG")
            if len(png_try) <= target_bytes:
                out_bytes = png_try
                final_w, final_h = working.size
            else:
                out_bytes, final_w, final_h, png_note = _downscale_to_fit_png(
                    working, target_bytes
                )
                note = png_note

    mime, ext = _format_meta(chosen_fmt)
    return ResizeResult(
        data=out_bytes,
        format=chosen_fmt,
        mime_type=mime,
        extension=ext,
        width=final_w,
        height=final_h,
        original_width=orig_w,
        original_height=orig_h,
        original_size_bytes=len(image_bytes),
        size_bytes=len(out_bytes),
        quality=quality_used,
        note=note,
    )
