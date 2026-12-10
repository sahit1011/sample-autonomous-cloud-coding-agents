# Stage 1: repository onboarding

| Repo | Commit studied | State |
|---|---|---|
| `abca/` | `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (main) | clean, unmodified |
| `agentic-platform/` | `d94cc2fe58f530e47a1c51e032fa30f269690198` (pinned, detached) | clean, unmodified |

## How this was produced

1. Two independent subagents read one repo each (read-only, evidence-labelled). Their full claim tables are
   the raw evidence base:
   - `submission/notes/raw/01-abca-subagent-report.md` (ABCA, ~120 claims)
   - `submission/notes/raw/02-agentic-platform-subagent-report.md` (platform, ~110 claims)
2. I then re-read the source behind the claims that later answers depend on most.

Labels used below:
- **VERIFIED★**: re-read by me in this session, at the cited lines.
- **VERIFIED**: read by a subagent at the cited lines; not re-read by me.
- **DOCUMENTED**: docs only.
- **INFERRED**: conclusion drawn from cited evidence.
- **UNVERIFIED**: not confirmed.

Every VERIFIED★ claim I re-checked held. I found no subagent claim that was wrong.

---

## 1. ABCA component map

```
 bgagent CLI ──POST /v1/tasks (Cognito IdToken)──▶ API GW ─▶ CreateTaskFn ─▶ createTaskCore ──PutItem SUBMITTED──▶ TaskTable (DDB)
 Linear/Jira/Slack/GitHub webhooks ─(HMAC)─▶ *-webhook ─▶ *-processor ─▶ createTaskCore ┘           │
                                                    Lambda Invoke (Event, fire-and-forget)        │ stream
                                                                     ▼                            ▼
                                     Orchestrator (Lambda Durable Function)         OrchestrationReconciler (DAG release)
              load-task → load-blueprint → admission-control → pre-flight → hydrate-context
              → start-session → waitForCondition(poll TaskTable) → finalize
                                                                     │ ComputeStrategy.startSession
                                   ┌──────────────────────────────────┼─────────────────────────────┐
                           AgentCore Runtime                     ECS Fargate                    Lambda MicroVM
                           POST /invocations              run_task_from_payload               POST <hook>/run
                                   └────────────────▶ agent/src/pipeline.py run_task ◀───────────────┘
                       setup_repo (gh clone, branch) → Claude Agent SDK on Bedrock (Cedar hooks, max_turns, max_budget_usd)
                       → build/lint gate → commit/push → gh pr create → write_terminal(COMPLETED|FAILED) ─▶ TaskTable
                       heartbeat every 45 s ─▶ TaskTable;  _ProgressWriter ─▶ TaskEventsTable ─stream─▶ FanOut (Slack/GitHub)
 Scheduled sweeps: admission-queue pickup (1 min), stranded tasks (5 min), stranded orchestrations (10 min), concurrency drift (15 min), PR-outcome sweep (1 h)
```

| # | Item | Finding | Evidence | Label |
|---|---|---|---|---|
| 1 | Components | 5 Yarn/uv packages + IaC: `cdk/` (CDK app + all Lambda handlers), `agent/` (Python runtime), `cli/` (`bgagent`), `web/` (React console), `docs/` (Astro). Plus `integrations/jira-forge-app`, `contracts/` (cross-language fixtures). | `package.json:10-15`; `agent/pyproject.toml:2`; `mise.toml:43-44` | VERIFIED |
| 2 | Runtime boundaries | API handlers = Node 24 arm64 Lambdas. Orchestrator = Durable Lambda (60 s/invocation, 9 h execution). Agent = Python container on one of 3 substrates chosen per repo blueprint (`agentcore` / `ecs` / `lambda-microvm`). Claude runs inside the agent via Claude Agent SDK against Bedrock. | `task-orchestrator.ts:449-459`; `compute-strategy.ts` `resolveComputeStrategy`; `runner.py:176,589-606` | VERIFIED |
| 3 | Entry points | CLI `cli/src/bin/bgagent.ts`; REST `create-task.ts:31` `handler`; orchestrator `orchestrate-task.ts:84` `durableHandler`; agent `server.py:748` `/invocations`, `pipeline.py:2053` `run_task_from_payload` (ECS), `pipeline.py:2119` `main` (local). | as cited | VERIFIED |
| 4 | API & events | REST `/v1/tasks` (+ `/events`, `/replay`, `/trace`, `/approve`, `/deny`, `/nudge`…). Event bus = DynamoDB Streams on TaskTable (→ DAG reconciler) and TaskEventsTable (→ fan-out). | `task-api.ts:933-952`; `task-table.ts:142`; `task-events-table.ts:94` | VERIFIED |
| 5 | Persistence | DynamoDB: TaskTable (state, TTL, PITR), TaskEventsTable (append-only ULID events), UserConcurrencyTable, OrchestrationTable (DAG), approvals/budget/repo-config tables. S3 (traces, attachments, payloads). AgentCore Memory (cross-task memory). Durable-execution checkpoints are managed by AWS, not a repo table. | `task-table.ts:122-150`; `agent.ts:341-365`; `orchestrate-task.ts` steps | VERIFIED |
| 6 | Queues & scheduling | **No SQS work queue.** Submit → orchestrator is an async Lambda invoke; if the invoke fails, the error is only logged and the task stays SUBMITTED. Over-cap tasks are parked as status `QUEUED` in TaskTable and picked up FIFO by a 1-min sweep; QUEUED > 24 h → FAILED. SQS is used only as DLQs for stream consumers. | `create-task-core.ts:878-896`; `orchestrator.ts:1303` `queueTask`; `reconcile-admission-queue.ts:78-81,138` | VERIFIED★ |
| 7 | Execution lifecycle | 11 statuses; terminal = COMPLETED, FAILED, CANCELLED, TIMED_OUT. **The agent, not the orchestrator, decides COMPLETED vs FAILED** and writes it with a conditional update allowing RUNNING/HYDRATING/FINALIZING/AWAITING_APPROVAL → terminal. `VALID_TRANSITIONS` (which forbids RUNNING→COMPLETED) is enforced only in the orchestrator's `transitionTask`, so the agent's direct write bypasses it. FINALIZING is never written ("currently unreachable", per the code's own comment). | `task-status.ts:49-61,86-91,126-162`; `task_state.py:221,340`; `orchestrator.ts:228,1107` | VERIFIED★ |
| 8 | Git & PR | Agent clones with `gh repo clone`, branches from `origin/<base_branch>`, merges predecessor branches for diamond DAGs, pushes, then `gh pr create --base default_branch`. GitHub token comes from Secrets Manager. Hourly sweep records PR outcome. | `repo.py:718,813-864`; `post_hooks.py:822-834`; `config.py:45-67`; `pr-outcome-sweep.ts:120` | VERIFIED★ (PR call) / VERIFIED |
| 9 | AuthN/AuthZ | `/tasks*` = Cognito authorizer; handlers enforce `record.user_id === caller`. Webhooks = HMAC signatures. Agent assumes a role tagged with user/repo/task; DynamoDB access restricted by `dynamodb:LeadingKeys = ${aws:PrincipalTag/task_id}`, S3 by user/task prefixes. Cedar policies gate tool calls; Claude runs with `permission_mode="bypassPermissions"` (Cedar hooks + disallowed tools are the gate). VPC + DNS firewall. | `task-api.ts:593-607`; `get-task.ts:145`; `agent-session-role.ts:172-180`; `runner.py:598-603` | VERIFIED★ (role, runner) / VERIFIED |
| 10 | Observability & recovery | Progress events → TaskEventsTable; `bgagent watch` polls `GET /tasks/{id}/events` at 500 ms, backing off 1/2/5 s; `replay` = read-only bundle (record + events), no re-execution. OTel spans (ADOT) with task/user/repo attrs. Heartbeat 45 s; stale after 240 s past a 120 s grace, "missing" after 360 s (AgentCore & MicroVM only; ECS uses DescribeTasks). Sweeps: stranded tasks, stranded orchestrations, concurrency drift. | `watch.ts:38-40`; `server.py:226-232`; `agent-heartbeat.ts:22-35`; `get-task-replay.ts` | VERIFIED★ (watch, heartbeat) / VERIFIED |

### Resolved Stage 0 questions (ABCA)

| ID | Resolution | Evidence | Label |
|---|---|---|---|
| A6 | **Partly true.** Sub-issues are released in *dependency* order, not list order. Edges come from Linear/Jira "blocks" relations. A blocked child is released only when **all** predecessors reached `COMPLETED` with `build_passed !== false`. Merge is **not** required. Failure, cancel or timeout of a predecessor marks every dependent `skipped`. Roots and unrelated children start in parallel, capped by free concurrency slots. A `released` mark prevents double release within a batch. Dependents branch from the predecessor's branch. `declarativeGraphSource` (DAG for any task) exists but has **no caller**, and `bgagent submit` has no dependency option. | `orchestration-reconcile.ts:84-86,104-136`; `orchestration-base-branch.ts:73-93`; `orchestration-graph-source.ts:121` (grep: no call sites) | VERIFIED★ |
| A7 | **COMPLETED exists.** See item 7 above for the transition gap. | `task-status.ts:57` | VERIFIED★ |
| A8 | **"The CLI" = `bgagent`** (`@abca/cli`). `bgagent submit --repo o/r --task "…"` calls `ApiClient.createTask`, which sends `POST {api_url}/tasks` with an optional `Idempotency-Key`. | `cli/src/commands/submit.ts:66-247`; `api-client.ts:202-210` | VERIFIED |

---

## 2. Agentic platform component map

```
Client ──ALB (internal) /api/agentic-chat/*──▶ agentic_chat FastAPI (server.py)
   middleware: CORS(*) → PathTransform → AuthMiddleware (Cognito JWKS, RS256, no aud) → RequestContext(contextvars)
   server.invoke/stream ─▶ controller (module-level singleton agent) ─▶ StrandsAgenticChatAgent
        ├─ OpenAI-compatible HTTP, Bearer LITELLM_KEY (shared master key) ─▶ LiteLLM proxy (3rd-party image) ─IRSA─▶ Bedrock
        ├─ strands_tools.calculator (in-process)
        ✗  no call to memory gateway, retrieval gateway or any MCP server

 memory_gateway FastAPI   (no in-repo caller)  ─▶ Postgres/pgvector  or  AgentCore Memory (EKS default)
                                               └▶ LiteLLM (summarise + embed on create_memory)
 retrieval_gateway FastAPI ─IRSA─▶ Bedrock KB   (client/server payload mismatch)
 bedrock_kb_mcp_server (FastMCP, 1 tool, no auth, stdio default) ─same IRSA─▶ Bedrock KB
 other agents: agentic_rag (boto3 → KB directly), langgraph_chat (LLMGatewayClient), jira_agent (Bedrock direct + MCP stdio), strands_glue_athena (Bedrock direct)
 OTel collectors deployed on cluster; app-side telemetry not wired.
```

| # | Item | Finding | Evidence | Label |
|---|---|---|---|---|
| 1 | Layers | Server (routes) → controller (pass-through, owns one module-level agent) → agent class (framework wiring). Shared `core/` library copied into every image. Docs say business logic lives in controllers; for agentic_chat there is none. | `server.py:26-34`; `agentic_chat_controller.py:12-26`; `agentic_chat_agent.py:21-86` | VERIFIED★ |
| 2 | HTTP entry points | `POST /invocations` (+ `/invoke`), `POST /stream` (SSE), `GET /health` (+ `/ping`). Gateways: memory `POST /get-session-context`, `/upsert-session-context`, `/get-memories`, `/create-memory`; retrieval `POST /retrieve`. | `agentic_chat/server.py:26-81`; `memory_gateway/server.py:24-49`; `retrieval_gateway/server.py:12` | VERIFIED★ |
| 3 | Auth & middleware | One shared stack per service: RequestContext, AuthMiddleware (skipped when `ENVIRONMENT=agentcore`; mock user `test-user-123` when `local`), PathTransform, CORS `*`. JWT verified **in every service**, not at the ALB. RS256 via Cognito JWKS, `verify_aud: False`. Claims are mapped by `client_id` to user vs M2M service identity. Raw token and identity are stored in contextvars. | `configure_middleware.py:23-41`; `token_verifier.py:34-39`; `token_auth_converter.py:45-53`; `request_context_middleware.py:38-49` | VERIFIED★ (stack, verifier) / VERIFIED |
| 4 | Controllers | agentic_chat controller: no logic. langgraph_chat controller: memory retrieval and append are `TODO`, history is `''`. Memory-gateway controllers overwrite `user_id` with the JWT caller (`get_caller_user_id`). | `agentic_chat_controller.py:16-26`; `langgraph_chat/chat_controller.py:30-31,56`; `caller_identity.py:7-21` | VERIFIED★ |
| 5 | Agent framework | Strands `Agent(model=OpenAIModel(...LiteLLM /v1...), tools=[calculator])`, model `anthropic.claude-sonnet-4-20250514-v1:0`. **Only the current message text** is passed (`self.agent(text)` / `stream_async(text)`): no history, no session id, no system prompt (`AgenticChatPrompt` is unused). The agent instance is a process-wide singleton. | `agentic_chat_agent.py:34-46,51-52,71`; `model_config.py:15` | VERIFIED★ |
| 5a | Cross-user state | A singleton Strands `Agent` most likely accumulates `messages` across **all** callers (cross-user leak; also why "yesterday" might partially "work" on one pod by accident). | Strands semantics; package not installed locally (lock pins 1.23.0) | INFERRED / UNVERIFIED |
| 6 | LLM gateway | Third-party LiteLLM proxy (config only in repo). `LLMGatewayClient` facade always routes to `LiteLLMGatewayClient`. Auth = static `LITELLM_KEY`, which on EKS is derived from the LiteLLM **master key**; the user JWT is not forwarded. Only the LiteLLM pod holds Bedrock IAM. Not the only door: jira_agent and glue_athena call Bedrock directly. | `llm_gateway_client.py:12-28`; `litellm_gateway_client.py` `_get_headers`; `agent-secret.tf:15-19`; `irsa/litellm.tf` | VERIFIED★ (client) / VERIFIED |
| 7 | Memory gateway | Service exists, scoped per JWT user, owner-guarded upsert. Two backends via `MEMORY_PROVIDER`; EKS default `bedrock_agentcore`. **`MemoryGatewayClient` has zero code callers**, so no agent reads or writes history through it. | `memory_gateway_client.py:17-77` (grep: no callers); `caller_identity.py:7-21`; `memory-gateway-values.yaml:55` | VERIFIED★ |
| 8 | Retrieval & MCP | Retrieval gateway wraps Bedrock KB `retrieve` with no per-user authorization. Client posts a bare `VectorSearchRequest` but the server expects `RetrieveRequest{vectorsearch_request}`, so they are incompatible. `retrieval_tool.py:17` calls a non-existent `.search`. One runtime MCP server (`bedrock_kb_mcp_server`: one KB tool, no auth, stdio by default, shares the retrieval IRSA role). The only MCP client is jira_agent, via a stdio subprocess. | `retrieval_gateway_client.py:23-32`; `retrieval_gateway/server.py:12-13`; `api_models.py:96-102`; `retrieval_tool.py:17` | VERIFIED★ |
| 9 | Streaming | SSE `event: <type>\ndata: <json>`; Strands events converted to platform `StreamEvent`s. Errors are sent in-band as `error` events (HTTP 200). Final assistant message is not persisted. | `server.py:36-69`; `strands_converter.py:89-163` | VERIFIED★ (server) / VERIFIED |
| 10 | Observability | OTel provider exists but **nothing wires it**. `TelemetryMiddleware` and `configure_facade` have no callers. The facade calls `provider.setup_tracing()`, which exists nowhere (the provider has a private `_setup_tracing`). Image runs plain `uvicorn` (no auto-instrumentation). No `traceparent` on outbound calls. Collectors (OTLP → X-Ray) are deployed. Logging is DEBUG stdlib with no correlation id. | grep (no callers); `observability_facade.py:28`; `otel_provider.py:59,66`; `collector-traces.yaml` | VERIFIED★ (wiring) / VERIFIED |
| 11 | Tenancy & authz | **No tenant/org concept** in runtime code. Only data-level authz = memory gateway per-user scoping. Groups are parsed, never enforced. All agents share one LiteLLM key, so there is no per-user/per-agent attribution or quota. `session_id` is client-supplied and not bound to the user in agentic_chat. EKS agent IRSA role can only read its secret; the AgentCore runtime role grants Bedrock invoke + KB retrieve. | `irsa/agent.tf:29-57`; `agentcore/main.tf:164-187`; grep `tenant` | VERIFIED★ (IAM) / VERIFIED |

### Figure 2 vs code (preliminary; full trace in Stage 2)

| Figure 2 element | Status |
|---|---|
| Agent server, FastAPI, `/invocations` | Exists. Streaming uses a separate `/stream`. |
| JWT | Validated in every service. Skipped under AgentCore; mock user in local mode. Not forwarded to LiteLLM. |
| Agent → LLM gateway | Exists, authenticated with the shared master key. Not the only route to models. |
| Agent → Memory gateway | **No call exists.** |
| Memory gateway → Session store | Exists. Two backends; the EKS default is AgentCore Memory. |
| Agent → Retrieval gateway | **No call exists from agentic_chat.** The client is broken. |
| Agent → Tool servers (MCP) | **No call exists from agentic_chat.** One KB-search MCP server exists, with no lookup or action tools. |
| Not drawn | Memory gateway → LiteLLM (summarise and embed). OTel collectors exist but receive nothing from the app. |

---

## 3. Technology inventory

| Concern | ABCA | Agentic platform |
|---|---|---|
| Languages | TypeScript (CDK, Lambdas, CLI, web), Python 3.13 (agent) | Python 3.12.8 |
| Toolchain / runner | mise (`mise.toml`, per-package mise files); **no Makefile** | Makefile; uv; **no mise.toml** |
| Package managers | Yarn 1 workspaces, uv (agent), npm (Forge app) | uv workspace (`uv.lock`); per-image `requirements.txt` |
| Agent framework | Claude Agent SDK 0.2.179 + Claude Code CLI 2.1.319 on Bedrock | Strands 1.23.0 (lock) / `>=0.1.6` (image), LangGraph 0.3.25 |
| Model access | Bedrock directly (`CLAUDE_CODE_USE_BEDROCK=1`) | LiteLLM proxy 1.80.0 (lock) → Bedrock |
| Web/API | API Gateway REST + Lambda; FastAPI 0.162.4 inside agent | FastAPI 0.115.12 + uvicorn |
| Orchestration | Lambda Durable Functions (`@aws/durable-execution-sdk-js` ^3) | none (synchronous request/response) |
| State | DynamoDB (+ Streams, TTL, PITR), S3, AgentCore Memory | Aurora Postgres + pgvector (SQLAlchemy, Alembic) or AgentCore Memory; Redis (LiteLLM only) |
| Policy | Cedar (`cedar-wasm` 4.12.0 / `cedarpy` 4.12.2) | none |
| Identity | Cognito, STS session tags | Cognito JWT (PyJWT), IRSA |
| Tools | Claude Code tools + MCP via SDK, gated by Cedar hooks | MCP SDK 1.26.0 (FastMCP), `strands_tools` |
| IaC | AWS CDK (aws-cdk-lib ^2.276), cdk-nag | Terraform (aws + awscc), Helm, External Secrets, OTel Operator |
| Compute | AgentCore Runtime, ECS Fargate, Lambda MicroVMs | EKS (Helm) or AgentCore Runtime |
| Observability | ADOT/OTel spans, CloudWatch dashboard/alarms, TaskEvents, S3 trajectory | OTel collectors → X-Ray (app side not wired) |
| Tests | Jest 30, pytest 9.2 (coverage floor 89), Vitest, emulator tier | pytest + pytest-asyncio |
| Gates | ruff, ty, vulture, bandit, ESLint, knip, gitleaks, semgrep, osv-scanner, grype, zizmor, trivy | ruff, gitleaks (Makefile); checkov/bandit documented |

Declaration lines: raw reports §5.

---

## 4. Important source-file index (for the selected questions)

| Repo | Path | Why | Key symbols (lines) |
|---|---|---|---|
| ABCA | `cli/src/commands/submit.ts`, `cli/src/api-client.ts` | U1 entry | `makeSubmitCommand` 66-247; `createTask` 202-210 |
| ABCA | `cdk/src/handlers/create-task.ts`, `cdk/src/handlers/shared/create-task-core.ts` | U1 admission before compute | `handler` 31; `createTaskCore` 141, idempotency 397-455, budget 457-516, guardrail 523, PutItem 828, invoke 878 |
| ABCA | `cdk/src/handlers/orchestrate-task.ts` | U1 stages | `durableHandler` 84-592 |
| ABCA | `cdk/src/handlers/shared/orchestrator.ts` | U1/E1 lifecycle | `admissionControl` 191, `transitionTask` 221, `pollTaskStatus` 957, `finalizeTaskOutcome` 1094, `queueTask` 1303 |
| ABCA | `cdk/src/constructs/task-status.ts` | U1/E1/J1 states | 49-162 |
| ABCA | `agent/src/pipeline.py`, `agent/src/task_state.py` | U1 agent stages, terminal write | `run_task` 1060; `_resolve_overall_task_status` 699; `write_terminal` 221/340 |
| ABCA | `agent/src/repo.py`, `agent/src/post_hooks.py` | U1/E1 branch & PR | `setup_repo` 664 (813-864); `ensure_pr` 658 (822-834) |
| ABCA | `agent/src/runner.py`, `agent/src/aws_session.py`, `cdk/src/constructs/agent-session-role.ts` | U1 limits, isolation | options 589-606; scoped session 125-233; role 172-222 |
| ABCA | `cdk/src/handlers/shared/orchestration-{reconcile,release,base-branch,graph-source,discovery,store}.ts`, `orchestration-reconciler.ts` | E1/J1 existing DAG | `computeReconcilePlan` 104; `releaseReadyChildren` 673; `selectBaseBranch` 73; `declarativeGraphSource` 121 |
| ABCA | `agent/src/progress_writer.py`, `cli/src/commands/{watch,replay}.ts`, `cdk/src/handlers/get-task-replay.ts`, `agent/src/observability.py` | P2 | `_ProgressWriter` 360; poll 38-40 |
| Platform | `src/agentic_platform/agent/agentic_chat/{server.py, controller/…, agent/…, streaming/…}` | U2 path | see §2 |
| Platform | `src/agentic_platform/core/middleware/{configure_middleware.py, auth/*.py, request_context_middleware.py}`, `core/context/request_context.py` | U2 identity | 12-43; `validate_token` 28-52 |
| Platform | `src/agentic_platform/core/client/{llm_gateway,memory_gateway,retrieval_gateway}/*` | U2/U3 gateways | `_get_headers`; `MemoryGatewayClient` 17-77; `retrieve` 23 |
| Platform | `src/agentic_platform/service/memory_gateway/**` | U2 history store | `caller_identity` 7-21; `pg_memory_client` 78-157 |
| Platform | `src/agentic_platform/mcp_server/bedrock_kb_mcp_server/server.py`, `agent/jira_agent/jira_agent.py` | E6 template | `_register_tools` 41-94; `MCPClient` 37-61 |
| Platform | `src/agentic_platform/core/observability/*`, `core/middleware/telemetry_middleware.py`, `k8s/helm/charts/otel/*` | P2 | facade 28; provider 59-66 |
| Platform | `infrastructure/modules/{irsa/*.tf, litellm/agent-secret.tf, agentcore/main.tf}` | U2.c credentials | `agent.tf:29-57`; `agentcore/main.tf:164-187` |

---

## 5. External dependencies

| Dependency | ABCA | Agentic platform |
|---|---|---|
| Amazon Bedrock | Agent compute role (Claude via SDK); Guardrails at submit/hydration | LiteLLM pod IRSA; direct in jira/glue agents and AgentCore runtime role |
| Cognito | `/tasks*` authorizer; CLI IdToken | JWT verification in every service |
| GitHub | `gh`/git/REST; token from Secrets Manager (`GITHUB_TOKEN_SECRET_ARN`, per-repo override); webhook HMAC | — |
| Linear / Jira / Slack | Webhooks (HMAC secrets by ARN), OAuth tokens; sub-issue DAG source | — |
| AgentCore | Runtime (compute), Memory (cross-task), Identity | Runtime (alt. deploy path), Memory (EKS-default session store) |
| Datastores | DynamoDB, S3 | Aurora Postgres + pgvector (IAM auth), Redis (LiteLLM), Bedrock KB |
| Observability | CloudWatch, X-Ray via ADOT | OTel collectors → X-Ray/CloudWatch |
| Secrets | Secrets Manager | Secrets Manager via External Secrets |

Auth details by variable name: raw reports §7.

---

## 6. Architectural uncertainties

| # | Repo | Uncertainty | Why it matters | How to resolve |
|---|---|---|---|---|
| X1 | Platform | Does the singleton Strands `Agent` keep `messages` across requests and users? | Core to U2 ("what we discussed yesterday") and a cross-user leak | Read strands-agents 1.23.0 `Agent.__call__` source (needs a read-only download of the package; ask before fetching) |
| X2 | ABCA | `gh pr create --base default_branch` for a stacked child: is `default_branch` the predecessor branch or `main`? | E1: does B's PR target A's branch? | Read `post_hooks.ensure_pr` 658-843 and how `default_branch` is derived for orchestration children |
| X3 | ABCA | Durable-execution replay semantics after an orchestrator crash mid-step | U1 "crashes halfway" | ORCHESTRATOR.md:363-369 + SDK docs in `node_modules` (if installed; currently not) |
| X4 | ABCA | Whether the hourly PR-outcome sweep feeds back into task/DAG state (merged vs open) | E1/J1 "what finished means" | Read `sweep-pr-outcomes.ts`, `shared/pr-outcome.ts` |
| X5 | ABCA | `orchestration-store.ts` internals, `withIntegrationNode` semantics | E1 extension point | Read both |
| X6 | ABCA | Budget admission (`shared/budgets.ts`), Cedar rule set (`agent/policies/*.cedar`), `preflight.ts`, `context-hydration.ts` | U1.a/U1.c limits | Read |
| X7 | Platform | HTTP status when `AuthMiddleware` raises inside `BaseHTTPMiddleware` (401 vs 500); unknown `client_id` → likely 500 | U2 identity edge cases | Starlette source (not installed) |
| X8 | Platform | Is `ENVIRONMENT=agentcore` actually set on AgentCore deployments? Is a JWT authorizer configured (default null)? | U2.b, U3 security | Read `platform-agentcore` stack, deploy scripts |
| X9 | Platform | How `bedrock_kb_mcp_server` is exposed on EKS (stdio default vs HTTP) | E6 transport and discovery | Read `k8s/helm/charts/mcp-server/*`, `deploy/deploy-mcp-server.sh` |
| X10 | Platform | LiteLLM virtual keys / budgets support in the deployed chart | U3 cost tracking, E6/J2 key handling | Read `k8s/helm/charts/litellm/*` |
| X11 | Both | Docs contradict code in many places (ABCA: 9 conflicts; platform: 19) | "Depth: you followed the code, not only the README" | Already catalogued: raw reports §8. Cite code, not docs. |

---

## 7. Next files to inspect in detail (by question)

| Question | Files |
|---|---|
| U1 | `cli/src/commands/submit.ts`, `cli/src/auth.ts`, `cdk/src/handlers/shared/{create-task-core,workflows,validation,budgets,preflight,context-hydration,repo-config}.ts`, `orchestrate-task.ts`, `shared/orchestrator.ts`, `strategies/agentcore-strategy.ts`, `agent/src/{server,pipeline,repo,runner,hooks,policy,post_hooks,task_state}.py`, `reconcile-stranded-tasks.ts`, `docs/decisions/ADR-010-error-recovery.md` |
| U2 | `agentic_chat/*`, `core/middleware/auth/*`, `request_context_middleware.py`, `litellm_gateway_client.py`, `litellm_config.yaml`, `memory_gateway/**` (as the unused path), `infrastructure/modules/{irsa,litellm,agentcore}`, strands-agents `Agent` source (X1) |
| U3 | U1 + U2 sets, plus `agent/src/runner.py` model wiring vs LiteLLM config |
| E1 / J1 | `orchestration-{store,release,reconcile,base-branch,discovery,dag,graph-source,integration-node,restack}.ts`, `orchestration-reconciler.ts`, `reconcile-stranded-orchestrations.ts`, `create-task-core.ts` (task record shape), `shared/types.ts`, `post_hooks.ensure_pr`, `sweep-pr-outcomes.ts`, `docs/decisions/ADR-001-stacked-pull-requests.md`, `docs/design/SURFACE_AGNOSTIC_ORCHESTRATION.md`, tests in `cdk/test/handlers/shared/orchestration-*.test.ts` |
| E6 / J2 | `mcp_server/bedrock_kb_mcp_server/*`, `k8s/helm/charts/mcp-server/*`, `bedrock-kb-mcp-server-values.yaml`, `jira_agent/jira_agent.py`, `core/converter/mcp_converters.py`, `irsa/retrieval_gateway.tf`, `auth/token_auth_converter.py` (M2M vs user identity); ABCA's MCP wiring in `runner.py` (for the coding-agent note) |
| P2 | Platform: `core/observability/*`, `telemetry_middleware.py`, `otel` chart, `agentic_chat/Dockerfile`. ABCA: `progress_writer.py`, `observability.py`, `telemetry.py`, `get-task-events.ts`, `get-task-replay.ts`, `get-trace-url.ts`, `cli/src/commands/{watch,events,status,replay,trace}.ts`, `task-dashboard.ts`, `docs/design/OBSERVABILITY.md` |
