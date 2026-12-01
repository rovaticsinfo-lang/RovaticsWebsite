#!/usr/bin/env python
"""Self-test for the scan scripts. Run it after changing any of them:

    python -I self_test.py

Builds a throwaway git repository with planted problems (all values are fake), runs the scanners on it and prints
PASS / FAIL for each. Everything happens in a temporary folder that is removed afterwards. Exit code 0 = all passed.
Needs Python and git; no internet.
"""
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile

SCRIPTS = os.path.dirname(os.path.abspath(__file__))
# built from two parts so that no secret scanner mistakes this file for a leak
FAKE_AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP'
FAKE_GITHUB = 'ghp_' + 'a1' * 20


def main():
    base = tempfile.mkdtemp(prefix='scan-selftest-')
    repo, out = os.path.join(base, 'repo'), os.path.join(base, 'out')
    os.makedirs(os.path.join(repo, 'games'))

    def write(rel, text):
        with open(os.path.join(repo, rel), 'w', encoding='utf-8') as fh:
            fh.write(text)

    def git(*a):
        subprocess.run(['git', '-C', repo, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', '-c', 'commit.gpgsign=false', *a], check=True, capture_output=True)

    def run(script, folder):
        p = subprocess.run([sys.executable, '-I', os.path.join(SCRIPTS, script), repo, '--out', folder], capture_output=True, text=True, encoding='utf-8', errors='replace',
                           env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
        return p.returncode, p.stdout + p.stderr

    try:
        subprocess.run(['git', 'init', '-q', repo], check=True, capture_output=True)
        write('games/old.js', f'const t = "{FAKE_GITHUB}";\n')
        git('add', '-A')
        git('commit', '-qm', 'one')
        os.remove(os.path.join(repo, 'games', 'old.js'))
        write('games/min.js', 'var a=0;' * 2000 + f'var k="{FAKE_AWS}";var shop="Paradise Biryani";window.__game=1;\n')
        # an India-sized outline that stops short of the northern test points
        ring = ([[8 + i, 70] for i in range(26)] + [[33, 70 + i] for i in range(25)] + [[33 - i, 94] for i in range(26)] + [[8, 94 - i] for i in range(25)])
        write('games/map.json', json.dumps(ring))
        git('add', '-A')
        git('commit', '-qm', 'two')

        _, text = run('scan_repo.py', out)
        with open(os.path.join(out, 'findings.json'), encoding='utf-8') as fh:
            found = json.load(fh)
        with open(os.path.join(out, 'findings.md'), encoding='utf-8') as fh:
            report = fh.read()
        _, map_text = run('check_india_map.py', out)
        inside_code, _ = run('scan_repo.py', os.path.join(repo, 'x'))
        checks = {
            'finds a key far along a minified line': any(s['kind'] == 'aws-access-key' for s in found['secrets']),
            'finds a key deleted from git history': any(s['kind'] == 'github-token' and s['source'].startswith('history') for s in found['secrets']),
            'never prints a full secret': all(k not in report + text + json.dumps(found) for k in (FAKE_AWS, FAKE_GITHUB)),
            'finds a brand name': any(h['name'] == 'Paradise Biryani' for h in found['brands']),
            'finds a debug hook': any('test / debug' in k for k in found['topics']),
            'flags an incomplete India outline': 'FAIL' in map_text and 'Gilgit' in map_text,
            'refuses to write inside the scanned repo': inside_code != 0 and not os.path.exists(os.path.join(repo, 'x')),
        }
    finally:
        def force(func, path, _):                      # git marks its objects read-only on Windows
            os.chmod(path, stat.S_IWRITE)
            func(path)
        shutil.rmtree(base, onerror=force)

    for name, ok in checks.items():
        print('PASS' if ok else 'FAIL', name)
    print(f'{sum(checks.values())} of {len(checks)} passed')
    sys.exit(0 if all(checks.values()) else 1)


if __name__ == '__main__':
    main()
