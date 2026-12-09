"""Extract numbered text with PyMuPDF and render immutable original PDF pages.

Use Poppler when installed: it handles some pathological PDFs that stall MuPDF.
The fallback isolates each render with a timeout so source text is never lost.
"""
import fitz
import json
import pathlib
import shutil
import subprocess
import sys

if len(sys.argv) > 1 and sys.argv[1] == '--render-page':
    with fitz.open(sys.argv[2]) as document:
        page = document[int(sys.argv[3]) - 1]
        scale = min(1.2, 1800 / max(page.rect.width, page.rect.height))
        page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).save(sys.argv[4])
    sys.exit(0)

source, output = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
result = []
with fitz.open(source) as document:
    missing = [n for n in range(1, len(document) + 1) if not (output / f'{n}.png').exists()]
    poppler = shutil.which('pdftoppm')
    if missing and poppler:
        subprocess.run([poppler, '-f', str(min(missing)), '-l', str(max(missing)),
                        '-scale-to', '1800', '-png', str(source), str(output / 'render')],
                       check=True, timeout=240, stdout=subprocess.DEVNULL)
        for image in output.glob('render-*.png'):
            number = int(image.stem.split('-')[-1])
            image.replace(output / f'{number}.png')
    for number, page in enumerate(document, 1):
        image = output / f'{number}.png'
        if not image.exists():
            try:
                subprocess.run([sys.executable, __file__, '--render-page', str(source),
                                str(number), str(image)], check=True, timeout=20,
                               stdout=subprocess.DEVNULL)
            except (subprocess.TimeoutExpired, subprocess.CalledProcessError):
                print(f'Page {number}: rendering unavailable; original PDF and extracted text retained.', file=sys.stderr)
        result.append({'page': number, 'text': page.get_text(),
                       'image': str(image) if image.exists() else None})
print(json.dumps(result))
