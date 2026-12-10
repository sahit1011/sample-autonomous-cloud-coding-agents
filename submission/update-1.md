# Update 1: U1, U2, U3

Repos:
- ABCA, studied at `681770d5`. The assignment does not pin it; this was `main` on 2026-12-09.
- agentic-platform, at the required `d94cc2fe`.

---

# U1 and U2: request lifecycles

Commits: ABCA `681770d5`, agentic-platform `d94cc2fe` (pinned). Both repos unmodified.

Raw evidence (nine-field findings per hop):

| Report | Slice |
|---|---|
| `raw/11-abca-intake-trace.md` | CLI → orchestrator `start-session` |
| `raw/12-abca-orchestrator-state-trace.md` | session lifecycle, state, crash recovery |
| `raw/13-abca-agent-runtime-trace.md` | agent container → PR |
| `raw/14-platform-chat-request-trace.md` | chat request, identity, gateways, credentials |

**Labels**
- **VERIFIED★**: I re-read the cited lines in this session.
- **VERIFIED**: a subagent read the cited lines.
- **INFERRED**: conclusion from cited evidence.
- **DOCUMENTED**: docs only.
- **UNVERIFIED**: not confirmed.

All 22 claims I re-checked in Stage 2 held. One subagent correction to my own brief is recorded in §3.

---

## 1. U1: one background coding task, CLI to PR (ABCA)

Scenario: `bgagent submit --repo owner/X --task "fix the typo in the README"`.

### 1.1 Stages and owning files

| # | Stage | Owning file : symbol : lines | What happens | Label |
|---|---|---|---|---|
| 1 | CLI | `cli/src/commands/submit.ts:makeSubmitCommand:110-247` → `cli/src/api-client.ts:createTask:203-210`; token `cli/src/auth.ts:getAuthToken:191-222` | Local flag checks. `POST {api_url}/tasks` with body `{repo, task_description, workflow_ref:"coding/new-task-v1"}`. Cognito ID token in `Authorization`. `Idempotency-Key` only if the flag is set. No client retry. Test: `cli/test/commands/submit.test.ts:102-137`. | VERIFIED |
| 2 | Edge | `cdk/src/constructs/task-api.ts` WAF `482-584`, stage throttle `461-464`, Cognito authorizer `593-607, 933-934` | WAF (1000 req/IP), 60 rps / burst 100 stage-wide, ID-token check. Rejections are 403/429/401 at the gateway. | VERIFIED |
| 3 | Submit handler | `cdk/src/handlers/create-task.ts:handler:32-63` → `cdk/src/handlers/shared/create-task-core.ts:createTaskCore:141-946` | All admission checks run before any row is written (§1.2). Then `PutItem` with `attribute_not_exists(task_id)` writes **SUBMITTED**, plus a `task_created` event. | VERIFIED★ (PutItem, invoke) / VERIFIED |
| 4 | Hand-off | `create-task-core.ts:878-896` | `Lambda Invoke` with `InvocationType:'Event'` and payload `{task_id}`. **Invoke failure is logged and swallowed**; the CLI still gets 201. | VERIFIED★ |
| 5 | Orchestrator | `cdk/src/handlers/orchestrate-task.ts:durableHandler:84-592` (Lambda Durable Function) | Durable steps: `load-task` 88 → `load-blueprint` 99 → `admission-control` 112 → `pre-flight` 156 → `hydrate-context` 191 → `start-session` 203 → `await-agent-completion` 469 → `finalize` 562. | VERIFIED |
| 6 | Admission | `cdk/src/handlers/shared/orchestrator.ts:admissionControl:191-212`, `queueTask:1303-1330` | Conditional increment of `UserConcurrency.active_count < 10` (`cdk/src/stacks/agent.ts:666`). Over the cap, the task goes SUBMITTED→**QUEUED**; it is not rejected. Pickup runs every 1 min, FIFO, via `reconcile-admission-queue.ts:356-474`, and fails tasks older than 24 h (measured from `created_at`). | VERIFIED★ |
| 7 | Pre-flight | `cdk/src/handlers/shared/preflight.ts:runPreflightChecks:358-467` | Checks the GitHub token, reachability and push permission. Runs **after** the slot is taken. Skipped if no token is configured (`:445`). The runtime check is a stub returning `passed:true` and is behind a flag (`:325-327, 449`). | VERIFIED★ |
| 8 | Hydrate | `orchestrator.ts:hydrateAndTransition:577-936` → `shared/context-hydration.ts:hydrateContext:1263-1558` | SUBMITTED→HYDRATING. Builds the prompt (100k-token budget). Guardrail on issue/PR content `orchestrator.ts:592-610`. A README task needs no GitHub call and no guardrail call. Builds the agent payload `orchestrator.ts:829-918`. | VERIFIED |
| 9 | Start session | `orchestrate-task.ts:203-300` → `shared/compute-strategy.ts:resolveComputeStrategy` → `strategies/{agentcore,ecs,lambda-microvm}-strategy.ts` | Per-repo `compute_type`. On success: `transitionTask(HYDRATING→RUNNING, {session_id, compute_type, …})` `:268-274`. | VERIFIED |
| 10 | Agent accept | `agent/src/server.py:invoke_agent:748-813` → `_run_task_background:352-509`; ECS `agent/src/pipeline.py:run_task_from_payload:2053`; MicroVM `server.py:microvm_run:2084` | Validates the payload and runs the pipeline on a background thread. Heartbeat every 45 s (`server.py:226-247`) on AgentCore and MicroVM only. | VERIFIED★ (heartbeat) / VERIFIED |
| 11 | Scope + RUNNING | `pipeline.py:run_task:1113-1194`; `agent/src/aws_session.py:125-322` | Assumes a tag-scoped role (user, repo, task; fails closed). `write_running` (`task_state.py:171-218`). | VERIFIED |
| 12 | Repo setup | `agent/src/repo.py:setup_repo:664-1102` | `gh repo clone` (`:718`), push preflight (`:750`), branch from `origin/<base_branch>` (`:776-866`), baseline build/lint (1800 s timeout). Sets PR base (`:1068-1070`). | VERIFIED★ (base) / VERIFIED |
| 13 | Agent loop | `pipeline.py:_execute_agent_step:312-369` → `agent/src/runner.py:run_agent:491-895` (options `589-606`) | Claude Agent SDK on Bedrock with `permission_mode="bypassPermissions"`, `max_turns` (default 100), `max_budget_usd` (none unless set). Cedar Pre/PostToolUse hooks. | VERIFIED★ |
| 14 | Post-hooks | `pipeline.py:1513` cancel check; `agent/src/post_hooks.py` safety commit, `_run_verify:195-263` (build/lint), `ensure_pushed:498-524`, `ensure_pr:658-843` (`gh pr create --base <setup.default_branch>` `822-834`; retarget via `gh pr edit --base` in `_reconcile_pr_base:609-655`) | The build gate runs **even for a README-only change**. The PR is opened even when the build regresses. | VERIFIED★ (PR, retarget) / VERIFIED |
| 15 | Verdict | `pipeline.py:_resolve_overall_task_status:699-793`, `_apply_delivery_gate:849-918` | COMPLETED requires agent success, no build regression, and a PR. No PR gives FAILED `deliverable=no_pr` (a commit exists) or `deliverable=lost` (nothing changed). | VERIFIED★ |
| 16 | Terminal write | `pipeline.py:1942-1943` → `agent/src/task_state.py:write_terminal:221-394` | The **agent** writes COMPLETED/FAILED with condition `#s IN (:running,:hydrating,:finalizing,:awaiting_approval)` (`:340`). This bypasses `VALID_TRANSITIONS`, which is enforced only at `orchestrator.ts:228`. | VERIFIED★ |
| 17 | Finalize | `orchestrate-task.ts:562-592` → `orchestrator.ts:finalizeTask:1036`, `finalizeTaskOutcome:1094-1283`, `decrementConcurrency:1378-1400` | Accepts the agent's status. Stamps TTL, emits `task_<status>`, releases the slot. Stops compute **only for MicroVM**. | VERIFIED★ |
| 18 | After | `cdk/src/handlers/sweep-pr-outcomes.ts`; `shared/pr-outcome.ts:429-463` | Hourly. Writes only `pr_state`, `pr_closed_at`, `pr_changes_requested`; **never `status`**. | VERIFIED★ |

### 1.2 What is checked before any compute is spent

**L** means Lambda-only work, before a concurrency slot is taken.

| Order | Check | Where | Reject | Class |
|---|---|---|---|---|
| 1 | WAF, throttle, Cognito | `task-api.ts` | 403 / 429 / 401 | L (edge) |
| 2 | `sub` present, JSON body | `create-task.ts:37-49` | 401 / 400 | L |
| 3 | Workflow ref, version, model allow-list | `create-task-core.ts:151-180` | 400 | L |
| 4 | Repo format; repo onboarded (`RepoTable` active) | `create-task-core.ts:185-251` → `repo-config.ts:lookupRepo:157-189` | 400 / 422 `REPO_NOT_ONBOARDED` | L |
| 5 | Field limits: description ≤10k, `max_turns` 1-500, `max_budget_usd` 0.01-100, etc. | `create-task-core.ts:257-395` | 400 | L |
| 6 | Idempotency | `create-task-core.ts:397-456` | 400 / 409 (another user's key) / **200 replay** | L |
| 7 | Monthly hard-stop budget | `create-task-core.ts:458-517` → `budgets.ts:checkBudgetAdmission:404-477` | 429 `BUDGET_EXCEEDED` / 503 fail-closed | L |
| 8 | Bedrock guardrail on description | `create-task-core.ts:519-543` | 400 / 503 fail-closed / skipped if unset | L |
| 9 | Blueprint compute type deployed | `orchestrator.ts:loadBlueprintConfig:381-437` | SUBMITTED→FAILED | L (orchestrator) |
| 10 | **Per-user concurrency (10)** | `orchestrator.ts:admissionControl:191-212` | not rejected → QUEUED | **takes the slot** |
| 11 | Pre-flight (GitHub) | `preflight.ts:358-467` | FAILED, slot released | slot held, no agent compute |
| 12 | Hydration guardrails / token budget | `context-hydration.ts` | FAILED, slot released | slot held, no agent compute |

Notes:
- Idempotency is a secondary-index read followed by a write conditioned on a fresh ULID, so **it is not atomic** (INFERRED race). The key namespace is global across users (VERIFIED★).
- Concurrency is never checked at submit.

### 1.3 Where task state lives

| Store | Content | Writers | Label |
|---|---|---|---|
| `TaskTable` (DynamoDB, PK `task_id`, TTL, PITR, NEW_IMAGE stream, 6 GSIs) | `status` is the source of truth, plus branch, PR, cost and result fields | `createTaskCore` (SUBMITTED); orchestrator `transitionTask` (HYDRATING, RUNNING, FAILED…); agent `task_state.py` (RUNNING, AWAITING_APPROVAL, COMPLETED/FAILED, heartbeat); sweeps (FAILED); cancel (CANCELLED); PR sweep (`pr_*` only) | VERIFIED |
| `TaskEventsTable` | Append-only audit and progress events (ULID SK) | `emitTaskEvent`, agent `_ProgressWriter` (`progress_writer.py:360`) | VERIFIED |
| `UserConcurrencyTable` | `active_count` per user | `admissionControl` (+1), `decrementConcurrency` (−1), `confirm-uploads` (+1), stranded sweep (−1), reconciler (recount) | VERIFIED |
| Durable execution checkpoints | Per-step results (AWS-managed; 9 h execution, 14 d retention) | Durable SDK | VERIFIED (config) / DOCUMENTED (semantics) |
| Git branch / PR on GitHub | The deliverable | agent | VERIFIED |

### 1.4 If the runtime crashes halfway

| Scenario | Detection | Latency | Final status | Compute stopped? | Slot released? | Label |
|---|---|---|---|---|---|---|
| AgentCore container dies while RUNNING | `pollTaskStatus` + `evaluateAgentHeartbeat` (`orchestrator.ts:996-1021`; `agent-heartbeat.ts:22-35`: grace 120 s, stale 240 s) | ~3.3–4.5 min | FAILED "Agent session lost" | **No** (finalize stops only MicroVM) | Yes | VERIFIED★ (stop scope) / INFERRED (latency) |
| ECS container dies | `DescribeTasks` in the poll loop (`orchestrate-task.ts:486-540`) | ≤30 s (exit≠0); ~2.5 min (exit 0, no status) | FAILED | Already stopped (not stopped if DescribeTasks keeps erroring) | Yes | VERIFIED |
| MicroVM dies | Supervisor (`shared/microvm/supervisor.ts`) | Supervisor cycle | FAILED / TIMED_OUT | Yes | Yes | VERIFIED |
| Agent alive but hung | Poll limit ~8.5 h | ~8.5 h | TIMED_OUT | No (AgentCore/ECS) | Yes | VERIFIED |
| Orchestrator never invoked (step 4 failure) | `reconcile-stranded-tasks.ts` (SUBMITTED/HYDRATING > 1200 s) | 20–25 min | FAILED | Nothing started | Decrements a slot that was **never taken** | VERIFIED★ (scope) / INFERRED (decrement) |
| Orchestrator durable execution fails permanently while RUNNING | **None**: the stranded sweep skips RUNNING; the concurrency reconciler counts RUNNING as live | ∞ | Agent's own status if it finishes; else **RUNNING forever**, slot held forever | No | No | VERIFIED★ (sweep scope) / INFERRED (outcome) |
| Orchestrator re-runs `start-session` after a crash | Replay | at replay | AgentCore may start a **second session** (new UUID per `startSession`, `agentcore-strategy.ts:45`) | No | No | INFERRED (SDK replay semantics UNVERIFIED) |
| Agent wrote terminal; finalize never ran | None (terminal rows are outside every sweep) | — | Agent's status stands; no TTL, no `task_<status>` event | — | ≤15 min via `reconcile-concurrency.ts` | INFERRED |
| Session scoping fails at agent start | Heartbeat-loss path (AgentCore/MicroVM) or container exit (ECS) | minutes | FAILED (no agent-written terminal) | — | — | INFERRED |

Partial work: a branch or PR pushed before the crash stays on GitHub. If the agent is still alive after being marked FAILED, it can still push. Its later `write_terminal` is then refused by the condition (VERIFIED★ condition; INFERRED outcome).

### 1.5 Limits and where each is enforced

| Limit | Value | Enforced at | Label |
|---|---|---|---|
| API rate | WAF 1000/IP; 60 rps / burst 100 per stage | API Gateway (`task-api.ts:461-464, 482-584`) | VERIFIED |
| Monthly budget (user/team hard stop) | config | Submit (`budgets.ts:checkBudgetAdmission`) | VERIFIED |
| Per-task spend | `max_budget_usd` 0.01-100, **no default** | Validated at submit; enforced inside the Claude Agent SDK (`runner.py:603`) | VERIFIED★ |
| Per-task turns | `max_turns` 1-500, default 100 | Submit validation; SDK (`runner.py:600`) | VERIFIED★ |
| Concurrency | 10 per user; **no system-wide cap** (documented one not found) | Orchestrator `admissionControl` (after submit) | VERIFIED★ |
| Queue age | 24 h from `created_at` | `reconcile-admission-queue.ts` | VERIFIED★ |
| Content safety | Bedrock guardrail | Submit (description); hydration (issue/PR content) | VERIFIED |
| Tool policy | Cedar hard-deny (`agent/policies/hard_deny.cedar`: write/edit in read-only, `rm -rf /`, `.git/` writes, `DROP TABLE`); soft-deny → human approval (`soft_deny.cedar`: force push, protected branches, `*.env`, credentials) | Agent PreToolUse hooks (`runner.py:215-300`) | VERIFIED★ (rule files) |
| Approval waits | `AWAITING_APPROVAL` > 7200 s → FAILED | `reconcile-stranded-tasks.ts` | VERIFIED |
| Build/lint time | 1800 s | `post_hooks.py:_run_verify` | VERIFIED |
| Wall-clock run | ~8.5 h poll window; AgentCore 8 h lifetime; MicroVM 8 h cap | Orchestrator poll; platform limits | VERIFIED |
| Isolation (data) | DynamoDB `LeadingKeys = ${aws:PrincipalTag/task_id}`; S3 user/task prefixes | IAM on the session role (`agent-session-role.ts:172-180`) | VERIFIED★ |
| Isolation (network/compute) | Per-task container / microVM in a VPC. Egress is **logged, not blocked**: the DNS firewall is created with `observationMode: true` (non-listed domains are ALERT), and the security group allows TCP 443 to any IPv4 through the NAT. (Corrected in Stage 3; an earlier version listed the DNS firewall as isolation.) | `cdk/src/stacks/agent.ts:569-573`; `dns-firewall.ts`; `agent-vpc.ts`; compute strategy | VERIFIED |

---

## 2. U2: one chat message (agentic platform)

Scenario: "Summarise what we discussed yesterday." sent to `agentic_chat` on EKS.

### 2.1 Hops

| # | Hop | file : symbol : lines | Input → output | Identity carried | State | Label |
|---|---|---|---|---|---|---|
| 1 | Internal ALB | `k8s/helm/charts/agentic-service/templates/ingress.yaml:11-35` | `POST /api/agentic-chat/{invocations\|stream}` HTTP:80 → pod 8080 | Header passed through; no ALB auth | — | VERIFIED |
| 2 | Pod startup (before any request) | `agentic_chat/controller/agentic_chat_controller.py:13` → `agent/agentic_chat_agent.py:24-46` | One process-wide `Agent(model=OpenAIModel(LiteLLM /v1, key=LITELLM_KEY), tools=[calculator])`; no system prompt | — | Singleton agent | VERIFIED★ |
| 3 | Middleware (outermost first, INFERRED order) | `core/middleware/configure_middleware.py:23-41`: CORS `*` → `path_middleware.py:40-67` (strip prefix) → `auth/auth_middleware.py:89-133` → `request_context_middleware.py:38-50` | Request → `AgenticPlatformAuth(user_id=sub, …)` in `request.state` and contextvars | **Identity enters here**: Cognito JWT, RS256, `verify_aud: False` (`token_verifier.py:34-39`); user vs M2M by `client_id` (`token_auth_converter.py:45-53`) | contextvars | VERIFIED★ |
| 4 | Route (thin server) | `agentic_chat/server.py:invoke:26-33`, `stream:36-68` | JSON → `AgenticRequest` (`api_models.py:22-33`; `session_id` defaults to a new uuid4) | **Identity dropped**: handler never reads it | — | VERIFIED★ |
| 5 | Controller (no logic) | `agentic_chat_controller.py:16-26` | Pass-through; rejects `stream=True` on `/invocations` | — | — | VERIFIED★ |
| 6 | Agent | `agentic_chat_agent.py:invoke:48-63`, `invoke_stream:65-86` | **Only `request.message.get_text_content().text`** → `self.agent(text)` / `stream_async(text)` | none | Strands in-process `messages` (UNVERIFIED) | VERIFIED★ |
| 7 | Model hop | `core/client/llm_gateway/llm_gateway_client.py:get_client_info` → `litellm_gateway_client.py:_get_headers` | OpenAI-compatible request to LiteLLM; model `anthropic.claude-sonnet-4-20250514-v1:0` (`model_config.py:15`) | Static `LITELLM_KEY` (EKS: derived from the LiteLLM master key, `agent-secret.tf:15-19`), **not the user** | — | VERIFIED★ |
| 8 | LiteLLM → Bedrock (boundary) | `k8s/helm/charts/litellm/templates/configmap.yaml`; `infrastructure/modules/irsa/litellm.tf` | Bedrock call via `litellm-role` | IRSA | Spend logs disabled; no virtual keys | VERIFIED |
| 9 | Stream back | `server.py:42-68`; `agentic_chat/streaming/strands_converter.py:89-163` | SSE `event: <type>\ndata: <json>`. For a text answer: `start → content_block_start → text_delta… → content_block_end → done`. Errors arrive as an in-band `error` event after HTTP 200. | session_id echoed | **Nothing persisted** | VERIFIED★ (server) / VERIFIED |

### 2.2 The three U2.b answers

| Question | Answer | Label |
|---|---|---|
| Where identity enters | `AuthMiddleware` in every FastAPI service (not the ALB). Cognito JWKS, RS256, no audience check. Skipped (mock user) when `ENVIRONMENT=local`; not mounted when `agentcore`. agentic_chat computes the identity, then **never uses it**. | VERIFIED★ |
| Where history is read and written | **Nowhere durable.** `MemoryGatewayClient` has zero callers, `session_id` is not a state key, and the final answer is not persisted. The only possible history is the singleton Strands agent's in-process `messages`, which would be shared across **all users** and lost on restart. | VERIFIED★ / UNVERIFIED (Strands) |
| What is sent to the model | The current message text, plus possibly the shared in-process buffer. **No** system prompt, user id, session id, date, stored history, retrieval results, `max_tokens` or `context`. One tool: `calculator`. | VERIFIED★ |

The unused memory gateway could not answer "yesterday" either:
- Postgres `get_session_context` filters by `user_id`/`session_id` only, ordered by `created_at`, with no time range (`pg_memory_client.py:78-117`) (VERIFIED★).
- The AgentCore backend (EKS default) returns `[]` without a `session_id`, swallows read errors and re-timestamps messages to now (`bedrock_agentcore_memory_client.py:60-111`) (VERIFIED).

### 2.3 Layers (U2.a)

| Layer | File | Holds | Label |
|---|---|---|---|
| Thin server | `agentic_chat/server.py` | Routes, SSE framing | VERIFIED★ |
| "Business logic" | `controller/agentic_chat_controller.py` | **Nothing**: pass-through plus singleton ownership. The docs claim controllers hold the logic (`src/agentic_platform/AGENTS.md:681-683`). | VERIFIED★ / DOCUMENTED conflict |
| Agent | `agent/agentic_chat_agent.py` | Framework wiring (Strands + LiteLLM) | VERIFIED★ |
| Shared platform logic | `core/middleware/*`, `core/client/*`, gateway services | Auth, gateway clients | VERIFIED |

### 2.4 Credentials (evidence for U2.c)

| Service | AWS permissions | Auth to downstream | Label |
|---|---|---|---|
| agentic-chat (EKS) | `secretsmanager:GetSecretValue` on its secret only (`irsa/agent.tf:29-57`); trust `*agent-sa` in `default` | LiteLLM: static master-key-derived key | VERIFIED★ |
| LiteLLM | Bedrock invoke (`irsa/litellm.tf`) | IRSA | VERIFIED |
| memory-gateway | `rds-db:connect`, secrets, `BedrockAgentCoreFullAccess`, `CloudWatchLogsFullAccess` | Aurora IAM token; also calls LiteLLM with the static key | VERIFIED |
| retrieval-gateway (+ KB MCP server, same role) | Bedrock KB `Retrieve`, `InvokeModel` | IRSA | VERIFIED |
| AgentCore runtime (alternative deploy) | **Bedrock invoke and KB retrieve directly** (`agentcore/main.tf:164-187`) | — | VERIFIED★ |
| Other agents | jira_agent, strands_glue_athena call Bedrock directly; agentic_rag calls KB with boto3 | — | VERIFIED |
| Key rotation | None found | — | VERIFIED (grep) |

### 2.5 Figure 2 vs code

| Figure 2 element | Verdict | Evidence |
|---|---|---|
| Client → Agent server (FastAPI, `/invocations`) | **Confirmed**, plus a separate `/stream` | `server.py:26-36` |
| JWT at agent server | **Differs**: validated in every service, not used by the agent, not forwarded to the model hop | §2.2 |
| Agent → LLM gateway → models | **Confirmed arrow**; auth is a shared static key; the EKS LiteLLM model list lacks the agent's model alias (`charts/litellm/templates/configmap.yaml:11-55` vs `model_config.py:15`) | VERIFIED★. That EKS calls fail is INFERRED; a DB/UI-added alias was not checked. |
| Agent → Memory gateway → Session store | **Absent** (no caller). The gateway exists; the EKS default store is AgentCore Memory, not a DB. | VERIFIED★ |
| Agent → Retrieval gateway → KB | **Absent** for agentic_chat. The client/server payload shapes are incompatible. | VERIFIED★ |
| Agent → Tool servers (MCP) | **Absent**: in-process `calculator` only. One KB MCP server exists, with no auth; only jira_agent uses MCP, over stdio. | VERIFIED★ |
| Not drawn | Memory gateway → LiteLLM (summarise/embed); in-process conversation state; AgentCore runtime role with direct Bedrock/KB rights; OTel collectors with no app emitters | VERIFIED |

---

## 3. Corrections and verification log

- My Stage 2 brief cited "guardrail ~688-708" in `orchestrator.ts`. The A1 subagent found that range is URL-attachment screening config; the hydrated-context guardrail block is `592-610`. Corrected above.
- X2 resolved (VERIFIED★): `repo.py:1068-1070` sets `default_branch = resolved_diamond_base or pr_base or detect_default_branch(...)`. A linear stacked child's PR targets the **predecessor branch**; diamond children target the repo default. Nothing retargets to `main` after the predecessor merges; ADR-001 relies on GitHub auto-retarget on branch deletion (DOCUMENTED).
- Re-verified by me in Stage 2: X2 base chain and `_reconcile_pr_base`; Cedar rule files; delivery-gate outcomes; `_table` cache; idempotency lookup; pre-flight stub and skip; finalize stop scope; stranded-sweep statuses; concurrency-reconciler statuses; cancel has no decrement; PR sweep fields; LiteLLM chart alias list; the LiteLLM test that expects token forwarding (`tests/unit/core/client/test_litellm_gateway_client.py:127-146`, contradicting the code); Postgres history query filters.

## 4. Open items carried forward

| # | Item | Affects | Status |
|---|---|---|---|
| X1 | Does the singleton Strands `Agent` accumulate `messages` across requests and users? | U2, U3 risk | UNVERIFIED. Needs strands-agents 1.23.0 source (download needs your approval) |
| X3 | Durable SDK step retry and replay semantics | U1.b crash rows marked INFERRED | UNVERIFIED (SDK not installed) |
| X12 | Is the EKS model alias added outside the chart (LiteLLM DB/UI)? | U2 "answer streams back" on EKS | UNVERIFIED |
| X13 | Starlette status for `HTTPException` raised in `BaseHTTPMiddleware` (401 vs 500) | U2 identity failure | UNVERIFIED |
| X14 | Agent process reuse across tasks (the `_table` cache risk) | U1 isolation | UNVERIFIED |

---

# U3. Put the two together

Context: one company runs ABCA's background coding fleet (`abca/` @ `681770d5`) and the agentic platform's chat agents (`agentic-platform/` @ `d94cc2fe`). Labels: VERIFIED, DOCUMENTED, INFERRED, PROPOSED, UNVERIFIED. Evidence: `raw/21-abca-shared-surfaces.md` and `raw/22-platform-gateway-surfaces.md`. I re-opened the key lines myself (see the end).

## U3.a What is shared and what stays separate (PROPOSED)

```
  Chat users (Cognito user JWT)                 Task sources (bgagent CLI, webhooks, Slack/Linear/Jira)
            │                                              │
 ┌──────────▼───────────┐   SEPARATE        ┌──────────────▼────────────────────────────┐
 │ Chat agent servers   │                   │ ABCA control plane + isolated runtime     │
 │ /invocations,/stream │                   │ admission, queue, DAG, TaskTable, sandbox,│
 │ session state        │                   │ git/PR, Cedar + HITL, GitHub token, egress│
 └──────────┬───────────┘                   └──────────────┬────────────────────────────┘
            │ user token                                   │ task token {user_id, team_ids, task_id, repo}
 ┌──────────▼──────────────────────────────────────────────▼─────────────────────────────┐
 │ SHARED: one identity issuer + caller-aware gateways                                    │
 │ ┌───────────────┐ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────────┐  │
 │ │ LLM gateway   │ │ Memory service   │ │ Tool gateway     │ │ Usage ledger +       │  │
 │ │ key per caller│ │ ns: user/session │ │ (MCP), authz per │ │ budgets (user, team, │  │
 │ │ quota, lanes  │ │ and repo         │ │ caller and tool  │ │ agent, task)         │  │
 │ └──────┬────────┘ └────────┬─────────┘ └────────┬─────────┘ └──────────────────────┘  │
 └────────┼───────────────────┼────────────────────┼──────────────────────────────────────┘
       Bedrock         AgentCore Memory     MCP targets (KB search, Jira, repo config)
```

| Part | Shared / separate | Why (evidence) |
|---|---|---|
| Model access | **Shared** LLM gateway; only it holds Bedrock IAM | Both already end at Bedrock. ABCA grants `InvokeModel*` to each compute role (`cdk/src/constructs/ecs-agent-cluster.ts:697-702`) and to the SessionRole (`agent-session-role.ts:238-240`). The platform gives Bedrock rights only to the LiteLLM role (`infrastructure/modules/irsa/litellm.tf:11-21`). VERIFIED |
| Cost tracking | **Shared** ledger, fed by the gateway | ABCA has the only working ledger: CLI cost `total_cost_usd` (`agent/src/runner.py:733`) rolled up per user/team (`cdk/src/handlers/budget-rollup.ts:157,166`), hard stop at submit (`shared/budgets.ts:404`). The platform has none: `disable_spend_logs: true` (`k8s/helm/charts/litellm/templates/configmap.yaml:64`; `infrastructure/modules/ecs/litellmconfig.tf:90`). VERIFIED |
| Identity issuer | **Shared** (Cognito already backs both), with a new task-scoped token | Neither side can identify a background task to a gateway today (U3.b). INFERRED |
| Long-term memory | **Shared** store and API, **separate** namespaces | Both can sit on AgentCore Memory: ABCA's `AgentMemory` construct (`cdk/src/constructs/agent-memory.ts:74-90`), and the platform's EKS default provider. ABCA keys by repo (`/{actorId}/knowledge/`, actorId `owner/repo`, `agent-memory.ts:57,81`); chat keys by JWT user (`caller_identity.py:7-21`). VERIFIED |
| Org tools (KB search, Jira, repo config) | **Shared** tool gateway | ABCA already has the pattern behind a flag: an AgentCore Gateway with IAM auth (`cdk/src/constructs/tool-gateway.ts:116-117`), `toolGateway: false` by default (`cdk/src/deployment/features.ts:54,64`). VERIFIED |
| Coding tools (Bash, Edit, repo `.mcp.json`) | **Separate**, inside the sandbox | They act on the cloned workdir and must stay under in-process Cedar hooks. INFERRED |
| Task lifecycle vs chat request | **Separate** | Hours-long durable orchestration with TaskTable state vs a request/response stream. Different failure and retry models. INFERRED |
| Runtime, egress, GitHub creds, HITL | **Separate** | They exist to contain untrusted repo code. Chat has no equivalent. INFERRED |

## U3.b What the coding agent gains from the Figure 2 gateways, and what is hard

Gains (PROPOSED, each assumes the gateway is first made caller-aware):

1. **No model credentials in the sandbox.** Today the container that runs untrusted repo code can sign Bedrock calls. The CLI is put in Bedrock mode (`runner.py:176`) and gets AWS creds from `awsCredentialExport` (`agent/managed-settings.json:2`). That helper falls back to the compute role's credentials if the tagged role fails (`agent/src/bedrock_creds_helper.py:24-27,152-162`). Behind a gateway the sandbox would hold only a narrow token. VERIFIED (today) / PROPOSED (change)
2. **Per-call cost and enforcement while a task runs.** ABCA reads cost once, at the end of the run (`runner.py:733`), and checks budgets only at submit. A gateway sees every call, so it can stop a runaway task mid-run and report fleet and chat spend in one place. VERIFIED (today) / PROPOSED
3. **One place to change models.** ABCA model ids are Bedrock inference-profile ids checked by a synth guard (raw/21 §2.1). A gateway alias would let both fleets move models together. INFERRED
4. **Tool credentials kept outside the workdir.** Registry MCP assets put `url` + `headers` or `env` into `.mcp.json` inside the cloned repo (`agent/src/registry/loader.py:85-95`). A tool gateway would hold those credentials server-side. VERIFIED (today) / PROPOSED

What is hard:

| Problem | Evidence | Label |
|---|---|---|
| **Protocol.** Claude Code speaks Bedrock with SigV4 (`runner.py:176`, `managed-settings.json:2`). The platform's LLM client uses only OpenAI-compatible `/v1/chat/completions` (`core/client/llm_gateway/litellm_gateway_client.py:51-55`). No `/v1/messages` or pass-through route is configured (`git grep "pass_through\|/v1/messages"` in `src k8s infrastructure`: no hits). The proxy image is unpinned `main-latest` (`k8s/helm/charts/litellm/values.yaml:13-15`). ABCA sets no base-URL or proxy env (`git grep ANTHROPIC_BASE_URL\|ANTHROPIC_BEDROCK_BASE_URL\|HTTPS_PROXY`: no hits). | grep + files cited | VERIFIED. Whether CLI 2.1.319 can target a gateway: UNVERIFIED (not in repo) |
| **Identity.** The memory gateway returns 403 to any non-user caller (`service/memory_gateway/api/caller_identity.py:16-20`). An ABCA task carries only `user_id` in its payload (`cdk/src/handlers/shared/orchestrator.ts:839`), not a user token, and a task can run for hours. The only LiteLLM credential is the master key: `LITELLM_KEY` (`infrastructure/modules/litellm/agent-secret.tf:19`) is built from the same random string as `LITELLM_MASTER_KEY` (`litellm-secret.tf:30`). | files cited | VERIFIED |
| **Memory shape.** ABCA memory is per repo, read by the orchestrator before the agent starts (`context-hydration.ts:1330-1331`). The platform's AgentCore provider returns `[]` without a `session_id` (`bedrock_agentcore_memory_client.py:67-69`), keeps only user/assistant text (`:88-96`, so tool calls are dropped), and swallows read errors (`:109-111`). None of this fits repo learnings. | files cited | VERIFIED |
| **Load and uptime.** A task runs up to 100 turns by default; ABCA caps 10 concurrent tasks per user (`cdk/src/stacks/agent.ts:666`). On EKS, LiteLLM is one replica (`values.yaml:9`), and every Helm upgrade restarts it (`deployment.yaml:17-18`, `timestamp: now`). That would cut in-flight streams of hours-long tasks. | files cited; 100 turns from raw/21 §2.9 | VERIFIED / INFERRED (stream loss) |
| **Bypass.** A gateway is "one door" only if the other doors close. Today the runtime's security group allows TCP 443 to any IPv4 (`cdk/src/constructs/agent-vpc.ts:219-224`). The DNS firewall is created with `observationMode: true` (`agent.ts:569-573`), so domains not on the list are ALERT (logged), not BLOCK (`cdk/src/constructs/dns-firewall.ts:102,134`). The compute roles keep `InvokeModel`. | files cited | VERIFIED |

Note: the DNS firewall at `agent.ts:569-573` is created only when no network is supplied (`if (!props.network)`). With a custom network, this stack creates no DNS firewall at all. VERIFIED

## U3.c The two biggest risks of sharing

**Risk 1. Cross-trust-domain access: the sandbox gets a key to shared services.**
- *Why it is the biggest:* the coding agent runs untrusted repo content with `permission_mode="bypassPermissions"` (`runner.py:598`) and open 443 egress (above). Chat users' data would now sit behind the same gateways. Today those gateways cannot tell callers apart: one master key (`agent-secret.tf:19`), an MCP server with no auth check (`mcp_server/bedrock_kb_mcp_server/server.py`, no auth code in 1-114), and a retrieval route that never reads the caller (`retrieve_controller.py:8-11`). VERIFIED
- *Concrete failure:* a prompt-injected issue makes the agent read the gateway credential from its environment. It then queries memory or the knowledge base outside its scope, or sends the key to an outside host (allowed, because the DNS firewall only logs). If that credential is the LiteLLM master key, it is a proxy admin credential. INFERRED (master-key admin rights are LiteLLM behaviour, UNVERIFIED here)
- *Mitigation (PROPOSED):* the orchestrator mints a short-lived token per task with audience set to the gateways and claims `{user_id, team_ids, task_id, repo}`. Gateways authorize by namespace: a task may read `repo:<its repo>` and `user:<its submitter>`, never other users' chat sessions. Never put the master key in a sandbox. Remove `InvokeModel` from compute roles and switch the DNS firewall to BLOCK. Test: a task token calling `get-memories` for another user gets 403.

**Risk 2. One shared capacity and cost pool: the fleet starves chat, and spend goes unattributed.**
- *Why it is the biggest:* both fleets would share one Bedrock quota and one proxy. One side is latency-sensitive (chat, client timeout 30 s per raw/14 F13). The other is bulk (about 100 turns per task, 10 concurrent per user, no system-wide cap). The proxy has no per-caller keys, rpm/tpm limits or spend logs (`configmap.yaml:59-66`). VERIFIED
- *Concrete failure:* a burst of tasks (for example sub-issues released together) saturates Bedrock throughput. Chat requests get throttled or time out, and the bill is one unlabelled total. ABCA's own budget sees fleet cost only when a task ends (`budget-rollup.ts:166`), so it cannot stop the burst. INFERRED
- *Mitigation (PROPOSED):* a virtual key per caller class, with rpm/tpm limits and budgets. A reserved lane, or separate inference profiles, so chat is served first and the fleet is capped. A ledger keyed by `task_id`/`user_id`/`team_id` that feeds ABCA's existing BudgetTable. A system-wide task cap at ABCA admission. Test: load the fleet lane to its limit and assert chat p95 latency and error rate stay within target.

## U3 claims I checked in the source (at the pinned commits)

| Claim | File:line | Held? |
|---|---|---|
| Agent LiteLLM key = master key | `agentic-platform/infrastructure/modules/litellm/agent-secret.tf:17-19`; `litellm-secret.tf:9-12,30` | Yes |
| Spend logs off (EKS, ECS) | `k8s/helm/charts/litellm/templates/configmap.yaml:64`; `infrastructure/modules/ecs/litellmconfig.tf:90` | Yes |
| Client sends static key, ignores context token | `src/agentic_platform/core/client/llm_gateway/litellm_gateway_client.py:18,33-41,51-55` | Yes |
| Memory gateway user-only (403 otherwise) | `src/agentic_platform/service/memory_gateway/api/caller_identity.py:7-21`; `server.py:22` | Yes |
| KB MCP server: no auth, stdio default, errors as text | `src/agentic_platform/mcp_server/bedrock_kb_mcp_server/server.py:1-114` (lines 92-94, 112); `Dockerfile:39` | Yes |
| AgentCore memory provider drops non-text, needs session_id, swallows errors | `bedrock_agentcore_memory_client.py:60-111` | Yes |
| M2M token 24 h | `infrastructure/modules/cognito/user_pool_clients.tf:31` | Yes |
| LiteLLM 1 replica, unpinned image, restart on upgrade; Bedrock IAM on proxy role | `k8s/helm/charts/litellm/values.yaml:9,13-15`; `templates/deployment.yaml:17-18`; `infrastructure/modules/irsa/litellm.tf:11-21` | Yes |
| ABCA Bedrock direct, per-call metadata header, creds helper | `abca/agent/src/runner.py:164-168,176,183-185`; `agent/managed-settings.json:2`; `agent/src/bedrock_creds_helper.py:24-27,60,115,152-162` | Yes |
| ABCA memory = AgentCore Memory, repo-keyed, compute-role client | `cdk/src/constructs/agent-memory.ts:56-90`; `agent/src/memory.py:33-44`; `agent/src/aws_session.py:428-439`; `cdk/src/handlers/shared/context-hydration.ts:1330-1331` | Yes |
| DNS firewall logged-not-blocked | `cdk/src/stacks/agent.ts:569-573`; `cdk/src/constructs/dns-firewall.ts:102,134` | Yes. It applies only when `props.network` is unset |
| SG egress 443 to any IPv4 | `cdk/src/constructs/agent-vpc.ts:219-224` | Yes |
| Tool gateway IAM-only, off by default; repo-config tool has no caller check | `cdk/src/constructs/tool-gateway.ts:116-117`; `cdk/src/deployment/features.ts:54,64`; `agent/src/gateway_tools.py:82-129`; `cdk/src/handlers/tool-repo-config.ts:122-143` | Yes |
| SessionRole/compute InvokeModel; cost capture and rollup; concurrency 10 | `agent-session-role.ts:228-240`; `ecs-agent-cluster.ts:697-702`; `runner.py:733`; `budget-rollup.ts:157,166`; `budgets.ts:404`; `agent.ts:666` | Yes |
| Account-level invocation logging owned by ABCA | `cdk/src/stacks/agent.ts:2309-2330` | Yes |
| Payload carries `user_id` (not a token) | `orchestrator.ts:839` | Yes for the field. "No token anywhere in the payload" is from raw/21 (`:829-918`); I did not re-read the whole block |

No claim in raw/21 or raw/22 that I checked was wrong. One refinement: the DNS firewall `observationMode: true` applies only on the default network path (`agent.ts:567`). Not re-opened, taken from notes: `max_turns` default 100 (`validation.ts:34`) and the Strands 30 s timeout (`agentic_chat_agent.py:39`).

---

## What I verified myself (Update 1)

- **U1 and U2.** I followed each request through the code at the pinned commits, step by step: where it comes in, how the user is checked, where state is saved, how the work is run, the model and tool calls, and what goes back. My notes with file and line numbers are in `notes/raw/11–14`.
- **One mistake I caught.** At first I wrote that the DNS firewall blocks the agent's internet access. When I opened the code, it is created with `observationMode: true` (`cdk/src/stacks/agent.ts:569-573`). That means it only logs traffic and does not block it. I fixed §1.5.
- **U3.** I opened the source again for the 16 claims my answer depends on. The table above lists them. All 16 held. Two small facts I took from my notes and did not open again: the `max_turns` default and the 30 s client timeout.
- **What I could not check.** I did not deploy anything. So how it behaves at runtime, for example Bedrock routing or the X-Ray export, is my reading of the code and config, not something I saw running.
