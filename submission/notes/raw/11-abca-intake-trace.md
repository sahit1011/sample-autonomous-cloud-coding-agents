# ABCA A1 — Intake and pre-compute admission trace (`bgagent submit` → `start-session`)

Repo `/Users/sahit2112/physarum_ai/abca` @ `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (main). Read-only: no builds/tests run, `git status --short` empty before and after. Labels: **V** = VERIFIED (lines read this session), **D** = DOCUMENTED (docs/comments only), **I** = INFERRED (conclusion from cited lines), **U** = UNVERIFIED. Scenario: `bgagent submit --repo owner/X --task "fix the typo in the README"`.

## 1. Scope and files read

| Read in full or every relevant function | Grep/header only |
|---|---|
| `cli/src/bin/bgagent.ts`; `cli/src/commands/submit.ts` 1-527; `cli/src/api-client.ts` 19-215; `cli/src/auth.ts` 19-36, 165-262 | `cli/src/config.ts` (36, 97, 291), `cli/src/types.ts` constants |
| `cdk/src/constructs/task-api.ts` 410-956 | `cdk/src/constructs/admission-queue-pickup.ts` 36-48, 112-148; `task-orchestrator.ts` 421-479; `task-table.ts` 57-94; `cdk/src/stacks/agent.ts` 666-688 |
| `cdk/src/handlers/create-task.ts`; `shared/create-task-core.ts` 19-960, 1017-1042; `shared/gateway.ts` 45-158 | `shared/sanitization.ts` 146-170; `shared/memory.ts` 193-230 |
| `shared/validation.ts` 36-127, 210-271; `shared/workflows.ts` (all); `shared/repo-config.ts` 28-214; `shared/budgets.ts` 86-128, 270-347, 400-477; `contracts/constants.json` 1-34 | `shared/compute-backend.ts` 48-55 |
| `cdk/src/handlers/orchestrate-task.ts` 19-300; `shared/orchestrator.ts` 43-52, 170-480, 577-936, 1296-1421 | `reconcile-stranded-tasks.ts` (grep), `reconcile-concurrency.ts` 19-50, `shared/cancel-task-core.ts` (grep) |
| `shared/preflight.ts` 20-260, 320-467; `shared/context-hydration.ts` 107-135, 300-354, 787-841, 920-1018, 1200-1558 | `docs/design/ORCHESTRATOR.md` 174-190, 315-322 |
| `cdk/src/handlers/reconcile-admission-queue.ts` 19-474 | Tests: names + the specific bodies cited below |

## 2. Ordered findings (call order)

Each finding: Path · Symbol · Lines · Caller→Callee · Input/Output · State · External deps · Failure · Tests.

### F1 CLI entry — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cli/src/bin/bgagent.ts` `program` 60, `program.addCommand(makeSubmitCommand())` 78, `run` 110-123, `require.main` guard 132-139 |
| Caller → callee | Node shim (`cli/package.json` bin) → `run(process.argv)` → commander → `submit` action |
| I/O | argv → `process.exitCode` (`CliError.exitCode` else 1, 121); error printed as `Error: <msg>` (115) |
| State | none |
| External | none |
| Failure | Every thrown error is caught in `run` and turned into exit code; deferred `process.exit` 50 ms (152-155) |
| Tests | `cli/test/commander-load.test.ts`, `cli/test/bin/` (names only, U) |

### F2 CLI `submit` local validation and request body — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cli/src/commands/submit.ts` `makeSubmitCommand` 65-275 |
| Caller → callee | commander → action 110 → `new ApiClient()` 228 → `client.createTask(body, opts.idempotencyKey)` 247 → optional `waitForTask` 267 |
| Local checks (in order) | `--pr`/`--review-pr` numeric + mutually exclusive 111-119; at least one of issue/task/pr/review-pr 120-122; `--repo` required unless `--workflow` 130-132; repo required with pr 133-135; `--issue` numeric 136; `--max-turns` int 1-500 139-143; `--max-budget` 0.01-100 144-148 (`MAX_BUDGET_USD_MIN/MAX`, `cli/src/types.ts:945,949`); `--approval-timeout` 149-161; `--microvm-sleep-after` 162/281-289; `--pre-approve` count/length/prefix 165-188; attachments ≤10, path-under-CWD, MIME allowlist, 500 KB inline / 3 MB total 191-204, 296-412. **No `owner/repo` format check in CLI** (repo passed through 232). |
| Workflow | none of `--workflow/--pr/--review-pr` + `--repo` → `workflow_ref = DEFAULT_CODING_WORKFLOW_ID` (`'coding/new-task-v1'`, `cli/src/types.ts:824`) 215-225 |
| Output body (scenario) | `{ repo: "owner/X", task_description: "fix the typo in the README", workflow_ref: "coding/new-task-v1" }`; no `max_turns`, `max_budget_usd`, `microvm_sleep_after_s` (spread only when set, 229-245). Idempotency key `undefined` unless `--idempotency-key`. |
| State | none locally (no presigned upload path in scenario: 251 false) |
| External | REST API via F3 |
| Failure | `CliError` thrown → F1 exit 1 |
| Tests | `cli/test/commands/submit.test.ts:102-137` asserts exactly `createTask({repo:'owner/repo', task_description:'Fix the bug', workflow_ref:'coding/new-task-v1'}, undefined)`; 192, 204, 214, 227, 352 for rejections |

### F3 `ApiClient.createTask` / `request` — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cli/src/api-client.ts` constructor 87-89, `getBaseUrl` 91-98, `request` 118-200, `createTask` 203-210 |
| Caller → callee | F2 → `request('POST','/tasks',req,headers)` → `getAuthToken()` (F4) → global `fetch` |
| I/O | URL `${config.api_url without trailing /}/tasks` (api_url already contains stage `/v1`, comment 94). Headers: `Authorization: <raw Cognito ID token>` (no `Bearer` prefix) **or** `X-API-Key` when `BGAGENT_API_KEY`/option set (127-129); `Content-Type: application/json`; `Idempotency-Key` only if provided (205-207). Body `JSON.stringify(req)`. Returns `res.data` of `{data: CreateTaskResponse}` envelope. |
| State | none |
| External | API Gateway (F5) |
| Failure | non-2xx → `ApiError(status, error.code, msg, request_id)` (172-178) or `HTTP_ERROR` (183-188); 2xx non-JSON → `CliError` (196). **No retry and no auto-generated idempotency key** in `createTask`. |
| Tests | `cli/test/api-client.test.ts` (names not enumerated, U) |

### F4 Token source — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cli/src/auth.ts` `getAuthToken` 191-194, `ensureFreshCredentials` 197-222, `isExpired` 224-233 (5-min buffer, 33-34), `refreshToken` 235-262; cache file `~/.bgagent/credentials.json` or `$BGAGENT_CONFIG_DIR` (`cli/src/config.ts:27-36`, mode `0o600` 32) |
| I/O | returns cached `id_token`; refreshes via Cognito `InitiateAuth REFRESH_TOKEN_AUTH` (240-246) |
| State | rewrites credentials file on refresh (`persistAuthResult` 173-183) |
| External | Cognito IdP (region/client_id from CLI config) |
| Failure | no creds → `CliError('Not authenticated…')` 200; `NotAuthorizedException`/`UserNotFoundException` → "Session expired" 257-258; others → "Token refresh failed" 261 |
| Tests | `cli/test/auth.test.ts` (U, not opened) |

### F5 API Gateway edge: WAF, throttle, Cognito authorizer — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cdk/src/constructs/task-api.ts`: stage `v1` throttle `throttlingRateLimit: 60`, `throttlingBurstLimit: 100` 461-464; WAF WebACL 482-584 (CRS for `/v1/tasks` minus `SizeRestrictions_BODY` 510-519; KnownBadInputs 551-557; `RateLimitRule` block, `limit: 1000`, `aggregateKeyType: 'IP'` 567-575); association 587-590; `CognitoUserPoolsAuthorizer` 593-595; `RequestValidator` 597-601; `cognitoAuthOptions` 603-607; `tasks.addMethod('POST', LambdaIntegration(createTaskFn), cognitoAuthOptions)` 933-934 |
| Lambda | `CreateTaskFn` Node 24 arm64, 512 MB, 15 s (666-675; `API_HANDLER_TIMEOUT_SECONDS=15` :48, `SCREENING_HANDLER_MEMORY_MB=512` :68). Env: REPO_TABLE_NAME, ORCHESTRATOR_FUNCTION_ARN, GUARDRAIL_ID/VERSION, ATTACHMENTS_BUCKET_NAME, BUDGET_TABLE_NAME, USER_POOL_ID (647-664). IAM: TaskTable/TaskEvents RW, RepoTable read, BudgetTable read, `lambda:InvokeFunction` on orchestrator, `bedrock:ApplyGuardrail` (767-857). **No `USER_CONCURRENCY_TABLE_NAME`** for create-task (contrast confirm-uploads 870). |
| Failure | WAF block / throttle 429 / authorizer 401 happen before Lambda (AWS behaviour, I). `RequestValidator` has no request model on POST /tasks, so body schema is not validated at the gateway (I: no `requestModels` on line 934). WAF window length not set → AWS default (U). |
| State | none |
| Tests | `cdk/test/constructs/task-api.test.ts:370-379` (all 6 task methods `COGNITO_USER_POOLS`), 381-391 (WAF rules incl. `RateLimitRule`), 508-509 (throttle 60/100) |

### F6 `create-task.ts` handler — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cdk/src/handlers/create-task.ts` `handler` 32-63; `shared/gateway.ts` `extractUserId` 51-57, `extractUserGroups` 63-69, `buildChannelMetadata` 104-110; `shared/validation.ts` `parseBody` 61-68 |
| Caller → callee | API GW proxy → `createTaskCore(body, {userId, teamIds, channelSource:'api', channelMetadata, idempotencyKey}, requestId)` 52-58 |
| I/O | `requestId = ulid()` 33; userId = `claims.sub` (or `authorizer.userId`); teamIds = `cognito:groups` claim → sorted unique array (`[]` if none); channelMetadata `{source_ip, user_agent, api_request_id}`; idempotency header read as `Idempotency-Key` or `idempotency-key` only (49) |
| Checks | no user → 401 `UNAUTHORIZED` 38-40; missing/invalid JSON → 400 `VALIDATION_ERROR` 43-46 |
| State | none |
| Failure | any throw from core (e.g. DDB PutItem error, `lookupRepo` throw) → 500 `INTERNAL_ERROR` 59-62 |
| Tests | `cdk/test/handlers/create-task.test.ts:115,135,145,154,210,243,265,275` |

### F7 `createTaskCore` — field/workflow validation (pre-I/O except repo lookup) — V
`cdk/src/handlers/shared/create-task-core.ts` `createTaskCore` 141-946. Caller: F6 (also webhook processors, out of scope). Every reject below returns before any write; no state written.

| # | Check | Lines | Reject |
|---|---|---|---|
| 1 | `workflow_ref` syntax (`/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*-v\d+(@[^\s]+)?$/`, `workflows.ts:194,203-207`) | 151-153 | 400 VALIDATION_ERROR |
| 2 | resolve ref; unknown id / unsatisfiable `@version` (`workflows.ts:248-274`). Absent ref → `default/agent-v1` (249-251) | 159-169 | 400 |
| 3 | workflow pinned model on allow-list (`disallowedWorkflowModel`, `workflows.ts:102-106`; no descriptor sets `modelId`, 112-159) | 177-180 | 400 |
| 4 | `requiresRepo && !repo` (coding/new-task-v1 `requiresRepo:true`, `workflows.ts:113-119`) | 185-187 | 400 |
| 5 | repo format `REPO_PATTERN` (`validation.ts:45`) | 188-190 | 400 |
| 6 | **Repo onboarding** — `lookupRepo` (F8) | 203-207 | **422 REPO_NOT_ONBOARDED** |
| 7 | blueprint `approval_gate_cap` integer and within [1,500] (`contracts/constants.json:2-6`) | 208-250 | 503 SERVICE_UNAVAILABLE |
| 8 | `task_description` is string | 257-259 | 400 |
| 9 | `hasTaskSpec` — new-task needs `oneOf [issue_number, task_description]`, description must be non-blank (`validation.ts:82-97,106-118`) | 261-263 | 400 |
| 10 | `pr_number` positive int; required iff pr workflow | 266-275 | 400 |
| 11 | `issue_number` positive int | 280-283 | 400 |
| 12 | description ≤ 10 000 chars (`validation.ts:40,247-249`) | 285-287 | 400 |
| 13 | `max_turns` int 1-500 (`validation.ts:36-38,218-224`) | 289-292 | 400 |
| 14 | `max_budget_usd` finite 0.01-100 (`validation.ts:231-240`) | 298-301 | 400 |
| 15 | `trace` strict boolean | 307-309 | 400 |
| 16 | attachments (`validateAttachments`) and bucket configured | 313-328 | 400 / 503 |
| 17 | `approval_timeout_s` int 30-3600 | 335-356 | 400 |
| 18 | `microvm_sleep_after_s` int 0-3600, default 60 | 358-365 | 400 |
| 19 | `initial_approvals` array ≤ max, each parsed (`checkInitialApproval` 953+) | 369-395 | 400 |

Tests: `cdk/test/handlers/shared/create-task-core.test.ts:378,417,427,455,816-836,865,886-901,930,940,993,1003`; `validation.test.ts`, `workflows.test.ts` (names only, U).

### F8 `lookupRepo` (onboarding gate) — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cdk/src/handlers/shared/repo-config.ts` `lookupRepo` 157-189 |
| Caller → callee | F7 #6 → DDB `GetCommand{TableName: REPO_TABLE_NAME, Key:{repo}}` 165-168 |
| I/O | `"owner/repo"` (exact string key, no case normalization) → `{onboarded, config}` |
| Rules | env unset → `{onboarded:true}` (gate disabled, warn) 159-162; no row → false; `status !== 'active'` → false; else true + RepoConfig |
| State | none |
| External | DynamoDB RepoTable (rows written by `Blueprint` construct at deploy, `agent.ts:433`) |
| Failure | DDB error → throws → F6 → **500** (not 503) 181-188 |
| Tests | `create-task-core.test.ts:865` (422), `:1246` (single GetItem); `repo-config.test.ts` |

### F9 Idempotency — V
| Field | Value |
|---|---|
| Path / symbol / lines | `create-task-core.ts` 397-456; `replayResponse` 1017-1028; key regex `^[a-zA-Z0-9_-]{1,128}$` (`validation.ts:47-48,125-127`) |
| Order | after all field validation and onboarding; **before** budget, guardrail, ID mint (comment 397-399) |
| Logic | `Query IdempotencyIndex` (`idempotency_key = :key`, Limit 1) 405-411 → `GetCommand` by task_id 415-418 → missing audit fields → 500 (428-438); different `user_id` → **409 DUPLICATE_TASK** (439-441); same user → **200** + `Idempotent-Replay: true` header, no write, no orchestrator invoke (447, 1027). GSI hit but record gone → warn and continue as new (449-455). |
| State | none on any path |
| External | DynamoDB TaskTable GSI (`task-table.ts:62,94`) |
| Failure | bad key → 400; DDB error → throw → 500 |
| Notes (I) | Not atomic: the later PutItem conditions only on the fresh ULID `task_id` (831), and GSI reads are eventually consistent, so two concurrent submits with the same key can both create tasks. Key namespace is global, so another user's key yields 409. |
| Tests | `create-task-core.test.ts:574,610,641,669,690,736`; `create-task.test.ts:210,243,252` |

### F10 Monthly budget admission — V
| Field | Value |
|---|---|
| Path / symbol / lines | `create-task-core.ts` 458-517 → `shared/budgets.ts` `checkBudgetAdmission` 404-477, `loadBudgetStates` 303-346, `batchGetItems` 273-297 (ConsistentRead), `assertSupportedScopeCount` 94-101 |
| I/O | (userId, teamIds from JWT) → `{teamIds, period 'YYYY-MM' UTC, blocked}`. API path always supplies `teamIds` (array) → branch 439-446: BatchGet `USER#<sub>` + `TEAM#<g>` × {`CONFIG`, period}. A scope blocks when `hard_stop === true` and `spend/limit*100 >= 100` (`exceeded_percent`, `contracts/constants.json:31`); ≥80 % only logs (448-460). No CONFIG row → scope ignored. |
| State | none (read-only). `team_ids` later persisted on the task (775) |
| External | DynamoDB BudgetTable; Cognito only on headless path (`resolveTeamIds` 203, not used by CLI path) |
| Failure | blocked → **429 BUDGET_EXCEEDED** (495-516); `BudgetScopeLimitError` (>98 teams) → 400 (466-481); any other error → **503 fail-closed** (482-493). `BUDGET_TABLE_NAME` unset → no states → admitted (307). |
| Notes (I) | Reactive: compares recorded month spend, not this task's prospective cost; the request's `max_budget_usd` is not compared with remaining budget. |
| Tests | `create-task-core.test.ts:131,155-192` (429, asserts no DDB/Lambda/Bedrock call), 194-211 (503), 213-233 (400); `budgets.test.ts:62,204,238,268,343,357` |

### F11 Submit-time guardrail on description — V
| Field | Value |
|---|---|
| Path / symbol / lines | `create-task-core.ts` 519-543; client built only if `GUARDRAIL_ID && GUARDRAIL_VERSION` (107-113) |
| I/O | `ApplyGuardrailCommand{source:'INPUT', content:[task_description]}` |
| State | none |
| External | Amazon Bedrock Guardrails (paid API call, but not agent compute) |
| Failure | `GUARDRAIL_INTERVENED` → 400 "blocked by content policy" 530-533; API error → **503 fail-closed** 534-542; env unset → **skipped** (fail-open, dev fallback; stack wires it, `agent.ts:680-681`) |
| Tests | `create-task-core.test.ts:552,563`; `create-task.test.ts:292,305,314` |

### F12 Attachments (not exercised by scenario) — V (structure only)
`create-task-core.ts` 549-750: ULID minted 549; inline screen → S3 put with cleanup on failure; url → `pending`; presigned → `PENDING_UPLOADS` status (768-769) and orchestrator is **not** invoked (876-878). State written on this path before the task row: S3 objects under `${prefix}${userId}/${taskId}/…` (625). Scenario has no attachments → skipped.

### F13 Persist, audit event, orchestrator invoke — V
| Field | Value |
|---|---|
| Path / symbol / lines | `create-task-core.ts` branch name 760-764; status 768-769; record 772-825; **PutItem** 828-832; `task_created` 836-858; invoke 878-897; response 945 |
| Scenario values | `task_id` = ULID; `status: SUBMITTED`; `branch_name: bgagent/<ULID>/fix-the-typo-in-the-readme` (`gateway.ts:91-97,150-158`, slug ≤50 chars, hand-traced); `resolved_workflow {id:'coding/new-task-v1', version:'1.0.0'}`; `status_created_at: SUBMITTED#<now>`; `microvm_sleep_after_s: 60`; `approval_gate_count: 0`; `approval_gate_cap` = blueprint value or 50; no `max_turns`/`max_budget_usd` stored when not given (293-302) |
| State | TaskTable PutItem `ConditionExpression: attribute_not_exists(task_id)`; TaskEvents `task_created` with `{repo, issue_number, channel_source}` |
| External | DynamoDB; Lambda `InvokeCommand{FunctionName: ORCHESTRATOR_FUNCTION_ARN, InvocationType:'Event', Payload: {"task_id": <id>}}` |
| Output | **201** `{data: TaskDetail}` |
| Failure | PutItem error → throw → 500 (no task). Event write failure → logged, continue (852-858). **Invoke failure → logged only, still 201** (890-896); task remains SUBMITTED (backstop: stranded-task reconciler, `reconcile-stranded-tasks.ts:61-62` 1200 s — boundary, header only). |
| Tests | `create-task-core.test.ts:771-779` (201 when orchestrator invoke fails), 781-792 (201 when event write fails) |

### F14 Orchestrator `load-task` — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cdk/src/handlers/orchestrate-task.ts` `durableHandler` 84; step `load-task` 88-90 → `shared/orchestrator.ts` `loadTask` 174-184 |
| Input contract | event `{task_id, queue_pickup_id?}` (52-62; pickup id is a nonce, unused) |
| I/O | GetItem (eventually consistent here) → `TaskRecord`; result checkpointed by durable SDK (D: comments 125-128, 1363-1365; SDK source not available, U) |
| Failure | missing → `Error('Task … not found')` thrown (180-182) |
| Tests | `orchestrate-task.test.ts:113` (`describe('loadTask')`) |

### F15 `load-blueprint` — V
| Field | Value |
|---|---|
| Path / symbol / lines | `orchestrate-task.ts` 99-106 → `orchestrator.ts` `loadBlueprintConfig` 381-437 → `repo-config.ts` `loadRepoConfig` 211-214 → `compute-backend.ts` `resolveRepositoryBackend` 48-55 |
| Output | `BlueprintConfig` {compute_type, runtime_arn (repo or `RUNTIME_ARN`), model_id, max_turns, max_budget_usd, memory_token_budget, system_prompt_overrides, github_token_secret_arn (repo or platform `GITHUB_TOKEN_SECRET_ARN`), poll_interval_ms clamped 5 s-300 s (340-342, 403-415), build/lint cmds, cedar_policies, approval_gate_cap, registry refs} |
| Checks | repo pin `compute_type` not in `DEPLOYED_COMPUTE_TYPE` → throw (compute-backend 51-53). Onboarding is **not** re-checked: a repo removed after submit yields `null` config → platform defaults (I, 389, repo-config 175-177) |
| State | on throw: `failTask(task.status, …, releaseConcurrency=false)` → SUBMITTED→FAILED + `task_failed` event (103) |
| Tests | `orchestrate-task.test.ts:898` (`describe('loadBlueprintConfig')`), 1876 (exclusive deployment routing) |

### F16 `admission-control` (the only concurrency slot) — V
| Field | Value |
|---|---|
| Path / symbol / lines | `orchestrate-task.ts` 112-153 → `orchestrator.ts` `admissionControl` 191-212; `queueTask` 1303-1330; `transitionTask` 221-278 |
| Logic | strongly consistent re-read; terminal → return false (end) 114-117. `UpdateCommand` on UserConcurrency: `SET active_count = if_not_exists(active_count,0)+1` with `attribute_not_exists(active_count) OR active_count < :max` (193-204). `:max = MAX_CONCURRENT` = env `MAX_CONCURRENT_TASKS_PER_USER`, code fallback `'3'` (49); stack sets 10 (`agent.ts:666`, `task-orchestrator.ts:421,471`). |
| At cap | `ConditionalCheckFailedException` → false → `queueTask(current)`: `transitionTask(SUBMITTED→QUEUED, {queued_at (first time only), admission_attempts+1})` + `admission_queued` event {reason:'concurrency_limit'} (1305-1323); Linear/Jira notices on first queue only (131-146; no-op for `channel_source:'api'`). Handler returns (151-153). No slot held while QUEUED. |
| State | admitted: `UserConcurrency.active_count += 1` (task status unchanged, still SUBMITTED) |
| Failure | other DDB errors rethrown (210) → step retry by durable runtime (D, U for retry policy). Queue transition lost to cancel → false, no event (1314-1316) |
| Tests | `orchestrate-task.test.ts:126-145` (admit / cap false / rethrow), 1602-1655 (queueTask, never touches counter 1648); `orchestrate-task-handler.test.ts:205-247` (queue notices) |

### F17 `pre-flight` — V
| Field | Value |
|---|---|
| Path / symbol / lines | `orchestrate-task.ts` 156-188 → `preflight.ts` `runPreflightChecks` 358-467; `checkGitHubReachability` 124-157 (`GET https://api.github.com/rate_limit`); `checkRepoAccess` 159-254 (`GET /repos/{repo}`, `permissions.push`, else GraphQL `viewerPermission` 91-118); `checkRuntimeAvailability` 325-328 |
| Inputs | `(task.repo, blueprintConfig, task.pr_number, workflowIsReadOnly, workflowRequiresRepo)`; README task: readOnly=false → needs push (`WRITE/MAINTAIN/ADMIN`, 70, 217-221) |
| Logic | repo-less → pass 370-372; token resolved from Secrets Manager (`resolveGitHubToken`, context-hydration 371) — failure → `GITHUB_TOKEN_SECRET_MISSING/UNREADABLE/GITHUB_UNREACHABLE` 390-418; checks in parallel with 5 s timeout each (67, 422-426); primary failure by priority 331-352. **No token ARN → all GitHub checks skipped, pass** (444-446). Runtime check only if `PREFLIGHT_CHECK_RUNTIME==='true'` and is a stub that always passes (325-328, 449-451). |
| State | fail: `failTask(current.status, "Pre-flight check failed: …", releaseConcurrency=true)` → FAILED + `task_failed` + slot decrement (`decrementConcurrency` 1378-1398, conditional `active_count > 0`), then `preflight_failed` event {reason, detail, checks} (170-178). Throw → failTask then rethrow (180-183). |
| External | Secrets Manager; GitHub REST + GraphQL |
| Failure | rate-limited 403 classified as GITHUB_UNREACHABLE not no-access (171-176) |
| Tests | `cdk/test/handlers/shared/preflight.test.ts:87,104,118,185,199,244,260,342,493,511,528` |

### F18 `hydrate-context` (prompt for README task) — V
| Field | Value |
|---|---|
| Path / symbol / lines | `orchestrate-task.ts` 191-199 → `orchestrator.ts` `hydrateAndTransition` 577-936 → `context-hydration.ts` `hydrateContext` 1263-1558, `enforceTokenBudget` 801-841, `assembleUserPrompt` 980-1018, `screenWithGuardrail` 306-354, `buildContentTrust` 1207-1231 |
| State (order) | `transitionTask(SUBMITTED→HYDRATING)` 579; `hydration_started` 580; (PR only) branch_name update 613-628; (issue only) issue_title 631-646; `prompt_version` update 654-666; (registry assets) `resolved_assets` + warnings 768-799; `hydration_complete` {sources, token_estimate, truncated, prompt_version, has_memory_context, content_trust} 926-934 |
| README-task path | not PR (`workflowUsesPr`), no `issue_number` → **no GitHub call, no token resolution** in hydration (1310-1328); memory loaded if `MEMORY_ID` (1330-1332, fail-open; `memory.ts:222-224`); sources `['memory'?, 'task_description']`; prompt = `"Task ID: <id>\nRepository: owner/X\n\n## Task\n\n<sanitizeExternalContent(desc)>"` (989-1009, `join('\n')`); **no guardrail call** — description already screened at submit (1482-1487); memory context is included unscreened with trust label `memory` (1215-1216). |
| Output (handoff payload) | `orchestrator.ts:829-918`: `repo_url, task_id, user_id, branch_name, resolved_workflow, prompt, max_turns = task ?? blueprint ?? 100` (`validation.ts:34`), `max_budget_usd` only if task or blueprint sets it ("absent means unlimited", 668-669), `model_id/system_prompt_overrides/build_command/lint_command/cedar_policies/resolved_assets` from blueprint, `task_started_at`, approval fields, `approval_gate_cap` if valid, `prompt_version`, `memory_id`, `hydrated_context`, `channel_source`, `channel_metadata`, `attachments` |
| Failure | `guardrail_blocked` (issue/PR content only) → `guardrail_blocked` event + throw (594-610); `GuardrailScreeningError`, attachment, missing/unreadable secret, `RequiredContextUnavailableError`, Type/Range/ReferenceError propagate (1502-1539); other infra errors → **fallback minimal prompt** with `fallback_error` (1540-1556). Step catch: `failTask(HYDRATING→FAILED, releaseConcurrency=true)` then rethrow (194-197). |
| External | DynamoDB; AgentCore Memory; Bedrock Guardrail (issue/PR/URL attachments only); Registry (if refs); S3 (URL attachments) |
| Tests | `orchestrate-task.test.ts:157` (SUBMITTED→HYDRATING + payload), 185 (max_turns default 100), 242, 286, 1091, 1102, 1716; `context-hydration.test.ts:794-802` (description-only: sources `['task_description']`, no fetch), 897/908 (memory fail-open), 1677 (no guardrail for new_task without issue); `orchestrator-hydration.test.ts:109,135` |

### F19 Admission-queue pickup → orchestrator re-entry — V
| Field | Value |
|---|---|
| Path / symbol / lines | `cdk/src/handlers/reconcile-admission-queue.ts` `handler` 356-474; `listQueuedTasks` 127-161 (StatusIndex `status=QUEUED`, ascending `created_at`, paginated); `readActiveCount` 164-171; `pickUpTask` 246-306; `requeueAfterInvokeFailure` 209-236; `expireQueuedTask` 312-354. Schedule `rate(1 minute)` (`admission-queue-pickup.ts:41,146-148`); env cap 10 / max age 86400 (122-123, 45) |
| Logic | group by user preserving FIFO 383-391; expire age > `QUEUE_MAX_AGE_SECONDS` first (age from **`created_at`**, 152, 397) → QUEUED→FAILED cond. + `task_failed {reason:'queue_timeout'}`; `available = MAX_CONCURRENT − active_count` (read-only, 419); pick `live.slice(0, available)`: QUEUED→SUBMITTED conditional (249-261), `queue_pickup` event, `Invoke Event {task_id, queue_pickup_id: ulid()}` (279-286) → re-enters F14 with a fresh durable execution (I from 54-60 comment). Orchestrator's `admissionControl` remains sole counter writer; lost race → re-queued by F16. |
| Failure | invoke error → conditional SUBMITTED→QUEUED restore (296); restore failure → left SUBMITTED for stranded reconciler (225-234); per-user read error skips user (420-427); query error throws (369-376); level `error` when no progress and failures (470-472) |
| State | TaskTable status flips; TaskEvents `queue_pickup` / `task_failed`; no counter writes |
| Tests | `cdk/test/handlers/reconcile-admission-queue.test.ts:88-455` (FIFO 136, per-user isolation 183, race 228, invoke-failure requeue 252/287, systemic outage 318, expiry 387, pagination 455); `cdk/test/constructs/admission-queue-pickup.test.ts` |

## 3. Stage table

Pre-compute class: **L** = Lambda-only, no slot held, no task row yet (or row without slot); **S** = runs while holding a UserConcurrency slot but before any agent compute session.

| # | Stage | Owning file:symbol:lines | Check / limit applied | Reject behavior | State written | Class |
|---|---|---|---|---|---|---|
| 1 | CLI parse/validate | `cli/src/commands/submit.ts:makeSubmitCommand:110-245` | flag combos, max-turns 1-500, budget 0.01-100, attachments | `CliError`, exit 1 | none | L (client) |
| 2 | CLI auth | `cli/src/auth.ts:getAuthToken:191-222` | cached ID token, refresh 5 min early | `CliError` "Not authenticated"/"Session expired" | creds file on refresh | L (client) |
| 3 | WAF | `cdk/src/constructs/task-api.ts:WebAcl:482-584` | CRS, KnownBadInputs, 1000 req/IP rate rule | 403 at edge (AWS, I) | none | L (edge) |
| 4 | Stage throttle | `task-api.ts:461-464` | 60 rps / burst 100 (stage-wide) | 429 at gateway (AWS, I) | none | L (edge) |
| 5 | Cognito authorizer | `task-api.ts:593-607,933-934` | valid ID token | 401 at gateway | none | L (edge) |
| 6 | Handler identity/body | `cdk/src/handlers/create-task.ts:handler:37-49` | `sub` present, JSON body | 401 / 400 | none | L |
| 7 | Workflow resolve + model | `shared/create-task-core.ts:createTaskCore:151-180` | ref syntax, known id/version, model allow-list | 400 | none | L |
| 8 | Repo presence/format | `create-task-core.ts:185-190` | requiresRepo, `REPO_PATTERN` | 400 | none | L |
| 9 | Onboarding + gate cap | `create-task-core.ts:203-251` → `repo-config.ts:lookupRepo:157-189` | RepoTable row `status=active`; cap 1-500 | 422 REPO_NOT_ONBOARDED / 503 / 500 on DDB error | none | L |
| 10 | Field validation | `create-task-core.ts:257-395` | description ≤10k & non-blank, pr/issue ints, max_turns 1-500, max_budget 0.01-100, trace bool, attachments, approval timeout 30-3600, sleep 0-3600, initial_approvals | 400 (503 if bucket missing) | none | L |
| 11 | Idempotency | `create-task-core.ts:397-456` | key regex; GSI lookup | 400 / 409 other user / 500 incomplete; **200 replay** | none | L |
| 12 | Monthly budget | `create-task-core.ts:458-517` → `budgets.ts:checkBudgetAdmission:404-477` | hard_stop user/team spend ≥100 % | 429 BUDGET_EXCEEDED / 400 / 503 fail-closed | none | L |
| 13 | Description guardrail | `create-task-core.ts:519-543` | Bedrock ApplyGuardrail INPUT | 400 blocked / 503 fail-closed / skip if unset | none | L |
| 14 | Attachment screening | `create-task-core.ts:549-750` | screening, total size | 400/503/500 | S3 objects (cleaned on failure) | L (n/a in scenario) |
| 15 | Persist + event + invoke | `create-task-core.ts:828-897` | PutItem `attribute_not_exists(task_id)` | 500 on PutItem error; invoke error swallowed → 201 | **Task SUBMITTED**, `task_created` | L |
| 16 | load-task | `orchestrate-task.ts:durableHandler:88-90` → `orchestrator.ts:loadTask:174-184` | row exists | throw | none | L |
| 17 | load-blueprint | `orchestrate-task.ts:99-106` → `orchestrator.ts:loadBlueprintConfig:381-437` | repo `compute_type` deployed; poll clamp | SUBMITTED→FAILED, no slot release | FAILED + `task_failed` on error | L |
| 18 | admission-control | `orchestrate-task.ts:112-153` → `orchestrator.ts:admissionControl:191-212`, `queueTask:1303-1330` | per-user `active_count < MAX_CONCURRENT` (10 deployed) | **not rejected**: SUBMITTED→QUEUED + `admission_queued` | **slot +1** or QUEUED | **allocates slot** |
| 19 | pre-flight | `orchestrate-task.ts:156-188` → `preflight.ts:runPreflightChecks:358-467` | token secret, GitHub reachable, repo push permission, PR open/not fork | FAILED + `task_failed` + `preflight_failed`, slot −1 | FAILED | S |
| 20 | hydrate-context | `orchestrate-task.ts:191-199` → `orchestrator.ts:hydrateAndTransition:577-936` → `context-hydration.ts:hydrateContext:1263-1558` | token budget 100k (est.), issue/PR guardrail, attachment token budget, registry fail-closed | FAILED (from HYDRATING), slot −1; infra errors → minimal fallback prompt | HYDRATING, `hydration_started/complete`, `prompt_version` | S |
| 21 | Queue pickup (re-entry) | `reconcile-admission-queue.ts:handler:356-474` | read-only capacity; 24 h age from `created_at` | QUEUED→FAILED `queue_timeout` | QUEUED→SUBMITTED, `queue_pickup`, re-invoke → stage 16 | L |
| — | **BOUNDARY** start-session | `orchestrate-task.ts:203-300` | — | — | — | compute |

## 4. Boundaries handed off (not traced)

| Boundary | Handoff file:line | Contract handed over |
|---|---|---|
| Compute strategies / agent session | `orchestrate-task.ts:225` `resolveComputeStrategy(blueprintConfig)`; `:241-250` `startSessionWithRetry(strategy, {taskId, userId, payload, blueprintConfig, readOnly}, {emitRetryEvent, logger, taskId})`; on success `transitionTask(HYDRATING→RUNNING, {session_id, started_at, compute_type, compute_metadata, agent_runtime_arn?})` `:268-274` | `payload` = return of `hydrateAndTransition` (`orchestrator.ts:829-918`, fields in F18); `blueprintConfig` from F15 |
| Stranded-task reconciler | `reconcile-stranded-tasks.ts:61-62` (`STRANDED_TIMEOUT_SECONDS` default 1200) | sweeps SUBMITTED/HYDRATING rows (header-level only) |
| Concurrency reconciler | `reconcile-concurrency.ts:31-47` recount filter `SUBMITTED, HYDRATING, RUNNING, FINALIZING` | not traced further |
| AgentCore Memory | `context-hydration.ts:1330-1332` → `memory.ts:loadMemoryContext:193` | `(memoryId, repo, task_description, memoryTokenBudget)` → `MemoryContext | undefined` |
| Registry | `orchestrator.ts:767` `resolveRegistryAssets` → `makeRegistryClient().resolve` | registry refs from RepoConfig |
| Channel feedback (Linear/Jira) | `orchestrate-task.ts:131-146` | only for non-API channels |
| Durable execution SDK semantics | `@aws/durable-execution-sdk-js` (`withDurableExecution`, `context.step`) | step checkpoint/retry policy: SDK not present in `node_modules` → U |

## 5. Verified vs assumptions

**VERIFIED (lines read):** all F1-F19 rows above; CLI body for scenario (test `submit.test.ts:102-137`); 201 even when orchestrator invoke fails (`create-task-core.ts:890-896`, test 771); concurrency checked only in orchestrator (`orchestrator.ts:191-212`), never at submit (CreateTaskFn has no concurrency table env, `task-api.ts:647-664`); pre-flight runs after slot acquisition (`orchestrate-task.ts:112-188`); runtime pre-flight is a stub (`preflight.ts:325-328`); README task hydration makes no GitHub call and no guardrail call (`context-hydration.ts:1310-1328,1482-1487`; test 794-802, 1677); default `max_turns` 100 and no default `max_budget_usd` (`orchestrator.ts:668-669,855`, `validation.ts:34`); queue age measured from `created_at` (`reconcile-admission-queue.ts:152,397`); `cancel-task-core.ts` has no concurrency-counter reference (`grep -n "decrement\|CONCURRENCY\|active_count"` → empty).

**INFERRED:** gateway 401/403/429 are AWS behaviours of the configured authorizer/WAF/throttle; body is not schema-validated at API GW (no request model); idempotency is racy (GSI eventual consistency + condition on fresh task_id); `sanitizeExternalContent` leaves "fix the typo in the README" unchanged (regexes `INSTRUCTION_PREFIXES`/`INJECTION_PHRASES` not read); pickup re-invoke starts a fresh durable execution (code comment 54-60); slot leak in this case: a cancel landing between `admission-control` and `hydrate-context` makes `transitionTask(SUBMITTED→HYDRATING)` fail, then `failTask(HYDRATING→FAILED)` fails its condition, so `transitioned=false` and no decrement happens (`orchestrator.ts:1350-1371`). The concurrency reconciler (15 min) is the backstop.

**DOCUMENTED only:** durable step retry on throw (code comments `orchestrate-task.ts:125-128`, `orchestrator.ts:1363-1365`); Blueprint rows created at deploy (`agent.ts:433`, construct not read).

**UNVERIFIED:** retry count/backoff of `context.step`; WAF rate window; `cli/test/api-client.test.ts` and `auth.test.ts` contents.

**Doc-vs-code conflicts (new, beyond Stage-1 C1-C9):**
| # | Doc | Code |
|---|---|---|
| D1 | `ORCHESTRATOR.md:115` SUBMITTED→FAILED "Admission rejected: Repo not onboarded, validation error" | No row is written. Submit returns 422/400 before PutItem (`create-task-core.ts:205-207, 828`) |
| D2 | `ORCHESTRATOR.md:178-184` admission order onboarding → concurrency → system → rate-limit → idempotency | Code order: validation → onboarding → idempotency → budget → guardrail → persist (submit); concurrency later in the orchestrator. System concurrency and rate limit are NOT FOUND (Stage-1 C3/C4) |
| D3 | `ORCHESTRATOR.md:319` "Admission DynamoDB unavailable: Retry 3x with backoff, then reject" | `admissionControl` rethrows (`orchestrator.ts:210`). No explicit retry config on `context.step` (`grep retryStrategy orchestrate-task.ts` → none) |
| D4 | `orchestrate-task.ts:155` comment "verify external dependencies before consuming AgentCore runtime" + `ORCHESTRATOR.md:190` | True for compute, but the per-user slot is already taken (pre-flight follows admission-control) |
| D5 | Assignment brief "guardrail screening ~688-708" in `orchestrator.ts` | 688-708 is the URL-attachment screening config. The hydrated-context guardrail block is at `orchestrator.ts:592-610`, and screening calls are at `context-hydration.ts:1452,1485-1487` |

## 6. Open questions

1. Durable SDK: is a step that threw retried automatically, and how often? This decides whether F15-F18 rethrows re-run idempotently. SDK source is absent.
2. Does anything release the slot when a task is cancelled between `admission-control` and `hydrate-context`, other than `reconcile-concurrency` (15 min)? `cancel-task-core.ts` does not touch the counter.
3. `reconcile-concurrency.ts:40-47` counts SUBMITTED tasks, which may not hold a slot yet, and leaves out AWAITING_APPROVAL. Is that intentional? Boundary, not traced.
4. Can duplicate async deliveries of the same `{task_id}` event start two durable executions? If one did, the second run's `hydrate-context` failure path could call `failTask(HYDRATING→FAILED)` against the first run's task. Depends on SDK/Lambda dedup (U).
5. Direct API callers that send `repo` without `workflow_ref` get `default/agent-v1`, not the PR-opening coding workflow (`create-task-core.test.ts:886-901`). Only the CLI pins `coding/new-task-v1` (`submit.ts:215-225`). Does the web console send it too? Not inspected.
