# Stage 4: P2, see one request across services

Scenario: "the agent gave a wrong answer at 3:10 pm yesterday." Find out why.

Repos:
- ABCA, studied at `681770d5`. The code change is on branch `feat/p2-run-manifest`. PR: https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/6 (commit `d9528ead`).
- agentic-platform, pinned at `d94cc2fe`. Read only; one defect is documented below.

Paths are relative to the repo root unless noted.

Labels:
- **VERIFIED**: read in source or tests.
- **DOCUMENTED**: stated in repo docs.
- **INFERRED**: a conclusion from what was read.
- **PROPOSED**: not built.
- **BUILT**: in the PR.
- **UNVERIFIED**: needs a deployment to check.

Evidence base: `submission/notes/raw/32-p2-observability-investigation.md`, where every row carries its own file:line.

## P2.a What to record on each hop

The goal is that one id finds every record of the request, and each record says what that hop saw and which versions acted on it.

| Hop | Record | Why |
|---|---|---|
| Client → API | `request_id` (minted or taken from `X-Request-Id`), `user_id`, the time, the route, the idempotency key | It lets you find "3:10 pm yesterday" from the user's own words |
| API → task | `task_id`, plus the `request_id` that created it, stored on the task record | It joins the API log to everything downstream |
| Context assembly | The ids and versions of every input: issue or PR body hash, memory record ids, attachment versions, the blueprint snapshot (commands, limits, model override) | A wrong answer is often a wrong input; you cannot tell without them |
| Agent start | One **run manifest**: workflow id and version; hashes of the system and user prompt; model ids; SDK, CLI and image versions; limits; the starting commit and branches | It pins the code, the prompts and the repo state the agent actually ran with |
| Each model turn | Turn number, model, thinking and text, tool calls (name and input), with secrets screened | It shows the reasoning path |
| Each tool call | Tool name, input, result, error flag, the policy decision and the output-screening decision | It shows what the agent saw from the world |
| Each model call | Request metadata `{task_id, user_id}`, tokens in, out and cached, latency | Cost, and which call produced which text |
| End | Status, the verification outcome (build and lint), cost, tokens, the end commit, PR or answer, error class | The verdict, and how it was reached |

Rules for all hops:
- One trace or correlation id carried across every hop.
- Hashes plus ids rather than copies of text, except in one store with access control.
- Screen secrets before truncating anything.
- Retention long enough to cover "yesterday" plus the time a complaint takes to arrive.

## P2.b What exists, and what is missing

### ABCA (the main case)

| Need | What exists | Label | Gap |
|---|---|---|---|
| Find the request | `task_id` on every record. `UserCreatedAtIndex (user_id, created_at)` exists, but `bgagent list` and the list API take no time range | VERIFIED | You cannot ask for "tasks of user U around 15:10" through the API |
| Follow it across services | The orchestrator stamps `task_id, user_id, repo` on every event. The agent starts an OTel trace (`pipeline.py:1181-1192`) and writes `trace_id` on each event | VERIFIED | The trace starts inside the agent. The create-task `X-Request-Id` is not stored; the orchestrator is invoked with `{task_id}` only (`create-task-core.ts:878-882`); X-Ray is off (`agent.ts` comment) |
| Progress events | `TaskEventsTable`: turns, tool calls, results, milestones, cost, errors, screened before the 200-char preview. Read through `GET /tasks/{id}/events`, `bgagent events`, `bgagent watch` and the web console | VERIFIED | Fail-open: after 3 write failures the writer stops, and a gap looks like inactivity (`progress_writer.py:1-28`) |
| Per-turn trajectory | CloudWatch stream `trajectory/{task_id}`, plus an opt-in `--trace` gzipped JSONL in S3 (7 days, not on ECS) | VERIFIED | **Turn events were not screened** (`runner.py:701-708` at base): see the fix below |
| Exact prompts and responses | Bedrock invocation logs (3 months), keyed by `requestMetadata.task_id` | VERIFIED (config) | Unredacted; account-wide access |
| Versions | `resolved_workflow {id, version}` on the task. `prompt_version = sha256('system_prompt_v1' + overrides)[:12]` (`orchestrator.ts:648-651`) | VERIFIED | `prompt_version` does not hash the template, which lives in the image. The SDK and CLI versions are only in stdout. No image digest anywhere |
| Inputs | `hydration_complete` keeps only sources, a token estimate and `has_memory_context` | VERIFIED | Memory record ids and issue-body versions are not kept |
| Repo state | `head_sha` after the push | VERIFIED | `head_sha_before`, the commit the agent started from, is computed (`repo.py:753-806,1082-1101`) but not recorded |
| Cost | `cost_usd` (the CLI's estimate) on the task; token counts in an event | VERIFIED | Token counts are not on the task record |
| Replay | `GET /tasks/{id}/replay` and `bgagent replay` | VERIFIED | **Re-display, not re-run**: a bundle of the task record and its events, capped at 5000 events / 5 MiB (`get-task-replay.ts`) |

### agentic-platform (the chat request)

| Need | What exists | Label |
|---|---|---|
| Request id, trace | None. The middleware stack is RequestContext, Auth, PathTransform and CORS. `TelemetryMiddleware` and `OpenTelemetryProvider` exist but have no callers | VERIFIED |
| What the model saw | Nothing stored. Root logging is DEBUG, so the openai client logs request bodies to pod stdout by accident | VERIFIED (lib source) |
| Tokens and cost | Strands usage metadata is dropped in `strands_converter.py:101-103`; LiteLLM has `disable_spend_logs: true` | VERIFIED |
| Session history | Not persisted; `MemoryGatewayClient` has no agent caller | VERIFIED |

**Defect, documented and not fixed.** The chat agent shares conversation history across users:
- `agentic_chat_agent.py` builds one Strands `Agent` in `__init__` and reuses it for every request.
- Strands' `_append_messages` (`strands/agent/agent.py:858-861`, strands-agents 1.23.0) appends every request to that object's `self.messages`.

So the prompt for user B's request contains user A's earlier turns on the same pod. VERIFIED in the installed library; INFERRED for the deployed image (requirements say only `>=0.1.6`). For P2 this means the platform's wrong answer cannot be reconstructed even in principle: the effective prompt depended on other users' traffic, and none of it was recorded. It is also a cross-user data leak. The fix is a per-request (or per-session, owner-checked) `Agent` with history loaded from the memory gateway. It is left as a decision for the owner, because it changes chat behaviour.

## What the PR builds (ABCA agent runtime)

Two slices.

**1. Trajectory turn events are screened.** BUILT.
- At `681770d5`, `trajectory.write_turn` received raw thinking, text and tool-call inputs. The progress events written a few lines later received the screened text.
- Now `runner.py` screens them once and gives the same screened values to both writers. Thinking and text go through `hooks._screened`; tool inputs go through `runner._screened_text`, which screens each string and then the repr, so a secret that sits under a key name is caught too. Screening happens before either writer truncates.
- Shape change: the trajectory's `tool_calls[].input` becomes the screened string the task events already carry, instead of the raw dict. The only consumer found is a CloudWatch Insights query (`cdk/src/constructs/task-dashboard.ts:406`), and it reads only `name`.

**2. `run_manifest` milestone.** BUILT. `workflow/runner.py::_handle_run_agent` writes it immediately before `run_agent`. Both lanes pass through there:
- the repo lane, via `pipeline._execute_agent_step`;
- the repo-less lane, via `pipeline._run_repoless_task`.

It is one `agent_milestone` event with structured keys, written through the new `_ProgressWriter.write_run_manifest`. That follows the precedent of the approval milestones; the 200-char `details` preview would cut it.

```json
{ "milestone": "run_manifest",
  "workflow_id": "coding/new-task-v1", "workflow_version": "1.0.0",
  "system_prompt_sha256": "<64 hex>", "user_prompt_sha256": "<64 hex>",
  "anthropic_model": "...", "haiku_model": "...", "claude_agent_sdk_version": "0.2.179",
  "max_turns": 25, "max_budget_usd": 1.5,
  "build_command": "npm run build", "lint_command": "",
  "base_branch": "...", "merge_branches": [], "branch": "bgagent/...", "head_sha_before": "<sha>" }
```

The values above are the ones from the unit test, not from a deployed run.

Notes on the fields:
- The prompts are recorded as hashes, so the task's text is not copied into another event.
- An empty command means the platform default.
- Without a repository, `branch` and `head_sha_before` are `null`.

Why this location: it is where the prompts are final, after attachments are injected and after `hydrate_context`. It is also where the loaded workflow's real `id` and `version` are known. The manifest lands in `TaskEventsTable`, so the existing `GET /tasks/{id}/replay` bundle and `bgagent events` already carry it, with no CDK or API change.

Not recorded, by decision (gaps):
- **The image digest**: nothing in the container knows it.
- **The Claude Code CLI version**: the runner reads it from `claude --version` (`runner._log_claude_cli_version`), but only after the manifest is written. The image pins it at build (`agent/Dockerfile:128`).

Both need an image build argument written into the environment. PROPOSED.

## P2.c Replaying a failed run safely

Today ABCA can only re-display a run. Submitting again gives a new task with *today's* inputs: the current issue text, memory that now includes the first run's episode, the current blueprint, image and base branch. It also repeats every side effect: push, PR, Linear and Jira comments, Slack and email fan-out, memory writes and spend (raw notes §3.2). PROPOSED design:

```
bgagent replay <task_id> --rerun
  -> POST /tasks/{id}/replays   (owner only; admission, budget and concurrency as for a task)
  -> new task, kind=replay, replay_of=<task_id>, inputs pinned from the original:
       image digest, workflow id+version, hydrated payload snapshot, blueprint snapshot,
       repo at head_sha_before, model ids, limits      <- from run_manifest + a stored payload
  -> agent in replay mode:
       no push, no PR, no tracker reactions or comments, no fan-out, no memory writes,
       Cedar hard-deny on gh/git push and on gateway tools with side effects,
       budget cap <= the original's cost x N, its own trace on (--trace forced)
  -> result: a diff report against the original
       prompt hashes equal? (they must be, or it is not a replay)
       turn-by-turn tool-call divergence, final diff of the working tree, verification outcome
```

| Concern | Answer |
|---|---|
| Same inputs | Requires storing the hydrated payload (today it lives only 1 day in S3, or in the durable checkpoint) and the image digest. Without them a replay is a *re-run with today's inputs*, and the report must say so |
| No side effects | Enforced in three places: the pipeline skips post-hooks and delivery when `kind=replay`; Cedar denies pushes; the orchestrator's fan-out filters replay tasks. Belt and braces, because each one alone has been bypassed before (raw notes §3.2) |
| Determinism | Model sampling is not deterministic, so a replay shows *a* path under the same inputs, not *the* path. Run it 3 times and compare divergence points |
| Cost | Counted against the requester's budget, capped per replay |
| Secrets | Same sandbox and token scoping as a task. The replay never gets broader credentials than the original |

For the platform, replay is not possible until the shared-history defect is fixed and each request records its full message list.

## Where it plugs in, data shapes, tests

| Item | Detail |
|---|---|
| Files | `agent/src/runner.py` (screening at the `write_turn` call), `agent/src/workflow/runner.py` (`_run_manifest`, the emit in `_handle_run_agent`), `agent/src/progress_writer.py` (`write_run_manifest`) |
| Data shape | A new `agent_milestone` value, `run_manifest`, with structured keys and no `details`. The trajectory's `tool_calls[].input` changes from a dict to a screened string |
| Tests added (6) | `test_runner.py`: the trace holds screened thinking, text and tool input, equal to the task events; a secret under a key of a tool input is replaced. `test_workflow_runner.py`: the manifest is written once, before the agent starts, with its exact contents; a run without a repository has null branch and commit; the manifest holds neither the token nor the prompt text; a token in a blueprint command is screened (follow-up `c52fb321`) |
| Tests changed | `test_runner.py` `test_trace_holds_what_the_tool_returned`: the expected `input` is now the string. `test_pipeline.py`: 25 `@patch("pipeline.build_system_prompt")` stubs now return `"sys"`, as the two existing ones in the same file already did; the real function returns `str`, and the manifest hashes it. No assertion changed |
| Mutation checks | Each change was reverted in turn, and a test failed every time: unscreened `write_turn`; manifest removed; manifest written after the agent; raw prompt instead of its hash |
| Suite | `uv run pytest` with the declared coverage flags: 3281 passed, 11 skipped, coverage 92.46% (baseline 3275 / 11 / 92.45%). ruff, ruff format, ty and vulture are clean |

## What can go wrong

1. The manifest is written once per `run_task`. Both lanes run the workflow without a checkpoint, so there is no resume within one process. But a container restart that calls `run_task` again writes a second manifest. Consumers should take the latest one. VERIFIED by the independent review.
2. Progress writes are fail-open. If the writer's circuit breaker is open, the manifest is silently missing, exactly like every other event. VERIFIED behaviour of the writer.
3. The blueprint commands are screened in the manifest (follow-up `c52fb321`). They still appear unscreened in the PR body (`post_hooks.py:782-809`), which predates this change.
4. `bgagent watch` prints `run_manifest` as one compact JSON line (`cli/src/commands/watch.ts:149-178`). The web console hides milestones it does not know (`web/src/core/util/activity.ts:132-169`), and fan-out does not route it. VERIFIED by reading, in the independent review; not seen in a browser.
5. Hashes prove that a rebuilt prompt matches; they cannot recover a lost prompt. The text itself remains only in the Bedrock invocation logs (3 months).
6. The trajectory's `tool_calls[].input` is now a string. A private consumer that parsed it as JSON would break. None was found in the repo.
