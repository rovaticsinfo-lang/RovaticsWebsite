---
name: rovatics-game-compliance-scan
description: Security, copyright, licence and Google Play policy scan of a Rovatics game, ending in a plain-language report with a to-do list of escalations. Use whenever the user wants a game checked before release or upload - "run the security scan", "compliance check", "is this safe for Play Store", "is anything copied", "check licences", "audit this game", "SCE scan", "pre-launch review" - or asks to publish such a report, even if they name only one of security, policy or copyright. Works for Unity, web/HTML5 and Android game repositories.
---

# Game compliance scan

Goal: find everything that could get a game rejected, removed or legally challenged, **before** upload, and say
clearly what to do about it. Scripts gather evidence; the verdict comes from opening files, looking at pictures,
tracing where assets came from and checking today's rules.

`SKILL` below means this skill's folder. `OUT` is a fresh folder outside the game repo (the session scratchpad).

## Ground rules, and why
- **Read-only until the user approves fixes.** They asked for a verdict; silent edits hide what was wrong.
- **Never claim a game "passes".** No scan proves originality or guarantees approval. Report what was checked,
  what was found and what was not covered.
- **Keep sensitive data out of outputs.** No secret values, key passwords, personal data or local user paths in the
  report or anything published. The website repo is public, so never commit a game's findings into it.
- **Send nothing private outward.** `check_deps.py` sends only package names and versions. Do not upload game files
  to online scanners or AI services without an explicit yes.
- **Own up.** If a problem came from work Claude did earlier, say so.
- Work inline; start subagents only if the user asks.

## Steps

### 1. Scope
Establish which game, folder, branch and commit; which targets ship (Unity AAB, web wrapper APK, website); and
whether the remote repo is public (`gh repo view <owner/name> --json visibility`). Check the current branch yourself,
it may have changed since earlier in the conversation. Read the project's README and reference docs first: they often
already admit a licence or provenance doubt.

### 2. Run the scripts
Python standard library only; `-I` stops files in the scanned repo from being imported.

```bash
export PYTHONIOENCODING=utf-8
python -I SKILL/scripts/scan_repo.py     <repo> --out OUT            # add --include "games/name*" for one game in a shared repo
python -I SKILL/scripts/check_india_map.py <repo> --out OUT/maps
python -I SKILL/scripts/contact_sheet.py <repo or game folder> --out OUT/sheets
python -I SKILL/scripts/check_deps.py    <repo> --out OUT
```

Read `OUT/findings.md` and open the lines behind the hits. Expect false positives; judge each one.

### 3. Manual review
Follow [references/manual-checks.md](references/manual-checks.md) section by section. At minimum: **view every
contact sheet image**, zoom into anything with a badge or text, read all in-game names, and trace the source of
every audio file, model and picture.

### 4. Verify rules and licences
Use web search or fetch with [references/policy-sources.md](references/policy-sources.md). Open the real licence
text of any AI model or asset pack in use. Mark anything resting on third-party summaries.

### 5. Package and security checks
Run the build, antivirus and package checks in sections 6 and 7 of the manual checks. If no release package or
toolchain exists, that is a release blocker and the package is "not covered".

### 6. Report
Write it with [references/report-template.md](references/report-template.md): verdict, to-do list marked
**Claude** / **You**, escalations with evidence, status tables, not-covered list, sources. In chat, lead with the
verdict and the escalations; link the report. Publish a shareable page only if asked.

### 7. Fix and re-scan (only after approval)
Fix on a new branch, one concern per commit, test the game, then run steps 2 and 3 again and update the report's
to-do list. Do not touch the main launcher or a protected branch unless told to.

## Improving this skill
After a scan, add newly found real names to `references/brand-watchlist.txt`, and any new class of problem to
`references/manual-checks.md` or the patterns in `scripts/scan_repo.py`. Keep it generic: no findings, names of
people or secrets from a specific game. After changing a script run `python -I SKILL/scripts/self_test.py`, and keep
`README.md` (the team's guide) in step with this file.
