# R8 (BL29): stale category check after an intent.csv change

- `applyIntent` clears a stale `category: the finished run does not satisfy ...` note when the intent changes to one the run satisfies (e.g. UV Speed), keeping unrelated notes.
- `applyIntent` adds the category note when the new intent is not in `satisfied` on a finished row.
- `applyIntent` is idempotent: a still-failing intent does not repeat the note, and rows with no intent line keep their check unchanged.
