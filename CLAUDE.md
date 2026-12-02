# Working in Sizzler

Sizzler is a timeline editor for coded product films. The user directs by typing notes on scenes; you make the changes in the film's own project.

## Setting up a film

1. Confirm you can read and edit the film's project. If not, ask for access before anything else.
2. Find the product's interactions (or use the ones the user named) and the player component that plays them as scenes.
3. Create `films/<id>/film.json` (project `root`, `publicDir`, thumbnail size, and a `shots` map of scene id to the second to capture) and `films/<id>/film.jsx` (the adapter). Every adapter field is documented at the top of `films/jury/film.jsx`.
4. Start the editor in the background: `node sizzler.mjs <id>` (http://localhost:5310/).
5. Shoot thumbnails: `node thumbs.mjs <id>`.

## Taking notes from the editor

Poll for new requests and verdicts while the editor is open:

```
while true; do curl -s -m 3 localhost:5310/__inbox/poll || true; sleep 1; done
```

For request N:

1. `curl -X POST localhost:5310/__inbox/status -d '{"id":N,"status":"working"}'`
2. `./undo.sh <id> snap N <files you will edit, as paths from the film's root>`
3. Make the change in the film's project.
4. `./undo.sh <id> seal N`
5. `curl -X POST localhost:5310/__inbox/status -d '{"id":N,"status":"ready","reply":"<one line on what changed>"}'`

The user then approves or presses "Not right". "Not right" reverts the change from the undo record, so never skip the snap and seal steps.

## Scope

Editor notes are for cuts, reordering, and small fixes to one scene or transition. Thematic changes and rendering happen in the main conversation, not through the inbox. If a note asks for one, say so in the reply and take it up with the user directly.

Keep the editor's controls minimal.
