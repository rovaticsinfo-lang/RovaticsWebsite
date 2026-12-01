# Report template

Save as `docs/PLAYSTORE_COMPLIANCE.md` in the game's repo (uncommitted unless the user asks). If that repo is public,
save it outside the repo instead, so it cannot be committed by accident. Readers are the owner and whoever signs off
the release, possibly a lawyer: plain words, short sentences, every claim tied to evidence.

```
# <Game>: Google Play readiness

Date. Branch and commit scanned. What was scanned (source, history, built package or "no package exists").

## Verdict
READY WITH NOTES / NOT READY, in one or two sentences, plus: not legal advice, no guarantee of approval.

## To-do list
Tick boxes in the order to do them. Mark each "Claude:" (can be fixed in code once approved) or "You:" (accounts,
rights, keys, lawyer, real-device testing).
Step 1 Remove serious risks · Step 2 Prove rights · Step 3 Add what the store requires ·
Step 4 Build the app · Step 5 Test and submit

## Serious problems (escalations)
| # | What was found | Evidence (file:line) | Why it matters | Fix |

## Confirm or replace
Items that may be fine if the owner can show rights.

## Build and release status
| Item | Status |

## Security results
| Check | Result |

## Not covered
Everything not checked, and why. Originality is never "proven" by this scan.

## Sources
Official pages actually opened or searched today, with links.
```

## Severity
- **Escalation**: likely rejection, removal, or legal complaint (rights, law, policy, leaked secret).
- **High**: may be fine, but needs proof or a decision before upload.
- **Release blocker**: nothing wrong in content, but an upload cannot happen.
- **Medium / Low**: hardening and cleanup.

## Publishing a shareable copy
Only when the user asks. Publish the summary and to-do list first, using the document type the session offers.
Leave out secrets, key locations, local user paths, names of people and third-party contact data. A new page is
private: tell the user to share it from its Share menu, and only with trusted people, because it lists weaknesses.
