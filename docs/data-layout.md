# Data layout

All analysis data lives under `data/`. The user's own demo folder
(`dsda-doom\build\Release\demos\...`) is never modified; it is the source of truth for demos.

```
data/
└── <wad>/                                 WAD level            e.g. data/strg/
    ├── wad.json                           IWAD/PWAD files + SHA1, complevel, replay cmdline
    ├── wads/                              copies of the PWAD(s) (IWAD referenced by path + SHA1)
    │
    └── <wad><map#>/                       map level            e.g. strg04/  (E1M1 maps: <wad>e1m1)
        ├── map/                           step 0 output, shared by every category on this map
        │   ├── map.json                   geometry + WAD SHA1
        │   ├── things.json  lines.json  sectors.json  validation.json
        │   ├── triggers.json              trigger line → sectors changed → monsters released
        │   ├── graph.json                 sector connectivity (doors, keys, lifts, teleports)
        │   ├── regions.json               ★ region grouping + user's names
        │   ├── summary.html  summary.json map briefing (HTML for people, JSON as Claude context)
        │   └── render/                    base.png, regions.png, closeups/<region>.png
        │
        └── <wad><map#><cat>/              category level       e.g. strg04m/
            ├── category.json              ★ skill, rules, demo source folder + filename pattern
            ├── index.csv                  ★ every demo seen: number, source path, SHA1, recorded,
            │                                tics, finished, time, K/I/S, furthest region
            ├── runs/                      finished runs, folder = <m><ss.cc>_<demo number>
            │   └── 0610.17_00189/
            │       ├── demo.lmp           copy of the original
            │       ├── run.json           source, SHA1, time, K/I/S, port, trace-build commit,
            │       │                        route label, tags (PB, …)
            │       ├── notes.md           ★ user's notes (optional)
            │       ├── trace.csv          per-tic trace (regenerable)
            │       ├── timeline.json      trace joined with map data
            │       ├── splits.csv         ★ time at each milestone / region
            │       ├── report.html        ★ analysis of this run
            │       └── path.png           route drawn on the map
            ├── attempts/
            │   └── attempts.csv           ★ unfinished runs: number, end tic, end region, cause, hp
            └── analysis/
                ├── pb.json                ★ current PB → runs/<folder>
                ├── progress.csv           ★ PB and finish rate over time
                ├── routes.html            ★ route variants, which runs use which
                ├── resets.png             where attempts end (heatmap)
                └── comparisons/<a>-vs-<b>/  report.html ★, splits.csv ★, overlay.png
```

★ = tracked in git (hand-written, or small readable results). Everything else is regenerable
and ignored: demos, WADs, traces, generated JSON, images.

## Category codes (`<cat>`)
| code | category | skill | notes |
|------|----------|-------|-------|
| (none) | UV-Speed | 4 | exit only (assumed, DSDA convention) |
| `m`  | UV-Max   | 4 | 100% kills + secrets |
| `o`  | NoMo     | 4 | `-nomonsters`, exit only |
| `os` | NoMo 100S | 4 | `-nomonsters`, 100% secrets |

Map data in `map/` is shared across categories; for NoMo categories the analysis ignores monster
spawns (the replayed demo header carries the nomonsters flag).

## Invalidation
- `map/` is regenerated when the WAD SHA1 in `map.json` changes.
- A run's trace/timeline is regenerated when the trace-build commit in `run.json` differs from
  the current `dsda-doom` submodule commit (after re-verifying sync).

## Reports
HTML pages, self-contained (images embedded), viewable locally or published as a private
claude.ai artifact on request.
