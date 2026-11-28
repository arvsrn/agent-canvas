# eval

Tests the MCP server by giving real agents realistic tasks and reading what they did. The cases are in [cases.md](cases.md).

Testers use a separate server with its own database, so their canvases never reach the real one.

## Setup

```sh
bun eval/server.ts     # API and MCP on :4410, data in eval/.data (delete it to start over)
bun eval/prepare.ts    # generated inputs in eval/.out: fake app screenshots and the "messy" folder
```

`eval/fixtures/shots` holds real screenshots of the web app for the audit case. `bun eval/shoot.ts` re-captures them from the running app (needs Playwright).

## Running a case

OpenCode sessions started in `eval/` pick up `eval/opencode.json`, which points the `agent-canvas` MCP at the eval server:

```sh
bun eval/log.ts --last                            # note the last log id before the run
bun eval/fixtures.ts comments test-b1-comments-opus   # if the case needs a seeded canvas
cd eval && opencode run --archived --auto --format json -m opencode/claude-opus-5-5 "<prompt from cases.md>"
```

`--archived` keeps tester sessions out of your session list. The JSON output includes the session id. Ask the tester afterwards what was confusing, and weigh the answer against the log:

```sh
opencode run -s <session id> "No more canvas changes. What in the tools, their descriptions, errors, the MCP instructions or the skill was confusing, missing or cost you extra calls? What did you guess at? Which three changes would you make?"
```

Cover at least one strong and one small model from different providers, and run each case once before changing anything so there is a baseline.

## Reading results

```sh
bun eval/log.ts --from <id> <file-id>         # calls for one run (args shortened)
bun eval/log.ts --from <id> --full <file-id>  # full args and results
bun eval/log.ts --db data/agent-canvas.sqlite --from <id>   # the real server's log instead
```

Look at the result with the `view` tool, or open `http://localhost:4410/f/<file-id>` (the web app is only served there after `bun run build`).
