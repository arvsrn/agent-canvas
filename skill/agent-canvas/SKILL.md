---
name: agent-canvas
description: Load before using the agent-canvas MCP tools. Use when showing images to the person on a canvas (screenshots for a UI audit, generated images, design options), when storing images to find later, or when the person says they left comments on the canvas.
---

# agent-canvas

agent-canvas is a shared canvas. You put images on it, the person reviews them and leaves comments by clicking (a point) or dragging (an area) on the images. The canvas is the source of truth: any session can pick up where another left off by reading it. Nothing gets sent to the chat.

The tools are on the `agent-canvas` MCP server.

## If the tools aren't there

The canvas server runs in the background (port 4747). If the agent-canvas tools are missing or fail to connect:

1. `agent-canvas status` in the shell says whether it's running. `agent-canvas start` starts it.
2. Tools that weren't loaded when the session started stay missing until the session reconnects to the MCP. Don't wait for that: use the same tools from the shell with `agent-canvas call <tool> '<json args>'`, e.g. `agent-canvas call list_files` or `agent-canvas call add_images '{"file":"desktop-audit","section":"dialogs","images":[{"path":"/abs/shot.png","title":"Settings dialog, dark mode"}]}'`. `agent-canvas tools` lists them with their arguments. Images (from `view`, `get_image`) are saved to a file and the path is printed.
3. If `agent-canvas` isn't found, agent-canvas isn't installed on this machine. Tell the person: clone https://github.com/arvsrn/agent-canvas and run `bun run setup`.

## The usual flow

1. `list_files`: reuse a file when the work belongs to it, otherwise `create_file`.
2. `upsert_sections` (or `upsert_section`) for the groups (a section must exist before you add images to it).
3. `add_images` with all the images for a section in one call. PNG, JPEG, WebP, GIF, AVIF and SVG all work. Read the result: it warns when sizes look wrong.
4. `view` the file or section and fix what looks off.
5. Give the person the link.

Common calls (all take `file`, the file id):

```js
create_file({ id: "desktop-audit", name: "Desktop app audit" })
upsert_section({ file, id: "dialogs-light", title: "Dialogs, light mode", columns: 3 })
upsert_section({ file, id: "dialogs-dark", title: "Dialogs, dark mode", columns: 3, place: { to: "dialogs-light", side: "right" } })
add_images({ file, section: "dialogs-light", images: [{ id: "settings-light", path: "/abs/path.png", title: "Settings dialog, General tab, light mode", scale: 2 }] })
move_images({ file, ids: ["error-toast"], section: "toasts", index: 0 })
update_images({ file, images: [{ id: "settings-light", path: "/abs/new.png", title: "…" }] }) // replaces file in place, keeping comments
view({ file, section: "dialogs-light" })
list_comments({ file }) · view_comments({ file, ids }) · mark_comments({ file, ids, status: "addressed" })
search_images({ query: "settings providers dark" })
```

## Structure

- **File**: one per project or review ("desktop-audit", "onboarding-redesign"). Reuse an existing file when the work belongs to it; check `list_files` first.
- **Section**: a titled group of images laid out in a grid. You choose `columns`; each column is as wide as its widest image and the section grows to fit. You never position images inside a section, you only order them (`index`, `after`, `before`).
- **Image**: has an id, a title, and optionally a description, tags and source.
- Loose images (no section, at x/y) are allowed for one-offs, but prefer sections.

## Ids

Pick ids yourself: short, lowercase slugs that say what the thing is, e.g. `settings-general-dark`, `delete-session-confirm`. Remember them. You can refer to them in later calls without looking them up again, and the person can see them on hover and use them in chat.

Keep one scheme across a file, e.g. `<screen>-<state>-<theme>`.

## Titles

The title is the only text the person sees under each image at a glance, so it must stand on its own.

- Say exactly what the image shows, including the state: "Settings dialog, Providers tab, no API keys added, dark mode".
- Plain words, nouns first, comma-separated details. No sentences, no "Showcasing…", "Beautiful…", "This image shows…", no emoji, no marketing words.
- Every detail that makes this image different from its neighbours belongs in the title. If two images would get the same title, the titles are missing something.
- Put what sets the image apart from its neighbours first, and keep titles under about 40 characters. The person mostly sees the canvas zoomed out, where titles are cut to the image's width: "Option 3, notebook with orange bookmark" survives the cut, "Inkwell app icon concept featuring a notebook…" doesn't.
- For a batch of look-alike images (avatars, frames of an animation), a plain numbered title ("Avatar 12") is fine; describe the batch in the section title.
- Number options the person will pick from ("Option 1, …"), so "options 2 and 5" in chat maps to images. Keep the numbers unique across rounds: a later round continues the count (7, 8, …) or names its parent ("2A, 2B, 5A"), so "option 2" never means two images.

Descriptions are optional. Add one only when there's something important that doesn't fit in the title (how to reproduce the state, what changed since the last round). One or two short plain sentences.

Section titles follow the same rules and name the group as well as what sets it apart: "Settings dialogs, light mode", not "Light mode"; "Round 2, icon options with thicker ring", not "Round 2".

## Layout

- One section per group the person will want to compare: one screen's states, one round of options, one theme. A section holds the whole group, not one image: ten light/dark screenshots are two sections of five, not ten sections.
- `columns`: how many images side by side. 2–3 for full-window screenshots (light and dark sections sit side by side, so keep each narrow), 4–8 for small things (toasts, icons).
- Images always show at their real size. One canvas unit is one CSS pixel, so a 2x screenshot takes half its pixel width. The density is read from PNGs that record it (macOS screenshots do). For other images, pass `scale` (e.g. `2` for a retina screenshot saved without DPI info).
- Density is only read from PNGs; JPEG DPI is ignored.
- Very large images (posters, photos, maps) show at full size and dwarf everything else. Pass `displayWidth` to show them smaller (`displayWidth: 2400` shows a 12000 px poster 2400 units wide, keeping its aspect ratio); zooming in still shows full resolution. Don't use `scale` for this: `scale` only means pixel density.
- Screenshots from the same display must all get the same `scale`, even when only some of the files record it; otherwise one of a light/dark pair shows twice as big as the other. `add_images` warns when this happens; fix it with `update_images`.
- Place related sections next to each other with `place: { to: "<other section>", side: "right" | "below" | "left" | "above" }`. Placed sections follow the one they're attached to when it grows. Light/dark pairs side by side; successive rounds below each other.
- Put unrelated groups far apart so they read as separate areas: `place` with a big gap (`place: { to: "settings", side: "below", gap: 1500 }`) follows the real size of the other section, so you don't have to guess coordinates.
- Titles are cut to the image's width when zoomed out. Small images (icons, avatars) only fit a few words: "Avatar 12", "Option 3, nib, navy".
- To change a section later, call `upsert_section` with its id and only the fields that change. A new `place` or `x`/`y` moves it; title, columns and gap stay unless you pass them. `move_images` reorders images or moves them to another section.

## Looking at the canvas

- `overview`: cheap text outline with ids, titles, order and comment counts. Use it to reorient.
- `view`: renders a section, some images, a rect, or the whole file as the person sees it, with numbered comment markers. Check your layout with it before telling the person it's ready.
- `get_image`: one image at full detail, or a zoomed-in `region` (0–1 fractions).

Tools return a link to the canvas (`?image=<id>` or `?section=<id>` zooms to it). Give the person the link.

## Comments

The person leaves comments in batches and then tells you to look. The loop:

1. `list_comments` (default: everything not addressed). Open comments become "read" when you list them, so the person sees you've seen them.
2. `view_comments` with the ids to see what each one points at. A comment is anchored to an image with 0–1 coordinates and pixel coordinates on the original image.
3. Do the work.
4. `mark_comments` with `status: "addressed"` for each one you've handled. Leave the rest as "read". If the person edits a comment it goes back to "open".

Some comments ask for things you can't do from the canvas, like changing the app's code, or are just reactions ("hm, feels empty"). Do what you can (a mockup or new screenshot next to the original is often a good answer; `get_image` gives the original file's URL to download and edit), and leave the rest as "read" with a short note in your reply saying what's needed. Never handle a comment that's already "addressed" again.

There are no replies. Report what you did in the chat, not on the canvas. When a comment asks for a change to an image (e.g. a new screenshot after a fix), add the new image next to the old one or replace it, then mark the comment addressed.

## Cleaning up

Scratch and test canvases you made and no longer need: `archive_file`. It hides them from `list_files`, search and the switcher without deleting anything; `unarchive_file` brings one back. Don't archive files the person made or is still using.

## Storage

The canvas keeps images permanently. Generated images, screenshots and references you may need later should go on a canvas with good titles, tags and a `source` (route, prompt, command). Use `search_images` to find them again across files.
