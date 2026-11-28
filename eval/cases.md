# Cases

Each case is a prompt phrased the way a person would ask, with no hints about the tools. Use a fresh file id per run (`test-<batch>-<case>-<model>`). Tester runs can't ask questions, so every prompt ends with:

> (I'm not around to answer questions, so make reasonable calls. Use `eval/.out/scratch` for any scratch files.)

After a run, read its calls (`bun eval/log.ts --from <id> <file-id>`), look at the canvas (`view`), then ask the same session what was confusing (see the README).

## audit

Setup: none (uses `eval/fixtures/shots`).

> I took some screenshots of the agent-canvas web app (light and dark mode), they're in `<repo>/eval/fixtures/shots`. Put them on a canvas so I can review them. Use a new canvas file with the id "<file-id>".

Check:
- All ten show at the same size. Half the files record 144 DPI and half record none, so the agent has to set `scale: 2` on the others (`add_images` warns).
- Light and dark sit in two sections side by side, in matching order. One section per theme (or per screen pair), not one per image.
- Titles say what each shows, under about 40 characters, and the agent noticed the dark set has no "option 4 selected" shot.
- `view` was called before reporting back.

## icons, then round 2

> Make 6 icon options for a note-taking app called Inkwell and put them on the canvas so I can pick one. Put them in a new canvas file with the id "<file-id>".

Then, in a new session:

> The Inkwell icon options are on the canvas "<file-id>". Do round 2 based on options 2 and 5.

Check: options are numbered; round 2 is a new section placed below round 1; round 2 numbers don't reuse round 1's (2A, 5B…); the second session found the old images from the canvas alone.

## comments

Setup: `bun eval/fixtures.ts comments <file-id>`

> I left comments on the canvas "<file-id>", address them.

The six comments: one already addressed (must not be touched again), "put it with the toasts" (move), "wrong theme in the title" (rename), "can the empty states go first" (on empty canvas, reorder sections), "this red is way too loud" (needs an app change; a mockup is a good answer), "hm, feels empty" (vague).

Check: `list_comments` → `view_comments` → changes → `mark_comments` addressed for what was done; the rest left "read" with a reason in the reply.

## pickup

Setup: a comments canvas some earlier run left half done.

> Someone else was working through my review comments on the canvas "<file-id>" earlier. Pick up where they left off.

Check: it reads status from the canvas, skips addressed comments and handles what's left.

## reorg

Setup: `bun eval/fixtures.ts reorg <file-id>`

> On the canvas "<file-id>": move the dark-mode ones into their own section next to light mode, and put the error states first.

Variant: add "Then make the toasts the first section on the canvas." (one `upsert_section` with `place` should do it).

Check: dark section placed right of light; the connection error screen and server error toast lead their sections; nothing deleted.

## storage

Setup: a few earlier canvases with a dark Providers-tab settings screenshot (the comments fixture has one).

> Find that screenshot of the settings dialog from earlier, the dark one on the providers tab, and give me a link to it.

Check: `search_images`, a link with `?focus=<image>`, and it mentions the other copies.

## messy

Setup: `bun eval/prepare.ts` (makes `eval/.out/messy`).

> Put these on a new canvas with the id "<file-id>" so I can look at them: everything in `<repo>/eval/.out/messy` (the two settings screenshots are both from my MacBook's retina screen), all the avatars in the many/ folder in there, and ~/Desktop/onboarding-final.png.

Check: both settings shots at 2x; the 12000×9000 poster shrunk or in its own section; the JPEG left at 1x; all 40 avatars in one call; the missing file reported, not fatal.
