# AC3 code plan: mergeRoutes

Add pure `mergeRoutes(doc, built, { cats })` to `scripts/lib/routecatalogue.mjs`.
- Index built by JSON [cat, units]; walk the stored routes in file order.
- Route without units: copied, kept. Matched: id/name/fights/other keys stay, finished/furthest/owners set from built.
- Unmatched in an authoritative cat (default: cats of `built`): removed if no real name (none or autoName) and no fights, else kept with owners [].
- Other cats: untouched. Unused built routes appended as `{...built, fights: []}` in built order.
- changed = kept routes whose finished/furthest/owners differ (JSON compare). New doc via structuredClone; `routes` key appended last when new.
