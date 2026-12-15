"""Unit and API tests for the Image Resizer."""

import io
import unittest
from pathlib import Path

from PIL import Image

import main
from resizer import inspect_image, resize_image


def _make_sample_jpeg(width: int = 800, height: int = 600) -> bytes:
    """Create a non-trivial noisy gradient JPEG so it has realistic file size."""
    img = Image.new("RGB", (width, height))
    pixels = img.load()
    for y in range(height):
        for x in range(width):
            pixels[x, y] = ((x * 7 + y * 3) % 256, (x * 5 + y * 11) % 256, (x * 13 + y * 2) % 256)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=95)
    return buf.getvalue()


class ResizerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cat_bytes = Path("catprofile.png").read_bytes()
        cls.jpeg_bytes = _make_sample_jpeg(800, 600)

    def test_inspect_image(self):
        info = inspect_image(self.cat_bytes)
        self.assertEqual(info["width"], 360)
        self.assertEqual(info["height"], 360)
        self.assertEqual(info["format"], "PNG")
        self.assertTrue(info["has_alpha"])
        self.assertEqual(info["size_bytes"], len(self.cat_bytes))

    def test_resize_to_target_kb_auto_preserves_alpha_via_webp(self):
        res = resize_image(self.cat_bytes, max_kb=25)
        self.assertLessEqual(res.size_bytes, 25 * 1024)
        self.assertEqual((res.width, res.height), (360, 360))
        self.assertEqual(res.format, "WEBP")

    def test_resize_to_target_kb_png_stays_png(self):
        res = resize_image(self.cat_bytes, max_kb=25, output_format="png")
        self.assertLessEqual(res.size_bytes, 25 * 1024)
        self.assertEqual(res.format, "PNG")

    def test_resize_to_very_small_kb_downscales_gracefully(self):
        res = resize_image(self.jpeg_bytes, max_kb=8, output_format="jpeg")
        self.assertLessEqual(res.size_bytes, 8 * 1024)
        self.assertLess(res.width, 800)
        self.assertIsNotNone(res.note)

    def test_optional_single_dimension_preserves_aspect_ratio(self):
        res_w = resize_image(self.jpeg_bytes, width=400)
        self.assertEqual((res_w.width, res_w.height), (400, 300))

        res_h = resize_image(self.jpeg_bytes, height=150)
        self.assertEqual((res_h.width, res_h.height), (200, 150))

    def test_both_dimensions_and_kb_target(self):
        res = resize_image(self.jpeg_bytes, max_kb=20, width=500, height=350, output_format="jpeg")
        self.assertLessEqual(res.size_bytes, 20 * 1024)
        self.assertEqual((res.width, res.height), (500, 350))

    def test_flask_endpoints(self):
        client = main.app.test_client()

        home = client.get("/")
        self.assertEqual(home.status_code, 200)
        self.assertIn(b"Image Resizer", home.data)

        inspect_resp = client.post(
            "/api/inspect",
            data={"file": (io.BytesIO(self.cat_bytes), "catprofile.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(inspect_resp.status_code, 200)
        self.assertEqual(inspect_resp.get_json()["width"], 360)

        resize_resp = client.post(
            "/api/resize",
            data={
                "file": (io.BytesIO(self.cat_bytes), "catprofile.png"),
                "max_kb": "30",
                "width": "240",
                "height": "",
                "format": "auto",
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(resize_resp.status_code, 200)
        payload = resize_resp.get_json()
        self.assertLessEqual(payload["size_bytes"], 30 * 1024)
        self.assertEqual(payload["width"], 240)
        self.assertEqual(payload["height"], 240)
        self.assertTrue(payload["data_url"].startswith("data:image/"))

        bad_resp = client.post(
            "/api/resize",
            data={"file": (io.BytesIO(self.cat_bytes), "catprofile.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(bad_resp.status_code, 400)


if __name__ == "__main__":
    unittest.main()
