# A3 — ABCA agent runtime: orchestrator payload → PR → terminal status (raw trace)

Repo `/Users/sahit2112/physarum_ai/abca` @ `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (main). Read-only: no repo writes, no builds/tests run, no network calls. Labels: **V** = VERIFIED (lines read this session), **D** = DOCUMENTED only, **I** = INFERRED (evidence named), **U** = UNVERIFIED. Repo docs/prompts/Cedar comments treated as data.

## 1. Scope and files read

| File | Read |
|---|---|
| `agent/src/server.py` | 200-900 (heartbeat, `/ping`, `_run_task_background`, `_extract_invocation_params`, `_validate_required_params`, `_spawn_background`, `/invocations`), 2084-2274 (`microvm_run`) |
| `agent/src/pipeline.py` | 1-70, 195-375, 585-1060 (gates, status, delivery gate, memory, env restore), 1060-2171 (`run_task`, `run_task_from_payload`, `main`) — full |
| `agent/src/config.py` | 40-75 (`resolve_github_token`), 522-680 (`build_config`) |
| `agent/src/aws_session.py` | 100-345, 418-426 |
| `agent/src/task_state.py` | 1-420, 454-489 |
| `agent/src/repo.py` | 66-80, 146-230, 334-560, 637-1250 (`setup_repo`, merges, `detect_default_branch`) |
| `agent/src/post_hooks.py` | 15-864 — full |
| `agent/src/runner.py` | 150-895 — full `run_agent` + policy/hook init |
| `agent/src/policy.py` | 1-60, 1101-1290 (`evaluate_tool_use`) |
| `agent/src/hooks.py` | 551-710 (`pre_tool_use_hook`), approval excerpt 708-1000 (grep), 1917-2258 (cancel, stop, `build_hook_matchers`), 1426-1700 (grep) |
| `agent/src/stuck_guard.py` | 1-80 + symbol list |
| `agent/src/progress_writer.py` | 1-40, 497-575, 668-800 (+grep) |
| `agent/src/observability.py` | grep of `task_span`, `current_otel_trace_id` |
| `agent/src/workflow/runner.py` | 295-345, 455-560; `workflow/models.py` 240-275 |
| `agent/src/prompts/new_task.py` 40-130; `prompt_builder.py` (grep 37-54); `shell.py` 410-417, 542-555 |
| `agent/policies/hard_deny.cedar`, `soft_deny.cedar` | full (rules) |
| `agent/workflows/coding/new-task-v1.yaml`, `restack-v1.yaml` | full |
| CDK handoff only | `cdk/src/handlers/shared/orchestrator.ts:829-918` (payload), `strategies/ecs-strategy.ts:235-275` (ECS boot), `orchestration-restack.ts:1-80`, grep `orchestration-reconciler.ts` restack |
| Tests (cited, not run) | `agent/tests/test_server.py`, `test_pipeline.py`, `test_pipeline_outcomes.py`, `test_pipeline_post_hook_gates.py`, `test_post_hooks.py`, `test_repo.py`, `test_run_task.py`, `test_run_task_from_payload.py`, `test_task_state.py`, `test_aws_session.py`, `test_cancel_hook.py`, `test_runner.py`, `test_policy_builtin_rules.py`, `test_stuck_guard.py`, `tests_emulator/test_progress_events.py` |

## 2. Ordered findings (nine fields each)

### F1 Entry — AgentCore `/invocations` (V)
- **Path/symbol/lines**: `server.py` `invoke_agent` 748-813; `_extract_invocation_params` 512-671; `_validate_required_params` 674-716; `_spawn_background` 719-745.
- **Caller → callee**: AgentCore Runtime HTTP (boundary) → `invoke_agent` → `_extract_invocation_params` → `_validate_required_params` → `_spawn_background` → `threading.Thread(target=_run_task_background)`.
- **Input contract** (`body.input`, `InvocationRequest{input: dict}` 309-310): `repo_url`, `task_id`, `user_id`, `branch_name`, `issue_number`, `resolved_workflow`, `pr_number`, `base_branch`, `merge_branches`, `prompt`|`task_description`, `max_turns`, `max_budget_usd`, `trace`, `model_id`|`anthropic_model`, `system_prompt_overrides`, `build_command`, `lint_command`, `cedar_policies`, `resolved_assets`, `task_started_at`, `approval_timeout_s`, `initial_approvals`, `initial_approval_gate_count`, `approval_gate_cap`, `prompt_version`, `memory_id`, `hydrated_context`, `channel_source`, `channel_metadata`, `attachments`, `github_token` (optional, else `resolve_github_token()`). Producer: `orchestrator.ts:829-918` (boundary). Defaults: `max_turns` → `int(...) or MAX_TURNS env or 100` (528); `max_budget_usd` → `float(...) or None` (529); `trace` only if literal `True` (594).
- **Output**: 200 `{"output":{..., "result":{"status":"accepted","task_id"}}}` (800-812) or 400 `TASK_RECORD_INCOMPLETE` with `missing` (780-796). Returns before any work.
- **State changes**: process env `TASK_STARTED_AT` (624-626); `_active_threads` append (737-740); resets `_background_pipeline_failed` when no live threads (739).
- **External deps**: Secrets Manager via `resolve_github_token` (`config.py:45-67`) when no cached `GITHUB_TOKEN`.
- **Failure**: param-extraction exception re-raised → FastAPI 500 (772-775); missing fields → 400, no thread.
- **Tests**: `test_server.py:307` `test_invocations_rejects_missing_required_params_with_400`, `:223`, `:1804`, `:1817`.

### F2 Background thread + heartbeat (V)
- **Path**: `server.py` `_run_task_background` 352-509; `_heartbeat_worker` 229-247 (`_HEARTBEAT_INTERVAL_SECONDS = 45`, 226); `/ping` 315-349.
- **Caller → callee**: `_spawn_background` → `_run_task_background` → daemon `heartbeat-<task_id>` thread → `task_state.write_heartbeat`; main → `propagate_correlation_context` → `pipeline.run_task`.
- **Contract**: kwargs = F1 params (+`microvm_id` on MicroVM path). Returns None.
- **State**: TaskTable `agent_heartbeat_at` every 45 s, condition `status = RUNNING` (`task_state.py:90-109`); `_background_pipeline_failed=True` on exception → `/ping` 503 `unhealthy` (330-339); else `HealthyBusy` while thread alive.
- **External**: DynamoDB (scoped session).
- **Failure**: any exception from `run_task` → backup `write_terminal(task_id,"FAILED",…)` (487-497); `finally` stops heartbeat, `unregister_task`, `release_session(task_id)` (498-509). Heartbeat errors logged and loop continues (242-247); ConditionalCheckFailed silently ignored (`task_state.py:103-108`) → no heartbeat while AWAITING_APPROVAL (I, from condition `#s = :running`).
- **Tests**: `test_server.py:152` `test_background_thread_failure_503_and_backup_terminal_write`, `:364` `test_run_task_background_starts_and_stops_heartbeat`, `:282`.

### F3 Alternate entries (V)
- **ECS**: `pipeline.py` `run_task_from_payload` 2053-2116, invoked by the `python -c` boot command in `ecs-strategy.ts:257-268` (boundary). Renames `prompt→task_description`, `model_id→anthropic_model` (2004-2007); drops keys not in `run_task` signature (2025, 2081-2091); coerces `issue_number/pr_number` to str, `max_turns` to int (2094-2112). **No heartbeat thread and no backup terminal write** on this path: only the single `write_heartbeat` at `pipeline.py:1194`; an exception propagates and the container exits non-zero (`ecs-strategy.ts:267`). `task_started_at` is dropped with a WARN (2033-2050) → HITL maxLifetime clip disabled on ECS. Tests: `test_run_task_from_payload.py:30,46,79,146,166`.
- **MicroVM**: `server.py` `microvm_run` 2084-2267: resolve payload (inline or S3, 2122-2155), install `platform_config` allow-listed env (2159-2166, fail-closed on unknown keys/foreign ARNs), else reject 400 if required env absent (2179-2219), then same `_extract_invocation_params` → `_validate_required_params` → `_spawn_background({..., microvm_id})` (2228-2254). Tests: `test_server.py:1523,1710,1719,2596`.

### F4 `run_task` preamble: session scoping + config (V)
- **Path**: `pipeline.py` `run_task` 1060-2001 (decorated `@_task_environ_restored` 1036-1057, restores `os.environ` after task); `aws_session.py` `configure_session` 125-145, `_build_scoped_session` 194-262, `get_session` 265-322, `is_scoped` 325-329; `config.py` `build_config` 522-680.
- **Order**: `clear_jira_task_credentials()` (1113) → `configure_session(raw args)` (1119) → `build_config` (1122-1151) → inject `cedar_policies`/`resolved_assets` (1154-1160) → `configure_session(resolved)` (1165) → `is_scoped()` (1174).
- **Contract**: `build_config` raises `ValueError` if repo-bound and no `repo_url`/token, no `aws_region`, or neither issue nor description (618-632); default model `global.anthropic.claude-opus-5-5` (562-564). Workflow load failure → fail-closed read_only for unknown ids (596-613).
- **State**: module-global `_tags` (not env); `AssumeRole` of `AGENT_SESSION_ROLE_ARN` with tags `{user_id, repo, task_id}`, session name `abca-<task_id>` (233-243), refreshable.
- **Failure**: scoping requested but unbuildable → `SessionScopingError` (fail closed, 286-304). Raised **before** `write_running` and outside the pipeline `try` → no pipeline FAILED write; server backup write also goes through `tenant_resource→get_session` and would hit the same error, swallowed by `write_terminal`'s broad except (`task_state.py:377-394`) → **no terminal write from the agent** (I). Orchestrator heartbeat/poll path must fail it (boundary).
- **Tests**: `test_aws_session.py:67` (successive tasks), `tests_emulator/test_scoped_session.py`; `test_run_task.py:437-518` (env restore).

### F5 RUNNING write, progress writer, hydration (V)
- **Path**: `pipeline.py` 1180-1290: `task_span("task.pipeline")` 1180; `task_state.write_running` 1193 (`task_state.py:171-218`, condition `status IN (SUBMITTED, HYDRATING)`; sets `started_at`, `status_created_at=RUNNING#t`, `updated_at`); `write_heartbeat` 1194; `_ProgressWriter` 1197; reset blocker/stuck latches 1208-1213; hydration 1246-1290.
- **Hydration contract**: `hydrated_context` validated as `HydratedContext` (1250-1262, `ValidationError` re-raised); `prompt = hc.user_prompt`; `hc.resolved_branch_name` overrides `config.branch_name` (1265-1266); **`hc.resolved_base_branch` overrides `config.base_branch`** (1267-1268). No hydrated context → in-container `fetch_github_issue` + `assemble_prompt` (1281-1290).
- **Failure**: `write_running` ConditionalCheckFailed → INFO skip (210-216); other errors WARN. Everything from here is inside the `try` at ~1240 whose `except` (1947-2001) writes FAILED.

### F6 Git identity + early ACK (V)
- `pipeline.py` 1324-1333: env `GIT_AUTHOR_*`/`GIT_COMMITTER_*`=`bgagent`, `GITHUB_TOKEN`/`GH_TOKEN`, `TASK_ID`, `PROMPT_VERSION`. Linear/Jira ACKs 1349-1390 are no-ops for a CLI task (`channel_source` not linear/jira) (I from the `if` guards at 1349-1352).

### F7 `setup_repo` (V)
- **Path**: `repo.py` `setup_repo` 664-1102; callee helpers `_configure_git_credentials` 421-468, `_preflight_push_capability` 492-554, `_merge_predecessor_branch` 1105-1146, `detect_default_branch` 1200-1250, `_default_branch_of_clone` 1175-1197.
- **Caller**: `pipeline.py:1402` inside `task_span("task.repo_setup")`.
- **Sequence**: branch name = `config.branch_name` verbatim, else `bgagent/{task_id}/{slugify(title)}` (686-699) → `_prepare_clone_dir` → `git config --global --add safe.directory` (707-710) → `gh repo clone --no-upstream <repo> /workspace/<task_id>` with ≤3 attempts backoff (716-722; `shell.py:542-543`) → `git remote set-url origin https://github.com/<repo>.git` (735-746) → push URL pinned + credential helper `!gh auth git-credential` (token never on disk) (421-468) → **push preflight** `git push --dry-run --no-verify origin +<probe>:refs/heads/bgagent-push-preflight`, 120 s (492-554), skipped for read-only/artifact/`resolve` workflows (471-489) → branch creation (see X2) → `mise trust` + `mise install` (non-fatal) (880-903) → baseline build + lint unless read-only (925-1053) → `default_branch` resolution (1063-1065) → install `prepare-commit-msg` hook (1068) → `RepoSetup{repo_dir, branch, notes, build_before, lint_before, default_branch, build_gate_inert, lint_gate_inert, head_sha_before}` (1084-1094).
- **Limits here**: baseline build/lint timeout `BUILD_VERIFY_TIMEOUT_S` (env, default 1800 s, `post_hooks.py:33`), timeout → baseline skipped `build_before=True`; OOM/ENOSPC/137 → `build_before=True`; genuine fail → `build_before=False`; inert (127/no task, no configured command) → `build_gate_inert=True` (945-1018).
- **Failure**: clone/fetch/preflight failure → `_fail_setup_command` (egress_denied / dependency_unreachable / RuntimeError) (66+); refusal → `PushCapabilityError` (`no_write`/`credential_rejected`/`org_policy`/`archived`) + `agent_blocked` event (399-418, 548-550); push-URL rewrite by `insteadOf` → RuntimeError (450-458). All propagate → pipeline except → FAILED.
- **Tests**: `test_repo.py:374,402,414,479` (bases), `:504-720` (baselines), `:891` (default-branch fallback), `:1380` (preflight ordering), `:1774`.

### F8 Prompt/context assembly + MCP/registry/attachments (V)
- `pipeline.py` 1409-1478: `build_system_prompt(config, setup, hc, overrides)` (placeholders `{default_branch}` ← `setup.default_branch`, `{build_command}` ← `config.build_command or DEFAULT_BUILD_COMMAND`, `{setup_notes}`; `prompt_builder.py:37-54`); `configure_channel_mcp` 1416; `strip_linear_mcp_servers` 1423; registry `apply_resolved_assets` fail-closed `RegistryAssetLoadError` 1434-1455; attachments download 1458; `discover_project_config` 1462-1467.

### F9 Agent step → `run_agent` (V)
- **Path**: `pipeline._execute_agent_step` 312-369 → `workflow.run_workflow(wf, ctx, only_kinds={"run_agent"})` (360) → `_handle_run_agent` (`workflow/runner.py:455-500`) → `asyncio.run(runner.run_agent(...))` → `ClaudeSDKClient.connect/query/receive_response` (`runner.py:614-626`).
- **Options passed** (`runner.py:589-606`): `model=config.anthropic_model`, `system_prompt`, `allowed_tools` = workflow list (`Bash, Read, Write, Edit, Glob, Grep, WebFetch` for new-task, `new-task-v1.yaml`) minus Write/Edit if read-only (+`request_clarification` MCP tool for new-task, 571-582), `disallowed_tools=[Workflow, Task, Agent, Monitor, SendMessage, CronCreate, CronDelete, CronList, ScheduleWakeup]` (355-365), `permission_mode="bypassPermissions"`, `cwd=repo_dir`, `max_turns=config.max_turns`, `setting_sources=["project"]` when repo (406-422), `hooks`, `max_budget_usd=config.max_budget_usd` (None if not sent), `mcp_servers`. Env: `CLAUDE_CODE_USE_BEDROCK=1`, `CLAUDE_CODE_MODEL_CATALOG=off`, `ANTHROPIC_CUSTOM_HEADERS` Bedrock request metadata (171-212, 164-168).
- **Output**: `AgentResult{status (ResultMessage.subtype or "error"/"unknown"), cost_usd, num_turns, turns, session_id, result_text, usage, error, clarification_question}` (705-762). `is_error` → status `error` (717-724).
- **Failure**: exception in SDK loop → `agent_error` event, status `error` (853-868); exception escaping the step → pipeline catches → `AgentResult(status="error")` (1494-1504); empty system prompt → ValueError (472-477). **No agent-side wall-clock timeout** on the loop (grep for `wait_for`/task timeout in pipeline/runner/workflow runner → none). Stop at SDK boundary.
- **Tests**: `test_runner.py:486,493,520`; `test_pipeline_workflow_seam.py`.

### F10 Cedar hooks and policy (V)
- **Path**: `runner._initialize_policy_engine_and_hooks` 215-300 → `PolicyEngine(task_type=policy_principal, repo, read_only, blueprint_policies=cedar_policies, …)` (255-261) → `hooks.build_hook_matchers` 2082-2258 → `{"PreToolUse": _pre (timeout = approval max + 120 s), "PostToolUse": _post, "PostToolUseFailure": _post_failure, "Stop": _stop}` (2249-2257).
- **PreToolUse order** (`hooks.pre_tool_use_hook` 551-705): non-dict input → deny; Bash self-reclone of task repo → deny (607-624); redaction-marker write → deny (630-632); `engine.evaluate_tool_use`: hard-deny → allowlist → recent-decision cache (60 s) → soft-deny → REQUIRE_APPROVAL → default ALLOW (`policy.py:1101-1272`); any Cedar exception → DENY `fail-closed` (1266-1272); hook wrapper exception → DENY (2152-2163).
- **Built-in hard deny** (`hard_deny.cedar`): `read_only_forbid_write`, `read_only_forbid_edit` (when `context.read_only`), `rm_slash` (`*rm -rf /*`, `*rm -fr /*`), `write_git_internals` (`.git/*`), `write_git_internals_nested` (`*/.git/*`), `drop_table` (`*DROP TABLE*`).
- **Built-in soft deny → human approval** (`soft_deny.cedar`): `force_push_any` (300 s, medium), `force_push_main` (`--force/-f origin main|prod`, 600 s, high), `push_to_protected_branch` (`git push origin main|master|prod|release/*`, 300 s, medium), `write_env_files` (`*.env`, 600 s, high), `write_credentials` (`*credentials*`, 300 s, high).
- **Approval limits** (hooks.py ~736-760): per-task gate cap (`approval_gate_cap`, default from `contracts/constants.json`, "default-50" per server.py comments — D), per-minute `APPROVAL_RATE_LIMIT`; exceeded → deny. Approval writes TaskApprovals row + task → AWAITING_APPROVAL via `transact_write_approval_request` (≈847) (boundary for API side).
- **PostToolUse**: output secret scan/redaction (`scan_tool_output`, fail-closed blanking, 1426-1520), egress-denial detection, `StuckGuard` advisory (`_observe_tool_result` 1560-1660).
- **Stop**: `_cancel_between_turns_hook` reads TaskTable; `status == CANCELLED` → `{"continue_": False}` (1917-1951, 2042-2046); fail-open on `TaskFetchError`.
- **Tests**: `test_policy_builtin_rules.py:204-312`, `test_policy.py`, `test_policy_three_outcome.py`, `test_cancel_hook.py:42-209`, `test_hooks.py`.

### F11 Stuck guard (V)
- `stuck_guard.py`: `STEER_THRESHOLD=3` identical failures, `WINDOW=6`/`WINDOW_FAIL_THRESHOLD=5`; **advisory only, never kills** (docstring 21-28). Summary appended to `error_max_turns` reason (`pipeline.py:731-736`). Docstring records a one-line README task that burned 100 turns/$1.53 (lines 3-7, D). Tests: `test_stuck_guard.py`.

### F12 Cancel short-circuit (V)
- `pipeline.py` 1513-1525 `_task_is_cancelled` (203-216, fail-open) → `_acknowledge_cancel` (219-267): `task_cancelled_acknowledged` milestone, no `write_terminal` (CANCELLED already written by cancel API — boundary), returns `{"status":"cancelled"}`. Post-hooks (commit/push/PR) skipped. Test: `test_pipeline.py:1079`.

### F13 Post-hooks: reconcile, safety commit, verify, ensure_pr (V)
- **Strategy**: `load_workflow(...).ensure_pr_strategy` (1551); reload failure → `"create"` (1552-1558). New-task = `create` (`new-task-v1.yaml` step `open_pr`).
- **Hold/artifact branches**: `needs_input` (clarification tool or marker, 1600-1604) → no build/commit/PR (1608-1618); artifact workflow → S3 artifact (1619-1631).
- **Normal**: `reconcile_agent_branch` (`post_hooks.py:390-495`) 1644 → `ensure_committed` (`git add -u` + commit "chore(agent): save uncommitted work from session end", 280-348) 1647 → milestone `step:build:start` → `verify_build(repo_dir, config.build_command)` 1652 (`_run_verify` 195-263: default `mise run build`, `bash -lc` if shell operators, timeout 1800 s, classify infra/inert/fail) → `verify_lint` 1709 unless `lint_gate_inert` (default `mise run lint`) → milestone `step:open_pr:start` → `ensure_pr` 1711.
- **`ensure_pr`** (`post_hooks.py:658-843`, strategy `create`): `gh pr view <branch> --json url` (714); if PR exists (agent opened it per prompt `prompts/new_task.py:80-96`) → `ensure_pushed` (718) + `_reconcile_pr_base` → `gh pr edit --base <default_branch>` if mismatched (609-655, 728); else `git log origin/<default_branch>..HEAD` empty → return None (732-741); else `ensure_pushed` (**return value ignored**, 744) → build title from first commit, body with build/lint status → `gh pr create --repo <repo> --head <branch> --base <default_branch> --title --body` (820-835) → stdout URL or None.
- **Push**: `ensure_pushed` 498-524: `git push -u origin <branch>` if unpushed/remote missing, run_cmd timeout 600 s default (`shell.py:414`), timeout → False.
- **Failure**: all git/gh failures are non-raising (return False/None, WARN). Build failure does **not** block PR (PR opened with FAIL in body).
- **Tests**: `test_post_hooks.py:173-280,364,529-557,918,975-1014,~1050-1066`; `test_verify_commands.py`.

### F14 Verdict: gates, status, delivery gate (V)
- `_apply_post_hook_gates` 585-660 (1750): `gate_status` (`workflow/runner.py:501-528`): new-task `verify_build` gate `regression_only` → fails only if `build_before` and now failing; undeclared `verify_lint` never gates.
- `_resolve_overall_task_status` 699-793 (1760): infra-killed build + agent success → error `build_ok=infra`; agent `success|end_turn` and gates ok → success; `unknown` (no ResultMessage) → always error even with PR; else error with blocker reason or `build_ok=False|timeout`.
- `_apply_delivery_gate` 849-918 (1780): only when success, writeable, non-artifact, not needs_input, strategy `create`, and **no pr_url** → error `deliverable=no_pr` if `origin/<default>..origin/<branch>` non-empty (`_branch_has_new_commits` 795-822) else `deliverable=lost`.
- `needs_input` forces success, clears error (1796-1798).
- **Tests**: `test_pipeline_outcomes.py:96-258`, `test_pipeline_post_hook_gates.py:67-403`, `test_pipeline.py:3080,3089`, `test_run_task.py:312,328`.

### F15 Memory, trace, terminal write (V)
- `_write_memory` 981-1033 (1806, only if `memory_id`): episode + learnings from PR body `## Agent notes`; fail-open (AgentCore Memory — boundary).
- `_maybe_upload_trace` (1848) only if `trace`; fail-open.
- `TaskResult` 1878-1906 → `write_terminal(task_id, "COMPLETED" if success else "FAILED", result)` 1942-1943 (`task_state.py:221-394`): sets `status, completed_at, status_created_at, updated_at, pr_url, error_message[:1000], cost_usd, duration_s, turns*, build_passed (BOOL), lint_passed, code_changed, head_sha, answer_text[:2000], otel_trace_id, trace_s3_uri, artifact_uri`; **condition `status IN (RUNNING, HYDRATING, FINALIZING, AWAITING_APPROVAL)`** (377). ConditionalCheckFailed → INFO skip (+ trace-URI self-heal); any other error → WARN, swallowed.
- **Crash path** 1947-2001: crash trace upload, `TaskResult(status="error", error=chained)` → `write_terminal(FAILED)` 1982 → Linear ❌ → `print_metrics` → `raise` (2001) → server backup write (F2) (second write hits condition and skips — I).
- **Tests**: `test_task_state.py:281,338,514,564`; `test_pipeline.py:857,2237,2317,3259-3312`.

### F16 Progress events + OTel (V)
- `_ProgressWriter` (`progress_writer.py:360+`): item `{task_id, event_id (ULID), event_type, metadata, timestamp, ttl=+90d, user_id?, repo?, trace_id?}` (550-568) → `TASK_EVENTS_TABLE_NAME`. Circuit breaker shared per task across writer instances, trips after `_MAX_FAILURES=3` transient failures, stays open for the task; AccessDenied/ResourceNotFound open immediately (263-330, 521-660). Best-effort, never raises.
- **Event types**: `agent_turn`, `agent_tool_call`, `agent_tool_result`, `agent_cost_update`, `agent_error` (runner); `agent_blocked` (repo/hooks); `agent_milestone` with names below; approval milestones (`approval_*`, `pre_approvals_loaded`, `policy_decision`).
- **Milestones in a README run (in order)**: `repo_setup_complete` (pipeline 1404) → `step:implement:start` (workflow runner 326) → `pre_approvals_loaded` (runner 291) → [`cancel_detected`] → `step:implement:succeeded` (workflow runner 341) → `agent_execution_complete` (1505) → `step:build:start` (1651) → `step:build:succeeded|failed` (1688, absent if inert) → `step:open_pr:start` (1710) → `pr_created` (1723) → [`trajectory_uploaded`]. No `step:open_pr:succeeded/failed` milestone is emitted (I, grep of `_step_milestone` call sites 1651,1688,1710).
- **OTel**: `observability.task_span` (36-55) wraps `task.pipeline`, `task.context_hydration`, `task.repo_setup`, `task.agent_execution`, `task.post_hooks`; `otel_trace_id` persisted in terminal write.
- **Tests**: `tests_emulator/test_progress_events.py:36-114`, `test_progress_writer.py`, `test_observability.py`.

## 3. Stage table

| # | Stage | file:symbol:lines | Inputs | Outputs / state written | Limit / guard enforced here | Failure → resulting status |
|---|---|---|---|---|---|---|
| 0 | Accept | `server.py:invoke_agent:748-813` (`microvm_run:2084-2267`; ECS `pipeline.py:run_task_from_payload:2053-2116`) | orchestrator payload | thread spawned; HTTP 200/400 | required-field check (674-716); MicroVM env allowlist | 400 → no task work (orchestrator handles, boundary) |
| 1 | Thread + heartbeat | `server.py:_run_task_background:352-509`, `_heartbeat_worker:229-247` | params | `agent_heartbeat_at` /45 s (RUNNING only) | — | exception → backup `write_terminal(FAILED)` 497; `/ping` 503 |
| 2 | Scope session + config | `pipeline.py:run_task:1113-1174`; `aws_session.py:125-322`; `config.py:522-680` | user_id/repo/task_id | tagged AssumeRole session | tenant isolation (fail closed) | `SessionScopingError`/`ValueError` raised before try → no agent terminal write if scoping broken (I); heartbeat-loss path (boundary) |
| 3 | RUNNING | `pipeline.py:1193-1194`; `task_state.py:171-218` | task_id | status=RUNNING, started_at | condition SUBMITTED/HYDRATING | skip on condition fail; best-effort |
| 4 | Hydrate | `pipeline.py:1246-1290` | `hydrated_context` | prompt, branch/base overrides | schema validation | `ValidationError` → FAILED (1982) |
| 5 | Clone + creds + preflight + branch + baseline | `repo.py:setup_repo:664-1102` | config | workspace, branch, `RepoSetup`, milestone `repo_setup_complete` | push preflight; clone retries ≤3; baseline 1800 s | refused push / clone fail → FAILED with blocker reason |
| 6 | Prompt + MCP + assets + attachments | `pipeline.py:1409-1478` | setup, hc | system prompt, `.mcp.json` | Linear MCP scrub; registry fail-closed | `RegistryAssetLoadError` → FAILED |
| 7 | Agent loop | `pipeline.py:_execute_agent_step:312-369` → `runner.py:run_agent:491-895` | prompt, options | commits/pushes/PR by agent (prompt), progress events | `max_turns`, `max_budget_usd`, `bypassPermissions`, allowed/disallowed tools, Cedar hooks, approval cap/rate, stuck advisory | SDK error → `AgentResult.status=error` → later FAILED |
| 8 | Cancel check | `pipeline.py:1513-1525` | TaskTable status | milestone only | user cancel | returns `cancelled`; status stays CANCELLED |
| 9 | Reconcile + safety commit | `post_hooks.py:390-495, 280-348` | repo | branch label, optional commit | — | non-raising |
| 10 | Verify build/lint | `post_hooks.py:_run_verify:195-263` | build/lint cmd | `build_passed`, `lint_passed` | 1800 s timeout; regression-only gate | gate fail → FAILED (`build_ok=False/timeout/infra`) — PR still opened |
| 11 | Push + PR | `post_hooks.py:ensure_pr:658-843`, `ensure_pushed:498-524` | setup.default_branch | PR URL; `gh pr edit --base` retarget | — | None → delivery gate |
| 12 | Verdict | `pipeline.py:585-918` (calls 1750-1798) | agent_result, gates, pr_url | overall_status, error | delivery gate (create strategy) | no PR → FAILED `deliverable=no_pr|lost` |
| 13 | Memory / trace | `pipeline.py:981-1033`, 1848 | — | AgentCore Memory, S3 trace | — | fail-open |
| 14 | Terminal | `pipeline.py:1942-1943`; `task_state.py:221-394` | TaskResult | COMPLETED/FAILED + fields | condition RUNNING/HYDRATING/FINALIZING/AWAITING_APPROVAL | condition fail → skipped silently (task keeps CANCELLED/TIMED_OUT/FAILED set by others); DDB error swallowed |
| 15 | Crash | `pipeline.py:1947-2001`; `server.py:487-497` | exception | FAILED + chained error | — | re-raised; ECS exits 1 |

## 4. X2 — PR base for a stacked child (V unless noted)

- `ensure_pr` uses `default_branch = setup.default_branch` (`post_hooks.py:687`) for `gh pr create --base` (826-827) and for `_reconcile_pr_base` (728). The agent's own `gh pr create` in the prompt is told `--base {default_branch}` = the same `setup.default_branch` (`prompts/new_task.py:89-96`; `prompt_builder.py:37`).
- `setup.default_branch = resolved_diamond_base or pr_base or detect_default_branch(...)` (`repo.py:1063-1065`), where `pr_base = config.base_branch` (777), cleared to None if `origin/<base>` is missing (842-850); diamond (`merge_branches` non-empty) replaces the base with the detected repo default (794-804). `config.base_branch` comes from payload `base_branch` (`server.py:540`) and can be overridden by `hc.resolved_base_branch` (`pipeline.py:1267-1268`). Payload producer: `orchestrator.ts:843-853` sets `base_branch` from `hydratedContext.resolved_base_branch` else `channel_metadata.orchestration_base_branch` (handoff point; how CDK chooses it is out of scope).
- **Answer**: a linear stacked child (single predecessor, `base_branch`=predecessor branch, no `merge_branches`) opens its PR **against the predecessor branch**, not the repo default; if the agent picked another base, `gh pr edit --base <predecessor>` retargets it. Diamond child → detected repo default. Predecessor branch gone → repo default. Tests: `test_repo.py:414` (`setup.default_branch == predecessor`), `:479` (gone → default), `:374` (diamond); `test_post_hooks.py:975` `test_retargets_when_base_mismatches`, `:~1050-1066` (`create_cmd --base == pred`).
- **Restack/retarget**: agent-side retarget exists only as `_reconcile_pr_base` (agent-chosen wrong base). Restack = `coding/restack-v1` workflow (`push_resolve`, merges `merge_branches` into the existing PR branch, `repo.py:807-811`), spawned by CDK `orchestration-reconciler.ts` `cascadeRestack`/`spawnRestackTask` (1192, 1698) — it **merges** predecessor code; it does **not** change the PR base. No retarget-to-main after a predecessor merges was found in agent or CDK (`grep -rn -i "retarget\|'PATCH'\|baseRefName" cdk/src` → only `github-comment.ts:183` PATCH of a comment). ADR-001 relies on GitHub's auto-retarget when the merged branch is deleted (`docs/decisions/ADR-001-stacked-pull-requests.md:101,119`) — **D**, GitHub behaviour beyond the boundary.

## 5. README-typo success conditions (new-task, `create` strategy)

| Condition | Evidence | Result |
|---|---|---|
| Clone, push preflight must pass (token can push) | `repo.py:750, 492-554` | else FAILED before agent runs |
| Build gate is **not** skipped for docs-only changes: baseline + post-agent `mise run build` (or blueprint `build_command`) always run for writeable workflows | `repo.py:925-1018`; `pipeline.py:1652`; grep for docs-only skip in `agent/src` → none | a 30-min CI build can dominate a one-line fix |
| Build regression (green before, red after) | `workflow/runner.py:525-528` | FAILED `build_ok=False`, PR still opened |
| Build already red before | same | not gating → can be COMPLETED |
| No runnable build task (inert) | `post_hooks.py:255-261`; `pipeline.py:1673-1680` | not gating; PR body warns gating OFF |
| Build OOM/ENOSPC/137 | `pipeline.py:724-725` | FAILED `build_ok=infra` even if baseline also red |
| Build timeout 1800 s | `post_hooks.py:226-232` | FAILED `build_ok=timeout` if baseline was green |
| Lint failure | `pipeline.py:625-628` | never gates for new-task |
| Agent `success`/`end_turn` required; `unknown`/`error`/max_turns | `pipeline.py:727-793` | else FAILED |
| PR URL must exist (agent's or `ensure_pr`'s) | `pipeline.py:849-918` | else FAILED `deliverable=no_pr` (commit on origin branch) or `deliverable=lost` (incl. "no typo found, changed nothing", #751 docstring 883-887) |
| Agent calls `request_clarification` | `pipeline.py:1600-1618, 1796-1798` | **COMPLETED with no PR** |
| Terminal write condition holds | `task_state.py:377` | if orchestrator already TIMED_OUT/FAILED it, agent COMPLETED is dropped even though PR exists (I) |

## 6. Boundaries (stopped here)

| Boundary | Handoff point |
|---|---|
| Orchestrator builds payload, starts session, polls, finalizes, decrements concurrency | `orchestrator.ts:829-918`; agent reads TaskTable only for cancel/approval |
| Cancel API writes CANCELLED / stops compute | read at `hooks.py:1936-1941`, `pipeline.py:213-216` |
| ECS container exit code consumption | `ecs-strategy.ts:267` |
| Claude Agent SDK / Claude Code CLI / Bedrock (turn semantics, when Stop fires, budget enforcement) | `runner.py:589-606` options |
| GitHub (`gh repo clone`, `git push`, `gh pr create/edit/view`, auto-retarget) | `repo.py:718,529-547`; `post_hooks.py:509,644,822` |
| AgentCore Memory, S3 trace, Linear/Jira/Slack fan-out | `memory.py`, `telemetry.py`, fan-out Lambda |
| Approval API (approve/deny rows) | `task_state.transact_write_approval_request` call in `hooks.py` |

## 7. Verified vs assumptions

**Verified**: all F1-F16 line citations; Cedar rule lists; option values; condition expressions; X2 base chain; absence of agent-side wall-clock timeout (grep); absence of CDK retarget (grep).

**Inferred** (named evidence):
- I1 Scoping failure → no agent-written terminal state (F4: `is_scoped` outside try at 1174; `write_terminal` uses `tenant_resource` and swallows exceptions).
- I2 No heartbeat during AWAITING_APPROVAL (`write_heartbeat` condition RUNNING only).
- I3 Cancel arriving after the 1513 check: PR still created, terminal write skipped by condition → task CANCELLED with a PR (1513 vs 1711 vs `task_state.py:377`).
- I4 Server reuse: `task_state._table` is a module-global cache never reset (grep `_table = None` → only the initializer at `task_state.py:41`), while `release_session` drops the session; a second task in the same process would reuse a DynamoDB resource bound to the first task's tag-scoped credentials. Untested (only `test_aws_session.py:67` covers the session object). Whether processes are reused in production is not verified.
- I5 In `ensure_pr` create path, a failed push (744, return ignored) leads to `gh pr create` failing on GitHub's side → None → `deliverable=lost`/`no_pr` FAILED.

**Unverified / documented only**: SDK semantics of `Stop` hook timing (docstring says "each turn"); default approval cap value 50 (comments only; read from `contracts/constants.json`, not opened); GitHub auto-retarget (ADR-001).

**Doc/code notes**: `_cancel_between_turns_hook` docstring "each turn" vs Stop-event semantics (U). `_reconcile_pr_base` docstring says diamond base is `main` but code resolves the detected default (`repo.py:794-804`) — minor doc drift. `run_task` docstring says "Builds a TaskResult" for both modes; ECS path is a third mode via `run_task_from_payload`.

## 8. Open questions

1. Does the orchestrator treat a terminal-write ConditionalCheckFailed race (agent COMPLETED vs orchestrator TIMED_OUT) specially? (CDK `finalizeTaskOutcome`.)
2. Is an agent process ever reused across tasks on AgentCore/MicroVM (I4 impact)?
3. Who fails a task whose scoped session cannot be built on ECS (no heartbeat liveness for ECS per prior report)? Likely the container-exit poll path — verify in `orchestrate-task.ts:486-540`.
4. Does `max_budget_usd` always reach the agent (orchestrator sends only when `effectiveBudget` defined)? If absent, the only in-agent spend limit is `max_turns`.
5. Should docs-only changes skip the CI-parity build? No such logic exists today.
