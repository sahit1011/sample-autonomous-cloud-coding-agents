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

## What I verified (opened at the pinned commit in this session)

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
