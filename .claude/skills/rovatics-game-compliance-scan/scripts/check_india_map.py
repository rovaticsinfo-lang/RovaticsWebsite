#!/usr/bin/env python
"""Find outlines of India inside a game and test whether they include the territory shown on official Indian maps.

    python -I check_india_map.py <repo or folder> --out <folder>

Looks for large coordinate lists (lat/lon or lon/lat) in code and data files: nested arrays [[a,b],...], flat float
lists (C# / Java), and GeoJSON. Writes map-check.md and one HTML drawing per outline (open or screenshot it).
A pass here only covers the listed test points; it is not a Survey of India clearance. Maps drawn as images or 3D
meshes are not detected: find those in the contact sheet.
"""
import argparse
import os
import re

SKIP = {'.git', 'node_modules', 'Library', 'Temp', 'build', '__pycache__', 'vendor'}
EXT = ('.js', '.mjs', '.ts', '.json', '.geojson', '.cs', '.java', '.kt', '.py', '.svg', '.gd', '.txt')
# latitude, longitude of places an official Indian map shows inside India
POINTS = {'Muzaffarabad': (34.36, 73.47), 'Mirpur': (33.15, 73.75), 'Gilgit': (35.92, 74.31), 'Skardu': (35.30, 75.63), 'Hunza (north)': (36.60, 74.80),
          'Shaksgam': (36.00, 76.80), 'Siachen': (35.40, 77.10), 'Aksai Chin (centre)': (35.00, 79.00), 'Aksai Chin (east)': (34.60, 79.60),
          'Kalapani': (30.20, 80.90), 'Tawang': (27.59, 91.86), 'Walong': (28.13, 97.00), 'Srinagar': (34.08, 74.80)}
NUMBER = r'-?\d{1,3}(?:\.\d+)?'
PAIRS = re.compile(r'(?:[\[\(\{]\s*' + NUMBER + r'[fd]?\s*,\s*' + NUMBER + r'[fd]?\s*[\]\)\}]\s*,?\s*){60,}')
FLAT = re.compile(r'(?:' + NUMBER + r'[fd]?\s*,\s*){120,}' + NUMBER + r'[fd]?')


def inside(pt, poly):
    la, lo = pt
    c = False
    for i in range(len(poly)):
        a, b = poly[i], poly[i - 1]
        if (a[0] > la) != (b[0] > la) and lo < (b[1] - a[1]) * (la - a[0]) / (b[0] - a[0]) + a[1]:
            c = not c
    return c


def as_outline(nums):
    """Return [(lat, lon)] when the numbers look like a country-sized closed outline of India, else None."""
    pairs = list(zip(nums[0::2], nums[1::2]))
    for poly in (pairs, [(b, a) for a, b in pairs]):
        good = [p for p in poly if 5 <= p[0] <= 39 and 65 <= p[1] <= 100]
        if len(good) < 60 or len(good) < 0.97 * len(poly):
            continue
        lat, lon = [p[0] for p in good], [p[1] for p in good]
        closed = abs(good[0][0] - good[-1][0]) < 2.5 and abs(good[0][1] - good[-1][1]) < 2.5
        if max(lat) - min(lat) > 18 and max(lon) - min(lon) > 18 and closed:
            return good
    return None


def draw(path, poly, title):
    x = lambda lo: 10 + (lo - 64) / 36 * 780
    y = lambda la: 20 + (39 - la) / 35 * 840
    s = [f'<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0a1420"><svg width="800" height="880" font-family="Arial" font-size="12"><text x="10" y="14" fill="#fff">{title}</text>',
         '<polygon fill="#183450" stroke="#50b4ff" points="%s"/>' % ' '.join(f'{x(lo):.1f},{y(la):.1f}' for la, lo in poly)]
    for name, (la, lo) in POINTS.items():
        col = '#5ae68c' if inside((la, lo), poly) else '#ff5050'
        s.append(f'<circle cx="{x(lo):.1f}" cy="{y(la):.1f}" r="4" fill="{col}"/><text x="{x(lo) + 6:.1f}" y="{y(la) + 4:.1f}" fill="{col}">{name}</text>')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(''.join(s) + '</svg>')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('root')
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    root, out = os.path.abspath(a.root), os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    report, seen, n = ['# India outline check', ''], set(), 0
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for f in files:
            full = os.path.join(base, f)
            if not f.lower().endswith(EXT) or os.path.getsize(full) > 8_000_000:
                continue
            with open(full, encoding='utf-8', errors='ignore') as fh:
                text = fh.read()
            for rx in (PAIRS, FLAT):
                for m in rx.finditer(text):
                    nums = [float(v) for v in re.findall(NUMBER, m.group(0))]
                    poly = as_outline(nums)
                    if not poly:
                        continue
                    key = (full, len(poly), poly[0])
                    if key in seen:
                        continue
                    seen.add(key)
                    n += 1
                    rel = os.path.relpath(full, root).replace(os.sep, '/')
                    line = text[:m.start()].count('\n') + 1
                    missing = [name for name, p in POINTS.items() if not inside(p, poly)]
                    draw(os.path.join(out, f'map-{n}.html'), poly, f'{rel}:{line}')
                    report.append(f'- `{rel}:{line}` ({len(poly)} points, drawing map-{n}.html): ' + ('**FAIL**, outside the outline: ' + ', '.join(missing) if missing else 'all test points inside (still needs an official-map check)'))
    if not n:
        report.append('No India-sized outline found in code or data files. Check images and models by eye.')
    with open(os.path.join(out, 'map-check.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(report) + '\n')
    print('\n'.join(report))


if __name__ == '__main__':
    main()
