#!/usr/bin/env python
"""Read-only compliance and security scan of a game repository (standard library only).

    python -I scan_repo.py <repo> --out <folder outside the repo> [--include GLOB ...] [--no-history]

--include limits the working-tree checks to matching paths (repeat it), e.g. --include "games/mindverse*" for one game
in a shared repo. Writes findings.md and findings.json into --out. Nothing in the repository is modified.
The output is evidence for a human review, not a verdict: every hit needs to be opened and judged.
"""
import argparse
import bisect
import fnmatch
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKIP_DIRS = {'.git', 'node_modules', 'Library', 'Temp', 'Obj', 'Logs', 'build', '.gradle', '__pycache__', 'vendor'}
TEXT = re.compile(r'\.(js|mjs|cjs|ts|cs|java|kt|py|bat|cmd|ps1|sh|json|md|html|css|xml|txt|yml|yaml|properties|gradle|kts|asset|unity|shader|cfg|ini|toml|svg|webmanifest|gd|tres|lua|cpp|h)$', re.I)
CODE = re.compile(r'\.(js|mjs|cjs|ts|cs|java|kt|html|gd|lua|cpp)$', re.I)
SECRETS = {
    'aws-access-key': r'AKIA[0-9A-Z]{16}', 'google-api-key': r'AIza[0-9A-Za-z_\-]{35}', 'github-token': r'gh[pousr]_[A-Za-z0-9]{36,}',
    'llm-api-key': r'\bsk-(?:ant-|proj-)?[A-Za-z0-9_\-]{24,}', 'huggingface-token': r'\bhf_[A-Za-z0-9]{30,}', 'slack-token': r'xox[abpr]-[A-Za-z0-9-]{10,}',
    'private-key-block': r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY', 'jwt': r'eyJ[A-Za-z0-9_\-]{20,}\.eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{10,}',
    'password-assignment': r'(?i)\b(?:storePassword|keyPassword|storepass|keypass|keystorePass|keyaliasPass|password|passwd|client_secret|api[_-]?key)\b\s*[:=]\s*["\'][^"\'$%<{}\s]{6,}["\']',
    'signing-password-flag': r'(?:--ks-pass|--key-pass|-storepass|-keypass)\s+["\']?pass:[^\s"\']{4,}',
}
PII = {'email': r'\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.(?:com|in|org|net|io|co)\b',
       'phone-number': r'(?<![\w.])(?:\+91[ \-]?)[6-9]\d{4}[ \-]?\d{5}(?![\w.])',
       'local-user-path': r'(?i)\b[A-Z]:[\\/]+Users[\\/]+[A-Za-z0-9_.\-]+|/(?:Users|home)/[a-z][a-z0-9_.\-]+/'}
TOPICS = {
    'licence / rights notes in docs or code': r'(?i)check (?:the )?licen[cs]e|licen[cs]e before|rights? (?:un)?verified|web download|before (?:publishing|distributing|any store)|royalty[- ]free|downloaded from',
    'third-party or copied-code markers': r'(?i)copyright|\(c\)\s*(?:19|20)\d\d|spdx-license|stack ?overflow|shadertoy|taken from|copied from|credit(?:s)? to',
    'AI generation tools (check output licence)': r'(?i)hunyuan|stable[- ]?diffusion|midjourney|dall[- ]?e|\bsuno\b|\budio\b|elevenlabs|meshy|tripo(?:sr|3d)|gradio_client|huggingface|text[- ]to[- ](?:3d|image|speech)',
    'generated or recorded voice / audio sources': r'(?i)System\.Speech|SpeechSynthesizer|\bsapi\b|edge-tts|gtts|recording[s]? (?:supplied|provided)|youtube|freesound|pixabay',
    'map / boundary data': r'(?i)naturalearth|natural earth|geojson|geo-countries|openstreetmap|overpass|project-osrm|mapbox|google maps',
    'network, ads, analytics, purchases (Data safety)': r'UnityWebRequest|HttpClient|\bfetch\s*\(|XMLHttpRequest|sendBeacon|new WebSocket|(?i:admob|firebase|applovin|unityads|ironsource|appsflyer|adjust\.com|google-analytics|gtag\(|billingclient|Application\.OpenURL|submitAnalytics:\s*1)',
    'sensitive device access': r'deviceUniqueIdentifier|Microphone\.|WebCamTexture|Input\.location|geolocation|getUserMedia|AdvertisingId|READ_CONTACTS|ACCESS_FINE_LOCATION',
    'test / debug hooks (must not ship)': r'GetCommandLineArgs|params\.has\(["\'](?:test|debug|autostart|cheat)|window\.__\w+\s*=|getIntent\(\)\.get\w*Extra|setWebContentsDebuggingEnabled\(true',
    'web code execution sinks': r'\beval\s*\(|new Function\s*\(|insertAdjacentHTML|\.innerHTML\s*\+?=|document\.write\(',
    'Android WebView / manifest risks': r'addJavascriptInterface|setAllow(?:UniversalAccessFromFileURLs|FileAccessFromFileURLs|FileAccess)\(true|onReceivedSslError|usesCleartextTraffic="true"|android:debuggable="true"',
    'store-listing or comparison wording': r'(?i)\bGTA\b|like (?:minecraft|candy crush|subway surfers|temple run|mario)|clone of',
}
ASSETS = {'image': 'png jpg jpeg webp gif svg tga psd', 'audio': 'wav mp3 ogg m4a aac flac', 'video': 'mp4 webm mov', '3d model': 'fbx glb gltf obj blend', 'font': 'ttf otf woff woff2'}


def git(repo, *a):
    return subprocess.run(['git', '-C', repo, '-c', 'core.quotepath=off', *a], capture_output=True).stdout.decode('utf-8', 'replace')


def tree(repo):
    """Tracked plus untracked-but-not-ignored files; a plain walk when the folder is not a git repository."""
    if git(repo, 'rev-parse', '--is-inside-work-tree').strip() == 'true':
        out = git(repo, 'ls-files', '--cached', '--others', '--exclude-standard').splitlines()
        return sorted(f for f in set(out) if os.path.isfile(os.path.join(repo, f)))
    found = []
    for base, dirs, files in os.walk(repo):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS - {'vendor'}]
        found += [os.path.relpath(os.path.join(base, f), repo).replace(os.sep, '/') for f in files]
    return sorted(found)


def mask(kind, value):
    if kind == 'email':
        name, _, domain = value.partition('@')
        return name[:2] + '***@' + domain
    if kind == 'phone-number':
        return value[:5] + '*****'
    if kind == 'local-user-path':
        return re.sub(r'([\\/](?:Users|home)[\\/]+)[^\\/]+', r'\1<user>', value, flags=re.I)
    return value[:8] + '...(masked)'


def read(repo, path, limit=3_000_000):
    full = os.path.join(repo, path)
    try:
        if os.path.getsize(full) > limit:
            return ''
        with open(full, encoding='utf-8', errors='ignore') as fh:
            return fh.read()
    except OSError:
        return ''


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('repo')
    ap.add_argument('--out', required=True)
    ap.add_argument('--include', action='append', default=[])
    ap.add_argument('--no-history', action='store_true')
    args = ap.parse_args()
    repo, out = os.path.abspath(args.repo), os.path.abspath(args.out)
    if out == repo or out.startswith(repo + os.sep):
        sys.exit('--out must be outside the scanned repository, so the scan leaves it untouched')
    os.makedirs(out, exist_ok=True)

    every = tree(repo)
    files = [f for f in every if not args.include or any(fnmatch.fnmatch(f, g) for g in args.include)]
    if not files:
        sys.exit('no files matched; check the path and --include patterns')
    own = [f for f in files if not (set(f.split('/')[:-1]) & SKIP_DIRS)]
    r = {'repo': os.path.basename(repo), 'include': args.include, 'branch': git(repo, 'branch', '--show-current').strip(), 'commit': git(repo, 'rev-parse', '--short', 'HEAD').strip(),
         'uncommitted_changes': len(git(repo, 'status', '--porcelain').splitlines()), 'files_scanned': len(own), 'secrets': [], 'personal_data': [], 'topics': {}, 'assets': {}, 'build': [], 'brands': [], 'notes': []}

    watch = []
    listing = os.path.join(HERE, '..', 'references', 'brand-watchlist.txt')
    for line in open(listing, encoding='utf-8'):
        line = line.strip()
        if line and not line.startswith('#'):
            exact = line.startswith('=')
            name = line.lstrip('=')
            watch.append((name, re.compile(r'(?<![A-Za-z])' + re.escape(name) + r'(?![A-Za-z])', 0 if exact else re.I)))

    # ---------------------------------------------------------------- working tree
    for f in own:
        ext = f.rsplit('.', 1)[-1].lower()
        for kind, exts in ASSETS.items():
            if ext in exts.split():
                r['assets'].setdefault(kind, []).append({'path': f, 'kb': os.path.getsize(os.path.join(repo, f)) // 1024})
        if not TEXT.search(f) or f.endswith(('package-lock.json', '.meta')):
            continue
        text = read(repo, f)
        if not text:
            continue
        # search the whole text, not line by line with a cut-off: minified code and one-line data files hide things far along a line
        starts = [0] + [m.end() for m in re.finditer('\n', text)]
        line_of = lambda m: bisect.bisect_right(starts, m.start())
        around = lambda m: ' '.join(text[max(starts[line_of(m) - 1], m.start() - 60):m.end() + 90].split('\n')[0].split())[:160]
        for group, key in ((SECRETS, 'secrets'), (PII, 'personal_data')):
            for kind, rx in group.items():
                for m in re.finditer(rx, text):
                    r[key].append({'kind': kind, 'where': f'{f}:{line_of(m)}', 'value': mask(kind, m.group(0)), 'source': 'working tree'})
        # mask them in the text before any snippet is cut from it, so no report line can carry one (not even in part)
        for group in (SECRETS, PII):
            for kind, rx in group.items():
                text = re.sub(rx, lambda m, kind=kind: mask(kind, m.group(0)), text)
        starts = [0] + [m.end() for m in re.finditer('\n', text)]
        for topic, rx in TOPICS.items():
            seen = set()
            for m in re.finditer(rx, text):
                if line_of(m) not in seen:
                    seen.add(line_of(m))
                    r['topics'].setdefault(topic, []).append(f'{f}:{line_of(m)}: {around(m)}')
        if CODE.search(f) or f.endswith(('.json', '.py', '.txt')):
            for name, rx in watch:
                seen = set()
                for m in rx.finditer(text):
                    if line_of(m) not in seen:
                        seen.add(line_of(m))
                        r['brands'].append({'name': name, 'where': f'{f}:{line_of(m)}', 'line': around(m)})

    # ---------------------------------------------------------------- git history (secrets only)
    if not args.no_history and r['commit']:
        blobs = {}
        for line in git(repo, 'rev-list', '--all', '--objects').splitlines():
            p = line.split(' ', 1)
            if len(p) == 2 and TEXT.search(p[1]) and not (set(p[1].split('/')[:-1]) & SKIP_DIRS) and not p[1].endswith(('package-lock.json', '.meta')):
                blobs.setdefault(p[0], p[1])
        proc = subprocess.Popen(['git', '-C', repo, 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        count = 0
        for sha, path in blobs.items():
            proc.stdin.write((sha + '\n').encode())
            proc.stdin.flush()
            head = proc.stdout.readline().split()
            if len(head) < 3:
                continue
            data = proc.stdout.read(int(head[2]))
            proc.stdout.read(1)
            if head[1] != b'blob' or len(data) > 3_000_000:
                continue
            count += 1
            body = data.decode('utf-8', 'ignore')
            for kind, rx in SECRETS.items():
                for m in re.finditer(rx, body):
                    r['secrets'].append({'kind': kind, 'where': path, 'value': mask(kind, m.group(0)), 'source': 'history ' + sha[:8]})
        proc.stdin.close()
        r['history_blobs_scanned'] = count
        gone = sorted({p for p in git(repo, 'log', '--all', '--pretty=format:', '--name-only').splitlines() if re.search(r'(?i)\.(keystore|jks|p12|pem|env)$|(^|/)\.env|google-services\.json|keystore\.properties', p)})
        if gone:
            r['notes'].append('Key or secret FILES appear in git history: ' + ', '.join(gone))

    # ---------------------------------------------------------------- build and store configuration
    b = r['build'].append
    for f in own:
        name = f.rsplit('/', 1)[-1]
        if name == 'AndroidManifest.xml':
            t = read(repo, f)
            perms = re.findall(r'<uses-permission[^>]*android:name="([^"]+)"', t)
            flags = re.findall(r'android:(targetSdkVersion|minSdkVersion|debuggable|allowBackup|usesCleartextTraffic)="([^"]+)"', t)
            b(f'{f}: permissions={perms or "none declared"}; ' + ', '.join(f'{k}={v}' for k, v in flags))
        elif name in ('build.gradle', 'build.gradle.kts'):
            hits = re.findall(r'\b(applicationId|compileSdk(?:Version)?|targetSdk(?:Version)?|minSdk(?:Version)?|versionCode|versionName|minifyEnabled|isMinifyEnabled|debuggable)\b\s*=?\s*([^\n]+)', read(repo, f))
            if hits:
                b(f'{f}: ' + '; '.join(f'{k} {v.strip()[:40]}' for k, v in hits[:30]))
        elif name == 'ProjectSettings.asset':
            t = read(repo, f)
            keys = ['companyName', 'productName', 'bundleVersion', 'AndroidBundleVersionCode', 'AndroidMinSdkVersion', 'AndroidTargetSdkVersion', 'AndroidTargetArchitectures', 'ForceInternetPermission', 'submitAnalytics', 'insecureHttpOption']
            b(f'{f}: ' + '; '.join(f'{k}={m.group(1).strip()}' for k in keys if (m := re.search(r'^\s*' + k + r':[ \t]*(.*)$', t, re.M))) + '  (a build script may override these)')
        elif name == 'ProjectVersion.txt':
            b(f'{f}: ' + read(repo, f).split('\n')[0] + '  (check this against current Unity security advisories)')
        elif name in ('manifest.json',) and '/Packages/' in '/' + f:
            b(f'{f}: Unity packages ' + ', '.join(json.loads(read(repo, f) or '{}').get('dependencies', {})))
    packages = [f for f in every if f.lower().endswith(('.apk', '.aab'))]
    b('Built packages in the repository: ' + (', '.join(packages) or 'none (build the release AAB and scan it before upload)'))
    corpus = [f for f in own if CODE.search(f)]
    for label, rx in (('privacy', r'(?i)privacy'), ('credits / attribution', r'(?i)credits\b|openstreetmap contributors|MIT licen[cs]e|attribution')):
        hit = [f for f in corpus if re.search(rx, read(repo, f))]
        b(f'Files mentioning {label} (comments count too: open them and confirm a PLAYER can see it): ' + (', '.join(hit[:8]) if hit else 'NOT FOUND'))
    legal = [f for f in own if re.search(r'(?i)(^|/)(licen[cs]e|notice|credits|privacy|attribution)[^/]*$', f)]
    b('Licence / privacy files: ' + (', '.join(legal[:20]) or 'none'))
    web = git(repo, 'remote', 'get-url', 'origin').strip()
    if web:
        r['notes'].append(f'Remote: {web} (check whether it is public: gh repo view --json visibility)')

    # ---------------------------------------------------------------- report
    with open(os.path.join(out, 'findings.json'), 'w', encoding='utf-8') as fh:
        json.dump(r, fh, indent=1)
    md = [f'# Raw scan: {r["repo"]}', f'Branch `{r["branch"]}` commit `{r["commit"]}`, {r["uncommitted_changes"]} uncommitted changes, {r["files_scanned"]} files'
          + (f', limited to {args.include}' if args.include else '') + '. Every hit needs human judgment.', '']
    md += ['## Notes'] + [f'- {n}' for n in r['notes']] + ['', f'## Possible secrets: {len(r["secrets"])}  (history blobs scanned: {r.get("history_blobs_scanned", "skipped")})']
    md += [f'- {s["kind"]} | {s["where"]} | {s["value"]} | {s["source"]}' for s in r['secrets'][:80]]
    md += ['', f'## Personal data: {len(r["personal_data"])}'] + [f'- {s["kind"]} | {s["where"]} | {s["value"]}' for s in r['personal_data'][:50]]
    md += ['', '## Build and store configuration'] + [f'- {x}' for x in r['build']]
    names = {}
    for h in r['brands']:
        names.setdefault(h['name'], []).append(h['where'])
    md += ['', f'## Brand watch-list hits: {len(names)} names (a watch list is never complete: also read every sign, shop and operator name)']
    md += [f'- **{n}** x{len(w)}: ' + ', '.join(w[:6]) for n, w in sorted(names.items())]
    for topic in TOPICS:
        hits = r['topics'].get(topic, [])
        md += ['', f'## {topic}: {len(hits)}'] + [f'- {h}' for h in hits[:30]] + ([f'- ... {len(hits) - 30} more in findings.json'] if len(hits) > 30 else [])
    md += ['', '## Assets needing a recorded source and licence']
    for kind, items in r['assets'].items():
        md += [f'### {kind}: {len(items)}'] + [f'- {a["path"]} ({a["kb"]} KB)' for a in sorted(items, key=lambda a: -a['kb'])[:60]] + ([f'- ... {len(items) - 60} more in findings.json'] if len(items) > 60 else [])
    with open(os.path.join(out, 'findings.md'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(md) + '\n')
    print(f'files {r["files_scanned"]} | secrets {len(r["secrets"])} | personal data {len(r["personal_data"])} | brand names {len(names)} | '
          + ' | '.join(f'{k.split(" (")[0]}: {len(v)}' for k, v in r['topics'].items()))
    print('written:', os.path.join(out, 'findings.md'))


if __name__ == '__main__':
    main()
