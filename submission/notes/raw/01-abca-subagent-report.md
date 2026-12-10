# ABCA — Stage 1 Part A onboarding report (subagent, raw)

## 1. Header

| Field | Value |
|---|---|
| Repo | `/Users/sahit2112/physarum_ai/abca` (ABCA, "Autonomous Background Coding Agents on AWS") |
| Commit | `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (branch `main`); `git status --short` empty before and after (read-only respected) |
| Date of analysis | 2026-12-09 |
| Method | Direct source reading (`sed`/`grep`/`cat`). Code-graph tools not used; every claim below comes from lines read in this session. |
| Labels | **VERIFIED** = I read the code/test/config lines. **DOCUMENTED** = only in docs/AGENTS.md. **INFERRED** = my conclusion from cited evidence. **UNVERIFIED** = not confirmed. |

**Root Makefile: NOT FOUND.** `ls Makefile makefile` → "No such file or directory". The task runner is mise: root `mise.toml` + per-package `agent/mise.toml`, `cdk/mise.toml`, `cli/mise.toml`, `web/mise.toml`, `docs/mise.toml` (`mise.toml:43-44` `config_roots = ["cdk","agent","cli","docs","web"]`).

**Files read in full (or every relevant function in full)**
- `AGENTS.md`, `agent/AGENTS.md`, `cdk/AGENTS.md`, `cli/AGENTS.md`
- `docs/design/ARCHITECTURE.md`, `docs/design/ORCHESTRATOR.md`
- `mise.toml`, `agent/mise.toml`
- `cdk/src/constructs/task-status.ts`
- `cdk/src/handlers/orchestrate-task.ts`
- `cdk/src/handlers/shared/orchestrator.ts` (lines 100-1421: all lifecycle functions)
- `cdk/src/handlers/create-task.ts`; `cdk/src/handlers/shared/create-task-core.ts` (141-215, 395-520, 760-950)
- `cdk/src/handlers/shared/orchestration-reconcile.ts`, `orchestration-base-branch.ts`, `orchestration-discovery.ts`, `orchestration-graph-source.ts`
- `cdk/src/handlers/shared/orchestration-release.ts` (19-200, 660-800)
- `cdk/src/handlers/shared/linear-subissue-fetch.ts` (176-300), `jira-subissue-fetch.ts` (142-223)
- `cdk/src/handlers/shared/compute-strategy.ts`, `strategies/agentcore-strategy.ts` (36-110), `agent-heartbeat.ts`
- `agent/src/task_state.py` (1-400), `agent/src/entrypoint.py`
- `agent/src/pipeline.py` (`run_task` 1060-1990, `_resolve_overall_task_status`, `_apply_delivery_gate`, `run_task_from_payload`, `main`)
- `agent/src/server.py` (`_heartbeat_worker`, `_run_task_background`, `_spawn_background`)
- `agent/src/repo.py` `setup_repo` (664-870, 1055-1075); `agent/src/post_hooks.py` `ensure_pr` (658-843)
- `cli/src/bin/bgagent.ts`, `cli/src/commands/submit.ts` (66-280), `cli/src/commands/replay.ts`, `cli/src/api-client.ts` (85-210)

**Skimmed (grep + targeted excerpts)**
- `cdk/src/stacks/agent.ts` (construct list, 655-668, 1476-1660), `cdk/src/constructs/task-api.ts` (routes/authorizers), `task-orchestrator.ts` (440-470, 815-859), table constructs, scheduled-reconciler constructs, `cdk/src/main.ts`, `cdk/cdk.json`
- `cdk/src/handlers/orchestration-reconciler.ts` (19-120, 640-700, 890-940), `linear-webhook-processor.ts` (1185-1290), `reconcile-admission-queue.ts` (header), `reconcile-stranded-tasks.ts` (header), `get-task-replay.ts` (header), `fanout-task-events.ts` (header), `cancel-task-core.ts` (grep), `session-start-retry.ts` (grep), webhook handlers (grep for secrets/verify)
- `agent/src/runner.py` (215-300, 585-612), `agent/src/progress_writer.py` (grep), `agent/src/observability.py` (header), `agent/src/aws_session.py` (grep), `agent/src/config.py` `resolve_github_token`
- `cli/src/commands/watch.ts` (1-80 + grep), `cli/package.json`, `cdk/package.json`, `agent/pyproject.toml`, `agent/Dockerfile`, `web/package.json`, `docs/package.json`, root `package.json`

---

## 2. Component map

| Component | Directory | Language / runtime | Responsibility | Key entry file(s) | Label |
|---|---|---|---|---|---|
| CDK app (IaC) | `cdk/` (`@abca/cdk`) | TypeScript, aws-cdk-lib 2.x | Synthesises `AgentStack` (+ optional network stack, console stack) | `cdk/cdk.json:2` (`npx ts-node … src/main.ts`), `cdk/src/main.ts:82,155,163,254` | VERIFIED |
| Task REST API | `cdk/src/constructs/task-api.ts`, `cdk/src/handlers/*` | API Gateway REST + Lambda (Node 24, arm64) | `/v1/tasks…` routes, Cognito auth, webhooks | `task-api.ts:933-952` (routes), `handlers/create-task.ts:31` | VERIFIED |
| Orchestrator | `cdk/src/handlers/orchestrate-task.ts`, `shared/orchestrator.ts` | Lambda **Durable Function** (`@aws/durable-execution-sdk-js`) | Admission → preflight → hydrate → start session → poll → finalize | `orchestrate-task.ts:84-592`, construct `task-orchestrator.ts:449-459` | VERIFIED |
| Compute strategies | `cdk/src/handlers/shared/strategies/` | TS | Start/poll/stop session on AgentCore Runtime, ECS Fargate, or Lambda MicroVMs | `compute-strategy.ts` `resolveComputeStrategy` | VERIFIED |
| Agent runtime | `agent/` (`backgroundagent`) | Python ≥3.13, FastAPI/uvicorn, Claude Agent SDK, Claude Code CLI | Clone → branch → run Claude → verify build/lint → commit/push → PR → write terminal status | `agent/src/server.py` (`/invocations` 748), `agent/src/pipeline.py` `run_task` 1060; image `agent/Dockerfile:232` | VERIFIED |
| Orchestration (multi-task DAG) | `cdk/src/handlers/shared/orchestration-*.ts`, `orchestration-reconciler.ts` | TS Lambda on TaskTable DDB stream | Sub-issue DAG seeding, gated child release, stacked branches, rollup | `orchestration-reconciler.ts:653`, `orchestration-release.ts:673` | VERIFIED |
| Maintenance / reconcilers | `cdk/src/handlers/reconcile-*.ts`, `cleanup-pending-uploads.ts`, `sweep-pr-outcomes.ts` | Scheduled Lambdas (EventBridge rate) | Admission-queue pickup, counter drift fix, stranded tasks/orchestrations, PR-outcome sweep | `agent.ts:1586-1626` | VERIFIED |
| Fan-out / notifications | `cdk/src/handlers/fanout-task-events.ts` | Lambda on TaskEvents DDB stream | Route events to Slack / GitHub comment / (email stub) | `fanout-consumer.ts:321`, `agent.ts:2139` | VERIFIED |
| Channel integrations | `linear-*`, `jira-*`, `slack-*`, `github-webhook*.ts` handlers | TS Lambda | Inbound webhooks → `createTaskCore`; outbound feedback | e.g. `linear-webhook.ts:37,218,312` | VERIFIED (entry/auth only) |
| CLI `bgagent` | `cli/` (`@abca/cli`) | TypeScript / Node, commander | Submit/watch/status/cancel/replay/approve etc. against REST API | `cli/src/bin/bgagent.ts`, `cli/package.json` `bin.bgagent` | VERIFIED |
| Operator web console | `web/` (`@abca/web`) | React 19 + Cloudscape, Vite | SPA served via CloudFront | `web/src/main.tsx`, `cdk/src/stacks/console.ts:109,134` | VERIFIED (existence only) |
| Docs site | `docs/` (`@abca/docs`) | Astro + Starlight | Design/ADR/guides | `docs/package.json` | VERIFIED (existence only) |
| Jira Forge app | `integrations/jira-forge-app` | Node, `@forge/api` 8.5.0, standalone npm | Jira app-actor proxy | `integrations/jira-forge-app/package.json` | VERIFIED (manifest only) |
| Contracts | `contracts/` | JSON fixtures | Cross-language parity (Cedar, constants, UA, deployment profiles) | `mise.toml` drift tasks | DOCUMENTED / partially VERIFIED |

```
 [bgagent CLI]──POST /v1/tasks (Cognito IdToken)──▶[API GW + CreateTaskFn]──PutItem──▶[TaskTable (DDB)]
 [Linear/Jira/Slack/GitHub webhooks]──HMAC/signature──▶[*-webhook → *-processor]──createTaskCore──┘
                                                              │ Lambda Invoke (Event)
                                                              ▼
                                               [Orchestrator Durable Lambda]
                                  admission(UserConcurrency) → preflight → hydrate → start-session
                                                              │ ComputeStrategy.startSession
                          ┌───────────────────────────────────┼─────────────────────────────┐
                 [AgentCore Runtime]                    [ECS Fargate]                 [Lambda MicroVM]
                   POST /invocations               run_task_from_payload              POST <hook>/run
                          └──────────────▶ agent pipeline.run_task ◀─────────────────────┘
                                   │ git clone/branch/commit/push, gh pr create ──▶ [GitHub]
                                   │ write_running/heartbeat/write_terminal ──▶ [TaskTable]
                                   │ _ProgressWriter ──▶ [TaskEventsTable]──stream──▶[FanOut → Slack/GitHub]
                                   ▼
 [Orchestrator waitForCondition polls TaskTable] → finalize (TTL, event, decrement concurrency)
 [TaskTable stream] ──▶ [OrchestrationReconciler] ──releaseReadyChildren──▶ createTaskCore (next DAG child)
```
Every box/arrow above corresponds to a cited row in §§2–4 (create-task-core.ts:828-896; orchestrate-task.ts:112-562; agentcore-strategy.ts:58-67; ecs-strategy.ts:245-267; server.py:748; pipeline.py:1193-1943; post_hooks.py:822-834; fanout-consumer.ts:321; orchestration-reconciler.ts:917).

---

## 3. The ten "Identify" items

### 3.1 Repository-level components
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Yarn workspaces are cdk, cli, docs, web | `package.json:10-15` | `workspaces` | Declares the four Node workspaces | VERIFIED |
| agent is a separate uv/Python project | `agent/pyproject.toml:2,5`; `agent/mise.toml:4-5` | `name="backgroundagent"` | Python ≥3.13 managed with uv 0.13.7 | VERIFIED |
| Jira Forge app is outside the workspaces | `integrations/jira-forge-app/package.json:2,10`; `mise.toml` `test:jira-forge-app` | — | Standalone npm project, tested via `npm test --prefix` | VERIFIED |
| mise monorepo with 5 config roots | `mise.toml:43-44` | `[monorepo]` | `config_roots = ["cdk","agent","cli","docs","web"]` | VERIFIED |
| No root Makefile | `ls Makefile makefile` | — | Not present | VERIFIED |

### 3.2 Runtime boundaries
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| API handlers are separate Node 24 arm64 Lambdas behind API GW stage `v1` | `task-api.ts:422,461-464`; `task-orchestrator.ts:449-455` | `RestApi deployOptions`, `NodejsFunction` | Stage `v1`, throttle 60 rps / burst 100 | VERIFIED |
| Orchestrator is a durable Lambda: 60 s per invocation, 9 h execution, 14 d retention | `task-orchestrator.ts:38,41,50,449-459` | `durableConfig` | `executionTimeout: 9h`, `retentionPeriod: 14d`, `timeout: 60s` | VERIFIED |
| Orchestrator async invoke has 0 Lambda retries, no onFailure destination | `task-orchestrator.ts:830-834` | `configureAsyncInvoke({retryAttempts:0})` | Retries delegated to durable execution | VERIFIED |
| Agent runs in one of 3 substrates chosen per repo blueprint | `compute-strategy.ts` `resolveComputeStrategy` | switch on `blueprintConfig.compute_type` | `agentcore` / `ecs` / `lambda-microvm` | VERIFIED |
| AgentCore/MicroVM boot through FastAPI server; ECS bypasses the server | `orchestrator.ts:100-137` (`heartbeatLivenessApplies` + comment); `ecs-strategy.ts:245-267` | `run_task_from_payload` | ECS container runs `entrypoint.run_task_from_payload(p)` directly; no heartbeat thread | VERIFIED |
| Agent image CMD | `agent/Dockerfile:232` | CMD | `opentelemetry-instrument uvicorn server:app --port 8080` | VERIFIED |
| Pipeline runs in a background thread of the server | `server.py:719-745` `_spawn_background`; `server.py:352-509` `_run_task_background` | threading.Thread | `/invocations` returns immediately; pipeline + daemon heartbeat thread run in background | VERIFIED |
| Claude runs inside the agent via Claude Agent SDK with Bedrock | `runner.py:176`, `runner.py:589-606` | `ClaudeAgentOptions`, `CLAUDE_CODE_USE_BEDROCK=1` | `permission_mode="bypassPermissions"`, `max_turns`, `max_budget_usd`, Cedar hooks | VERIFIED |

### 3.3 Main entry points
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| CDK synth entry | `cdk/cdk.json:2`; `cdk/src/main.ts:254-269` | `main()` / `buildApp` | Builds App, optional `${stackName}-network`, `AgentStack` | VERIFIED |
| CLI entry | `cli/package.json` `"bin": {"bgagent": "lib/bin/bgagent.js"}`; `cli/src/bin/bgagent.ts:62-157` | `program`, `run()` | Commander tree of 31 subcommands | VERIFIED |
| API create task | `cdk/src/handlers/create-task.ts:31-62` | `handler` | Extracts Cognito `sub`, parses body, reads `Idempotency-Key`, calls `createTaskCore(channelSource:'api')` | VERIFIED |
| Orchestrator entry | `orchestrate-task.ts:84,592` | `durableHandler`, `handler = withDurableExecution(...)` | Event payload `{task_id, queue_pickup_id?}` | VERIFIED |
| Agent HTTP entry | `server.py:315` `/ping`, `748` `/invocations`, `1779/1864/1987/2084` MicroVM hooks `/ready` `/validate` `/terminate` `/run` | FastAPI routes | AgentCore uses `/invocations`; MicroVM uses `<prefix>/run` | VERIFIED |
| Agent batch/local entry | `pipeline.py:2119` `main()`; `entrypoint.py:48-49` | `main` | Local run from env config, dry-run support | VERIFIED |
| ECS entry | `pipeline.py:2053` `run_task_from_payload` | — | Maps full orchestrator payload to `run_task` kwargs | VERIFIED |
| Webhook entries | `linear-webhook.ts`, `jira-webhook.ts`, `slack-events.ts`, `slack-commands.ts`, `github-webhook.ts`, `webhook-create-task.ts` | `handler` | Verify signature, async-invoke processor (or create task) | VERIFIED (grep-level) |

### 3.4 API and event interfaces
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Core task routes | `task-api.ts:933-952` | `tasks.addMethod` | `POST/GET /tasks`, `GET/DELETE /tasks/{task_id}`, `GET /tasks/{id}/events`, `GET /tasks/{id}/replay`, `POST /tasks/{id}/confirm-uploads` | VERIFIED |
| Optional routes | `task-api.ts:1000-1001,1044-1045,1133-1146,1189-1192,1286-1291,1450-1470` | — | `/trace`, `/nudge`, `/approve`, `/deny`, `/pending`, `/repos/{id}/policies`, `/api-keys`, `/webhooks`, `POST /webhooks/tasks` | VERIFIED |
| Response envelope | `cdk/AGENTS.md` code-style; `create-task-core.ts:948` `successResponse(201, toTaskDetail(...))` | `successResponse/errorResponse` | `{data: …}` envelope | VERIFIED (one call site) |
| Shared API types, mirrored in CLI and web | `cdk/src/handlers/shared/types.ts`; `cli/src/types.ts`; drift check `mise.toml` `check:types-sync` | `CreateTaskRequest` etc. | Type mirror enforced by script | DOCUMENTED + VERIFIED (task exists) |
| Orchestrator → agent payload | `orchestrator.ts:829-918` | `hydrateAndTransition` return | repo_url, task_id, branch_name, base_branch, merge_branches, max_turns, max_budget_usd, model_id, cedar_policies, hydrated_context, channel_* … | VERIFIED |
| Task events (audit log) | `orchestrator.ts:314-338` `emitTaskEvent`; `create-task-core.ts:836-857` `task_created`; agent `_ProgressWriter` `progress_writer.py:360+` | PutItem to TaskEventsTable | Event types e.g. `hydration_started`, `session_started`, `task_failed`, `task_<status>`, `admission_queued`, `pr_created` milestone | VERIFIED |
| Streams | `task-table.ts:142` (NEW_IMAGE) → `orchestration-reconciler.ts:155`; `task-events-table.ts:94` → `fanout-consumer.ts:321`, `approval-metrics-publisher-consumer.ts:162` | `DynamoEventSource` | Event-driven reconcile + fan-out | VERIFIED |

### 3.5 Persistence layers
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Task state = TaskTable (PK `task_id`, TTL, PITR, stream) | `task-table.ts:122-150` | `TaskTable` | GSIs incl. `UserStatusIndex` (`user_id`,`status_created_at`), `StatusIndex`; Linear/Jira issue indexes `task-table-indexes.ts` | VERIFIED |
| Events = TaskEventsTable (PK task_id, SK event_id ULID) | `task-events-table.ts:66-94`; `orchestrator.ts:320-336` | — | Append-only, TTL `TASK_RETENTION_DAYS` (default 90) | VERIFIED |
| Concurrency counters = UserConcurrencyTable (`user_id` → `active_count`) | `orchestrator.ts:191-212,1378-1400` | `admissionControl`, `decrementConcurrency` | Conditional increment `< :max`, conditional decrement `> 0` | VERIFIED |
| Orchestration DAG = OrchestrationTable (+ `ChildTaskIndex`, `ChildBranchIndex`) | `orchestration-table.ts:115-144` | — | Meta row + child rows with `child_status`, `depends_on`, `child_branch_name` | VERIFIED |
| Other tables | `agent.ts:341-365` | — | TaskNudges, TaskApprovals(V2), Budget, Webhook, ApiKey, Repo (blueprint config) | VERIFIED |
| Durable execution checkpoints | `orchestrate-task.ts` `context.step(...)` ×10, `waitForCondition` 469 | SDK | Step results checkpointed by the durable runtime (managed by AWS, not a repo table) | VERIFIED (usage) / DOCUMENTED (semantics, ORCHESTRATOR.md:363-369) |
| S3 buckets | `agent.ts:393,396,1215`; MicroVM payload bucket `task-orchestrator.ts` props | — | Trace artifacts, attachments, ECS payload, MicroVM payload | VERIFIED |
| AgentCore Memory | `agent.ts:577`; `orchestrator.ts` `writeMinimalEpisode` fallback in finalize | — | Cross-task memory; fail-open | VERIFIED |

### 3.6 Queue and scheduling mechanisms
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Submit → orchestrator is an async Lambda invoke, not a queue | `create-task-core.ts:878-896` | `InvokeCommand{InvocationType:'Event'}` | Failure is logged and swallowed; task stays SUBMITTED | VERIFIED |
| "Admission queue" is a DDB status `QUEUED`, not SQS | `orchestrator.ts:1303-1331` `queueTask`; `reconcile-admission-queue.ts:19-48,81,138,279-284` | `queueTask`, pickup handler | Per-user cap hit → SUBMITTED→QUEUED; pickup (every 1 min, `admission-queue-pickup.ts:146`) flips QUEUED→SUBMITTED FIFO by `created_at` and re-invokes orchestrator with `queue_pickup_id`; >24h (`QUEUE_MAX_AGE_SECONDS` default 86400) → FAILED | VERIFIED |
| SQS used only as DLQs | `fanout-consumer.ts:184`, `orchestration-reconciler.ts:128`, `approval-metrics-publisher-consumer.ts:112`, `github-screenshot-integration.ts:219` | `new sqs.Queue` | DLQs for stream consumers / screenshot processor | VERIFIED |
| Scheduled reconcilers | `concurrency-reconciler.ts:94` (15 min), `stranded-task-reconciler.ts:148` (5 min), `stranded-orchestration-reconciler.ts:107` (10 min), `pending-upload-cleanup.ts:127` (5 min), `iteration-heartbeat.ts:92` (2 min), `pr-outcome-sweep.ts:120` (1 h) | `events.Rule` | Drift, stranded, cleanup sweeps | VERIFIED |
| Durable poll loop | `orchestrate-task.ts:469-559` | `waitForCondition` | 30 s default (`poll_interval_ms` override), max `ceil(1020*30/pollSeconds)` polls | VERIFIED |
| DAG child release queue | `orchestration-release.ts:673-778` | `releaseReadyChildren` | Releases `ready` children, throttled to `cap - active_count` | VERIFIED |

### 3.7 Agent execution lifecycle
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Step order in orchestrator | `orchestrate-task.ts:88,99,112,156,191,203,469,562` | durable steps | `load-task` → `load-blueprint` → `admission-control` → `pre-flight` → `hydrate-context` → `start-session` → `await-agent-completion` → `finalize` | VERIFIED |
| SUBMITTED→HYDRATING written by orchestrator | `orchestrator.ts:579` | `hydrateAndTransition` | `transitionTask(SUBMITTED, HYDRATING)` then hydrates | VERIFIED |
| HYDRATING→RUNNING written by orchestrator after session start | `orchestrate-task.ts:265-271` | `transitionTask(HYDRATING,RUNNING,{session_id,compute_type,…})` | Also agent may write RUNNING first (`task_state.write_running`, condition `IN (SUBMITTED,HYDRATING)`, `task_state.py:171-218`) | VERIFIED |
| Agent pipeline stages | `pipeline.py:1193-1194` running+heartbeat; `1402` `setup_repo`; `1485` `_execute_agent_step`; `1513` cancel check; `1647-1711` commit/verify/ensure_pr; `1942-1943` `write_terminal` | `run_task` | Deterministic pre/post hooks around one agent step | VERIFIED |
| Agent decides COMPLETED vs FAILED | `pipeline.py:699-793` `_resolve_overall_task_status`; `849-918` `_apply_delivery_gate`; `1942` | — | success requires agent `success/end_turn` AND build gate; new-work task with no PR → FAILED (`deliverable=no_pr`/`lost`) | VERIFIED |
| Orchestrator finalize accepts the agent's terminal status | `orchestrator.ts:1094-1285` `finalizeTaskOutcome` (branch "If the agent already wrote a terminal status") | — | Stamps TTL, fallback memory, emits `task_<status>`, decrements concurrency; no GitHub inspection in this path | VERIFIED |
| Crash paths | `pipeline.py:1963-1986` (except → `write_terminal FAILED`, re-raise); `server.py:487-497` backup `write_terminal FAILED` | — | Best-effort terminal write on exception | VERIFIED |

### 3.8 Git and PR integration
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Branch name for new tasks | `create-task-core.ts:760-764` `generateBranchName(taskId, …)`; `repo.py:690-699` fallback `bgagent/{task_id}/{slug}` | — | PR tasks use placeholder `pending:pr_resolution`, resolved from PR head_ref at hydration (`orchestrator.ts:613-630`) | VERIFIED |
| Clone via gh, remote rewritten, git creds configured | `repo.py:718` (`gh repo clone --no-upstream`), `repo.py:735-747` `set-url origin https://github.com/{repo}.git` then `_configure_git_credentials` | `setup_repo` | — | VERIFIED |
| Push-capability preflight before work | `repo.py:492` `_preflight_push_capability` (called at `repo.py:750`) | — | Probes push permission | VERIFIED (call site) / UNVERIFIED (internals) |
| Stacked base / diamond merges | `repo.py:813-864` | `setup_repo` | `git checkout -b branch origin/<base_branch>`; for diamond merges each `merge_branches` entry; falls back to default if base missing | VERIFIED |
| PR creation | `post_hooks.py:658-843` `ensure_pr`; `822-834` `gh pr create --repo --head --base --title --body` | — | Strategies `create` / `push_resolve` / `resolve`; skips if no commits vs `origin/<default_branch>` | VERIFIED |
| Commit identity | `pipeline.py` (≈1324-1329) `GIT_AUTHOR_NAME=bgagent` etc. | — | Env-based identity; `GITHUB_TOKEN`/`GH_TOKEN` exported | VERIFIED |
| Hourly PR-outcome sweep reads GitHub | `pr-outcome-sweep.ts:120`; `sweep-pr-outcomes.ts`, `shared/pr-outcome.ts` | — | Records PR state on tasks | DOCUMENTED (root AGENTS.md:70) + VERIFIED (schedule) |

### 3.9 Authentication and authorization boundaries
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Task routes are Cognito-authorized | `task-api.ts:593-607,933-952` | `CognitoUserPoolsAuthorizer`, `cognitoAuthOptions` | All `/tasks*` methods use COGNITO auth | VERIFIED |
| Owner scoping on task reads/cancel | `get-task.ts:145`, `get-task-events.ts:186`, `cancel-task.ts:68` | `record.user_id !== userId` → 403 | Per-user isolation at handler level | VERIFIED |
| API-key authorizer applies only to webhook-management routes | `task-api.ts:1202-1262` | `ApiKeyOrJwtAuthorizer`, scope `webhooks:manage` | `/tasks` stays Cognito-only | VERIFIED |
| CLI sends `X-API-Key` when `BGAGENT_API_KEY` is set, else Cognito IdToken | `api-client.ts:87-88,127-129`; `auth.ts:25,77` | `request`, `getAuthToken` | — | VERIFIED; that an API key on `POST /tasks` would be rejected by the Cognito authorizer is INFERRED from task-api.ts:934 |
| Webhooks: HMAC / signature verification | `linear-webhook.ts:37,218`; `jira-webhook.ts:36,171`; `slack-events.ts:35,101`; `github-webhook.ts:37,80`; `webhook-create-task.ts:78,135`; `webhook-authorizer.ts` | `verify*Request` | Secrets referenced by ARN env vars | VERIFIED (grep) |
| Agent tenant isolation via tag-scoped AssumeRole | `aws_session.py:125` `configure_session`, `:194-233` `_build_scoped_session`; `agent-session-role.ts:172-222` | `dynamodb:LeadingKeys = ${aws:PrincipalTag/task_id}`; S3 prefixes by `user_id`/`task_id` | Agent DDB/S3 access constrained to its own task/user; fails closed (`pipeline.py` `is_scoped()` log) | VERIFIED |
| Cedar policy engine gates tool calls (HITL soft-deny → AWAITING_APPROVAL) | `runner.py:215-300` `_initialize_policy_engine_and_hooks`; `agent/src/policy.py`, `hooks.py` | `PolicyEngine`, `build_hook_matchers` | PreToolUse/PostToolUse/Stop hooks route through engine | VERIFIED (wiring) / UNVERIFIED (rule semantics) |
| Network egress control | `agent.ts:561-575` `AgentVpc`, `DnsFirewall` | — | VPC + DNS firewall | VERIFIED (instantiation) |

### 3.10 Observability and recovery mechanisms
| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Heartbeat every 45 s (server path only) | `server.py:226,229-247` | `_heartbeat_worker` | `write_heartbeat` conditional on RUNNING | VERIFIED |
| Heartbeat liveness thresholds | `agent-heartbeat.ts:22-35`; `orchestrator.ts:957-1028` | `evaluateAgentHeartbeat`, `pollTaskStatus` | grace 120 s, stale 240 s, missing >360 s; only agentcore + lambda-microvm | VERIFIED |
| Heartbeat-lost → FAILED | `orchestrator.ts` `finalizeTaskOutcome` sessionUnhealthy branch | — | "Agent session lost: no recent heartbeat…"; decrement concurrency | VERIFIED |
| ECS crash detection | `orchestrate-task.ts:79-80,486-540` | `pollSession` | Container fail → FAILED; 5 completed polls w/o terminal → FAILED; 3 poll errors → FAILED | VERIFIED |
| Poll timeout → TIMED_OUT (or FAILED if awaiting approval) | `orchestrator.ts` finalizeTaskOutcome (RUNNING/FINALIZING/AWAITING_APPROVAL branch) | — | `'Orchestrator poll timeout exceeded'` | VERIFIED |
| Stranded-task sweep | `reconcile-stranded-tasks.ts:19-79` | — | SUBMITTED/HYDRATING > 1200 s, AWAITING_APPROVAL > 7200 s → FAILED | VERIFIED (header + constants) |
| Counter drift reconcile | `concurrency-reconciler.ts:94`; `reconcile-concurrency.ts:47` | — | Every 15 min | VERIFIED (schedule) |
| Progress events | `progress_writer.py:360-1095` `_ProgressWriter` (`write_agent_turn`, `_tool_call`, `_milestone`, `_cost_update`, `_error`, approvals) with circuit breaker `_MAX_FAILURES=3` | — | Writes to TaskEventsTable | VERIFIED (grep) |
| Watch | `cli/src/commands/watch.ts:38-40,357-387,519` | `makeWatchCommand` | Polls `GET /tasks/{id}/events` (cursor `after`) 500 ms → backoff 1/2/5 s; exits on terminal status | VERIFIED |
| Replay = read-only bundle, not re-execution | `get-task-replay.ts` header (≤5000 events / 5 MiB); `cli/src/commands/replay.ts:26-58` | `handler`, `makeReplayCommand` | Aggregates TaskRecord + events | VERIFIED |
| OTEL tracing | `observability.py:1-30,36,57,96`; `pipeline.py` `task_span(...)`; Dockerfile `opentelemetry-instrument` | `task_span` | ADOT spans with task/user/repo attributes; `otel_trace_id` persisted in terminal write | VERIFIED |
| Trace artifact (opt-in `--trace`) | `pipeline.py` `_maybe_upload_trace`; `telemetry.py:94,435` | `_TrajectoryWriter`, `upload_trace_to_s3` | gz trajectory to S3; `GET /tasks/{id}/trace` presigned URL | VERIFIED (grep) |
| Dashboard / alarms | `agent.ts:1652` `TaskDashboard`; `task-orchestrator.ts:838-846` OrchestratorErrorAlarm; `agent.ts:2239` OperationalAlerts | — | CloudWatch | VERIFIED (instantiation) |

---

## 4. A6 / A7 / A8

### A6 — "Sub-issues of a Linear or Jira ticket are released in order"?
**Answer: Partially true, and only as "dependency (topological) order", not list order.** (VERIFIED unless noted)

| Evidence | Path:lines | What it does |
|---|---|---|
| Edges come from **blocking relations**, not sub-issue order | Linear: `linear-subissue-fetch.ts:263-285` (`inverseRelations` of type `blocks`, restricted to sibling children). Jira: `jira-subissue-fetch.ts:173-221` (`is blocked by` / `blocks` issue links; out-of-epic link → error) | Builds `depends_on` per child |
| DAG validated, layer 0 = roots | `orchestration-dag.ts:82,122-146` (Kahn's algorithm); `orchestration-discovery.ts:104-245` (`rootSubIssueIds = validation.layers[0]` at 236) | Cycle/dangling/dup → rejected |
| Seed release of **all** roots in one pass (parallel) | `linear-webhook-processor.ts:1191-1290` (`releaseReadyChildren(... snapshot.children ..., 'main', budget)`); Jira analogue `jira-webhook-processor.ts:580,615` | Every `ready` root released, throttled by budget |
| Throttle & tie-break | `orchestration-release.ts:85-106` `readConcurrencyBudget` (cap − active_count; on read error returns full cap); `:708-711` sort by `sub_issue_id` then `slice(0, budget)` | Leftovers stay `ready` for later passes |
| Gating rule on child completion | `orchestration-reconcile.ts:84-86` `isSuccess` = `status==='COMPLETED' && build_passed!==false`; `:104-180` `computeReconcilePlan` releases a `blocked` child only when **all** `depends_on` are `succeeded` (`:131-134`); failure/cancel/timeout transitively `skipped` (`:161`) | Driven from TaskTable stream in `orchestration-reconciler.ts:653-686,890-930` |
| Branching for dependents | `orchestration-base-branch.ts:73-93` `selectBaseBranch`: 0 preds → default (`'main'` literal passed by callers), 1 pred → stack on predecessor branch, ≥2 → base default + `merge_branches`; carried as `channel_metadata.orchestration_base_branch`/`orchestration_merge_branches` (`orchestration-release.ts:404-406`) → payload `base_branch`/`merge_branches` (`orchestrator.ts:844-853`) → `repo.py:813-864` | Child starts from predecessor's branch without a human merge |
| Tests | `cdk/test/handlers/shared/orchestration-reconcile.test.ts:41-163` (linear chain, diamond needs both, build_passed=false skips); `orchestration-base-branch.test.ts:25-72` | — |

**What "released in order" means in code:** a child task is created (via `createTaskCore`) only after every sibling that *blocks* it reached `COMPLETED` with `build_passed !== false`; children with no edges (and all roots) are released concurrently, limited by the user's free concurrency budget, alphabetical by `sub_issue_id` within a pass. With **no** blocking relations, all sub-issues start in parallel — there is no ordering by sub-issue position. A fan-out may also get an extra "integration node" (`orchestration-discovery.ts` `withIntegrationNode`) — INFERRED from the call; its semantics UNVERIFIED.
Other notes: the `declarativeGraphSource` tier for CLI/API DAGs (`orchestration-graph-source.ts:121`) has **no call site** in `cdk/src` (grep for `declarativeGraphSource(`), so DAG orchestration is reachable only from Linear/Jira triggers (VERIFIED by grep). The CLI `submit` has no dependency/base-branch option (`grep -n "depend\|base-branch\|base_branch" cli/src/commands/submit.ts` → none).

### A7 — Does `COMPLETED` exist? Full state machine
**Yes.** `cdk/src/constructs/task-status.ts:49-61` `TaskStatus` = `PENDING_UPLOADS, QUEUED, SUBMITTED, HYDRATING, RUNNING, AWAITING_APPROVAL, FINALIZING, COMPLETED, FAILED, CANCELLED, TIMED_OUT`. Terminal: `TERMINAL_STATUSES` (`:86-91`) = **COMPLETED, FAILED, CANCELLED, TIMED_OUT** (each maps to `[]` in `VALID_TRANSITIONS` `:158-161`). Pre-active `:101-104` = PENDING_UPLOADS, QUEUED; active `:112-118` = SUBMITTED, HYDRATING, RUNNING, AWAITING_APPROVAL, FINALIZING. (VERIFIED)

`VALID_TRANSITIONS` (`task-status.ts:126-162`):
| From | Allowed to |
|---|---|
| PENDING_UPLOADS | SUBMITTED, FAILED, CANCELLED |
| QUEUED | SUBMITTED, CANCELLED, FAILED |
| SUBMITTED | QUEUED, HYDRATING, FAILED, CANCELLED |
| HYDRATING | RUNNING, AWAITING_APPROVAL, FAILED, CANCELLED |
| RUNNING | AWAITING_APPROVAL, FINALIZING, CANCELLED, TIMED_OUT, FAILED |
| AWAITING_APPROVAL | RUNNING, CANCELLED, FAILED |
| FINALIZING | COMPLETED, FAILED, TIMED_OUT |
| COMPLETED / FAILED / CANCELLED / TIMED_OUT | — |

Caveats (VERIFIED code, conclusions INFERRED):
- `VALID_TRANSITIONS` is enforced only inside `transitionTask` (`orchestrator.ts:228-231`; grep shows it is the only consumer).
- The agent writes COMPLETED/FAILED itself with `ConditionExpression "#s IN (:running, :hydrating, :finalizing, :awaiting_approval)"` (`task_state.py:221,340`) — i.e. **RUNNING→COMPLETED and HYDRATING→COMPLETED directly**, which the TS map does not allow.
- **No writer of `FINALIZING` found**: `grep -rn FINALIZING cdk/src/handlers agent/src` shows only reads/conditions; `orchestrator.ts:1107-1110` comment itself calls the FINALIZING arm "currently unreachable". So in practice the success path is RUNNING → COMPLETED (agent write) and FINALIZING is vestigial.
- Separate approval-row enum `ApprovalStatusValue` (`task-status.ts:67-73`): PENDING, APPROVED, DENIED, TIMED_OUT, STRANDED. Orchestration child statuses: blocked/ready/releasing/released/succeeded/failed/skipped (`orchestration-reconcile.ts`, `orchestration-release.ts`; type `ChildStatus` in `orchestration-store.ts` — not read in full).

### A8 — What is "the CLI"?
| Item | Value | Evidence |
|---|---|---|
| Package | `@abca/cli` (private, not published) | `cli/package.json:2`; `cli/AGENTS.md:5` |
| Binary | `bgagent` → `lib/bin/bgagent.js` (compiled from TS) | `cli/package.json` `bin`; installed as `~/.local/bin/bgagent` shim by `mise run bgagent:install` / `install` (`mise.toml:52-77`, `scripts/install-cli-shim.ts`) |
| Entry point | `cli/src/bin/bgagent.ts:62-157` (`program`, `run()`, `require.main === module`) | VERIFIED |
| Submit command | `bgagent submit --repo owner/repo --task "fix the typo in the README"` (`--issue`, `--pr`, `--review-pr`, `--workflow`, `--max-turns`, `--max-budget`, `--idempotency-key`, `--trace`, `--wait`, …) | `cli/src/commands/submit.ts:66-108` |
| Default workflow | bare `--repo` submit sends `workflow_ref = DEFAULT_CODING_WORKFLOW_ID` explicitly | `submit.ts:208-223` |
| API called | `ApiClient.createTask` → `POST {api_url}/tasks` (api_url from stack output already includes `/v1`), header `Idempotency-Key` optional, auth `Authorization: <Cognito IdToken>` or `X-API-Key` | `submit.ts:228-247`; `api-client.ts:91-97,118-129,202-210` |
| Server side | `POST /v1/tasks` → `CreateTaskFn` (`create-task.ts`) → `createTaskCore` → PutItem SUBMITTED + async invoke orchestrator | `task-api.ts:934`; `create-task-core.ts:828-896` |
| `--wait` | `waitForTask` polling then exit code by status | `submit.ts:265-270`, `cli/src/wait.ts` (not read) |

---

## 5. Technology inventory
| Item | Declared at | Label |
|---|---|---|
| Node 22.23.4 (exact) | `mise.toml:23`; engines `^22.23.4 \|\| ^24.15.0` `package.json:7-9` | VERIFIED |
| Python 3.13, uv 0.13.7 | `agent/mise.toml:4-5`; `mise.toml:36`; `agent/pyproject.toml:5` | VERIFIED |
| Lambda runtime Node 24 arm64 | `task-orchestrator.ts:452-453` | VERIFIED |
| aws-cdk-lib ^2.276.0 (AgentCore L2 from `aws-cdk-lib/aws-bedrockagentcore`) | `cdk/package.json:43`; `agent.ts:25` | VERIFIED |
| `@aws-cdk/aws-bedrock-alpha` 2.276.0-alpha.0, cdk-nag ^2.38.2 | `cdk/package.json:18,45` | VERIFIED |
| `@aws/durable-execution-sdk-js` ^3.0.0 | `cdk/package.json:39` | VERIFIED |
| Cedar: `@cedar-policy/cedar-wasm` 4.12.0 / `cedarpy==4.12.2` | `cdk/package.json:40`; `agent/pyproject.toml:52` | VERIFIED |
| AWS SDK v3 clients (bedrock-agentcore, lambda-microvms, ecs, dynamodb, s3, secrets, lambda) | `cdk/package.json:21-29`; `cli/package.json` deps | VERIFIED |
| Agent: claude-agent-sdk 0.2.179, Claude Code CLI npm 2.1.319, FastAPI 0.162.4, uvicorn 0.54.0, boto3 1.44.0, bedrock-agentcore 1.26.0, aws-opentelemetry-distro 0.22.0 | `agent/pyproject.toml:7,18,27,29,30,31`; `agent/Dockerfile:128` | VERIFIED |
| CLI: commander ^15.1.0 | `cli/package.json` deps | VERIFIED |
| Web: React ^19.3.1, Cloudscape, Vite ^8.3.7, Vitest ^5.0.5 | `web/package.json:18-21,41-42` | VERIFIED |
| Docs: Astro 7.4.10, Starlight ^0.42.10 | `docs/package.json:24-25` | VERIFIED |
| Tests: Jest 30 (cdk, cli; `--ci`), pytest 9.2.0 strict + coverage floor 89 (agent), Vitest (web); emulator tier `jest.emulator.config.js` + `agent/tests_emulator` | `cdk/package.json:70`; `cli/package.json` scripts.test; `agent/pyproject.toml:94,198-199`; `agent/mise.toml` `[tasks.test]` `--cov-fail-under=89`; `mise.toml:288` test:integration | VERIFIED |
| Lint/type: ESLint flat (cdk/cli/web), ruff 0.17.4, ty 0.0.100, vulture 2.16, bandit 1.9.4, knip | `agent/pyproject.toml:91-98`; `mise.toml` `check:deadcode` | VERIFIED |
| Gate tools via mise: prek 0.5.10, gitleaks, semgrep 1.185.0, osv-scanner, grype, zizmor, shellcheck, trivy | `mise.toml:18-41`; `agent/mise.toml:6` | VERIFIED |
| Package managers: Yarn 1 workspaces (root yarn.lock), uv (agent/uv.lock), npm (Forge app) | `mise.toml` `install`, `upgrade`, `security:deps` | VERIFIED |
| AWS services used | API Gateway, Cognito, Lambda (+Durable Functions), DynamoDB (+Streams, TTL, PITR), S3, SQS (DLQs), EventBridge rules, Secrets Manager, Bedrock (+Guardrails), AgentCore Runtime / Memory / Identity, ECS Fargate, Lambda MicroVMs, VPC + Route53 DNS Firewall, CloudWatch (logs/metrics/alarms/dashboard), CloudFront (console), STS AssumeRole w/ session tags | VERIFIED via construct/SDK imports cited above |

## 6. Important source-file index
| Path | Why it matters | Key symbols (lines) |
|---|---|---|
| `cdk/src/constructs/task-status.ts` | Status enum + transition map | `TaskStatus` 49, `TERMINAL_STATUSES` 86, `VALID_TRANSITIONS` 126 |
| `cdk/src/handlers/create-task.ts` | REST submit handler | `handler` 31 |
| `cdk/src/handlers/shared/create-task-core.ts` | All submit validation/admission, persistence, orchestrator invoke | `createTaskCore` 141, repo onboard 204-207, idempotency 397-455, budget 457-516, guardrail 523, PutItem 828, Invoke 878 |
| `cdk/src/handlers/orchestrate-task.ts` | Durable orchestrator flow | `durableHandler` 84, steps 88-562, `MAX_POLL_ATTEMPTS` 78 |
| `cdk/src/handlers/shared/orchestrator.ts` | Lifecycle primitives | `admissionControl` 191, `transitionTask` 221, `emitTaskEvent` 314, `hydrateAndTransition` 577, `pollTaskStatus` 957, `finalizeTask` 1036, `finalizeTaskOutcome` 1094, `queueTask` 1303, `failTask` 1342, `decrementConcurrency` 1378, `parseMergeBranches` 1410 |
| `cdk/src/handlers/shared/strategies/*.ts` | Substrate start/poll/stop | `AgentCoreComputeStrategy.startSession` 38; ECS boot 245-267 |
| `cdk/src/handlers/shared/cancel-task-core.ts` | Cancel transition + compute stop | `cancelTask` 59, `stopTaskCompute` 169 |
| `cdk/src/handlers/orchestration-reconciler.ts` | DAG gating on TaskTable stream | `reconcileTerminalChild` 653, release 917 |
| `cdk/src/handlers/shared/orchestration-{reconcile,release,base-branch,discovery,dag,graph-source}.ts` | Dependency semantics | `computeReconcilePlan` 104, `releaseReadyChildren` 673, `selectBaseBranch` 73, `discoverOrchestration` 104, `validateDag` 82 |
| `cdk/src/handlers/reconcile-{admission-queue,stranded-tasks,concurrency,stranded-orchestrations}.ts` | Recovery sweeps | constants 61-79 / 81 |
| `cdk/src/stacks/agent.ts` | Wiring of everything | tables 341-365, cap 666, `TaskOrchestrator` 1476, maintenance 1586-1626, `OrchestrationReconciler` 1795, `FanOutConsumer` 2139 |
| `cdk/src/constructs/task-api.ts` | Routes/auth | 593-607, 933-952, 1202-1262, 1431-1475 |
| `cdk/src/constructs/task-orchestrator.ts` | Durable config, async invoke, alarm | 449-459, 830-846 |
| `agent/src/server.py` | Agent HTTP + background thread + heartbeat | `_heartbeat_worker` 229, `_run_task_background` 352, `invoke_agent` 749, MicroVM `/run` 2085 |
| `agent/src/pipeline.py` | Agent pipeline | `run_task` 1060, `_resolve_overall_task_status` 699, `_apply_delivery_gate` 849, `run_task_from_payload` 2053 |
| `agent/src/task_state.py` | Agent DDB state writes | `write_heartbeat` 90, `write_running` 171, `write_terminal` 221, `get_task` 462 |
| `agent/src/repo.py` / `agent/src/post_hooks.py` | Git and PR | `setup_repo` 664, `detect_default_branch` 1200; `ensure_pushed` 498, `ensure_pr` 658 |
| `agent/src/runner.py` | Claude SDK + limits + Cedar | `_initialize_policy_engine_and_hooks` 215, `run_agent` 491, options 589-606 |
| `agent/src/progress_writer.py` | Progress events | `_ProgressWriter` 360 |
| `cli/src/bin/bgagent.ts`, `cli/src/commands/{submit,watch,replay}.ts`, `cli/src/api-client.ts` | CLI | see §4 A8 |

## 7. External dependencies
| Service | Where integrated | Auth mechanism (names only) | Label |
|---|---|---|---|
| GitHub (git + REST/GraphQL + `gh`) | agent `repo.py:718`, `post_hooks.py:822-834`; CDK `preflight.ts:386-391`, `context-hydration.ts`, `pr-outcome.ts`, `github-webhook.ts` | Token from Secrets Manager `GITHUB_TOKEN_SECRET_ARN` → env `GITHUB_TOKEN`/`GH_TOKEN` (`config.py:45-67`); per-repo `github_token_secret_arn` blueprint override (`repo-config.ts:48,97`); inbound webhook HMAC `GITHUB_WEBHOOK_SECRET_ARN` | VERIFIED |
| Amazon Bedrock (models) | agent `runner.py:176` (`CLAUDE_CODE_USE_BEDROCK=1`) | IAM role of compute | VERIFIED |
| Bedrock Guardrails | `create-task-core.ts:523-539`; `orchestrator.ts:688-708` | IAM; `GUARDRAIL_ID`/`GUARDRAIL_VERSION` env | VERIFIED |
| AgentCore Runtime / Memory / Identity | `agentcore-strategy.ts:58-67`; `agent.ts:577`; `server.py:401-413` workload token | IAM; `runtimeUserId` workload token | VERIFIED |
| Linear | `linear-webhook*.ts`, `linear-subissue-fetch.ts` (GraphQL Bearer token), agent `linear_reactions.py` | Webhook secret `LINEAR_WEBHOOK_SECRET_ARN`; OAuth token per workspace (registry table / AgentCore vault `linear-identity-vault.ts`) | VERIFIED (entry/auth) |
| Jira (Atlassian Cloud) + Forge app | `jira-webhook*.ts`, `jira-subissue-fetch.ts`, `jira-oauth-resolver.ts`, `integrations/jira-forge-app` | `JIRA_WEBHOOK_SECRET_ARN`; OAuth / Forge app-actor | VERIFIED (entry/auth) / UNVERIFIED (details) |
| Slack | `slack-events.ts`, `slack-commands.ts`, `slack-notify.ts` | `SLACK_SIGNING_SECRET_ARN`; OAuth client secrets (stack outputs `SlackClientSecretArn`) | VERIFIED (entry/auth) |
| Anthropic Claude Code CLI / Agent SDK (bundled) | `agent/Dockerfile:128`, `agent/pyproject.toml:27` | n/a (runs against Bedrock) | VERIFIED |

## 8. Doc-vs-code conflicts
| # | Doc says | Code says | Evidence |
|---|---|---|---|
| C1 | Finalization infers outcome via "decision matrix" incl. GitHub inspection fallback (`ORCHESTRATOR.md:224-243`) | Orchestrator finalize just accepts the agent-written terminal status; PR/commit decision is made **in the agent** (`_resolve_overall_task_status`, `_apply_delivery_gate`) | `orchestrator.ts` `finalizeTaskOutcome`; `pipeline.py:699-918,1942` |
| C2 | FINALIZING is a real step; RUNNING→FINALIZING→COMPLETED (`ORCHESTRATOR.md:92,101`) | No writer of FINALIZING found; agent writes RUNNING→COMPLETED directly, bypassing `VALID_TRANSITIONS` | `task_state.py:340`; grep; `orchestrator.ts:1107-1110` |
| C3 | System-wide concurrency check (`ORCHESTRATOR.md:182`, `SystemConcurrency` 357) | `admissionControl` checks per-user only; no system counter (grep for `SystemConcurrency\|system_concurrency\|MAX_SYSTEM` in `cdk/src` → none) | `orchestrator.ts:191-212` |
| C4 | Submit-time rate limit "10 tasks/hour per user" (`ORCHESTRATOR.md:183`) | NOT FOUND: `rate-limit.ts` used only by approve/deny/pending/policies/nudge; only API GW stage throttle 60 rps | grep `rate-limit` imports; `task-api.ts:463-464` |
| C5 | "Dead-letter queue — tasks that exhaust retries go to DLQ" (`ORCHESTRATOR.md:339`) | Orchestrator async invoke `retryAttempts: 0`, no onFailure/DLQ; ARCHITECTURE.md:89 itself says DLQ replaced by durable execution + alarm | `task-orchestrator.ts:830-846` |
| C6 | "AgentCore's session ID is pre-generated and reused on retry" (`ORCHESTRATOR.md:206`) and orchestrator polls AgentCore via `invoke_agent_runtime` (`:373-396`) | `startSession` generates `randomUUID()` per call; retry calls `startSession` again; `pollSession` returns constant `running` — liveness is DDB status + heartbeat | `agentcore-strategy.ts:45,83-86`; `session-start-retry.ts:106,139` |
| C7 | Root AGENTS.md:103 lists `@aws-cdk/aws-bedrock-agentcore-alpha` | Not in `cdk/package.json`; AgentCore L2 imported from `aws-cdk-lib/aws-bedrockagentcore` | `cdk/package.json` grep; `agent.ts:25` |
| C8 | `task_state.py` docstring "All writes are wrapped in try/except so a DynamoDB outage never breaks the agent pipeline" — i.e. best-effort | This is consistent with code but means a failed terminal write is logged and swallowed; recovery relies on orchestrator heartbeat/poll timeout. (Not a conflict, a noteworthy property.) | `task_state.py:1-5,377-394` |
| C9 | Orchestrator default per-user cap "default 10" | Stack sets 10 (`agent.ts:666`); handler code fallback is `'3'` if env missing (`orchestrator.ts:49`) — consistent in deployment, divergent defaults in code | as cited |

## 9. Architectural uncertainties
| Item | What I searched / why unresolved |
|---|---|
| Exact checkpoint/replay semantics of `@aws/durable-execution-sdk-js` (what re-runs after orchestrator crash mid-step) | Only usage read; SDK source in node_modules not inspected. DOCUMENTED in ORCHESTRATOR.md:363-369. |
| `orchestration-store.ts` (`seedOrchestration`, `ChildStatus` type, `loadOrchestration`) internals | Not read (1231 lines). |
| `withIntegrationNode` semantics (extra DAG node on fan-out) | Only call site read in `orchestration-discovery.ts`. |
| `context-hydration.ts` (1558 lines), `preflight.ts`, Lambda MicroVM supervisor (`microvm/supervisor.ts`) | Not read; only referenced. |
| Cedar rule set (`agent/policies/*.cedar`, `policy.py`, `hooks.py`) | Wiring verified only. |
| `cancel-task-core.ts` full flow and agent-side Stop-hook cancel | Grep-level only (`cancelTask` 59, `stopTaskCompute` 169, `_task_is_cancelled` pipeline.py:203). |
| Whether `X-API-Key` on `POST /tasks` truly 401s | INFERRED from Cognito authorizer on that method; not tested. |
| Budget admission internals (`shared/budgets.ts` `checkBudgetAdmission`) | Call site only (`create-task-core.ts:457-516`). |
| Web console API surface/auth | Not inspected beyond `main.tsx` existence and CloudFront distribution. |

## 10. Next files to inspect in detail
| Topic | Files |
|---|---|
| CLI README-typo trace end-to-end | `cli/src/commands/submit.ts`, `cli/src/api-client.ts`, `cli/src/auth.ts`, `cdk/src/handlers/create-task.ts`, `cdk/src/handlers/shared/create-task-core.ts`, `cdk/src/handlers/shared/workflows.ts`, `cdk/src/handlers/orchestrate-task.ts`, `cdk/src/handlers/shared/{orchestrator,preflight,context-hydration,repo-config}.ts`, `strategies/agentcore-strategy.ts` (or `ecs-strategy.ts`/`lambda-microvm-strategy.ts`), `agent/src/server.py`, `agent/src/pipeline.py`, `agent/src/repo.py`, `agent/src/runner.py`, `agent/src/post_hooks.py`, `agent/src/task_state.py` |
| Task state & crash recovery | `agent/src/task_state.py`, `cdk/src/handlers/shared/orchestrator.ts` (`pollTaskStatus`, `finalizeTaskOutcome`), `cdk/src/handlers/shared/agent-heartbeat.ts`, `cdk/src/handlers/reconcile-stranded-tasks.ts`, `reconcile-concurrency.ts`, `reconcile-admission-queue.ts`, `shared/microvm/supervisor.ts`, `shared/session-start-retry.ts`, `cdk/src/constructs/task-orchestrator.ts`, ADR `docs/decisions/ADR-010-error-recovery.md` |
| Limits enforcement | `orchestrator.ts:191-212` (concurrency), `create-task-core.ts` + `shared/budgets.ts` (monthly budget, `max_budget_usd`, `max_turns` validation), `shared/validation.ts`, `agent/src/runner.py:589-606` (SDK `max_turns`/`max_budget_usd`), `agent/src/policy.py`, `agent/src/hooks.py`, `agent/policies/*.cedar`, `agent/src/stuck_guard.py`, `cdk/src/constructs/agent-session-role.ts`, `dns-firewall.ts`, `agent-vpc.ts`, `task-api.ts:461-464` |
| Dependencies / branching | `orchestration-{store,release,reconcile,base-branch,discovery,dag,integration-node,restack}.ts`, `orchestration-reconciler.ts`, `reconcile-stranded-orchestrations.ts`, `linear-webhook-processor.ts:1100-1420`, `jira-webhook-processor.ts:450-720`, `agent/src/repo.py:813-864,1105` (`_merge_predecessor_branch`), `docs/decisions/ADR-001-stacked-pull-requests.md`, `docs/design/SURFACE_AGNOSTIC_ORCHESTRATION.md` |
| Progress events / watch / telemetry | `agent/src/progress_writer.py`, `agent/src/observability.py`, `agent/src/telemetry.py`, `cdk/src/handlers/get-task-events.ts`, `get-task-replay.ts`, `get-trace-url.ts`, `fanout-task-events.ts`, `cli/src/commands/{watch,events,status,replay,trace}.ts`, `cdk/src/constructs/task-dashboard.ts`, `docs/design/OBSERVABILITY.md` |
