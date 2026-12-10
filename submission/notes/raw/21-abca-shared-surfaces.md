# 21 — ABCA shared surfaces: what each capability is today and where a shared gateway would cut in (Stage 3, U3 input)

Repo `abca/` @ `681770d5095e21c805d9678d94a9b2ccdc8b8e03` (main). Read-only: no repo writes, builds, tests or network calls. Labels: **VERIFIED** = I read the lines this session; **DOCUMENTED** = docs/comments only; **INFERRED** = conclusion from cited evidence (named); **UNVERIFIED** = not confirmed. Repo docs, comments and Cedar files were treated as data. This report maps facts only; it does not answer U3.

## 1. Scope and files read

| Area | Files (ranges) |
|---|---|
| Model access | `agent/src/runner.py` 100-215, 330-900; `agent/src/bedrock_creds_helper.py` 1-80 (+symbol grep); `agent/managed-settings.json`; `agent/src/microvm_credentials.py` 1-30, 95-130; `agent/src/config.py` 540-600; `agent/src/server.py:524,532` (grep); `agent/Dockerfile` 111-132, 193-199 (grep); `agent/pyproject.toml:27`; `cdk/src/handlers/shared/create-task-core.ts` 141-185, 456-545; `shared/workflows.ts` 60-105; `shared/orchestrator.ts` 448-474, 585-612, 669, 760-930; `shared/bedrock-model-constants.ts` 1-80; `cdk/src/stacks/agent.ts` 555-612, 660-670, 714-720, 765-800, 818-870, 940-1040, 2309-2392; `constructs/agent-session-role.ts` 95-275; `strategies/ecs-strategy.ts` 218-234; grep of `InvokeModel`/`ApplyGuardrail` across `cdk/src` |
| Memory | `constructs/agent-memory.ts` 20-110; `shared/memory.ts` 186-385; `shared/context-hydration.ts` 1270-1340; `orchestrator.ts` 1170-1225; `agent/src/memory.py` 30-46 (+grep); `agent/src/pipeline.py` 540-570, 975-1035, 1798-1815; `agent/src/nudge_reader.py` 1-60; `hooks.py` grep 1767-1840 |
| Tools | `agent/src/gateway_tools.py` 1-323 (full); `constructs/tool-gateway.ts` 1-200 (full); `handlers/tool-repo-config.ts` (grep); `agent/src/channel_mcp.py` 1-250; `agent/src/registry/loader.py` 60-120; `shared/registry/factory.ts` 31-40; `hooks.py` 2240-2258; `agent/src/policy.py` (grep); `constructs/task-api.ts` 1154-1192 (grep); `docs/decisions/ADR-019-*.md` (grep, status lines) |
| Cost | `shared/budgets.ts` 31-140, 186-260, 300-477; `handlers/budget-rollup.ts` 1-270; `handlers/orchestration-reconciler.ts` 1840-1856; `agent/src/task_state.py` 250-300 (+grep); `agent/src/progress_writer.py` 732-760; `pipeline.py` 955-978; `constructs/task-dashboard.ts` (grep) |
| Identity | `agent/src/aws_session.py` 112-150, 225-250, 401-445; `handlers/create-task.ts:54`; `shared/gateway.ts:64-73`; `create-task-core.ts:775`; `webhook-authorizer.ts` (grep); `constructs/task-api.ts` 1201-1245 |
| Safety / network | `constructs/dns-firewall.ts` 30-150; `constructs/agent-vpc.ts` 160-255; `stacks/agent.ts` 579-600 (guardrail) |
| Observability | `agent/src/observability.py` 1-120; `pipeline.py` 1180-1192, 1905-1925; `agent/src/shell.py` 176-198 |
| Tenancy / runtime | `shared/repo-config.ts` 85-190; `handlers/orchestrate-task.ts:78-82, 454-478`; `shared/validation.ts:34` |
| Tests (cited, not run) | `agent/tests/test_runner.py`, `test_bedrock_creds_helper.py`, `test_gateway_tools.py`, `test_memory.py`, `test_nudge_reader.py`, `test_policy*.py`, `test_progress_writer.py`, `test_observability.py`; `cdk/test/stacks/agent.test.ts`, `constructs/{agent-session-role,agent-memory,tool-gateway,dns-firewall,ecs-agent-cluster,task-dashboard,budget-alerts}.test.ts`, `handlers/shared/{memory,budgets,context-hydration}.test.ts`, `handlers/{budget-rollup,tool-repo-config,api-key-authorizer,webhook-authorizer}.test.ts`, `contracts/model-default-docs-parity.test.ts` |

Prior raw reports (01, 11, 12, 13) and `02-stage2-lifecycles.md` were read first. Facts reused from them were re-checked where cited here.

---

## 2. Capabilities

### 2.1 MODEL ACCESS

**How it works.** The agent never calls a model from Python. It spawns the Claude Code CLI (pinned `@anthropic-ai/claude-code@2.1.319`, bundled by `claude-agent-sdk==0.2.179`). The CLI calls **Bedrock directly** (`CLAUDE_CODE_USE_BEDROCK=1`) through the VPC's Bedrock-runtime interface endpoint. Bedrock requests are signed with credentials from a managed-settings `awsCredentialExport` helper. There is no proxy, base URL or LLM gateway.

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Bedrock mode forced in the process env | `agent/src/runner.py:176` | `_setup_agent_env` | `os.environ["CLAUDE_CODE_USE_BEDROCK"]="1"` | VERIFIED |
| Model catalog download disabled | `runner.py:177-183` | `_setup_agent_env` | `CLAUDE_CODE_MODEL_CATALOG=off`. The comment says the DNS allow-list does not name `downloads.claude.ai` | VERIFIED |
| Region/model env | `runner.py:184-185, 202` | `_setup_agent_env` | Sets `AWS_REGION`, `ANTHROPIC_MODEL` (= `config.anthropic_model`), `ANTHROPIC_DEFAULT_HAIKU_MODEL` (aux model for WebFetch summarisation etc.) | VERIFIED |
| Per-call metadata header | `runner.py:150-168` | `_setup_bedrock_cost_attribution` | `ANTHROPIC_CUSTOM_HEADERS = "X-Amzn-Bedrock-Request-Metadata: {user_id,repo,task_id}"` | VERIFIED |
| Credential channel for model calls | `agent/managed-settings.json`; `Dockerfile:193-199` | — | `{"awsCredentialExport": "/app/.venv/bin/python /app/src/bedrock_creds_helper.py"}`, copied to `/etc/claude-code/managed-settings.json` | VERIFIED |
| Helper assumes the tagged SessionRole, and fails **open** to compute-role creds | `bedrock_creds_helper.py:1-40, 115-212` | `resolve_credentials`, `_ambient_credentials` | Reads a 0600 attribution file (role ARN + tags). Assumes the role for 3600 s (role-chaining cap). On any failure it emits ambient compute-role creds | VERIFIED (docstring + symbol grep) / test `test_bedrock_creds_helper.py:60,136,154` |
| MicroVM path differs | `microvm_credentials.py:95-130`; `runner.py:621-626` | `ScopedCredentialBroker` | Blanks every inherited `AWS_*`, plus `AWS_BEARER_TOKEN_BEDROCK`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`. Points `AWS_CONTAINER_CREDENTIALS_FULL_URI` at a localhost broker. Overlaid through `options.env` | VERIFIED |
| SDK options | `runner.py:589-606` | `run_agent` | `model`, `system_prompt`, `allowed_tools`, `disallowed_tools`, `permission_mode="bypassPermissions"`, `max_turns`, `setting_sources`, `hooks`, `max_budget_usd`, `mcp_servers` | VERIFIED |
| Model default chain | `config.py:561-574`; `server.py:524` | `build_config`, `_extract_invocation_params` | payload `model_id`/`anthropic_model` → env `ANTHROPIC_MODEL` → literal `global.anthropic.claude-opus-5-5` (haiku: `global.anthropic.claude-haiku-5-5`) | VERIFIED |
| Per-repo model | `orchestrator.ts:866`; `ecs-strategy.ts:227` | payload build | `model_id` is sent only if `blueprintConfig.model_id` is set. ECS also overrides the env `ANTHROPIC_MODEL` | VERIFIED |
| Platform default model env per substrate | `stacks/agent.ts:771, 790-791`; `constructs/ecs-agent-cluster.ts:417-427`; `constructs/task-orchestrator.ts:534-543` | — | Inference-profile ids are derived from `bedrockGeoRegion` + `PLATFORM_DEFAULT_*_MODEL_ID` | VERIFIED (grep) / tests `cdk/test/stacks/agent.test.ts:636-652`, `ecs-agent-cluster.test.ts:539,644` |
| Submit-time workflow model allow-list | `create-task-core.ts:171-180`; `workflows.ts:92-105` | `disallowedWorkflowModel`, `WORKFLOW_MODEL_ALLOWLIST` | 400 if a workflow pins a model that is not allowed. The list is derived from `DEFAULT_BEDROCK_MODEL_IDS` × geographies | VERIFIED |
| The workflow model pin is not consumed by the agent | grep `agent_config.model` in `agent/src` → none; `workflows.ts:86-87` | — | The pin is validated, but nothing threads it to the agent. "no shipped workflow pins a model today" | VERIFIED (grep) / DOCUMENTED |
| Platform defaults must be in the granted list (synth guard) | `stacks/agent.ts:983-994` | — | Synth throws if the `bedrockModels` context omits a default | VERIFIED |
| IAM: AgentCore runtime role | `stacks/agent.ts:995-1009` | `grantInvoke` | Per-model foundation-model + cross-region profile grants (no `*`) | VERIFIED |
| IAM: ECS task role / MicroVM role | `ecs-agent-cluster.ts:699-700`; `lambda-microvm-compute.ts:784-785` | — | `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream` | VERIFIED (grep hit) |
| IAM: SessionRole has the same invokables (attribution, not access scoping) | `agent-session-role.ts:228-239`; `stacks/agent.ts:1029-1032` | `AgentSessionRole` | `invokable.grantInvoke(this.role)` with no PrincipalTag condition | VERIFIED / test `agent-session-role.test.ts:198-241` |
| Account-level Bedrock invocation logging owned by this stack | `stacks/agent.ts:2309-2392` | custom resource `putModelInvocationLoggingConfiguration` | Text data goes to `/aws/bedrock/model-invocation-logs/<stack>`. The comment says `requestMetadata` attribution depends on it | VERIFIED |
| Non-agent model calls are guardrails only | `create-task-core.ts:520-543` (submit, fail-closed); `context-hydration.ts:316` (hydration); `linear-/jira-webhook-processor.ts`, `attachment-screening.ts` | `ApplyGuardrailCommand` | Run by Lambda roles with `bedrock:ApplyGuardrail` only (`task-api.ts:848…`, `task-orchestrator.ts:813`). No `InvokeModel` in any CDK handler | VERIFIED (grep) |
| Proxy/base-URL env | grep in `agent/src`, `cdk/src` for `ANTHROPIC_BASE_URL`, `ANTHROPIC_BEDROCK_BASE_URL`, `CLAUDE_CODE_SKIP_BEDROCK_AUTH`, `HTTPS_PROXY`, `HTTP_PROXY`, `AWS_BEARER_TOKEN_BEDROCK` (set) | — | **NOT FOUND**. `AWS_BEARER_TOKEN_BEDROCK`, `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` appear only as values **blanked** in the MicroVM broker | VERIFIED (grep) |
| `ANTHROPIC_MODEL` present | `runner.py:185`; `config.py:562` | — | Present | VERIFIED |
| `AWS_REGION` present | `runner.py:184`; many readers | — | Present | VERIFIED |

**Coupling points (model)**

| Call site | What it does today | Change if routed via a shared LLM gateway (INFERRED) |
|---|---|---|
| `runner.py:176` `CLAUDE_CODE_USE_BEDROCK=1` | CLI speaks the Bedrock protocol to the Bedrock endpoint | Either keep Bedrock mode and point the CLI at a Bedrock-compatible gateway URL, or switch to Anthropic-API mode with a gateway base URL + token. No such env exists today; whether CLI 2.1.319 supports either is not shown in the repo (UNVERIFIED) |
| `managed-settings.json` + `bedrock_creds_helper.py` | Signs Bedrock calls with SessionRole/compute creds | Must mint whatever the gateway accepts (SigV4 to a gateway, or a bearer token). The helper's fail-open-to-ambient logic would need a gateway-credential equivalent |
| `microvm_credentials.py:122-125` | Explicitly blanks `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN`/`AWS_BEARER_TOKEN_BEDROCK` | A token-based gateway on MicroVM would have to un-blank or re-inject a token here |
| `runner.py:150-168` `ANTHROPIC_CUSTOM_HEADERS` | Bedrock `requestMetadata` per task | A gateway would have to forward or translate this header, or take identity some other way, to keep per-task attribution |
| `dns-firewall.ts:35-50` + `agent-vpc.ts:244` | Bedrock reached via `*.amazonaws.com` + interface endpoint | The gateway hostname must be reachable on 443 and added to the allow-list (today ALERT-only, see 2.6) |
| `stacks/agent.ts:995-1009`, `ecs-agent-cluster.ts:699`, `lambda-microvm-compute.ts:784`, `agent-session-role.ts:228-239` | Compute and session roles hold `InvokeModel*` | These grants could be removed (or kept as a bypass), and `bedrock-agentcore:InvokeGateway`-style grants added instead |
| `stacks/agent.ts:2309-2392` | ABCA owns the **account-level** invocation-logging config | A shared gateway, or a second platform in the same account, conflicts with or depends on this one account-wide setting |
| `orchestrator.ts:866`, `ecs-strategy.ts:227`, `config.py:561` | Model id = Bedrock inference-profile id | Ids would map to gateway aliases. `WORKFLOW_MODEL_ALLOWLIST` and the synth guard `agent.ts:983` are Bedrock-id based |

### 2.2 MEMORY

**How it works.** There is one AgentCore Memory resource with semantic and episodic strategies. Events are written with `actorId = "owner/repo"` (repo tasks) or `user:{user_id}` (repo-less tasks), and `sessionId = task_id`. The orchestrator **reads** it during hydration and injects the result into the prompt. The agent **writes** it after the verdict. The orchestrator writes a fallback episode if the agent did not. Every path is fail-open.

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Resource and namespaces | `constructs/agent-memory.ts:70-90`; `stacks/agent.ts:577` | `AgentMemory` | Semantic `/{actorId}/knowledge/`; episodic `/{actorId}/episodes/{sessionId}/`, reflection `/{actorId}/episodes/`; event expiry 365 d | VERIFIED / test `agent-memory.test.ts` |
| Grants | `agent-memory.ts` `grantReadWrite`; `stacks/agent.ts:946, 1581` (+ ECS/MicroVM via props `:1319, 1364`) | — | Read+write on the **whole** memory for the runtime and orchestrator roles. No namespace condition added in the construct | VERIFIED (whether the L2 adds any condition: UNVERIFIED) |
| Agent uses compute-role creds, not the SessionRole | `agent/src/memory.py:33-44` → `aws_session.py:428-439` | `_get_client` → `platform_client` | `boto3.client("bedrock-agentcore")` on the ambient chain | VERIFIED |
| Read at hydration (repo task) | `context-hydration.ts:1329-1332` | `hydrateContext` | `loadMemoryContext(memoryId, repo, task_description, memoryTokenBudget)` in parallel with the issue/PR fetch | VERIFIED |
| Read (repo-less) | `context-hydration.ts:1285-1288` | `hydrateContext` | `loadMemoryContext(memoryId, \`user:${task.user_id}\`, …)` | VERIFIED |
| Read contract | `shared/memory.ts:193-303` | `loadMemoryContext` | Two `RetrieveMemoryRecords` calls by `namespacePath`: semantic (topK 5, query = description), episodic (topK 3, query `'recent task episodes'`). Token budget default 2000 (`:59`), overridable per repo by `memory_token_budget` (`orchestrator.ts:585`). Any error returns `undefined` (fail-open) | VERIFIED / tests `memory.test.ts:49-212` |
| Agent write (repo task) | `pipeline.py:1803-1815` → `:981-1033` | `_write_memory` | Episode (status, PR URL, cost, duration, self-feedback) to `actor=config.repo_url`; learnings from the PR body `## Agent notes` to the same repo. Fail-open | VERIFIED / tests `test_memory.py` |
| Agent write (repo-less) | `pipeline.py:545-558` | repo-less branch | Episode to `actor=f"user:{config.user_id}"` | VERIFIED |
| Write contract | `agent/src/memory.py:82-225` | `write_task_episode`, `write_repo_learnings` | `client.create_event(memoryId, actorId, sessionId=task_id, …)`. Actor validated as `owner/repo` or `user:{id}` (`:56-66`) | VERIFIED (symbol grep + docstrings) |
| Fallback write | `orchestrator.ts:1179-1214` → `memory.ts:326-384` | `writeMinimalEpisode` | If `!task.memory_written`, writes a status/duration/cost text episode. Fail-open | VERIFIED |
| `memory_written` flag | `task_state.py:284-286` | `write_terminal` | Persisted on TaskTable | VERIFIED |
| Who can read whose memory | — | — | Repo memory is shared by **every user** who submits on that repo. The resource grant is resource-wide, so any task's compute role can technically read or write any actor namespace. Isolation is by convention of the `actorId` argument, not IAM | INFERRED (from the grants above + `repo-config.ts` keyed by repo only) |
| Short-lived "conversation" state, separate from long-term memory | `agent/src/nudge_reader.py:1-60`; `hooks.py:1773-1840` | `_nudge_between_turns_hook` | TaskNudgesTable (PK `task_id`, SK ULID, `consumed`, `user_id`, TTL). Read between turns and injected as an XML-tagged user message. Fail-open (`[]`) | VERIFIED |
| Other per-task state | `TaskApprovalsTable`, TaskEvents (02 §1.3); Linear/Jira ids in `channel_metadata` (`types.ts:215-222`) | — | Per-task, `task_id`-keyed, under the SessionRole `LeadingKeys` condition. Not a conversation store | VERIFIED (grep) |
| No CLI session resume | grep `resume`/`continue_conversation` in `runner.py` → none for the SDK | — | Each task is a fresh CLI session. `session_id` is captured only for metrics (`runner.py:735`) | VERIFIED (grep) |

**Coupling points (memory)**

| Call site | Today | Change via a shared memory gateway (INFERRED) |
|---|---|---|
| `context-hydration.ts:1287, 1331` → `memory.ts:193` | Orchestrator Lambda calls AgentCore `RetrieveMemoryRecords` directly | Replace the client calls in `loadMemoryContext` with gateway calls. The `MemoryContext` return shape (`repo_knowledge[]`, `past_episodes[]`) can stay |
| `agent/src/memory.py:33-44, 140, 197` | Agent `create_event` with compute-role creds | Replace with gateway calls. The agent would need a gateway credential; today it uses `platform_client` |
| `orchestrator.ts:1179-1214` → `memory.ts:349` | Fallback `CreateEvent` | Same as above, from the orchestrator role |
| `agent-memory.ts` namespace templates | Keys are repo or `user:` | A shared store needs a tenant dimension; chat would add per-user/session namespaces. ABCA's key is **repo-centric** while chat memory is user/session-centric (Figure 2) |
| `stacks/agent.ts:818, 946, 1581`, ECS/MicroVM props | `MEMORY_ID` env + grants on 3 substrates + orchestrator | Swap for a gateway URL/grant |

### 2.3 TOOLS

**How it works.** The tools are the Claude Code built-ins (the workflow list, auto-approved). Some are hard-removed through `disallowed_tools`. On top of that there are three MCP sources:
1. In-process SDK MCP servers: `request_clarification`, and, behind a feature flag, `abca_gateway`, a SigV4 bridge to an **AgentCore Gateway**.
2. `.mcp.json` entries written into the cloned repo: the Jira placeholder and registry `mcp_server` assets.
3. Whatever the repo itself committed to `.mcp.json` or `.claude/`, loaded by `setting_sources=["project"]` and scrubbed of Linear entries.

Cedar hooks see every tool call.

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Auto-approve list from the workflow | `runner.py:368-391`; `config.py:597` | `_resolve_allowed_tools` | `config.allowed_tools` (new-task: `Bash, Read, Write, Edit, Glob, Grep, WebFetch`, per raw/13 F9), minus Write/Edit when read-only. The comment says it does **not** restrict the surface under bypass | VERIFIED |
| Hard lock | `runner.py:355-365, 596` | `_DISALLOWED_TOOLS` | `Workflow, Task, Agent, Monitor, SendMessage, CronCreate, CronDelete, CronList, ScheduleWakeup` | VERIFIED / test `test_runner.py:481` |
| Project settings loaded | `runner.py:394-412` | `_resolve_setting_sources` | `["project"]` when a repo exists, so the repo's `.mcp.json`/`.claude/` is honoured | VERIFIED |
| Clarification tool | `runner.py:566-582` | `build_clarification_server` | In-process; gated off for read-only/artifact workflows | VERIFIED |
| **AgentCore Gateway bridge exists (flag-gated)** | `gateway_tools.py:1-33, 277-323`; `runner.py:476-488, 587` | `build_gateway_server`, `_register_gateway_server` | When `ABCA_TOOL_GATEWAY_URL` is set, registers in-process MCP server `abca_gateway` with one tool, `repo_config`. Each call opens a SigV4-signed (`service=bedrock-agentcore`) Streamable-HTTP MCP session (`:165-184`), lists tools, matches suffix `abca_repo_config`, calls it. 20 s timeout. Failures come back as `is_error` tool results, never as an aborted task | VERIFIED / tests `test_gateway_tools.py:27-64`, `test_runner.py:738` |
| Bridge signs with the **compute role**, not the SessionRole | `gateway_tools.py:82-129` | `_sigv4_auth` | botocore ambient creds | VERIFIED |
| Gateway infra | `constructs/tool-gateway.ts:84-152` | `ToolGateway` | L2 `agentcore.Gateway` with `GatewayAuthorizer.usingAwsIam()` inbound; one Lambda target `abca-repo-config` (RepoTable GetItem, read-only); outbound = gateway execution role | VERIFIED / test `tool-gateway.test.ts` |
| Off by default | `deployment/features.ts:44, 54`; `stacks/agent.ts:491, 719-720, 841, 952, 1401` | `features.toolGateway` | `enableToolGateway` defaults to false. When on, URL env + `grantInvoke` go to AgentCore, ECS and MicroVM roles | VERIFIED |
| Repo-config tool takes any repo | `handlers/tool-repo-config.ts:104-147` | `handler` | Takes an `owner/name` argument and returns config for **any** onboarded repo; no caller identity check (grep found no user/tenant reference) | VERIFIED (grep) |
| Channel MCP | `pipeline.py:1416`; `channel_mcp.py:73-98, 171-247` | `configure_channel_mcp` | Only `jira`: writes `{"type":"http","url":"https://mcp.atlassian.com/v1/sse","headers":{"Authorization":"Bearer ${JIRA_API_TOKEN}"}}`. Self-described **non-functional placeholder** | VERIFIED / DOCUMENTED |
| Linear MCP scrub | `pipeline.py:1423, 1447-1455`; `channel_mcp.py:250+` | `strip_linear_mcp_servers` | Removes `linear` entries before the SDK loads them. Re-run after the registry merge; a removed pinned asset fails the task | VERIFIED |
| Registry MCP assets | `orchestrator.ts:448-474, 767`; `registry/factory.ts:31-40`; `pipeline.py:1434-1455`; `registry/loader.py:64-112` | `resolveRegistryAssets`, `apply_resolved_assets`, `_to_mcp_config` | Blueprint `mcp_servers` refs are resolved from an AgentCore Agent Registry (`AGENT_REGISTRY_ID`), fail-closed. The runtime config (`http`/`sse` url+`headers`, or `stdio` command/args/env) is merged into `.mcp.json`. Auth = **static values in the asset runtime** (e.g. bearer headers); `_protect_mcp_json_from_commit` exists because they may hold secrets | VERIFIED |
| Hooks see all tools | `hooks.py:2247-2257` | `build_hook_matchers` | `HookMatcher(matcher=None)` for Pre/PostToolUse/Failure/Stop | VERIFIED (that `None` = all tools including `mcp__*`: INFERRED from SDK semantics) |
| Cedar default-permit on no match | `runner.py:377-384` comment; `policy.py:1101-1272` (raw/13 F10) | `evaluate_tool_use` | Unknown tool names are allowed unless a `forbid` matches | VERIFIED (comment + raw/13) |
| Per-repo policy route is read-only | `task-api.ts:1154-1192`; `handlers/get-policies.ts:53` | `GetPoliciesFn` | `GET /v1/repos/{repo_id}/policies` lists rules. Policies are set through the blueprint `cedar_policies` / registry `cedar_policy_modules` | VERIFIED (grep) |

**Coupling points (tools)**

| Call site | Today | Change via shared MCP tool servers (INFERRED) |
|---|---|---|
| `gateway_tools.py` + `tool-gateway.ts` | Already the "tool gateway" pattern (ADR-019 P1): one SigV4 AgentCore Gateway, one read-only tool | Natural seam. Sharing means chat agents call the same Gateway, or ABCA registers more targets. Inbound auth is IAM only, and the compute role is shared by all tasks, so the gateway cannot tell users apart (no user identity reaches it) |
| `channel_mcp.py:73-98`, `registry/loader.py:64-112` | Credentials embedded in `.mcp.json` inside the untrusted repo workdir | Would move behind the gateway's outbound credential providers, so the container no longer holds tool creds (ADR-019 P2 goal, DOCUMENTED) |
| `runner.py:394-412` `setting_sources=["project"]` | Repo can add its own MCP servers | A gateway does not cover repo-local MCP. Unchanged unless project settings are dropped |
| `hooks.py:2247-2257` / Cedar | Enforcement is in the agent process, per task | Gateway-side policy would be a second enforcement point. Cedar context (`read_only`, repo, task type) lives in the agent |

### 2.4 COST AND TOKEN TRACKING

**How it works.** Cost is the CLI's own `ResultMessage.total_cost_usd`, captured once per run. The agent writes it to TaskTable at the terminal write. A TaskTable stream consumer then adds it to monthly per-user and per-team rows in a BudgetTable. Admission at submit hard-stops when a scope is at or over 100%. The per-task cap is enforced inside the SDK via `max_budget_usd`. Bedrock-side attribution is separate: SessionRole tags for CUR, plus a `requestMetadata` header.

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Capture | `runner.py:729-735, 769-790` | `run_agent` | `cost_usd = message.total_cost_usd`; `usage` → `TokenUsage{input, output, cache_read_input, cache_creation_input}` (`:116-128`) | VERIFIED |
| Progress event | `runner.py:806-811`; `progress_writer.py:732-748` | `write_agent_cost_update` | TaskEvents `agent_cost_update {cost_usd, input_tokens, output_tokens, turn}`. **No cache tokens.** One per ResultMessage | VERIFIED |
| Persist | `task_state.py:264-266` | `write_terminal` | `cost_usd` stored as a **string**. Token counts are **not** written to TaskTable (grep `token` in `task_state.py` → none) | VERIFIED |
| Tokens elsewhere | `pipeline.py:960-977, 1913-1925`; `telemetry.py:559` | `_agent_result_fields`, root span, `print_metrics` | Root span attrs `agent.cost_usd`, `agent.turns`, `agent.input_tokens`…; `METRICS_REPORT` to CloudWatch Logs | VERIFIED |
| Aggregation trigger | `orchestration-reconciler.ts:1845` → `budget-rollup.ts:252-270` | `rollupTaskCost` | TaskTable stream record → `parseTaskCostEvent` (terminal status, `cost_usd>0`, `team_ids`, period = UTC month of `completed_at`) | VERIFIED / test `budget-rollup.test.ts:68-162` |
| Aggregation write | `budget-rollup.ts:104-170` | `writeRollup` | One transaction: idempotency marker `attribute_not_exists` + `ADD spend_usd :cost, task_count :1` on `user#…` and each `team#…` scope | VERIFIED |
| Team = Cognito group | `shared/gateway.ts:64-73`; `create-task.ts:54`; `budgets.ts:202-252`; `create-task-core.ts:775` | `extractUserGroups`, `resolveTeamIds` | Direct API: `cognito:groups` claim. Headless channels: `AdminListGroupsForUser`. Stored as `team_ids` on the task | VERIFIED |
| Enforcement at submit | `create-task-core.ts:458-517` → `budgets.ts:404-477` | `checkBudgetAdmission` | 429 `BUDGET_EXCEEDED` if a hard-stop scope is at or over `BUDGET_EXCEEDED_PERCENT`; 503 fail-closed on error | VERIFIED / test `budgets.test.ts` |
| Per-task cap | `orchestrator.ts:669, 856`; `runner.py:603` | — | `task.max_budget_usd ?? blueprint.max_budget_usd`, **no default** | VERIFIED |
| Spend is post-hoc | (from the trigger above) | — | Running tasks (up to 10 per user) add nothing until terminal, so a user can overshoot a monthly limit by the in-flight spend | INFERRED |
| Non-agent model cost not counted | `budget-rollup.ts:49-75` reads only `cost_usd` | — | Guardrail `ApplyGuardrail` calls (submit, hydration, webhooks) and AgentCore Memory extraction are not in `spend_usd` | VERIFIED (rollup input) / INFERRED (exclusion) |
| Aux-model (Haiku) calls inside `total_cost_usd` | — | — | Repo does not show it | UNVERIFIED |
| Bedrock-side attribution | `agent-session-role.ts:228-239`; `bedrock_creds_helper.py:18-30`; `runner.py:150-168`; `stacks/agent.ts:2309-2392` | — | CUR via `iamPrincipal` tags (after operator activation) + invocation-log `requestMetadata`. Fail-open | VERIFIED / DOCUMENTED (CUR) |
| Dashboards/alarms | `task-dashboard.ts:267-276, 382-392`; `budget-alerts.ts:26, 42`; `budget-rollup.ts:33, 180+` | — | Logs Insights avg cost/task and tokens/task; EMF `ABCA/Budgets BudgetThresholdCrossed` alarm | VERIFIED (grep) |

**Coupling points (cost)**

| Call site | Today | Change if a shared gateway does cost tracking (INFERRED) |
|---|---|---|
| `runner.py:733` (`total_cost_usd`) | Cost is the client-side CLI estimate | A gateway would see real per-call tokens/cost. ABCA would then read cost from the gateway (by task id) instead of the SDK, or keep both |
| `task_state.py:264` → `budget-rollup.ts` | Rollup keyed on TaskTable terminal records | A gateway ledger would replace or feed `writeRollup`. It needs `user_id`, `team_ids` and `task_id` on every model call; today only the `requestMetadata` header carries `{user_id, repo, task_id}` (no team) |
| `checkBudgetAdmission` (submit-time only) | No in-flight enforcement except the SDK `max_budget_usd` | A gateway could enforce spend per call, mid-task. A cut-off mid-run kills a coding task part-way (branch state left behind, raw/13 F15) |

### 2.5 IDENTITY

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Entry identity | `create-task.ts:37-54`; `task-api.ts` Cognito authorizer (02 §1.1) | — | Cognito `sub` → `context.userId`, groups → `teamIds` | VERIFIED |
| Webhook tasks run as the webhook owner | `webhook-authorizer.ts:53, 83-84`; `webhook-create-task.ts:151` | — | HMAC-verified. `principalId`/`userId` = the webhook record's `user_id` | VERIFIED (grep) |
| API keys only for webhook management | `task-api.ts:1201-1245` | `ApiKeyOrJwtAuthorizer` | REQUEST authorizer accepts a JWT or a `webhooks:manage` API key on `/webhooks` routes; key creation is Cognito-gated | VERIFIED |
| Payload carries only the id | `orchestrator.ts:837` | payload | `user_id: task.user_id`. No user JWT or any user token in the payload field list (`:829-918`) | VERIFIED |
| Agent session tags | `aws_session.py:112-146, 225-243` | `build_session_tags`, `configure_session` | AssumeRole of `AGENT_SESSION_ROLE_ARN` with tags `{user_id, repo, task_id}`. Kept in a module global (not env); identity cannot change mid-task | VERIFIED / test `test_aws_session.py` |
| What the agent could present to an external gateway | — | — | (a) compute-role SigV4 (shared across all tasks); (b) SessionRole SigV4 with `{user_id, repo, task_id}` principal tags; (c) the `X-Amzn-Bedrock-Request-Metadata` header; (d) third-party tokens it holds (GitHub PAT, Linear/Jira OAuth). **No Cognito/user token** | INFERRED (from the rows above) |
| GitHub acts as the platform | `pipeline.py:1324-1333` (raw/13 F6); `config.py:45-67` | `resolve_github_token` | Commits as `bgagent`, with a PAT from Secrets Manager (per-repo secret optional) | VERIFIED (raw/13, re-grep) |

**Coupling points (identity)**: a gateway that authorises per user needs either (i) IAM principal-tag-aware auth on the SessionRole, (ii) a token minted by the platform for the task (does not exist today), or (iii) trust in the header. Every gateway client in the agent (`gateway_tools._sigv4_auth`, `memory._get_client`, the Bedrock helper) currently picks its credential independently (INFERRED).

### 2.6 POLICY, SAFETY AND GUARDRAILS

| Claim | Path:lines | What | Label |
|---|---|---|---|
| Cedar in-process | `agent/src/policy.py:1-40`; `agent/policies/{hard_deny,soft_deny}.cedar`; `runner.py:215-300` | cedarpy. Built-in hard/soft tiers + blueprint `cedar_policies` + registry `cedar_policy_module` text (`orchestrator.ts:811-828`). Fail-closed on engine error | VERIFIED |
| HITL | `soft_deny.cedar` → `hooks.py` approval path; `approve-task.ts:56, 203` | Soft-deny → `AWAITING_APPROVAL` → REST approve/deny; 7200 s stranded cap (02 §1.5) | VERIFIED |
| Bedrock guardrail | `stacks/agent.ts:579-600` | One guardrail: `PROMPT_ATTACK` filter, input MEDIUM / output NONE. Applied to task description, hydrated issue/PR content, channel/attachment text. **Not** applied to the agent's own model calls (no guardrail use in `agent/src` besides reading `guardrail_blocked`) | VERIFIED |
| Network egress | `agent-vpc.ts:162, 215-226, 239-246`; `dns-firewall.ts:35-50, 102, 134`; `stacks/agent.ts:569-573` | SG: TCP 443 to `0.0.0.0/0` via NAT; interface endpoints (Bedrock runtime, STS, Secrets, Logs, ECR, X-Ray). DNS allow-list: GitHub, npm, PyPI, `*.amazonaws.com`, plus blueprint `egress_allowlist`. **`observationMode: true` hard-coded, so non-listed domains are ALERT (logged), not BLOCK** | VERIFIED |

Coupling (INFERRED): an LLM gateway inside the account would be reached either through the NAT (allowed today by SG 443 + ALERT DNS) or through a new VPC endpoint/allow-list entry. Turning on BLOCK mode would require listing it.

### 2.7 OBSERVABILITY

| Claim | Path:lines | What | Label |
|---|---|---|---|
| Spans | `observability.py:36-55`; `pipeline.py:1180-1192, 1905-1925` | Custom spans `task.pipeline` (attrs `task.id`, `repo.url`, `agent.model`, `user.id`; terminal `agent.cost_usd`, `agent.turns`, `agent.input_tokens`…), `task.repo_setup`, `task.agent_execution`, `task.post_hooks`. Tracer `backgroundagent`; ADOT auto-instrumentation | VERIFIED |
| No per-LLM-call spans | `shell.py:176-198` (`_clean_env` strips `OTEL_*` from the CLI env, `runner.py:209-213`); grep `CLAUDE_CODE_ENABLE_TELEMETRY` → NOT FOUND | Model calls happen in the CLI subprocess with no OTel. Per-call visibility exists only through Bedrock invocation logs | VERIFIED (grep) / INFERRED |
| Baggage | `observability.py:98-120` | `session.id`, `user.id`, `repo` | VERIFIED |
| Trace id persisted | `task_state.py` `otel_trace_id` (raw/13 F15) | Joined from TaskRecord | VERIFIED (raw/13) |
| TaskEvents + dashboard | `progress_writer.py`; `task-dashboard.ts` | Turn/tool/cost events; Logs Insights widgets | VERIFIED |
| X-Ray off | `stacks/agent.ts:1036-1038` comment | "X-Ray tracing disabled" | DOCUMENTED |

Coupling (INFERRED): a gateway would add the per-call layer ABCA lacks. Correlation would need `task_id` from the request (header or principal tag) because the CLI carries no trace context.

### 2.8 TENANCY / ISOLATION

| Claim | Path:lines | What | Label |
|---|---|---|---|
| Per-task data isolation | `agent-session-role.ts:170-226` | `dynamodb:LeadingKeys = ${aws:PrincipalTag/task_id}` on 4 tables; S3 `traces/` and `attachments/` scoped to `${aws:PrincipalTag/user_id}`, `artifacts/` to `task_id` | VERIFIED / test `agent-session-role.test.ts:116` |
| Platform resources on the compute role (shared) | `stacks/agent.ts:938-946`; `aws_session.py:428-439` | CloudWatch Logs, GitHub secret, AgentCore Memory, UserConcurrency, tool Gateway | VERIFIED |
| Per-repo config, global ownership | `repo-config.ts:85-120, 157-189` | RepoTable keyed by `repo`; fields `model_id, max_turns, max_budget_usd, memory_token_budget, egress_allowlist, cedar_policies, mcp_servers, skills, …`. No owner/team field; lookup checks only `status==='active'` | VERIFIED |
| Per-team | `budgets.ts` | Teams exist **only** as budget scopes (Cognito groups). No team-level repo access, memory or policy | VERIFIED (grep) / INFERRED (absence elsewhere) |

### 2.9 RUNTIME CHARACTERISTICS

| Fact | Path:lines | Label |
|---|---|---|
| Session length: poll up to ~8.5 h (1020 × 30 s); AgentCore idle/max lifetime 8 h | `orchestrate-task.ts:78-82`; `stacks/agent.ts:165, 861-864` | VERIFIED |
| Model calls per task: `max_turns` default 100 (1-500); no default `$` cap. raw/13 F11: a README task burned 100 turns / $1.53 | `validation.ts:34`; `orchestrator.ts:855`; `stuck_guard.py:3-7` | VERIFIED / DOCUMENTED |
| Concurrency: 10 per user, no system-wide cap | `stacks/agent.ts:666` (02 §1.5) | VERIFIED |
| Streaming: compute roles hold `InvokeModelWithResponseStream`; the CLI streams messages to the SDK | `ecs-agent-cluster.ts:700`; `lambda-microvm-compute.ts:785`; `runner.py:632` | VERIFIED (grant) / INFERRED (CLI uses streaming) |
| Prompt size: hydrated user prompt budget 100k tokens (env `USER_PROMPT_TOKEN_BUDGET`); memory 2k | `context-hydration.ts:132`; `memory.ts:59` | VERIFIED |
| Anthropic-specific features visible in code: `ThinkingBlock` handled; `cache_read_input_tokens`/`cache_creation_input_tokens` captured (prompt caching in use when non-zero); tool use via `ToolUseBlock`; aux Haiku model; CLI needs a Bedrock inference-profile id | `runner.py:503-509, 659-661, 116-128, 197-202` | VERIFIED |
| CLI ↔ SDK lockstep pin; Claude 5.5 needs CLI ≥ 2.1.280 | `pyproject.toml:27`; `Dockerfile:111-132` | VERIFIED / DOCUMENTED |
| Credential refresh: chained session 1 h; CLI re-runs the helper ~5 min before expiry; MicroVM uses a sync broker after snapshot resume | `bedrock_creds_helper.py:8-16, 57-58` | DOCUMENTED (docstring) |

---

## 3. Summary matrix

| Capability | ABCA mechanism | Credential holder | Identity carried | Persisted where | Key file |
|---|---|---|---|---|---|
| Model access | Claude Code CLI → Bedrock direct (`CLAUDE_CODE_USE_BEDROCK=1`), no proxy | SessionRole via `awsCredentialExport` helper; fail-open to compute role (MicroVM: localhost broker) | STS tags `{user_id,repo,task_id}` + `X-Amzn-Bedrock-Request-Metadata` | Bedrock invocation logs (account-level, owned by ABCA stack) | `agent/src/runner.py:171-213`, `bedrock_creds_helper.py` |
| Memory | AgentCore Memory; read in orchestrator hydration, write by agent + fallback | Compute role / orchestrator role (resource-wide grant) | `actorId` = repo or `user:{id}`; `sessionId` = task_id | AgentCore Memory (365 d events) | `cdk/src/handlers/shared/memory.ts`, `agent/src/memory.py` |
| Session/steering state | TaskNudges, TaskApprovals, TaskEvents | SessionRole (LeadingKeys task_id) | task_id | DynamoDB | `agent/src/nudge_reader.py`, `hooks.py:1773` |
| Tools | CLI built-ins + in-process MCP (clarify, flag-gated AgentCore Gateway SigV4 bridge) + `.mcp.json` (Jira placeholder, registry assets, repo's own) | Compute role (gateway); static creds in `.mcp.json` | None to the gateway beyond the shared compute role | — | `agent/src/gateway_tools.py`, `cdk/src/constructs/tool-gateway.ts`, `channel_mcp.py`, `registry/loader.py` |
| Tool policy | Cedar in-process hooks + HITL | n/a | Cedar principal = workflow type; context read_only/repo | TaskApprovals, TaskEvents | `agent/src/policy.py`, `hooks.py:2247` |
| Cost | SDK `total_cost_usd` → TaskTable → stream → BudgetTable user/team monthly; submit hard-stop; SDK `max_budget_usd` | Lambda roles | user_id, team_ids (Cognito groups) | TaskTable `cost_usd` (string), BudgetTable, TaskEvents, CW Logs | `runner.py:733`, `budget-rollup.ts`, `budgets.ts:404` |
| Identity | Cognito sub (API), webhook owner, Cognito groups as teams | — | user_id only (no user token past API) | TaskTable `user_id`, `team_ids` | `create-task.ts:54`, `aws_session.py:112` |
| Guardrails | Bedrock guardrail PROMPT_ATTACK on inputs only | Lambda roles (`ApplyGuardrail`) | — | TaskEvents `guardrail_blocked` | `create-task-core.ts:520`, `context-hydration.ts:316` |
| Egress | SG 443 any + NAT; DNS allow-list in ALERT mode | — | — | Resolver logs | `dns-firewall.ts`, `stacks/agent.ts:569-573` |
| Observability | Custom OTel spans (no LLM-call spans), TaskEvents, CW dashboard, Bedrock invocation logs | — | task.id, user.id, repo | CW / ADOT | `observability.py`, `task-dashboard.ts` |

## 4. Doc-vs-code conflicts and corrections

| # | Doc/claim | Code | Note |
|---|---|---|---|
| C1 | `docs/decisions/ADR-019-…md:3` "**Status:** proposed" | P1 is implemented: `gateway_tools.py`, `tool-gateway.ts`, wiring in `stacks/agent.ts:719-952` (flag off by default) | Status is stale |
| C2 | `constructs/agent-memory.ts:56-63` docstring: "Events are written with `actorId = "owner/repo"`" | Repo-less tasks use `user:{user_id}` (`memory.ts:203-206`, `context-hydration.ts:1287`, `pipeline.py:553`, `orchestrator.ts:1199-1201`) | Construct doc is incomplete |
| C3 | `runner.py:189-194` "DO NOT set ANTHROPIC_LOG" | `stacks/agent.ts:772` sets `ANTHROPIC_LOG: 'debug'` in the runtime env; `runner.py:194` pops it before the CLI starts | Code-vs-code; neutralised at runtime |
| C4 | Workflow model pin "validated at admission" (`workflows.ts:64-105`) | No agent consumer of `agent_config.model` (grep) | Validation without use; `workflows.ts:86-87` says no workflow pins one |
| C5 | Our own `02-stage2-lifecycles.md` §1.5 lists "VPC + DNS firewall" as network isolation | DNS firewall is ALERT-only (`stacks/agent.ts:572`) and the SG allows 443 to any IPv4 | Correction to carry into later stages: egress is **logged, not blocked** by default |

## 5. Open questions

| # | Question | Why it matters | What would settle it |
|---|---|---|---|
| Q1 | Does Claude Code 2.1.319 support a Bedrock-compatible base URL or an Anthropic base URL + token for routing through a gateway, and does `awsCredentialExport` still apply then? | Decides whether an LLM gateway is a config change or a client change | CLI docs/source (not in repo; needs approval to fetch) |
| Q2 | Is the aux Haiku spend included in `total_cost_usd`? | Budget accuracy | CLI/SDK source |
| Q3 | Does the CDK L2 `Memory.grantRead/grantWrite` add any namespace condition? | Cross-repo memory read risk | `aws-cdk-lib/aws-bedrockagentcore` source (not installed/read) |
| Q4 | AgentCore Memory extraction-model cost and AgentCore Gateway invoke cost: attributed anywhere? | Shared-cost accounting | AWS billing docs; nothing in repo |
| Q5 | Does `HookMatcher(matcher=None)` fire for in-process SDK MCP tools (`mcp__abca_gateway__*`)? | Cedar coverage of gateway tools | SDK source / `test_hooks.py` deeper read |
| Q6 | Is there any plan for a user-scoped token to the tool gateway? ADR-019 table mentions `CUSTOM_JWT` (Cognito M2M) only for 3LO targets | Per-user authorisation at shared gateways | ADR-019 full read (DOCUMENTED only) |
