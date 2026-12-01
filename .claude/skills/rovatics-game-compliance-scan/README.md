# Game compliance scan: team guide

How to check a game for **security, copyright, licence and Google Play policy problems** before it is uploaded, and
how to report what you find.

Run it on every new game, and again before every release.

**Contents:** [What it checks](#what-it-checks) · [What you need](#what-you-need) · [Run a scan with Claude](#run-a-scan-with-claude-code) ·
[Run the checks by hand](#run-the-checks-by-hand) · [Manual review](#manual-review) · [The report](#the-report) ·
[Fix and re-scan](#fix-and-re-scan) · [Keep results safe](#keep-results-safe) · [Limits](#limits) · [Maintaining this skill](#maintaining-this-skill)

---

## What it checks

| Area | Examples of problems |
|---|---|
| Security | Leaked keys or passwords (current files and git history), test hooks left in release builds, risky WebView settings, vulnerable packages |
| Copyright and licences | Images, sounds or models with no proof of rights, AI tool licences that exclude countries, missing credits |
| Brands and names | Real shops, hotels, hospitals, vehicle makers or operators used without permission |
| Sensitive content | Maps with disputed borders, flags, police or government emblems, content that affects the age rating |
| Privacy | Missing privacy policy, undeclared analytics or network use, unneeded permissions |
| Release readiness | Target API level, signing key, app bundle, 16 KB memory pages, developer account rules |

## What you need

| Tool | Used for |
|---|---|
| Python 3.8 or newer | All scripts (standard library only, nothing to install) |
| Git | Reading the repository and its history |
| Chrome or Edge | Rendering the image contact sheets |
| Internet | Dependency advisories, current store rules and licence texts |
| Claude Code (recommended) | Running the whole process, including the review and report |

Node.js is not required.

## Run a scan with Claude Code

1. Open this repository (`RovaticsWebsite`) in Claude Code. If the game lives in another folder, add that folder to the workspace.
2. Start the skill and name the game:

   ```text
   /rovatics-game-compliance-scan ../MyGame
   ```

   Plain words work too: "run the compliance scan on MyGame". For one game inside a shared repository, say which one:
   "scan the MindVerse game in games/".
3. Claude follows these steps:

   | Step | What happens | Your part |
   |---|---|---|
   | 1. Scope | Confirms the game, branch, what ships and whether the repository is public | Say which build you plan to upload |
   | 2. Automated checks | Runs the scripts below | None |
   | 3. Manual review | Looks at the images, traces the source of art and sound | Answer "who made this?" questions |
   | 4. Rules | Checks current store policy and licence texts online | None |
   | 5. Security | Antivirus and package checks | Provide a release build if you have one |
   | 6. Report | Writes the verdict and to-do list | Read it and assign the items |
   | 7. Fixes | Changes code only after you approve, then re-scans | Approve or decline |

4. To share the result, ask Claude to "publish the report", then set access from the page's **Share** menu.

To use the skill from any folder, copy this folder into `.claude/skills/` in your home directory
(Windows: `%USERPROFILE%\.claude\skills\`). Keep that copy up to date with the repository.

## Run the checks by hand

The scripts only **read** the game. Results go to an output folder, which must be **outside** the game's repository.

Run from the root of this repository. Windows PowerShell:

```powershell
$skill = ".claude\skills\rovatics-game-compliance-scan\scripts"
$game  = "..\MyGame"
$out   = "$env:TEMP\mygame-scan"

python -I "$skill\scan_repo.py"       $game --out $out
python -I "$skill\check_india_map.py" $game --out "$out\maps"
python -I "$skill\contact_sheet.py"   $game --out "$out\sheets"
python -I "$skill\check_deps.py"      $game --out $out
```

Bash (Git Bash, macOS, Linux):

```bash
skill=.claude/skills/rovatics-game-compliance-scan/scripts
game=../MyGame
out=/tmp/mygame-scan

for s in scan_repo check_deps; do python -I $skill/$s.py $game --out $out; done
python -I $skill/check_india_map.py $game --out $out/maps
python -I $skill/contact_sheet.py   $game --out $out/sheets
```

| Script | What it does | Output to open |
|---|---|---|
| `scan_repo.py` | Secrets, personal data, brand watch list, risky code, build settings, asset list | `findings.md` |
| `check_india_map.py` | Finds India outlines stored as coordinates and tests disputed areas | `map-check.md`, `map-N.html` |
| `contact_sheet.py` | Puts every image on numbered sheets | `sheet-NN.png`, `sheet-index.txt` |
| `check_deps.py` | Checks pinned npm, Python and Gradle packages for advisories | `dependencies.md` |

For one game inside a shared repository, limit `scan_repo.py` with `--include` (repeat it for more patterns):

```powershell
python -I "$skill\scan_repo.py" . --include "games/mygame*" --out $out
```

The other three scripts take a folder, so point them at the game's own folder.

**A hit is not a verdict.** Open the line and judge it. A clean result does not mean the game is clean.

## Manual review

Scripts cannot see a logo or judge a licence. The most serious problems usually come from this part.
The full checklist is in [references/manual-checks.md](references/manual-checks.md). The minimum:

- [ ] Look at **every** image on the contact sheets. Zoom in on badges, patches, flags, signs and logos.
- [ ] For every sound, image, 3D model and font: who made it, with what, under which licence, and where is the proof?
- [ ] Read every in-game name: shops, hotels, schools, hospitals, operators, vehicles.
- [ ] Check maps by eye too, including maps drawn as images or 3D shapes.
- [ ] Read the licence text of each AI tool or asset pack used.
- [ ] Confirm a **player** can see the privacy policy and credits.
- [ ] Check current store rules from [references/policy-sources.md](references/policy-sources.md).
- [ ] Check the built app, the signing key and antivirus results. If there is no build, say so in the report.

## The report

Use [references/report-template.md](references/report-template.md). It contains a verdict, a to-do list, the serious
problems with evidence, build status, security results, what was not covered, and sources.

| Level | Meaning | Before upload |
|---|---|---|
| **Escalation** | Likely rejection, removal or legal complaint | Must be fixed |
| **High** | May be fine, but needs proof or a decision | Resolve it |
| **Release blocker** | Content is fine, but an upload cannot happen | Must be fixed |
| **Medium / Low** | Hardening and cleanup | Plan it |

In the to-do list, each item is marked **Claude** (a code or content change Claude can make after approval) or
**You** (accounts, rights, keys, legal advice, testing on a real device).

## Fix and re-scan

1. Agree which to-do items to fix.
2. Fix them on a new branch, one concern per commit.
3. Test the game.
4. Run the scan again and update the report.

## Keep results safe

A report lists a game's weaknesses.

- **This repository is public.** Never commit a scan report, scan output or game-specific findings here.
- Save the report in the game's own repository only if that repository is private. Otherwise keep it outside.
- Leave out secret values, key locations, local file paths, names of people and third-party contact details.
- If a real key is found, **revoke it**. Deleting the file does not remove it from git history.
- Do not upload game files to online scanners or AI services without the owner's approval.
- `check_deps.py` sends only package names and versions to [osv.dev](https://osv.dev). The other scripts send nothing.

## Limits

- It cannot prove that nothing is copied.
- It is not legal advice, and it cannot guarantee store approval.
- The brand watch list is a starting point, not a trademark search.
- The map check tests selected points only, for India only. It is not an official clearance.
- Unity packages and hand-copied libraries are not checked for advisories.

## Maintaining this skill

```text
rovatics-game-compliance-scan/
├── README.md                  this guide (for people)
├── SKILL.md                   instructions Claude follows
├── scripts/
│   ├── scan_repo.py
│   ├── check_india_map.py
│   ├── contact_sheet.py
│   ├── check_deps.py
│   └── self_test.py
└── references/
    ├── manual-checks.md       full review checklist
    ├── report-template.md     report layout
    ├── policy-sources.md      where to verify current rules
    └── brand-watchlist.txt    names to flag
```

After each scan:

- Add newly found real names to `references/brand-watchlist.txt`.
- Add new kinds of problem to `references/manual-checks.md` or to the patterns in `scripts/scan_repo.py`.
- Keep entries generic, with nothing that identifies a particular game's weakness.
- If you changed a script, run the self-test. All checks must pass:

  ```powershell
  python -I .claude\skills\rovatics-game-compliance-scan\scripts\self_test.py
  ```

- Raise a pull request for the change.
