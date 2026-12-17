# Migrations and bulk edits

## When
- Monotonous edits over many files (move/rename modules, rename an API, change an import, update a field in every filter) → write a script, do not edit file by file. Saves tokens and keeps edits uniform.
- One-off logic changes in a few files → normal edits.

## Safety
- Before the run: ask the developer to stage/commit the current state in their git (agents do no git writes), or make a local snapshot: `tar --exclude=./dist --exclude='./_backup*' -czf _backup-<name>.tar.gz .` (git-ignored by `_*`).
- Always dry-run first and read the diff summary; abort on any unresolved item.
- The agent shell may forbid deleting files: move with `mv -n`/`fs.renameSync`, never write-new + delete-old. Leftovers to delete → tell the developer.

## Moving/renaming modules
- `node dev/move-ts.js [--dry] old.ts=new.ts ...` (paths relative to `src/`, files only). Moves files and rewrites every import (`~/`, relative, `export from`, `import()`) that resolves to a moved file, plus relative imports inside moved files; new specifiers use `~/`. Fails if a rewritten import would not resolve.
- Resolution order mirrors TS: `X.ts`, then `X/index.ts`; `~/x` and `~/x/index` are different modules when both `x.ts` and `x/index.ts` exist. The script resolves them like TS, hand-written sed does not.
- Moving plain plugin files inside `filters/` or `tools/` needs no import edits (barrels) but run `node gen-code.js` after. Shared modules are imported directly (tools/tools.ts, tools/bucket.ts, tools/crop.ts, filters/gen/inpaint/*, filters/transform/*) → move them with move-ts.js.

## Other bulk edits
- Write a short node/python script (read-modify-write, exact-match asserts: fail if a pattern matches 0 or >1 times where 1 is expected). Keep one-off scripts outside the repo; reusable ones in `dev/` (local only, never published).
- Never regex across multiple lines of TS without a dry-run listing every match.

## Verify after every migration
- `node gen-code.js`, `tsc --noEmit` (must print nothing), unit tests → testing/ARCH.md.
- Prod check: copy `src/`, `tsconfig.json`, `gen-code.js` to a temp dir, apply the deploy.yml removals/seds, `node gen-code.js && tsc --noEmit` → core/build.md.
- Grep docs-ai for old paths/names and update them in the same task; report "UI not run".
