#!/usr/bin/env python
"""Check pinned dependencies against the public OSV advisory database (https://osv.dev).

    python -I check_deps.py <repo or folder> --out <folder>

Reads package-lock.json (npm), requirements*.txt (exact "==" pins, PyPI) and gradle *.lockfile (Maven). Only package
names and versions are sent. Unity packages and unpinned or hand-copied libraries are NOT covered: list them by hand.
"""
import argparse
import json
import os
import re
import urllib.request

SKIP = {'.git', 'node_modules', 'Library', 'Temp', 'build'}
HEADERS = {'Content-Type': 'application/json', 'User-Agent': 'dependency-check'}


def get(url, body=None):
    req = urllib.request.Request(url, json.dumps(body).encode() if body else None, HEADERS)
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('root')
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    os.makedirs(a.out, exist_ok=True)
    found = {}                                                 # (ecosystem, name, version) -> (file, dev only)
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for f in files:
            full = os.path.join(base, f)
            rel = os.path.relpath(full, root).replace(os.sep, '/')
            if f == 'package-lock.json':
                for k, v in json.load(open(full, encoding='utf-8')).get('packages', {}).items():
                    if k and 'version' in v:
                        found.setdefault(('npm', k.split('node_modules/')[-1], v['version']), (rel, bool(v.get('dev'))))
            elif re.match(r'requirements.*\.txt$', f):
                for m in re.finditer(r'^\s*([A-Za-z0-9_.\-]+)(?:\[[^\]]*\])?==([0-9][\w.]*)', open(full, encoding='utf-8', errors='ignore').read(), re.M):
                    found.setdefault(('PyPI', m.group(1), m.group(2)), (rel, False))
            elif f.endswith('.lockfile'):
                for m in re.finditer(r'^([\w.\-]+:[\w.\-]+):([\w.\-]+)=', open(full, encoding='utf-8', errors='ignore').read(), re.M):
                    found.setdefault(('Maven', m.group(1), m.group(2)), (rel, False))
    report = ['# Dependency advisories (OSV)', '', f'Pinned packages checked: {len(found)}']
    keys = list(found)
    hits = 0
    try:
        for i in range(0, len(keys), 500):
            chunk = keys[i:i + 500]
            res = get('https://api.osv.dev/v1/querybatch', {'queries': [{'package': {'ecosystem': e, 'name': n}, 'version': v} for e, n, v in chunk]})
            for key, one in zip(chunk, res['results']):
                for vuln in one.get('vulns', []):
                    d = get('https://api.osv.dev/v1/vulns/' + vuln['id'])
                    file, dev = found[key]
                    hits += 1
                    report.append(f'- {key[1]} {key[2]} ({key[0]}, {"development only" if dev else "check whether it ships"}, {file}): '
                                  f'[{vuln["id"]}](https://osv.dev/{vuln["id"]}) {d.get("database_specific", {}).get("severity", "")} {d.get("summary", "")[:110]}')
        report.append(f'Advisories: {hits}' if found else 'No pinned dependency files found.')
    except OSError as e:
        report.append(f'NOT CHECKED: could not reach OSV ({e}). Report this as not covered.')
    with open(os.path.join(a.out, 'dependencies.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(report) + '\n')
    print('\n'.join(report))


if __name__ == '__main__':
    main()
