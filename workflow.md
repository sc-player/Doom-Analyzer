# Workflow

How a WAD, a map and its demos go from files to analysis. Each step names its command; before running it, read that
command's section in the CLAUDE.md next to it (`scripts/CLAUDE.md`, `sim/CLAUDE.md`), which holds its options and the
rules for the judgement it needs. Who: **auto** = the command decides; **Claude** = a judgement call by the rules;
**user** = the user reviews or decides.

Maps are processed one at a time (episode runs come later).

## Per WAD (once)
| # | Step | Command | Who | Writes |
|---|------|---------|-----|--------|
| 1 | Register | `node scripts/demo.mjs register <wad file>` | auto | `data/wads.json` entry (identity only) |
| 2 | Game data (WAD with DEHACKED; after step 4 of the first map) | `node sim/build-game-data.mjs <wad>` | auto | `data/game/<wad>/` |
| 3 | Balance (WAD with DEHACKED) | hand-written | Claude drafts, user confirms | `data/runs/<wad>/balance.json` |

Texture labels are per WAD too: written at the first map's step 6, added to by later maps.

## Per map (once, before analysis; redo only if the WAD changes)
| # | Step | Command | Who | Writes |
|---|------|---------|-----|--------|
| 4 | Map prep | `node scripts/prepare-map.mjs` | auto | `map/`, `data/runs/<wad>/wad.json` |
| 5 | Regions, first pass | `node scripts/regions.mjs <map>` | auto | `regions.json` (auto seeds), `map/region-map.json` |
| 6 | Texture review | `node scripts/textures.mjs <map>`, then look at the sheets | Claude | `data/runs/<wad>/textures.json` |
| 7 | Cuts and names | `regions.mjs <map> --describe --openings`, edit `regions.json`, rerun | Claude | `regions.json`, `map/regions.html` |
| 8 | Region review | the map page (`map/regions.html`, published) | user | corrections back into step 7 |

## Per demo set
| # | Step | Command | Who | Writes |
|---|------|---------|-----|--------|
| 9 | Triage | `node scripts/demo.mjs triage <folder>` | auto | report only (complevel flags) |
| 10 | Process | `node scripts/category.mjs update <map path>` (or `add <demo...>`), in the background | auto | `index.csv`, `runs/`, `attempts.csv`, `attempts/`, category views |

New demos later: step 10 with `add`, then rerun the analysis steps that use them.
Regions come from the map alone; `regions.mjs <map> --check-runs` is a side check, used when query notes time outside
every region.

## Analysis (per category, UV Max first)
| # | Step | Command | Who | Writes |
|---|------|---------|-----|--------|
| 11 | Routes | `node scripts/query.mjs <map> routes build` (also automatic after step 10), then `routes list --cat <code>` | auto builds and names the routes, user renames and declares them | routes in `fights.json` |
| 12 | Fights | `query.mjs <map> routes fights --propose <ref> --write --route <name> --cat <code>` for every route of step 11 (reference: a finished route's fastest run, an attempts-only route's furthest attempt) | auto drafts, Claude and user rename and match | `fights.json` |
| 12b | Fight data | `query.mjs <map> stats fights --build --cat <code>` (also automatic after step 10 once fights.json exists) | auto | `<view>/analysis/fight-data.json` |
| 13 | Attempts | `query.mjs <map> stats attempts` | auto | report (funnel per fight) |
| 14 | Analysis | first `query.mjs <map> map brief` and `query.mjs <map> stats brief --cat <code>` (it warns about unprocessed demos: process them first), then the map's `notes.md` and the category's `<view>/notes.md`; then `query.mjs` commands (`stats sections`, `stats regions`, `stats groups`, `compare`, `outline --weapons`, `stats herding`, `stats weapons`, `run weapons`, `deaths`, `ammo`) | Claude, by the analysis principles | reports (HTML artifacts); last, the findings into the notes |

Steps 11-14 change nothing on disk except `fights.json`, the fight data and the notes; rerun them freely.

Notes (BL9, user, 2026-12-06): what an analysis learned about a map, so the next one starts where the last stopped. Two
files, tracked: `data/runs/<map path>/notes.md` for the map (facts and tricks that hold for every category, the user's
decisions about the map) and `data/runs/<map path>/<view>/notes.md` per category (its findings, open questions, the user's
decisions about how it is run). Claude writes them at the end of step 14, and whenever the user states a decision about a
map; the user corrects them. Sections: Decisions (the user's, dated), Findings (dated, per analysis, with the report link
if there is one), Open questions, Known tricks (map notes). Each finding is a line or two with the command that reproduces
it and the number it gave; the command is rerun when the finding is written, never copied from memory (a finding from an
ad hoc script says so). A finding a later analysis overturns stays, marked superseded, pointing to what replaced it. Rules
that hold for every map go in the CLAUDE.md files, not the notes. Notes are about the map and its runs, never about using
the kit: no instructions, command docs or tool decisions (user, 2026-12-06); a finding only names the command behind it.
