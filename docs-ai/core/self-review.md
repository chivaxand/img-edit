# Self-review loop

## Triggers (any one; count your own calls)
- More than 3 search/read calls to locate one thing.
- Empty or irrelevant greps, repeated near-identical searches.
- Huge output dumps or whole-file reads where a line range would do (many files here are 500-1600 lines).
- Failed commands or edits that needed retries (e.g. `tsc` errors fixed in several rounds).
- Non-obvious fact missing from docs-ai, or docs contradicting code.
- A routed doc rule was skipped (e.g. forgot `node gen-code.js`, `saveState`, `App.record`).
- The developer had to correct the approach.
- Rough threshold: about 2x more calls than the shortest path in hindsight.

## Step 1
At the end of the reply, 1-2 lines naming the problem and offering a self-review. No triggers → say nothing.

## Step 2 (developer says yes)
- What worked.
- Each wasted call and its cause.
- Shortest path in hindsight.

## Step 3: proposals only
- For each: target file, anchor line, exact text; must follow Docs format (end of docs-ai/MAIN.md).
- Code facts → the area doc (or a new Docs routing tag). Repeated process lessons → "Lessons" below.

## Step 4
Write only what the developer approved.

## Lessons
- (none yet)
