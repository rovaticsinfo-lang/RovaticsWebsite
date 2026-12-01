#!/usr/bin/env python
"""Put every image of a game onto numbered contact sheets, so each one can be looked at (logos, flags, emblems, brands, faces, maps).

    python -I contact_sheet.py <repo or folder> --out <folder> [--cell 400] [--no-render]

Writes sheet-NN.html (and sheet-NN.png using headless Chrome or Edge) plus sheet-index.txt. Standard library only.
Small details hide in large texture atlases: open the original at full size when a cell shows a patch, badge or text.
"""
import argparse
import html
import os
import pathlib
import shutil
import subprocess

SKIP = {'.git', 'node_modules', 'Library', 'Temp', 'build', '__pycache__'}
EXT = ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg')


def browser():
    for env in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
        base = os.environ.get(env)
        for tail in (r'Google\Chrome\Application\chrome.exe', r'Microsoft\Edge\Application\msedge.exe'):
            if base and os.path.exists(os.path.join(base, tail)):
                return os.path.join(base, tail)
    mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    return mac if os.path.exists(mac) else shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chrome')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('root')
    ap.add_argument('--out', required=True)
    ap.add_argument('--cell', type=int, default=400)
    ap.add_argument('--no-render', action='store_true')
    a = ap.parse_args()
    root, out = os.path.abspath(a.root), os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    images = []
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP]
        images += [os.path.join(base, f) for f in files if f.lower().endswith(EXT)]
    images.sort()
    cols, rows = 4, 5
    w, h = a.cell, int(a.cell * 0.75)
    exe = None if a.no_render else browser()
    index = []
    for p in range(0, len(images), cols * rows):
        page = images[p:p + cols * rows]
        n = p // (cols * rows) + 1
        cells = [f'<body style="margin:0;background:#556;display:grid;grid-template-columns:repeat({cols},{w}px);grid-auto-rows:{h}px;font:11px Arial;color:#ff0">']
        for i, f in enumerate(page):
            rel = os.path.relpath(f, root).replace(os.sep, '/')
            index.append(f'sheet-{n:02d} #{p + i + 1}: {rel}')
            cells.append(f'<div style="overflow:hidden"><div style="height:26px">#{p + i + 1} {html.escape(rel[-70:])}</div><img src="{pathlib.Path(f).as_uri()}" style="max-width:{w - 8}px;max-height:{h - 30}px"></div>')
        page_file = os.path.join(out, f'sheet-{n:02d}.html')
        with open(page_file, 'w', encoding='utf-8') as fh:
            fh.write('<!doctype html><meta charset="utf-8">' + ''.join(cells))
        if exe:
            used = (len(page) + cols - 1) // cols
            subprocess.run([exe, '--headless=new', '--disable-gpu', '--allow-file-access-from-files', f'--window-size={cols * w},{used * h}',
                            f'--user-data-dir={os.path.join(out, "browser-profile")}', f'--screenshot={os.path.join(out, f"sheet-{n:02d}.png")}', pathlib.Path(page_file).as_uri()],
                           capture_output=True, timeout=180)
    with open(os.path.join(out, 'sheet-index.txt'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(index) + '\n')
    sheets = (len(images) + cols * rows - 1) // (cols * rows)
    done = len([f for f in os.listdir(out) if f.startswith('sheet-') and f.endswith('.png')])
    print(f'{len(images)} images on {sheets} sheets in {out}; {done} PNGs rendered' + ('' if exe or a.no_render else ' (no Chrome/Edge found: open the HTML files)'))


if __name__ == '__main__':
    main()
