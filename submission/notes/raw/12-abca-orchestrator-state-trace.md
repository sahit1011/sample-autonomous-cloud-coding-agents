# A2 — ABCA orchestrator session lifecycle, task state and crash recovery (U1.b + U1.c enforcement side)

Repo `/Users/sahit2112/physarum_ai/abca` @ `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (main). Read-only; no builds, tests, network or git writes.
Labels: **V** = VERIFIED (lines read this session) · **D** = DOCUMENTED only · **I** = INFERRED (conclusion from cited V lines) · **U** = UNVERIFIED.
Paths below are relative to the repo root; `orch.ts` = `cdk/src/handlers/shared/orchestrator.ts`, `ot.ts` = `cdk/src/handlers/orchestrate-task.ts`.

## 1. Scope and files read

Read in full: `ot.ts` (1-707); `orch.ts` 20-588, 800-1421; `shared/compute-strategy.ts`; `shared/agent-heartbeat.ts`; `shared/session-start-retry.ts`; `strategies/agentcore-strategy.ts`; `strategies/ecs-strategy.ts`; `shared/cancel-task-core.ts`; `reconcile-stranded-tasks.ts`; `reconcile-concurrency.ts`; `constructs/task-status.ts` 40-162; `constructs/task-table.ts` 100-208; `task-events-table.ts`; `user-concurrency-table.ts`; `shared/microvm/task-poll.ts`; `agent/src/task_state.py` 60-400 (write contracts only).
Read in part: `microvm/supervisor.ts` (30-100, 171-200, 315-325, 405-415, 532-558); `strategies/lambda-microvm-strategy.ts` (outline + 110-118); `constructs/task-orchestrator.ts` (30-60, 440-475, 590-660, 815-859); `stacks/agent.ts` (855-866, 1580-1631, gating 1866); `reconcile-stranded-orchestrations.ts` (19-153); `sweep-pr-outcomes.ts` (195-275); `shared/pr-outcome.ts` (19-140, 340-464); `shared/scoreboard.ts` 338-356; `confirm-uploads.ts` (468-515, 770-845); `slack-interactions.ts` 130-160; `create-task-core.ts` 872-896; `fanout-task-events.ts` 97-245, 362-392; `constructs/orchestration-reconciler.ts` 145-161; `iteration-heartbeat-sweep.ts` header; agent call sites `pipeline.py` 560-581, 1185-1198, 1930-1990, `server.py` 220-250, 480-500, 748-800; `docs/design/ORCHESTRATOR.md` 210-245, 322-345, 355-372.
Tests read (names + selected bodies): `cdk/test/handlers/orchestrate-task-handler.test.ts` (20-60, 120-335), `orchestrate-task.test.ts` (names), `reconcile-stranded-tasks.test.ts`, `reconcile-concurrency.test.ts`, `session-start-retry.test.ts`, `task-status.test.ts`, `strategies/agentcore-strategy.test.ts`, `cancel-task.test.ts`, `sweep-pr-outcomes.test.ts` (names).
Not available: `@aws/durable-execution-sdk-js` source — `ls node_modules cdk/node_modules` → "No such file or directory"; `yarn.lock:897-899` pins 3.0.0. All SDK checkpoint/replay semantics are therefore **D/U**.

## 2. Ordered findings

### F1 — `start-session` step (ot.ts:203-400)
| Field | Evidence |
|---|---|
| Symbol / lines | durable step `'start-session'` ot.ts:203-400; retry override for MicroVM only `{retryStrategy: () => ({shouldRetry:false})}` ot.ts:398-400 (V) |
| Caller → callee | `durableHandler` → `loadTask(taskId,true)` (non-MicroVM pre-check ot.ts:219-224) → `resolveComputeStrategy` (compute-strategy.ts:157-171, switch agentcore/ecs/lambda-microvm) → `startSessionWithRetry` (session-start-retry.ts:96-157) → `strategy.startSession` → `buildComputeMetadata` (orch.ts:358-374) → `transitionTask(HYDRATING→RUNNING)` ot.ts:268-274 → `emitTaskEvent('session_started')` ot.ts:284-292 (V) |
| Input contract | `{taskId, userId, payload, blueprintConfig, readOnly}` ot.ts:226-234; payload = `hydrateAndTransition` return (F2) (V) |
| Output | `SessionHandle` (compute-strategy.ts:46-49): agentcore `{sessionId=randomUUID, runtimeArn}`; ecs `{sessionId=taskArn, clusterArn, taskArn}`; microvm `{sessionId=microvmId, microvmId, endpoint,…}`; or `MicrovmStartFailure`/`null` (MicroVM only) (V) |
| State changes | TaskTable: `status=RUNNING, status_created_at, updated_at, session_id, started_at, compute_type, compute_metadata` (+`agent_runtime_arn` for agentcore) conditional on `status=HYDRATING` (ot.ts:268-274, orch.ts:233-277). TaskEvents: `session_start_retry` (optional), `session_started` (V) |
| External deps | AgentCore `InvokeAgentRuntime` with `runtimeSessionId=randomUUID()`, `runtimeUserId` (agentcore-strategy.ts:45-67); ECS `RunTask` with `clientToken: taskId` (ecs-strategy.ts:271-298) + S3 payload PutObject (192-205); MicroVM `RunMicrovm` via `claimMicrovmStart` receipt (lambda-microvm-strategy.ts:740-813) (V) |
| Failure behaviour | Transient error → retried once in-process (session-start-retry.ts:117-140); non-transient re-thrown. Non-MicroVM catch: `failTask(HYDRATING→FAILED, release=true)` then rethrow → durable step retried with SDK default strategy → re-run sees FAILED and throws `Task is FAILED, no session started` (ot.ts:220-223, 395-396). MicroVM: records FAILED and returns `microvmStartFailure`, then `record-start-failure` + `finalize-before-session` steps (ot.ts:378-441). Only MicroVM reaps a started-but-unregistered computer (ot.ts:347-360) (V) |
| Tests | `orchestrate-task-handler.test.ts:251-332` (one session; no session on re-run after failure; no session after cancel during hydration; session_started emit failure does not cause second session); `session-start-retry.test.ts:53-256`; `agentcore-strategy.test.ts:44-199`; `orchestrate-task-microvm.test.ts:477` (guest marks RUNNING first) (V) |

Notes: (i) AgentCore `pollSession` is a stub returning `running` (agentcore-strategy.ts:83-86) and is never called by the poll loop because `computeStrategy` is built only for ECS (ot.ts:445-447) (V). (ii) Comment ot.ts:341-346 says the orchestrator role "may not be granted" `StopTask`/`StopRuntimeSession`; the construct grants both (`task-orchestrator.ts:606-611`, `:646-650`) — code-comment vs code conflict (V).
(iii) **Race not handled for agentcore/ECS** (I): the agent's `write_running` uses `#s IN (:submitted, :hydrating)` (task_state.py:200-206), so it can flip the row to RUNNING before ot.ts:268 runs. Then `transitionTask(HYDRATING→RUNNING)` fails its condition, `failTask(HYDRATING…)` is a silent no-op (orch.ts:1351-1362), and the step rethrows. On the SDK retry, the pre-check reads RUNNING (not terminal), so it calls `startSession` again. AgentCore generates a fresh UUID on each call, which means a second live session; ECS dedups via `clientToken`. The `alreadyRegistered` guard exists only for MicroVM (ot.ts:259-266). Only MicroVM has a test for this race (`orchestrate-task-microvm.test.ts:477`). Whether the timing occurs in practice is **U**: `/invocations` spawns the thread and returns (server.py:798-800), and the pipeline does setup before `write_running` (pipeline.py:1160-1193).

### F2 — Payload handed to the agent (boundary) orch.ts:829-918
| Field | Evidence |
|---|---|
| Symbol | `hydrateAndTransition` orch.ts:577-936; first action `transitionTask(SUBMITTED→HYDRATING)` orch.ts:579, events `hydration_started` 580, `hydration_complete` 926-934 (V) |
| Output keys | `repo_url, task_id, user_id, branch_name, issue_number?, resolved_workflow, pr_number?, base_branch?, merge_branches?, prompt?, max_turns (task ?? blueprint ?? DEFAULT_MAX_TURNS), max_budget_usd?, trace?, model_id?, system_prompt_overrides?, build_command?, lint_command?, cedar_policies?, resolved_assets?, task_started_at, approval_timeout_s?, initial_approvals?, initial_approval_gate_count?, approval_gate_cap?, prompt_version, memory_id?, hydrated_context, channel_source, channel_metadata?, attachments?` (V) |
| Transport | AgentCore: `{input: payload}` JSON body (agentcore-strategy.ts:64). ECS: S3 `<taskId>/payload.json` or `AGENT_PAYLOAD` env + `run_task_from_payload` boot command, exit 0 iff `status=="success"` (ecs-strategy.ts:183-269). MicroVM: run-hook payload (V, outline only) |
| Boundary | Agent internals not traced. |

### F3 — Poll loop `await-agent-completion` (ot.ts:454-559)
| Field | Evidence |
|---|---|
| Symbol | `context.waitForCondition<PollState>` ot.ts:469-559; `PollState` orch.ts:63-77 (V) |
| Limits | `MAX_POLL_ATTEMPTS=1020`, default 30 s (ot.ts:78,82); `maxPollAttempts = ceil(1020*30/pollSeconds)` (ot.ts:456-459), i.e. the window stays 8.5 h for any interval; `poll_interval_ms` clamped to 5 s–300 s (orch.ts:340-342, 402-415); ECS `MAX_CONSECUTIVE_ECS_POLL_FAILURES=3`, `MAX_CONSECUTIVE_ECS_COMPLETED_POLLS=5` (ot.ts:79-80); MicroVM uses wall-clock supervisor deadlines, not attempts (ot.ts:546-552) (V) |
| Callees | non-MicroVM: `pollTaskStatus` (orch.ts:957-1028) then, ECS only, `EcsComputeStrategy.pollSession` → `DescribeTasks` (ecs-strategy.ts:325-363). MicroVM: `pollMicrovmTask` → `superviseMicrovm` (task-poll.ts:25-42) (V) |
| Stop conditions | `microvmOwnershipLost`; `lastStatus ∈ TERMINAL`; `sessionUnhealthy`; MicroVM failure reason; `attempts >= maxPollAttempts` (ot.ts:538-556) (V) |
| State changes in loop | ECS STOPPED non-zero → `failTask(lastStatus→FAILED, release=false)` "ECS container failed: …" (ot.ts:494-500); exit 0 for 5 polls without DDB terminal → FAILED (502-511); 3 consecutive DescribeTasks errors → FAILED (517-525). No writes for agentcore inside the loop (V) |
| Failure behaviour | DDB read error: a permanent error (`AccessDenied/Validation/UnrecognizedClient/InvalidSignature`, supervisor.ts:96-99) is thrown and ends the execution, leaving the row as it is. Other errors count as a missed poll (orch.ts:971-991) (V) |
| Tests | `orchestrate-task-handler.test.ts:334-424` (window 8.5 h at 5/30/300 s; failed reads; permanent read error leaves task); `orchestrate-task.test.ts:550-881` (pollTaskStatus, heartbeat per backend) (V) |

### F4 — Heartbeat liveness (agent-heartbeat.ts:22-36, orch.ts:126-138, 993-1021)
| Field | Evidence |
|---|---|
| Thresholds | `AGENT_HEARTBEAT_GRACE_SEC=120`, `AGENT_HEARTBEAT_STALE_SEC=240`. `stale` if runningAge>120 ∧ hbAge>240; `missing` if no hb ∧ runningAge>360 (V) |
| Applies to | agentcore, lambda-microvm only; ECS explicitly excluded (orch.ts:126-138); status must be `RUNNING` with `session_id` and `started_at` (orch.ts:996-1001) (V) |
| Writer | agent `_heartbeat_worker` every 45 s (server.py:226-247) → `write_heartbeat` with condition `#s = :running` (task_state.py:90-111); one write at pipeline start (pipeline.py:1193-1194) (V) |
| Gap | Not evaluated while `AWAITING_APPROVAL` (I from orch.ts:998). Heartbeat writes are refused during approval (task_state.py:99). |
| Tests | `orchestrate-task.test.ts:669-881`; `agent-heartbeat.test.ts:24` (`test.each`) (V) |

### F5 — `finalize` (ot.ts:562-589 → orch.ts:1036-1283)
| Branch (in order) | Condition | Writes | Events | Slot | Compute stop | Lines |
|---|---|---|---|---|---|---|
| MicroVM ownership changed | `microvmSupervisor.microvmId` ≠ row | none | none | no | yes, own handle (finally) | orch.ts:1044-1049; ot.ts:565-577 |
| MicroVM supervisor failure | `microvmFailureReason` ∧ not terminal | →TIMED_OUT (session-deadline from RUNNING/FINALIZING) else FAILED, `error_message` | `task_timed_out`/`task_failed` (reason `microvm_supervisor`) | yes | yes | orch.ts:1058-1092 |
| Heartbeat lost | `sessionUnhealthy` ∧ RUNNING/FINALIZING | →FAILED "Agent session lost: no recent heartbeat…" | `task_failed` (`agent_heartbeat_stale`) | yes, in all three sub-branches | **no** for agentcore (only MicroVM is stopped) | orch.ts:1118-1161 |
| Agent already terminal | status ∈ TERMINAL | `SET ttl` (best-effort) | `task_<status>` | yes | no (MicroVM: yes) | orch.ts:1164-1226 |
| ↳ memory fallback | `MEMORY_ID ∧ !task.memory_written` | AgentCore Memory `writeMinimalEpisode` (fail-open) | — | — | — | orch.ts:1180-1218 |
| Poll timeout | RUNNING/FINALIZING → TIMED_OUT "Orchestrator poll timeout exceeded"; AWAITING_APPROVAL → FAILED | transition (CCF swallowed) | `task_timed_out` / `task_failed` (`poll_timeout`/`approval_poll_timeout`) | yes | **no** (agentcore/ECS) | orch.ts:1233-1259 |
| Still HYDRATING | — | →FAILED "Session never started…" | `task_failed` (`session_never_started`) | yes | no | orch.ts:1263-1278 |
| Anything else | — | none | none | yes | no | orch.ts:1280-1282 |
After a successful finalize: delete the ECS or MicroVM S3 payload (ot.ts:579-588) (V).
`decrementConcurrency`: `SET active_count = active_count - 1` with condition `active_count > 0`. A CCF is logged and other errors are logged and swallowed. There is no idempotency key (orch.ts:1378-1398) (V).
Tests: `orchestrate-task.test.ts:1295-1556` (supervisor, ownership, heartbeat FAILED, TIMED_OUT, HYDRATING→FAILED, unexpected state, CCF on decrement), `:1692-1715` (TTL), `:1818-1875` (memory fallback) (V).
Findings (I): (a) The poll-timeout branch swallows a failed transition and still emits `task_timed_out`. If the agent wrote COMPLETED between the strong read (orch.ts:1043) and the transition, the event is wrong (orch.ts:1247-1256). (b) An ECS container failure emits `task_failed` twice: once from `failTask` (orch.ts:1367) and once from the terminal branch (orch.ts:1220). (c) A cancel emits `task_cancelled` twice: once from the `cancelTask` transaction (cancel-task-core.ts:119-130) and once from finalize (orch.ts:1220). (d) `emitTaskEvent` in the terminal branch is unguarded. If it throws, the step retries and re-runs the TTL stamp and the memory fallback; if retries are exhausted, `decrementConcurrency` never runs.

### F6 — State model: tables and indexes
| Store | Key / attrs | Lines |
|---|---|---|
| TaskTable | PK `task_id`; TTL attr `ttl`; PITR default on; stream NEW_IMAGE; GSIs `UserStatusIndex(user_id, status_created_at)`, `StatusIndex(status, created_at)`, `IdempotencyIndex(idempotency_key)` keys-only, `LinearIssueIndex`, `JiraIssueIndex` (INCLUDE), `UserCreatedAtIndex(user_id, created_at)`; RemovalPolicy default DESTROY | task-table.ts:75-94, 122-205; index names task-table-indexes.ts:25,32 (V) |
| TaskEventsTable | PK `task_id`, SK `event_id` (ULID); TTL; stream NEW_IMAGE (two consumers) | task-events-table.ts:55-98; writer orch.ts:314-337 (V) |
| UserConcurrencyTable | PK `user_id`, `active_count`, `updated_at`; **no TTL** | user-concurrency-table.ts:30-76; incr orch.ts:191-212 (cond `< MAX_CONCURRENT`), decr 1378-1398 (V) |
| Cap | `MAX_CONCURRENT_TASKS_PER_USER` env (code fallback `'3'`, orch.ts:49); construct default 10 (task-orchestrator.ts:421,471); stack value 10 (agent.ts:666) (V) |
| Durable checkpoints | Managed by AWS: `executionTimeout 9h`, `retentionPeriod 14d`, Lambda timeout 60 s (task-orchestrator.ts:38-50, 455-459) (V config / D semantics) |
| Terminal TTL | `computeTtlEpoch(TASK_RETENTION_DAYS=90)` set by `transitionTask` on terminal targets (orch.ts:247-251), by the finalize terminal branch, by `cancelTask` and by the stranded reconciler. **Not** set by the agent's `write_terminal` (task_state.py:250-255 SET list has no `ttl`) (V) |

### F7 — Who writes status: conditional contracts
| Writer | Transition (condition) | Lines |
|---|---|---|
| `transitionTask` (orch) | any `from→to` in `VALID_TRANSITIONS`; `#status = :fromStatus` (+ MicroVM identity) | orch.ts:221-278; `VALID_TRANSITIONS` only consumer is orch.ts:228 (grep `VALID_TRANSITIONS` in cdk/src) (V) |
| agent `write_running` | →RUNNING if `IN (SUBMITTED, HYDRATING)` | task_state.py:171-218 (V) |
| agent `write_terminal` | →COMPLETED/FAILED (only values passed: pipeline.py:580-581,1942-1943,1982; server.py:497) if `IN (RUNNING, HYDRATING, FINALIZING, AWAITING_APPROVAL)` — **bypasses VALID_TRANSITIONS** (RUNNING→COMPLETED, HYDRATING→COMPLETED, AWAITING_APPROVAL→COMPLETED not in map) | task_state.py:221-394 (V) |
| agent `transact_write_approval_request` | RUNNING→AWAITING_APPROVAL (`#s = :running`) | task_state.py:697-705 (V) |
| agent `transact_resume_from_approval` | AWAITING_APPROVAL→RUNNING (`#s=:awaiting AND request_id`) + sets `agent_heartbeat_at` | task_state.py:760-772 (V) |
| `cancelTask` | →CANCELLED if `NOT IN TERMINAL` (TransactWrite + `task_cancelled` event, ttl); no slot release | cancel-task-core.ts:59-146 (V) |
| Slack cancel button | →CANCELLED if in 7 non-terminal statuses; no event, no `stopTaskCompute`, no ttl | slack-interactions.ts:134-159 (V; boundary) |
| stranded reconciler | SUBMITTED/HYDRATING/AWAITING_APPROVAL →FAILED (`#s = :expected`) | reconcile-stranded-tasks.ts:180-197 (V) |
| admission-queue pickup | SUBMITTED↔QUEUED, QUEUED→FAILED | reconcile-admission-queue.ts:215-216, 252-253, 324-327 (V, grep only) |
| FINALIZING | **no writer**: grep found only reads and conditions; comment orch.ts:1107-1117 says "currently unreachable" | (V) |
| `write_session_info` (agent) | docstring says "only the orchestrator calls this"; no call site in `agent/src` (grep `write_session_info(`) and the orchestrator is TS → dead code | task_state.py:114-168 (V) |

### F8 — Recovery sweeps and schedules
| Sweep | Schedule (wiring) | What it does | Writes | Compute stop | Lines |
|---|---|---|---|---|---|
| StrandedTaskReconciler | every 5 min (stranded-task-reconciler.ts:46,148-150); nested stack (agent.ts:1608-1612) | `StatusIndex` query for each of SUBMITTED, HYDRATING, AWAITING_APPROVAL with `created_at < cutoff`, then filters on `status_created_at` age ≥ 1200 s (approval 7200 s) | →FAILED + ttl; events `task_stranded` (`STRANDED_NO_HEARTBEAT`), `task_failed`, approval milestone; **decrements slot unconditionally** | **none** | reconcile-stranded-tasks.ts:61-79, 96-157, 164-321 (V) |
| ConcurrencyReconciler | every 15 min (concurrency-reconciler.ts:34,94-96; agent.ts:1589-1592) | per user: count `UserStatusIndex` rows with status IN (SUBMITTED, HYDRATING, RUNNING, **FINALIZING**); overwrite `active_count` (cond `= :stored`) | `active_count` | — | reconcile-concurrency.ts:31-57, 63-124 (V) |
| AdmissionQueuePickup | every 1 min (admission-queue-pickup.ts:42,146-148) | QUEUED→SUBMITTED + re-invoke orchestrator | — | — | boundary (intake/admission) |
| StrandedOrchestrationReconciler | every 10 min (stranded-orchestration-reconciler.ts:107-109); created only `if (issueOrchestrationEnabled)` (agent.ts:1866-1868) | DAG rows only; **reads** TaskTable (`GetCommand`, reconcile-stranded-orchestrations.ts:145) | OrchestrationTable; `createTaskCore` | — | boundary: DAG |
| PrOutcomeSweep | hourly, `retryAttempts: 0` (pr-outcome-sweep.ts:120-123; agent.ts:1631) | see F9 | `pr_*` attrs only | — | V |
| Orchestrator error alarm | ≥3 errors in 5 min × 2 periods (task-orchestrator.ts:838-846) | operator signal only | — | — | V |
No sweep transitions RUNNING tasks. `iteration-heartbeat-sweep.ts` queries RUNNING but only edits channel replies (header lines 19-35). The stranded reconciler header itself says RUNNING is left to `pollTaskStatus` (reconcile-stranded-tasks.ts:29-31) (V).
Tests: `reconcile-stranded-tasks.test.ts:79-510`, `reconcile-concurrency.test.ts:40-199` (no AWAITING_APPROVAL case: `grep -c AWAITING_APPROVAL` → 0), `cancel-task.test.ts:155-500` (V).

### F9 — PR-outcome sweep (does merge/close feed back?)
| Field | Evidence |
|---|---|
| Reads | `StatusIndex` where `status = COMPLETED` with filter `attribute_exists(pr_url) AND (no pr_state OR pr_state=open)` (sweep-pr-outcomes.ts:204-211). Candidates come from `taskFacts().prFollowed`, which excludes orchestration tasks and tasks whose outcome is not verified/unverified PR (scoreboard.ts:338-356; pr-outcome.ts:358-364). At most 250 PRs per run (pr-outcome.ts:67) (V) |
| GitHub | One GraphQL POST per PR: `state mergedAt closedAt headRefName isCrossRepository author reviews(first:100)`, 5 s timeout, platform token from `GITHUB_TOKEN_SECRET_ARN` (pr-outcome.ts:43-62; sweep-pr-outcomes.ts:94,432) (V) |
| Writes | TaskTable `pr_state` (open/not_found) with cond `attribute_not_exists(pr_state)`; final `pr_state, pr_closed_at, pr_changes_requested, pr_first_review_at?` with cond `no pr_state OR open` (pr-outcome.ts:429-463); a closed PR is recorded only after it has been closed ≥1 h (pr-outcome.ts:78,410-411); event `pr_outcome_recorded` (sweep-pr-outcomes.ts:125,251-270) (V) |
| Feedback into status / DAG | **None.** No `status` write. The DAG success gate is `COMPLETED ∧ build_passed !== false` (reconcile-stranded-orchestrations.ts:107-109). `pr_state` is read only in `sweep-pr-outcomes.ts`, `pr-outcome.ts`, `types.ts`, `scoreboard.ts` (`grep -rln pr_state cdk/src/handlers`) (V). The pr_state write re-fires the TaskTable stream filter (terminal `status` NewImage, orchestration-reconciler construct :145-161), but orchestration tasks are not followed (I; boundary). |
| Tests | `pr-outcome.test.ts`, `sweep-pr-outcomes.test.ts:279-506` (V names) |
So "finished" means `status` is terminal; a merged PR is analytics only (I).

### F10 — Concurrency counter writers outside the orchestrator (enforcement)
- `confirm-uploads.ts:468` `checkConcurrency` increments (same expression as orch.ts:196-197), transitions PENDING_UPLOADS→SUBMITTED, then async-invokes the orchestrator (:540-543). The orchestrator's `admission-control` step increments again unconditionally (ot.ts:112-118 → orch.ts:191-212). One finalize means one decrement. **I: each attachment-upload task leaks +1 until the concurrency reconciler runs.** This contradicts the comment at agent.ts:1596-1597 ("admissionControl remains the single writer of the counter"). Boundary: intake. Not tested (no orchestrator test found for this path).
- The concurrency reconciler omits `AWAITING_APPROVAL` (reconcile-concurrency.ts:40-47), but `ACTIVE_STATUSES` includes it (task-status.ts:112-118) and the orchestrator holds the slot through approval (it is released only in finalize). **I: users with tasks awaiting approval are under-counted every 15 min (they can exceed the cap), and the later finalize decrement pushes the count further down, floored at 0.**

## 3. State diagram (writer on every edge)

```
                 createTaskCore (boundary)                 confirm-uploads (boundary)
 [PENDING_UPLOADS] ─────────────────────────────────────────────────▶ [SUBMITTED] ◀──────────────┐
                                                                      │  │  │                     │ reconcile-admission-queue
        orch.queueTask (orch.ts:1305) ◀── admission cap ─────────────┘  │  │                     │ (QUEUED→SUBMITTED :252)
                     ▼                                                    │  │                [QUEUED]──(>24h)──▶ FAILED (pickup :324)
                 [QUEUED] ───────────────────────────────────────────────┘  │
 SUBMITTED ─ orch.hydrateAndTransition transitionTask (orch.ts:579) ───────▶ [HYDRATING]
 SUBMITTED/HYDRATING ─ agent write_running (task_state.py:205) ──────────────▶ [RUNNING]   (bypass-free: in map)
 HYDRATING ─ ot.ts:268 transitionTask (start-session) ──────────────────────▶ [RUNNING]
 RUNNING ─ agent transact_write_approval_request (task_state.py:697-705) ────▶ [AWAITING_APPROVAL]
 AWAITING_APPROVAL ─ agent transact_resume_from_approval (:760-772) ─────────▶ [RUNNING]
 RUNNING|HYDRATING|AWAITING_APPROVAL|FINALIZING ─ agent write_terminal (:340) ▶ [COMPLETED] *BYPASS (not in VALID_TRANSITIONS)
 RUNNING|HYDRATING|AWAITING_APPROVAL|FINALIZING ─ agent write_terminal (:340) ▶ [FAILED]    (RUNNING/HYDRATING/AA→FAILED are in map; enforcement still bypassed)
 RUNNING ─ finalizeTaskOutcome heartbeat (orch.ts:1124) ─────────────────────▶ [FAILED]
 RUNNING ─ ot.ts:499/510/524 failTask (ECS crash/exit0/poll errors) ──────────▶ [FAILED]
 RUNNING ─ finalizeTaskOutcome poll timeout (orch.ts:1240) ──────────────────▶ [TIMED_OUT]
 RUNNING ─ finalizeMicrovmSupervisorFailure session-deadline (orch.ts:1072) ──▶ [TIMED_OUT] (else FAILED)
 AWAITING_APPROVAL ─ finalizeTaskOutcome poll timeout (orch.ts:1240) ────────▶ [FAILED]
 AWAITING_APPROVAL ─ reconcile-stranded-tasks (>7200 s, :180-197) ───────────▶ [FAILED]
 SUBMITTED|HYDRATING ─ reconcile-stranded-tasks (>1200 s) ───────────────────▶ [FAILED]
 SUBMITTED ─ failTask (load-blueprint ot.ts:103, pre-flight ot.ts:172/181) ──▶ [FAILED]
 HYDRATING ─ failTask (hydrate ot.ts:196, start-session ot.ts:395/385/406) ──▶ [FAILED]
 HYDRATING ─ finalizeTaskOutcome "session never started" (orch.ts:1265) ────▶ [FAILED]
 any non-terminal ─ cancelTask TransactWrite (cancel-task-core.ts:98-133) ───▶ [CANCELLED]
 7 non-terminal ─ Slack cancel UpdateItem (slack-interactions.ts:141-159) ───▶ [CANCELLED] (no event/compute stop)
 [FINALIZING] ── no writer found (orch.ts:1107 "currently unreachable") ── FINALIZING→COMPLETED/FAILED/TIMED_OUT edges are dead
 Terminal rows are mutated later only by: finalize `SET ttl` (orch.ts:1168-1174), pr-outcome `pr_*` attrs (pr-outcome.ts:429-463),
 agent `write_trace_uri_conditional` (task_state.py:397-440).
```
Bypass edges that are not in `VALID_TRANSITIONS` (task-status.ts:126-162): RUNNING→COMPLETED, HYDRATING→COMPLETED, AWAITING_APPROVAL→COMPLETED (agent `write_terminal`); every edge written by `cancelTask`, the Slack cancel, the stranded reconciler and the pickup Lambda is enforced only by its own `ConditionExpression`, never by the map (V; the map is consumed only at orch.ts:228).

## 4. Crash-scenario table

Latency figures are computed from the cited constants (I). "Slot" means `active_count` decrement.

| # | Scenario | Detection (file:lines) | Latency | Final status | Compute stopped? | Slot released? | Leftovers |
|---|---|---|---|---|---|---|---|
| a1 | AgentCore container dies mid-run (RUNNING) | `pollTaskStatus`+`evaluateAgentHeartbeat` orch.ts:996-1021, agent-heartbeat.ts:31-35 | last beat + >240 s, at the next 30 s poll ⇒ ~3.3–4.5 min after death; never-beat case 360 s after `started_at` | FAILED "Agent session lost…" (orch.ts:1124-1129) | **No** stop call (finalize stops only MicroVM, ot.ts:570). A hung-but-alive session runs until the AgentCore 8 h `maxLifetime`/idle limit (agent.ts:859-863) (I) | Yes (orch.ts:1143/1154/1157) | Branch/PR if pushed before death (boundary). If the agent is alive, it may still push or open a PR while the row says FAILED; its later `write_terminal` is refused (task_state.py:340) (I) |
| a2 | AgentCore container dies while AWAITING_APPROVAL | Heartbeat not checked (orch.ts:998). Stranded reconciler reconcile-stranded-tasks.ts:77-79 | 7200 s + ≤5 min, or the 8.5 h poll window if earlier | FAILED "Approval stranded…" | No | **Twice** (I): reconciler :295-306, then orchestrator finalize terminal branch orch.ts:1224 | Same as a1; counter under-counted until the 15-min reconcile |
| a3 | ECS container dies (exit ≠0 / OOM) | `DescribeTasks` STOPPED ecs-strategy.ts:347-358 → ot.ts:494-500 | ≤ 1 poll (30 s) + ECS eventual consistency | FAILED "ECS container failed: Exit code …" (unless the agent's own crash path wrote FAILED first, pipeline.py:1982) | Already stopped | Yes, once (failTask `release=false`, finalize decrements) | Duplicate `task_failed` events (orch.ts:1367 + 1220) (I) |
| a3' | ECS exit 0, no DDB terminal | ot.ts:502-511 | 5 polls ≈ 2.5 min | FAILED | yes | yes | — |
| a3'' | ECS DescribeTasks keeps erroring | ot.ts:517-525 | 3 polls ≈ 1.5 min | FAILED | **No** StopTask (I) | yes | Fargate task may keep running; no max runtime found (searched `ecs-agent-cluster.ts` for timeout) (U) |
| a4 | MicroVM guest/VM dies | `superviseMicrovm` (GetMicrovm + heartbeat, supervisor.ts:254-255; startup 300 s :41,413; recovery 120 s :40,423) | supervisor-cycle dependent (45 s cycle cap :38) | FAILED / TIMED_OUT (orch.ts:1058-1092) | **Yes**: `stopMicrovmWithDiagnostics` in `finally` (ot.ts:568-577; supervisor.ts:532-558); else `microvm_cleanup_unconfirmed` event, 8 h cap (constants.json `maximum_duration_seconds: 28800`) | yes | — (supervisor internals only partly read) |
| b1 | Orchestrator Lambda dies between polls / during a wait | Durable replay (D: ORCHESTRATOR.md:5,363-369) | SDK-defined (U) | unaffected | — | — | — |
| b2 | Orchestrator dies inside `hydrate-context` before checkpoint | On replay `transitionTask(SUBMITTED→HYDRATING)` fails its condition (orch.ts:579), then the catch runs `failTask(HYDRATING→FAILED, release)` (ot.ts:194-197) | at replay | **FAILED** "Hydration failed: …conditional…" (I; relies on re-run semantics, U) | none started | yes | none |
| b3 | Orchestrator dies in `start-session` after `startSession` returned, before checkpoint | Replay pre-check reads the row (ot.ts:219-224) | at replay | If HYDRATING: AgentCore starts a **second session** (new UUID, agentcore-strategy.ts:45); ECS dedups via clientToken (ecs-strategy.ts:283). If already RUNNING: the transition fails, the step throws repeatedly, execution fails; the task stays RUNNING and is never finalized (I) | **No** for the orphan AgentCore session (I) | No when execution fails; only the 15-min reconciler after the row goes terminal (I) | Possibly two agents pushing the same branch (I) |
| b4 | Orchestrator dies in `finalize` after `decrementConcurrency`, before checkpoint | replay re-runs finalize | at replay | unchanged | — | **Decremented twice** (no idempotency key, orch.ts:1378-1398) (I) | duplicate `task_<status>` event |
| b5 | Orchestrator dies in `admission-control` after increment | replay re-runs `admissionControl` (orch.ts:191-212) | at replay | normal | — | +1 leak until reconcile (I) | — |
| b6 | Durable execution fails permanently (step retries exhausted, permanent read error orch.ts:978-981, 9 h timeout) while RUNNING | **No automated detection**: stranded reconciler skips RUNNING (reconcile-stranded-tasks.ts:329-333); concurrency reconciler counts RUNNING (:44-47); OrchestratorErrorAlarm is operator-only | ∞ for a dead agent | Live agent: its own COMPLETED/FAILED. Dead agent: **RUNNING forever** (I) | No | Live agent: ≤15 min after it goes terminal. Dead agent: **never** (I) | PR if the agent finished; no TTL; no `task_<status>` event |
| c | Async orchestrator invoke never happens | create-task-core.ts:878-896 logs `orchestrator_invoke_failed` and swallows; stranded reconciler | 1200 s from `status_created_at` + ≤5 min ⇒ 20–25 min | FAILED "Stranded: SUBMITTED…" | nothing started | **Decrements a slot never taken** (reconcile-stranded-tasks.ts:295-306) ⇒ under-count until reconcile (I) | none |
| d | Agent writes terminal; finalize never runs | Nothing automated: terminal rows are outside every sweep | — | Agent's COMPLETED/FAILED stands | container exits itself (U) | ≤15 min via the concurrency reconciler (I) | No `ttl` (task_state.py:250-255), so the row is retained indefinitely (I); no `task_completed` event, so the fan-out channels never announce (fanout-task-events.ts:97-100, boundary); no memory fallback; PR exists |
| e | Counter leak / drift (summary) | `reconcile-concurrency.ts` every 15 min | ≤15 min after the leaking task leaves {SUBMITTED, HYDRATING, RUNNING, FINALIZING} | — | — | Corrected to the count; AWAITING_APPROVAL under-counted (F10) | Sources (I): cancel during SUBMITTED-after-admission or HYDRATING (step throws and `failTask` is a no-op, see `orchestrate-task-handler.test.ts:274-284`; `cancelTask` never decrements, cancel-task-core.ts:59-146); confirm-uploads double increment; b4/b5; a2 double decrement; unguarded emit in finalize; orphan RUNNING (b6) is never corrected |
| — | User cancel while RUNNING (reference) | `cancelTask` + `stopTaskCompute` (cancel-task.ts:86-91); poll sees CANCELLED | ≤30 s | CANCELLED | Yes: StopRuntimeSession / StopTask / TerminateMicrovm (cancel-task-core.ts:191-274); Slack cancel: **no** stop (slack-interactions.ts) | yes, via finalize | `task_cancelled` twice (I); the agent may finish its current turn and push (cancel-task-core.ts:55-57) |

## 5. Boundaries handed off (stopped here)
- Agent container (`agent/src/*`): only the `task_state.py` write contracts were documented. When the agent pushes or opens a PR mid-run (that decides "leftovers") is not traced.
- MicroVM supervisor/lifecycle (`shared/microvm/*.ts`, 1716 lines): only the deadlines and the stop wrapper were read.
- Durable Execution SDK replay and retry semantics: source not installed; default retry count **U**.
- DAG: `orchestration-reconciler.ts`, `reconcile-stranded-orchestrations.ts` logic, `orchestration-release.ts`.
- Intake/admission: `createTaskCore`, `confirm-uploads.ts`, `reconcile-admission-queue.ts`, `slack-interactions.ts` cancel.
- Fan-out: `fanout-task-events.ts` (handling of duplicate terminal events, and the effect of a missing one).
- HITL approval handlers (`approve-task.ts`, `deny-task.ts` write approval rows, not task status: grep of their `SET #status` targets `:approved`/`:denied`).

## 6. Verified vs assumptions
- **V**: all file:line citations in §2–§4 tables; the edge writers in §3; schedules and thresholds; the absence of FINALIZING writers, of RUNNING sweeps, of compute stop in non-MicroVM finalize, of `ttl` in agent `write_terminal`, of `counter_drift_corrected` (`grep -rn counter_drift_corrected cdk/src` → none), and of AWAITING_APPROVAL in the concurrency reconciler.
- **I**: double/under-counting outcomes (a2, b4, b5, c, F10); the second AgentCore session (F1 iii, b3); orphan RUNNING forever (b6); duplicate terminal events; wrong `task_timed_out` on race.
- **D only**: durable checkpoint-per-step and replay semantics (ORCHESTRATOR.md:5,331,335,363-369); "no compute during waits".
- **U**: SDK default step retry count and backoff; whether the agent's `write_running` can beat ot.ts:268 in practice; AgentCore/ECS platform behaviour after container death; ECS maximum task lifetime.

Doc-vs-code conflicts (ORCHESTRATOR.md vs code):
| Doc | Code |
|---|---|
| :220, :233-243, :331 "GitHub-based result inference" / "Finalization inspects GitHub for partial work" | finalize does no GitHub I/O (orch.ts:1094-1283) |
| :329 "Idle for 15 min → AgentCore kills session → TIMED_OUT" | idle and maxLifetime are both 8 h (agent.ts:862-863); a dead session becomes FAILED via heartbeat, not TIMED_OUT |
| :337 "Stuck-task scanner … either resumes or fails them" | only fails; never RUNNING (reconcile-stranded-tasks.ts:329-333) |
| :338 "Emits `counter_drift_corrected` metric" | logs `Drift detected` only (reconcile-concurrency.ts:86) |
| :336 "All steps are safe to retry" | start-session is not idempotent for AgentCore (F1 iii); hydrate re-run fails the task (b2) |
| :326 "Session start throttled: exponential backoff, fail after retries" | one in-process retry of transient errors; AgentCore throttles are not retried in-process (session-start-retry.test.ts:237); a durable step retry then sees FAILED |
| :339 DLQ; :356 SystemConcurrency | none (task-orchestrator.ts:830-834 `retryAttempts: 0`; per-user only) |
| :357 "Concurrency is always released in finalizeTask, never inside the poll loop" | also released in `failTask` from start-session/pre-flight/hydrate (ot.ts:172,181,196,395) and by the stranded reconciler |
| ot.ts:341-346 comment (orchestrator lacks StopTask/StopRuntimeSession) | granted at task-orchestrator.ts:606-611, 646-650 |
| agent.ts:1596-1597 "admissionControl … single writer of the counter" | confirm-uploads.ts:807-818 also increments |

## 7. Open questions
1. What is the SDK default `retryStrategy` (attempts, backoff) for `context.step`, and does replay re-execute a step whose body finished but whose checkpoint was not written? (b2–b5 depend on it.)
2. Can the agent's `write_running` beat ot.ts:268 for AgentCore/ECS? Is there a reason `alreadyRegistered` (ot.ts:264-266) is MicroVM-only?
3. Is the confirm-uploads → orchestrator double increment real in deployment? Need a test that drives PENDING_UPLOADS → finalize and asserts the counter.
4. Should the concurrency reconciler count AWAITING_APPROVAL, as `ACTIVE_STATUSES` does?
5. Is any operator runbook expected to cover orphan RUNNING tasks after a durable-execution failure (b6), given no sweep covers them?
6. Does fan-out dedupe the duplicate `task_cancelled` / `task_failed` events?
