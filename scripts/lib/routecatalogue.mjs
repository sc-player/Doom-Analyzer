// BL23 routes catalogue (see .tdd/bl23-routes-catalogue/feature-plan.md). Pure functions, no I/O.
import { createHash } from 'node:crypto';

// Stable route id: 8 lower case hex characters, sha1 of the JSON of [category, ordered unit keys].
// JSON keeps boundaries between the category and the keys unambiguous.
export function routeId(cat, units) {
  return createHash('sha1').update(JSON.stringify([cat, units])).digest('hex').slice(0, 8);
}
