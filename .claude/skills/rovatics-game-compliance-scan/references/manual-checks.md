# Manual checks

The scripts find strings and files. The serious findings usually come from looking and tracing. Work through every
section and record "checked, nothing found", a finding, or "not checked" with the reason.

Contents: 1 Visuals · 2 Provenance · 3 Names and text · 4 Maps and sensitive content · 5 Privacy and data ·
6 Build and release · 7 Security · 8 Store listing and account · 9 Quality that affects review

## 1. Visuals
- Open every contact sheet. For each cell ask: a real logo? flag? police, army or government emblem or uniform?
  a real product, vehicle design or landmark brand? a watermark? a real person's face?
- Zoom into character clothing, vehicle liveries and signboards at full size. Foreign flags and police insignia hide
  as tiny patches on stock avatar textures.
- Also check things drawn in code: sign text, shop names, billboards, splash art, icons, store screenshots.
- Check 3D models whose textures are not images in the repo, and any screenshot the game can produce.

## 2. Provenance (every image, sound, model, font, video, large text block)
For each: who made it, with which tool, from what input, under which licence, and where the proof is.
- Read the project's own docs for notes such as "check licence", "supplied by", "unverified".
- Generation scripts: AI models carry their own terms (excluded countries, user-count limits, labelling duties).
  Open the actual licence text of the model used. A search summary is not enough for this.
- Recordings: ask where they came from. Inspect metadata tags. "Found online" means replace.
- Operating-system or cloud voices: check the terms allow shipping the audio in a sold app.
- Avatar and asset packs: the licence text must ship with the app, not only sit in the repo.
- Fonts: an embedded font file needs a redistribution licence.
- Anything inherited ("supplied prototype", another person's folder paths): ask who wrote it.

## 3. Names and text
- Read all proper names in data files: shops, hotels, hospitals, schools, operators, vehicles, stations, places.
- Real geographic place names are normally fine. Real businesses, institutions and brands are not, especially where
  crashes, crimes or fines happen next to them.
- Search the web for any invented-looking company name that could be a real operator.
- Include names written by Claude in this or earlier sessions. Say so plainly in the report.
- Add new real names to `brand-watchlist.txt`.

## 4. Maps and sensitive content
- India: run `check_india_map.py`; also look for map images. An outline that omits claimed territory is a blocker.
  Safest fixes: no boundary at all, or an official Survey of India map checked by a person.
- Other country maps, disputed borders, flags, religious places and symbols, political figures.
- Violence, injury, children, gambling-like mechanics, real-money wording: needed for the content rating.

## 5. Privacy and data
- A privacy policy URL and in-app link are expected even for games that collect nothing.
- List every SDK, permission and network call. Engine defaults count (analytics switches, modules that add INTERNET).
- Children in the target audience bring the Families policy.
- Attribution screens: map data (ODbL), MIT / Apache / CC-BY assets and libraries.

## 6. Build and release
- Is there a release AAB? Are the engine's Android module, SDK, licence and signing key present on the build machine?
  Is the upload key backed up and outside git? Never print its password.
- On the built package: `aapt2 dump badging app.apk` (permissions, target SDK), `apksigner verify --print-certs`,
  `jarsigner -verify app.aab`, not debuggable, version code raised, 64-bit libraries present.
- 16 KB page size support for native libraries (APK Analyzer or Play Console).
- A scan of source code does not cover the package. If no package exists, say so.

## 7. Security
- Secrets: confirm each hit by reading the line. A real leaked key must be revoked, not only deleted.
- Antivirus on built output (Windows):
  `& "$env:ProgramFiles\Windows Defender\MpCmdRun.exe" -Scan -ScanType 3 -File <path> -DisableRemediation`
- Test and debug hooks excluded from release builds (launch arguments, intent extras, URL switches, cheat keys).
- WebView settings, JavaScript bridges, cleartext traffic, backup flag, exported components.
- Engine version against its security advisories (search for current ones).
- Repository visibility. A public repo exposes whatever is committed.

## 8. Store listing and account
- Title, icon and screenshots: no other brand, no "like <famous game>", no fake awards or rankings.
- Search the stores and trademark records for the title. A web search is not a clearance.
- Data safety form, content rating, target audience, ads declaration.
- Account rules (testing period, identity verification) change often: look them up on the day.

## 9. Quality that affects review
Crashes, levels never played through, wrong text or voice carried over between levels, never tested on a phone.
Run the game's own test launcher where one exists and report what was not run.
