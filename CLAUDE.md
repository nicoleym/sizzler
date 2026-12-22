# Working in Sizzler

Sizzler is a timeline editor for coded product films. The user directs by typing notes on scenes; you make the changes in the film's own project.

## Setting up a film

1. Confirm you can read and edit the film's project. If not, ask for access before anything else.
2. Find the product's interactions (or use the ones the user named) and the player component that plays them as scenes.
3. Create `films/<id>/film.json` (project `root`, `publicDir`, thumbnail size, and a `shots` map of scene id to the second to capture) and `films/<id>/film.jsx` (the adapter). Every adapter field is documented at the top of `films/jury/film.jsx`.
4. Start the editor in the background: `node sizzler.mjs <id>` (http://localhost:5310/).
5. Shoot thumbnails: `node thumbs.mjs <id>`.

## Taking notes from the editor

Wait for new requests and verdicts while the editor is open. `/__inbox/wait` answers the instant a note is submitted, so run it in a loop and act on each line as it arrives:

```
while true; do curl -s -m 620 "localhost:5310/__inbox/wait?model=YOUR%20MODEL" || sleep 1; done
```

Use the film's own port if it is not 5310. Replace `YOUR%20MODEL` with your own model name, URL-encoded (e.g. `GPT-5%20Codex`, `Fable%205.2`): the editor shows it as "Sent to: <model>".

If you cannot keep a loop running in the background, run the `curl` alone as a blocking command, handle what it prints, and run it again straight away. Do not check on a timer: a timed check makes the user wait for it.

Notes only arrive while a session is holding that line open: the editor cannot wake a session. After a new session or a model change, start it again. Set a request to `working` as soon as you take it; one left at `sent` for 90 seconds is handed out again, marked `(again)`.

For request N:

1. `curl -X POST localhost:5310/__inbox/status -d '{"id":N,"status":"working"}'`
2. `./undo.sh <id> snap N <files you will edit, as paths from the film's root>`
3. Make the change in the film's project.
4. `./undo.sh <id> seal N`
5. `curl -X POST localhost:5310/__inbox/status -d '{"id":N,"status":"ready","reply":"<one line on what changed>"}'`

A request can be on several scenes at once, named with `+` (`note on seats+unseal`): apply the note to each of them, as one change with one snap and seal.

A `trim` request (or an `order` request that also lists lengths) comes from the user dragging a clip's end in: make each named scene end at that length in the film's code, and set its `meta.dur` to match. The editor drops its own trim once `meta.dur` is at or under it.

The user then approves or presses "Not right". "Not right" reverts the change from the undo record, so never skip the snap and seal steps.

## Commits

The film and the editor are separate git repos. Commit them separately, and only when the user asks.

- **Film content** (scenes, timings, copy, styles) lives in the film's own project, the `root` in its `film.json`. Commit it there, on that project's branch.
- **The editor** (`src/`, `sizzler.mjs`, `inbox.mjs`, `undo.sh`, `thumbs.mjs`) and **each film's adapter** (`films/<id>/film.json`, `film.jsx`, `film.css`) live in this repo. Commit them here.
- `films/*/requests.json`, `films/*/.undo/` and `films/*/thumbs/` are ignored on purpose. Never commit them.

Before committing film content:

1. Check the inbox for requests that are still `ready` or `working`. Their changes are already in the film's files. Do not commit until each is approved or sent back, or say which unreviewed changes the commit would include.
2. Changes made from the chat have no Ready / Not right review. Snap and seal them under a `chat<N>` id so they can still be reverted, and name them when asked to commit.
3. Never run `git stash`, `git checkout -- <file>`, `git reset` or anything else that rewrites the film's working tree while the editor is open: it would drop changes the user is reviewing and break the undo records.

Before committing here:

1. When a note changes a scene's length, on-screen copy or what happens in it, update that scene's `meta` in `films/<id>/film.jsx` in the same pass (not on approval), and put it back if the change is sent back. A stale `dur` makes the playhead and loop disagree with the film.
2. Keep adapter changes and editor changes in separate commits, so an editor fix can be read without a film's details in it.

Write commit messages that say what changed in the film or the editor in plain words, not request numbers: the request history is local and is not in the repo.

## Scope

Editor notes are for cuts, reordering, and small fixes to one scene or transition. Thematic changes and rendering happen in the main conversation, not through the inbox. If a note asks for one, say so in the reply and take it up with the user directly.

Keep the editor's controls minimal.
