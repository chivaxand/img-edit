Read docs-ai/MAIN.md before any task. Docs are for agents: English, compact, no tables.
Local only: if `_docs-ai/MAIN.md` exists, read it right after docs-ai/MAIN.md (private plan, status, resume protocol); keep it current after each step.
For EVERY new request (also mid-session): re-open docs-ai/MAIN.md "Docs routing", read the matching docs before searching code; reply starts with `Docs: <files read>` (or `Docs: none match`).
Never run git write commands (commit, merge, rebase, push, stash, reset, checkout) and never run dev/upload-to-git.sh. The developer handles git and publishing.
If you change something documented in docs-ai/, update that doc in the same change. Docs format rules: end of docs-ai/MAIN.md.
