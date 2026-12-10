# P2 evidence base: seeing one request across services

Scope: P2.a (what to record per hop), P2.b (what exists, what is missing), P2.c (safe replay).
Repos read-only. ABCA checked out at `ec0888bd` (E1 branch, base `681770d5`); every ABCA file cited
below is unchanged from `681770d5` (`git diff --stat 681770d5 HEAD`) except `cdk/src/stacks/agent.ts`
and `cdk/src/handlers/shared/types.ts`, cited at **base-commit** line numbers. agentic-platform is on
`feat/e6-billing-mcp-readonly`; every file cited is unchanged from pinned `d94cc2fe` (billing, jira_agent,
Makefile excluded; Makefile read via `git show d94cc2fe:Makefile`).

Labels: **V** = VERIFIED (I read the source/test this session), **D** = DOCUMENTED, **I** = INFERRED,
**U** = UNVERIFIED.

---

## 1. ABCA: hop-by-hop capture

### 1.1 Identifiers per hop

| Hop | Identifier(s) | Minted / propagated | Where it lands | Label |
|---|---|---|---|---|
| CLI → API GW | none from client. Headers: `Authorization` (Cognito) or `X-API-Key`, `Content-Type`, optional `Idempotency-Key` | CLI sends no request/trace id (`cli/src/api-client.ts:128-148`) | — | V |
| API GW | `requestContext.requestId` | Minted by API GW | Persisted as `channel_metadata.api_request_id` with `source_ip`, `user_agent` (`cdk/src/handlers/shared/gateway.ts:104-109`); access log JSON std fields, 1 month (`cdk/src/constructs/task-api.ts:538-550`) | V |
| create-task Lambda | `requestId = ulid()` (new, not the API GW id) | Returned as `X-Request-Id` response header (`shared/response.ts:93,112,139`); logged as `request_id` | Lambda logs only; **not** on the TaskRecord | V (`create-task.ts:36`) |
| create-task Lambda | `task_id` (ULID), `user_id` (Cognito `sub`) | Minted here; TaskRecord PK | `TaskTable`; `task_created` event (`create-task-core.ts:835-856`); log line `Task created` with `task_id,user_id,repo,request_id` (`:860-873`) | V |
| → orchestrator | payload `{task_id}` only, async `Event` invoke (`create-task-core.ts:878-882`) | No trace context, no request id | — | V |
| orchestrator | `task_id,user_id,repo` | `envelopeFor()` → `logger.child({task_id,user_id,repo})` + same fields on every `emitTaskEvent` (`shared/orchestrator.ts:295-337`) | Lambda logs, `TaskEventsTable` | V |
| orchestrator → AgentCore | `session_id = randomUUID()` per `startSession` (`strategies/agentcore-strategy.ts:45-71`); header `x-amzn-bedrock-agentcore-runtime-session-id` | Stamped on TaskRecord at HYDRATING→RUNNING (`orchestrate-task.ts:268-274`); agent reads header (`agent/src/server.py:617,757`) | TaskRecord.`session_id` | V |
| agent | OTel trace id of root span `task.pipeline` (attrs `task.id, repo.url, issue.number, agent.model, user.id`, `agent/src/pipeline.py:1181-1192`); baggage `session.id,user.id,repo.url` (`observability.py:108-142`, called `server.py:449-451`) | **Minted in the agent**; no upstream trace context exists to join | `TaskEvents.trace_id` per event (`progress_writer.py:551-568`); `TaskRecord.otel_trace_id` at terminal (`pipeline.py:1904`, `task_state.py:319-321`) | V |
| agent → Bedrock | `X-Amzn-Bedrock-Request-Metadata: {user_id,repo,task_id}` via `ANTHROPIC_CUSTOM_HEADERS` (`agent/src/runner.py:154-168`); STS session tags for CUR (`:142-152`) | Propagated | Bedrock invocation-log `requestMetadata` | V |
| agent (Claude Code) | Claude Code SDK `session_id` from `ResultMessage` | Minted by the CLI; **different** from the AgentCore session id | `trajectory/{task_id}` `TRAJECTORY_RESULT.session_id` (`telemetry.py:342-365`); **not** persisted by `write_terminal` (field list `task_state.py:256-335`) | V |
| agent → GitHub | branch `bgagent/<task_id>/…` (`create-task-core.ts:760-764`), PR URL | Task id embedded in branch name | `pr_url`, `head_sha` (after) on TaskRecord (`task_state.py:258-260,310-312`) | V |

Cross-hop join today = **task_id** (+ user_id, repo). There is no single trace from API to agent:
Lambdas have no X-Ray/OTel (no `tracing:` / ADOT in `cdk/src`, grep), and the stack comment says
"X-Ray tracing disabled" for the runtime (`cdk/src/stacks/agent.ts:1036`, base) (V). Exporting the
agent spans needs manual account setup: X-Ray segment destination + Transaction Search
(`docs/design/OBSERVABILITY.md:571-572`) (D). Whether spans from ECS / MicroVM reach any backend:
no `OTEL_*` exporter env in `cdk/src` (grep), so **U**; `otel_trace_id` can be recorded for a trace
that was never exported (I).

### 1.2 Inputs, outputs, tool calls, versions, cost: where each is stored

| Datum | Store and field | Fidelity | Label |
|---|---|---|---|
| Task description | `TaskRecord.task_description` (≤10k chars) | full | V (`create-task-core.ts:782`) |
| Hydrated context (issue/PR body, memory context, attachments) | Only in the agent payload (`orchestrator.ts:829-918`); `hydration_complete` event keeps `sources, token_estimate, truncated, prompt_version, has_memory_context, content_trust` (`orchestrator.ts:926-934`) — **no content, no memory record ids** | metadata only | V |
| Payload copy | Durable step `hydrate-context` result (`orchestrate-task.ts:190-198`), retention `DURABLE_RETENTION_DAYS` (`task-orchestrator.ts:456-458`); ECS/MicroVM S3 payload 1 day (`ecs-payload-bucket.ts:33`, `lambda-microvm-compute.ts:41`) | full, short-lived | V (config) / I (checkpoint holds the return value) |
| Exact prompts + model responses | **Bedrock model invocation logs**, account-level, `textDataDeliveryEnabled: true`, group `/aws/bedrock/model-invocation-logs/<stack>`, 3 months (`agent.ts:2310-2370`, base); keyed by `requestMetadata.task_id` | full, unredacted | V (config) / I (Claude Code's calls carry the header) |
| Per-turn model text/thinking + tool calls (name + full input) | CloudWatch `LOG_GROUP_NAME`, stream `trajectory/{task_id}`, `TRAJECTORY_TURN` (`telemetry.py:292-323`; called `runner.py:701-708`); always on when `LOG_GROUP_NAME` set (`runner.py:544`, `pipeline.py:1216`) | text/thinking cut to 4000 chars; tool input untruncated | V |
| Tool results | `TRAJECTORY_TOOL_RESULT` (2000 chars) (`telemetry.py:325-340`); `agent_tool_result` event `content_preview` | 2000 / 200 (4096 with `--trace`) chars | V |
| Tool call events | `agent_tool_call {tool_name, tool_input_preview, turn}` (`progress_writer.py:688-702`) | 200 chars (4096 `--trace`) (`:46-47`) | V |
| Policy decisions | `POLICY_DECISION`, `OUTPUT_SCREENING` trajectory events (`telemetry.py:367-395`) | full | V |
| Full trajectory artifact | `--trace` only: gzipped JSONL `s3://…/traces/<user_id>/<task_id>.jsonl.gz` (`telemetry.py:397-512`), 50 MB cap, header records drops; **7-day TTL** (`trace-artifacts-bucket.ts:25`); **skipped on ECS** (no `TRACE_ARTIFACTS_BUCKET_NAME`, `ecs-agent-cluster.ts:96-99`) | as trajectory | V |
| Final answer | `answer_text` ≤2000 chars, PR iterations only (`task_state.py:313-317`); repo-less `artifact_uri` | partial | V |
| Model id | Per turn `agent_turn.model` (from `AssistantMessage.model`, `runner.py:712-718`); root span attr `agent.model`; **no TaskRecord field** (TaskRecord `types.ts:159-300`, base); repo override `model_id` from RepoTable not snapshotted (`orchestrator.ts:422,861`) | per event | V |
| Aux (Haiku) model id | env only (`runner.py:202`) | not recorded | V |
| Workflow | `TaskRecord.workflow_ref`, `resolved_workflow {id,version}`, `resolved_assets` | full | V (`types.ts`) |
| Prompt version | `prompt_version = sha256('system_prompt_v1' + overrides)[:12]` (`orchestrator.ts:650-651`, `prompt-version.ts:34-44`) | **does not hash the template**: the template lives in the agent image (`agent/src/prompts/*.py`, `prompt_builder.py:31-32`) and differs per workflow, yet two workflows / two image builds with equal overrides get the same value | V (code) / I (consequence) |
| Agent image / SDK / CLI version | `log("AGENT", "claude-agent-sdk version …")` and CLI version to stdout only (`runner.py:440-526,637`) | not in any queryable store | V |
| Repo commit | `head_sha` after push (`task_state.py:310-312`); `head_sha_before` computed (`repo.py:753-806,1082-1101`) but **not persisted** | partial | V |
| Blueprint (build/lint cmd, max_turns, budget overrides) | applied at hydration, not snapshotted except `approval_gate_cap`, `microvm_sleep_after_s` (`create-task-core.ts:815-824`) | missing | V / I |
| Cost | `ResultMessage.total_cost_usd` (Claude Code's estimate) → `TaskRecord.cost_usd` (string) at terminal (`runner.py:733`, `task_state.py:262-264`); `agent_cost_update {cost_usd,input_tokens,output_tokens,turn}` event (`progress_writer.py:732-748`, emitted once per `ResultMessage`, `runner.py:806`); `METRICS_REPORT` to `metrics/{task_id}` (`telemetry.py:45-91`); budget rollup from the DDB stream at terminal (`budget-rollup.ts:50-60`) | per run; token counts **not** on TaskRecord (`pipeline.py:960-978` builds them; `write_terminal` drops them); cache tokens only in logs | V |
| Verification | `build_passed`, `lint_passed` | full | V (`task_state.py:288-293`) |

### 1.3 Stores, retention, redaction

| Store | Retention | Redaction | Label |
|---|---|---|---|
| TaskTable | TTL stamped at finalize, 90 d default; PITR on (`task-table.ts:127-129`) | none needed (metadata) | V |
| TaskEventsTable | `ttl` 90 d (`progress_writer.py:51-52`, `emitTaskEvent` `orchestrator.ts:331`); PITR (`task-events-table.ts:75-77`) | Runner screens thinking, text, tool input, tool result, errors **before** the 200-char cut (`runner.py:48-63,712-724,824-836,864`); tested (`agent/tests/test_runner.py:1262-1345`) | V |
| CW trajectory/metrics (APPLICATION_LOGS / ECS / MicroVM groups) | 3 months (`agent.ts:744-748` base; `ecs-agent-cluster.ts:376-378`; `lambda-microvm-compute.ts:148`) | `TRAJECTORY_TOOL_RESULT` screened; **`TRAJECTORY_TURN` thinking, text and `tool_calls[].input` are passed unscreened** (`runner.py:701-708` vs screened path `:712-724`); no test covers it (only `write_turn` turn numbering, `test_runner.py:1075`) | V (code) / I (secret exposure) |
| S3 `--trace` artifact | 7 d | same events as trajectory → same gap | V / I |
| Bedrock invocation logs | 3 months | none (full prompt/response text) | V (config) |
| API access logs | 1 month | standard fields | V |
| Lambda function logs | no retention set in constructs (grep `logRetention` finds only ECS/MicroVM) | — | I (service default: never expire) |
| Agent stdout (AgentCore runtime-DEFAULT) | not set in CDK | `log()` lines | U |

### 1.4 Progress events and watch / trace / replay

| Surface | What it does | Label |
|---|---|---|
| `_ProgressWriter` (`agent/src/progress_writer.py`) | Item `{task_id, event_id(ULID), event_type, metadata, timestamp, ttl, user_id, repo, trace_id}` (`:551-568`). Types: `agent_turn`, `agent_tool_call`, `agent_tool_result`, `agent_milestone`, `agent_cost_update`, `agent_error`, `agent_blocked`, approval events (`:668-1095`). Fail-open with a shared per-task circuit breaker after 3 transient failures (`:1-28`) → **events can be silently missing** | V |
| Orchestrator events | `hydration_started/complete`, `guardrail_blocked`, `session_started`, `session_start_retry`, `admission_queued`, `preflight_failed`, `task_<status>` (`orchestrator.ts:580-1367`, `orchestrate-task.ts:173-575`) | V |
| `GET /tasks/{id}/events` | Owner-scoped; `?after=<ULID>`, `next_token`, `desc` modes (`get-task-events.ts:49-129`) | V |
| `bgagent events <id> [--all]` | Paged dump | V (`cli/src/commands/events.ts:33-42`) |
| `bgagent watch <id>` | Polls `/events?after=` at 500 ms, backoff 1/2/5 s, exits on terminal status (`watch.ts:38-58,352-395`) | V |
| `bgagent trace download <id>` | Presigned URL from `GET …/trace-url`; per-caller key-prefix check (`get-trace-url.ts:85-154`) | V |
| `GET /tasks/{id}/replay`, `bgagent replay <id> [--json] [-o]` | **Re-display, not re-run.** Aggregates TaskRecord + chronological TaskEvents into `{task_id, workflow_ref, resolved_workflow, prompt_version, events, events_truncation, verification, trace_uri, otel_trace_id, session_id, cost_usd, collected_at}`; caps 5000 events / 5 MiB (`get-task-replay.ts:41,62,191-232`; CLI `replay.ts:27-59`) | V |
| Web console | Task page reads `/events` only (`web/src/core/api/client.ts:190`); `ActivityFeed`, `EventTimeline`, `TurnList`; shows "Off: keeps 200 characters" vs 4 KB with trace (`TaskDetailPage.tsx:244,310,324`); no replay or trace download in the client (grep) | V |
| Find "the task at 3:10 pm" | `UserCreatedAtIndex (user_id, created_at)` exists (`task-table.ts:202-204`); `bgagent list` has only `--status/--repo/--limit` (`list.ts:33-36`); the handler reads `limit,status,repo,next_token,view` (`list-tasks.ts:205-212`) → no time-range query exposed | V |

### 1.5 ABCA: what is missing to answer "why was it wrong"

| # | Gap | Evidence | Label |
|---|---|---|---|
| A1 | No trace across API → orchestrator → agent; the trace starts inside the agent. The create-task `X-Request-Id` is not stored | §1.1 | V |
| A2 | `prompt_version` ignores the template and the workflow; image/SDK/CLI versions are only in stdout logs | §1.2 | V |
| A3 | Hydrated context and the memory records retrieved are not kept beyond the durable checkpoint / 1-day S3 payload; `hydration_complete` keeps only a boolean `has_memory_context` | `orchestrator.ts:926-934` | V |
| A4 | Model id and blueprint overrides not snapshotted on the TaskRecord; `head_sha_before` (the repo state the agent saw) not persisted | §1.2 | V |
| A5 | Token counts not on the TaskRecord; cost is the CLI's estimate, not the Bedrock bill | `task_state.py:256-335` | V / I |
| A6 | Full text exists only in Bedrock invocation logs (unredacted, 90 d) and the trajectory (truncated, unscreened turn events); `--trace` is opt-in, 7 d, off on ECS | §1.3 | V |
| A7 | Progress events fail open; a gap looks like nothing happened | `progress_writer.py:1-28` | V |
| A8 | No time-range lookup in API/CLI to find the task from "3:10 pm yesterday" | §1.4 | V |

---

## 2. agentic-platform: hop-by-hop capture

| Hop | Identifiers | Inputs/outputs recorded | Tool calls | Versions | Cost | Telemetry | Label |
|---|---|---|---|---|---|---|---|
| Client → internal ALB | none required | No ALB access logs (no `access_logs` annotation in ingress templates or Terraform, grep) | — | — | — | — | V (absence) |
| FastAPI middleware | Cognito `sub` → `AgenticPlatformAuth` in `request.state` and contextvars (`core/middleware/request_context_middleware.py:38-50`); **no request id** minted or read | none | — | — | — | Stack is RequestContext, Auth, PathTransform, CORS only (`configure_middleware.py:23-41`). `TelemetryMiddleware` + `OpenTelemetryProvider` exist (`core/middleware/telemetry_middleware.py:13-55`, `core/observability/provider/otel_provider.py:39-75`) but have **zero callers** (grep) | V |
| agentic_chat route | `session_id` from body, default `uuid4()` (`core/models/api_models.py:22-33`); echoed in every SSE event | not persisted; user identity not used (§stage 2) | — | — | — | `logging.basicConfig(level=DEBUG)` (`agentic_chat/server.py:16`); unstructured f-string errors only | V |
| Agent (Strands) | none forwarded | Only `message.text` is sent (`agentic_chat_agent.py:48-63`). **Singleton `Agent` keeps `self.messages` across requests**: `_run_loop` appends every input (`strands/agent/agent.py:643-668,858-861`, installed strands-agents 1.23.0; `requirements.txt` pins only `>=0.1.6`) → the prompt the model saw includes earlier requests from any user served by that pod, and it is never stored | `ToolCallEvent` streamed to client only | model id constant `SONNET_LITELLM_MODEL_ID`; no system prompt | none | Strands has built-in spans (`strands/telemetry/tracer.py:94,276,367`) but uses the global provider, which nothing sets → no-op | V (code) / I (no-op; deployed version) |
| Model hop (OpenAI client → LiteLLM) | static `LITELLM_KEY` bearer (`litellm_gateway_client.py:31-39`); no user/session/metadata | With root DEBUG, openai's client logs `Request options` incl. `json_data` (messages) (`.venv/…/openai/_base_client.py:481-482`, openai 1.109.1) → full prompt in pod stdout | — | — | — | — | V (lib source) / I (deployed version) |
| LiteLLM → Bedrock | IRSA role; no virtual keys | `disable_spend_logs: true`, no callbacks (`k8s/helm/charts/litellm/templates/configmap.yaml:59-64`); no Bedrock invocation logging in `infrastructure/` (grep) | — | model alias map in configmap | **nothing recorded** | — | V |
| Stream back | `session_id` | `metadata` events (Strands `usage {inputTokens,outputTokens,totalTokens}`, `strands/models/openai.py:502-512`) are **dropped** (`streaming/strands_converter.py:101-103`); `DoneEvent.metadata = {stop_reason}` only (`:81-87`) | — | — | tokens discarded | — | V |
| Memory gateway | `user_id`, `session_id` in request | Postgres or AgentCore Memory; logs whole request/data at INFO (`pg_memory_client.py:82,127,235,246,253`; `bedrock_agentcore_memory_client.py:65,118,152,208`); **no agent calls it** (stage 2) | — | — | — | — | V |
| Retrieval gateway / KB MCP | none | `print(f"Results: …")` of raw KB results (`retrieval_gateway/client/kb_client.py:42-59`, `api/retrieve_controller.py:10`); KB MCP logs query, score, source, length (`mcp_server/bedrock_kb_mcp_server/server.py:58-89`) — not joinable to a request | query + results (stdout) | — | — | — | V |
| Collection | — | ADOT collectors: logs `filelog /var/log/pods/*` → CW `/aws/containerinsights/<cluster>/application` (`k8s/helm/charts/otel/templates/collector-logs.yaml:39-78`); traces OTLP → X-Ray (`collector-traces.yaml:11-35`); EKS ADOT addon (`infrastructure/modules/eks/addons.tf:56-59`). Langfuse values file only, "TESTING CONFIGURATION" (`k8s/helm/values/optional/langfuse-values.yaml:1`); no app emits to it (grep) | — | — | — | Log retention of that group not set in Terraform (grep `retention_in_days`: only flow logs, ECS, EKS cluster) | V / U |

Platform gaps for "why was the answer at 3:10 pm wrong":

| # | Gap | Label |
|---|---|---|
| P1 | Nothing durable per request: no request record, no answer, no session history (`MemoryGatewayClient` unused) | V |
| P2 | No request id or trace id; logs are unstructured text with no session/user fields → cannot select the 3:10 pm request except by timestamp and pod | V |
| P3 | The effective prompt depends on hidden in-process history of other users' turns (singleton Strands agent) → not reconstructable | V (1.23.0) / I |
| P4 | No token/cost record anywhere (LiteLLM spend logs off, usage dropped in converter) | V |
| P5 | Model id/alias is config; no build/image/prompt version recorded per request; LiteLLM alias may resolve differently over time | V / I |
| P6 | Where text is logged it is by accident (DEBUG openai, gateway prints) and unredacted | V / I |
| P7 | No tests for agentic_chat, middleware or streaming converter (`tests/unit/agent/`: diy_agent, jira_agent, pydanticai_agent; `tests/unit/core/`: client, converter, models) | V |

---

## 3. P2.c: re-running today, and the side effects of a naive re-run

### 3.1 What exists

| Mechanism | Re-runs? | Notes | Label |
|---|---|---|---|
| `bgagent replay` / `GET …/replay` | No — read-only bundle | §1.4 | V |
| `Idempotency-Key` resubmit | No — returns the existing task (200) | stage 2 §1.2 row 6 | V (prior) |
| `bgagent submit` again | Yes, as a **new** task_id: fresh hydration (current issue body, current memory, current blueprint, current image, current `origin/<base>`) | no "rerun task X" command (bin `bgagent.ts:75-106`) | V |
| Agent `DRY_RUN` | Only in the standalone `main()` (`pipeline.py:2119-2146`; `config.py:694`): builds prompts, prints lengths + sha256 only, no model call; not reachable from API/orchestrator (`dry_run` absent from `cdk/src` handlers except Linear/Jira link handlers) | V |
| Read-only workflow | `coding/pr-review-v1` `readOnly: true` (`shared/workflows.ts:128-131`); Cedar hard-deny blocks write/edit in read-only | still posts a review | V / I |
| PR iteration | `coding/pr-iteration-v1` re-runs on an existing PR branch | pushes to that PR | V |
| Platform | None. Re-POSTing the message is the only option, against a pod whose in-memory history has moved on | — | V / I |

### 3.2 Side effects of a naive ABCA re-run (new task with the same inputs)

| Side effect | Where | Label |
|---|---|---|
| Push of a new branch `bgagent/<new_task_id>/…` and a new PR (`gh pr create`) | `post_hooks.py:ensure_pushed:498-524`, `ensure_pr:658-843` | V (prior) |
| Linear reactions / state transitions, Jira comments and transitions | `agent/src/linear_reactions.py:424,500`; `jira_reactions.py:290,350,427` | V |
| Fan-out notifications: Slack, GitHub comment, email, Linear, Jira | `cdk/src/handlers/fanout-task-events.ts:453,825,1049,1209,1941` | V |
| Memory writes: task episode + repo learnings to AgentCore Memory, read back by **later** hydrations (`loadMemoryContext`, `context-hydration.ts:1287,1331`) → a re-run sees the first run's episode, so it is not the same input | `agent/src/memory.py:82,163`; `pipeline.py:1011-1024` | V / I |
| Spend: Bedrock tokens, budget rollup, concurrency slot | `budget-rollup.ts`; admission | V |
| Tool calls with external effect inside the sandbox (network within DNS allow-list, gateway tools) | Cedar/DNS policy | I |
| Different inputs: issue text edited, base branch moved, image redeployed, blueprint changed | §1.5 A2-A4 | I |

Platform naive re-run: model spend (unmetered), mutation of the pod's shared Strands history (affects
other users' next answers), memory writes only if a caller existed (none today) (V / I).

---

## 4. Candidate code slices (not implemented)

### S1 — ABCA agent: screen trajectory turn events before they leave the container
- **Closes:** §1.3 gap: `TRAJECTORY_TURN.thinking/text/tool_calls[].input` go to CloudWatch (90 d) and the `--trace` S3 artifact unscreened, while the same data in TaskEvents is screened. A P2 record must be safe to keep.
- **Files:** `abca/agent/src/runner.py` (the `trajectory.write_turn(...)` call at `:701-708`: pass `_screened(turn_thinking.strip())`, `_screened(turn_text.strip())`, and tool calls with `input` replaced by `_screened_text(tc["input"])` — reuse existing helpers at `:48-63`, `hooks.py:227-234`); `abca/agent/tests/test_runner.py` (extend `TestEventsOfTheRunAreScreened`, `:1287-1345`, to assert on `_trace(trajectory)` like `:1262-1286`).
- **Interface:** none new. Note `TRAJECTORY_TURN.tool_calls[].input` changes from a dict to a screened string — check any consumer of the trajectory JSON (web reads events, not trajectory: §1.4) (I).
- **Test:** `cd abca/agent && uv run pytest --no-cov tests/test_runner.py -k Screened` (focused run per `agent/mise.toml:68`); then `mise run test` in `agent/`.
- **Risk:** low; one call site. Decide whether tool-call input should stay a dict with screened strings (`_map_strings(value, _screened)`) to keep it machine-readable.

### S2 — ABCA agent: a `run_manifest` event that pins what the agent actually ran with
- **Closes:** A2/A4: real prompt fingerprint, versions and repo state per run, available in the existing replay bundle with no CDK change (the bundle already embeds all events).
- **Files:** `abca/agent/src/progress_writer.py` (new `write_run_manifest(...)` → `_put_event("agent_milestone", {"milestone": "run_manifest", ...})` without the 200-char `_preview` on structured fields); `abca/agent/src/pipeline.py` (emit once after `build_system_prompt` at `:1409`, inside `task.pipeline` span); tests in `agent/tests/test_progress_writer.py` and a pipeline test.
- **Interface sketch:** `{model, haiku_model, workflow_id, workflow_version, system_prompt_sha256, user_prompt_sha256, prompt_version (orchestrator's), sdk_version, cli_version, head_sha_before, base_branch, max_turns, max_budget_usd, build_command, lint_command, trace}`. Hashing mirrors the existing dry-run code (`pipeline.py:2140-2141`). Image identity: no image tag/digest env exists today (grep) → field left out, or a build-arg added in a follow-up (PLACEHOLDER, needs decision).
- **Test:** unit test asserts the event fields and that `system_prompt_sha256` changes when the workflow template changes and when overrides change.
- **Risk:** low-medium; DDB item size (keep hashes, not text); adds a new event type value to consumers that switch on `milestone` (web `ActivityFeed` would show an unknown milestone — check rendering) (I).

### S3 — agentic-platform: request correlation id + per-request usage record in agentic_chat
- **Closes:** P2, P4: give each request an id that appears in the response and in one structured log line with `request_id, session_id, user_id(sub), model_id, input_chars, usage, stop_reason, latency_ms`.
- **Files:** `src/agentic_platform/core/middleware/request_context_middleware.py` (read `X-Request-ID` or mint uuid4, store in contextvar, echo header); `src/agentic_platform/agent/agentic_chat/streaming/strands_converter.py` (keep `metadata.usage` instead of dropping at `:101-103`; it arrives **after** `messageStop` in the OpenAI path, `strands/models/openai.py:495-512`, so emit usage in a trailing event or hold `DoneEvent` until metadata); `agentic_chat/agent/agentic_chat_agent.py` (log the record at stream end / from `AgentResult` on `/invocations`); new tests under `tests/unit/agent/agentic_chat/` and `tests/unit/core/middleware/`.
- **Test:** `make test-unit` (`uv run pytest tests/unit/`, Makefile at `d94cc2fe` lines 53-54); converter test feeds a recorded Strands event sequence and asserts usage is surfaced; middleware test with Starlette `TestClient` asserts the header round-trip.
- **Risk:** medium; SSE event contract change for clients; does not fix P3 (singleton history) — that is a separate behaviour change needing the user's decision. Alternative S3b: wire the existing unused `OpenTelemetryProvider` so Strands spans reach the ADOT trace collector — larger blast radius (spans carry prompt text as `gen_ai.*` events, `strands/telemetry/tracer.py:734`; collector endpoint in-cluster UNVERIFIED).

### Declared commands to verify
| Repo | Command | Source |
|---|---|---|
| ABCA agent | `mise run test` (pytest, cov ≥89), `mise run lint`, `mise run typecheck`, `mise run format:check` | `abca/agent/mise.toml:40-69` |
| ABCA cdk | `mise run test` (`yarn test`), `mise run testf`, `mise run typecheck`, `mise run eslint:check` | `abca/cdk/mise.toml:25-67` |
| ABCA cli | `mise run test`, `mise run typecheck`, `mise run eslint:check` | `abca/cli/mise.toml:22-50` |
| ABCA root | `mise run lint`; `mise run check:types-sync` (needed if a TaskRecord/ReplayBundle field is added) | `abca/mise.toml:120,149-151` |
| ABCA tests touching P2 | `agent/tests/test_observability.py`, `test_progress_writer.py`, `test_runner.py`, `test_telemetry_redaction.py`, `test_trace_upload.py`, `test_trace_key_contract.py`; `cdk/test/handlers/get-task-replay.test.ts`, `get-task-events.test.ts`, `get-trace-url.test.ts`; `cli/test/commands/replay.test.ts`, `trace.test.ts`, `watch.test.ts`, `events.test.ts` | `ls` |
| agentic-platform | `make test-unit`, `make test`, `make lint` (`uv run ruff check src/`) | `git show d94cc2fe:Makefile` lines 50-65 |

---

## 5. Uncertainties

| # | Item | Status |
|---|---|---|
| Q1 | Do AgentCore/ECS/MicroVM spans reach X-Ray today (Transaction Search is a manual prerequisite; no exporter env in CDK)? | U |
| Q2 | Does Claude Code send `ANTHROPIC_CUSTOM_HEADERS` on every Bedrock call, incl. Haiku sub-calls? | U (code comment `runner.py:132-136` claims it) |
| Q3 | Durable checkpoint content and `DURABLE_RETENTION_DAYS` value (prior note: 14 d) | V (config ref) / U (content) |
| Q4 | Deployed strands-agents / openai versions in images (requirements are `>=`) | U |
| Q5 | Retention of AgentCore runtime-DEFAULT stdout and of `/aws/containerinsights/<cluster>/application` | U |
| Q6 | `cost_usd` (CLI estimate) vs Bedrock bill accuracy | U |
