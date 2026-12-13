# AC4b code plan

`autoNames(routes, { milestoneName, regionOf })` in `scripts/lib/routecatalogue.mjs` (pure, Map<id, name>).
- Group by category, sort by id. Typed names (name without autoName) get no entry but reserve their name.
- Label of a unit = milestoneName ?? regionOf ?? key.
- A lone route: `to exit` (finished) or `to <last label>`.
- Otherwise find the closest other route (longest shared start, then most shared units, then id); at the first difference:
  route ended -> `stops at <last>`; other ended -> `adds <x>`; other's unit missing here -> `skips <y>`; our unit missing there
  -> `adds <x>`; a swap -> `<x> first` (index <= 1) or `<x> before <y>`.
- A clash gets suffix ` 2`, ` 3`... in id order. No counts or times.
