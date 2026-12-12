# -*- coding: utf-8 -*-
"""Render a PDF into page images plus absolutely-positioned text lines for
selectable preview text. Called by lib/pdf-preview.js."""
import json
import os
import sys

try:
    import pymupdf
except Exception:  # pragma: no cover - older PyMuPDF exposes fitz only
    import fitz as pymupdf


def main():
    if len(sys.argv) < 4:
        raise SystemExit("usage: pdf-preview.py <pdf> <outdir> <prefix>")
    pdf_path, out_dir, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(out_dir, exist_ok=True)
    doc = pymupdf.open(pdf_path)
    pages = []
    for index, page in enumerate(doc):
        rect = page.rect
        pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
        image_name = f"{prefix}-{index + 1}.png"
        pix.save(os.path.join(out_dir, image_name))

        lines = []
        data = page.get_text("dict")
        for block in data.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                text = "".join(span.get("text", "") for span in line.get("spans", [])).strip()
                if not text:
                    continue
                bbox = line.get("bbox") or [0, 0, 0, 0]
                size = max([float(span.get("size", 0) or 0) for span in line.get("spans", [])] or [10])
                lines.append({
                    "x": round(float(bbox[0]), 3),
                    "y": round(float(bbox[1]), 3),
                    "w": round(float(bbox[2]) - float(bbox[0]), 3),
                    "h": round(float(bbox[3]) - float(bbox[1]), 3),
                    "size": round(size, 3),
                    "text": text,
                })
        pages.append({
            "page": index + 1,
            "width": round(float(rect.width), 3),
            "height": round(float(rect.height), 3),
            "image": image_name,
            "lines": lines,
        })
    sys.stdout.write(json.dumps({"page_count": len(pages), "pages": pages}, ensure_ascii=False))


if __name__ == "__main__":
    main()
