# Physarum take-home: submission

| Update | Answers | File to send |
|---|---|---|
| 1. Understand | U1, U2, U3 | `update-1.md` |
| 2. Extend | E1, E6, P2 (with code: three PRs) | `update-2.md` |
| 3. Judge AI work | J1 (three tests, with code), J2 (secure rewrite), reflection | `update-3.md` |

## Code

| Item | Where |
|---|---|
| E1 | https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/5 |
| E6 | https://github.com/sahit1011/sample-agentic-platform/pull/1, follow-up https://github.com/sahit1011/sample-agentic-platform/pull/2 |
| P2 | https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/6 |
| J1 | `code/j1/`. Run `node --test scheduler.test.ts` (Node 23.6+, or 22.6+ with `--experimental-strip-types`; nothing to install; checked on 24.20.0). `J1_IMPL=ai` runs the same tests against the AI's design, and all three fail |
| J2 | The E6 PR is the secure rewrite. `update-3.md` maps each problem to the code and test that fix it |

## Pins

- ABCA was studied at `681770d5`. The assignment does not pin it; this was `main` on 2026-12-09.
- agentic-platform is at `d94cc2fe`, as the assignment requires.

## Supporting material

- `notes/`: the working notes each update is built from:
  - `00`: the assignment, extracted verbatim;
  - `01–02`: onboarding and request lifecycles;
  - `03`: U3;
  - `04–06`: E1, E6, P2;
  - `07`: J1, J2, reflection.
- `notes/raw/`: research notes with file:line evidence, and `user-prompts.json`, every prompt typed or pasted.
- `graphs/<repo>/`: graphify code graphs used to find leads while reading the source, built from the code only (no docs) at the pinned commits:
  - `graph.html`: the whole graph;
  - `CALLFLOW.html`: call flows;
  - `GRAPH_REPORT.md`: subsystems and hubs;
  - ABCA only, `graph-agent-src.html`: the agent runtime.

  Open the HTML files in a browser; they load their drawing libraries from public CDNs. Every claim in the answers was checked in the source, not taken from a graph edge.
- `chats/claude-code-chat-log.md`: the AI chat, prompts and replies, unedited (message text only; no tool calls).
