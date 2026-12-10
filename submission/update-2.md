# Update 2: E1, E6, P2

Selections: E1 is required; from E2–E6 we chose **E6**; from P1, P2, D1 and D2 we chose **P2**. All three come with code, as pull requests on private copies of the two repositories:

| Item | Pull request | Branch |
|---|---|---|
| E1 | https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/5 | `feat/e1-api-task-dependencies` (base `681770d5`) |
| E6 | https://github.com/sahit1011/sample-agentic-platform/pull/1 | `feat/e6-billing-mcp-readonly` (base `d94cc2fe`) |
| E6 follow-up | https://github.com/sahit1011/sample-agentic-platform/pull/2 | `fix/e6-billing-discovery-optional` |
| P2 | https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/6 | `feat/p2-run-manifest` (base `681770d5`) |

---

# Stage 4: E1, run agents one after another, with dependencies

Repo: `abca/`, branch `feat/e1-api-task-dependencies`, cut from `681770d5` (main). Code: PR https://github.com/sahit1011/sample-autonomous-cloud-coding-agents/pull/5 (commit `ec0888bd`).
Labels: **VERIFIED** (read in source or tests), **PROPOSED** (this change), **INFERRED**, **UNVERIFIED**.

## What already existed (the baseline E1 describes)

| Fact | Evidence | Label |
|---|---|---|
| ABCA has a full dependency engine: the graph in `OrchestrationTable`, gating in a TaskTable-stream reconciler, flip-then-create release, base-branch selection, a stranded sweep | `orchestration-{store,reconcile,release,base-branch}.ts`, `orchestration-reconciler.ts:653-960` | VERIFIED |
| Only Linear and Jira feed it; the seam meant for API graphs had no caller | `orchestration-graph-source.ts:114-126` (`declarativeGraphSource`); callers of `discoverOrchestration` only at `linear-webhook-processor.ts:1191`, `jira-webhook-processor.ts:580` | VERIFIED |
| The engine is surface-neutral: an `api` source has no tracker adapter and feedback is skipped | `orchestration-channel-factory.ts:129-147`; `orchestration-reconciler.ts:992-993`; Linear fields stamped only when `channel_source === 'linear'` (`orchestration-release.ts:378`) | VERIFIED |
| The stranded sweep was deployed only when Linear or Jira was enabled | `stacks/agent.ts:324,1866` (before this change) | VERIFIED |

## E1.a How is a dependency captured?

**In a separate table, submitted as one graph.** `POST /v1/orchestrations` takes `{repo, title?, description?, tasks:[{id, task_description, depends_on?}]}` and stores it in the existing `OrchestrationTable` (one meta row plus one row per task). PROPOSED, implemented.

| Option | For | Against |
|---|---|---|
| `depends_on` on the task record | One table; easy to read per task | B must be created before A finishes, so it sits in a "waiting" state the task status machine lacks (`task-status.ts:126-162`); finding who to wake means a scan or a new index; cycle checks need the whole graph anyway |
| **Separate graph table (chosen)** | Already exists with the claim, gating, stacking and recovery; the whole graph is validated before anything runs (cycle, unknown id, duplicate → 400); the reconciler finds a task's row in one GSI read (`ChildTaskIndex`) | Two places to look (graph + tasks); the graph is frozen at submit |
| In the ticket (Linear/Jira "blocks") | Humans already maintain it | Only for tasks that come from a tracker; this is what E1 wants to go beyond |

## E1.b What does "A is finished" mean?

Kept the engine's rule: **COMPLETED with the build not failing** (`isSuccess = status==='COMPLETED' && build_passed!==false`, `orchestration-reconcile.ts:84-86`, VERIFIED). That is "PR opened and verify green", not "merged".

- B starts **from A's branch** (`selectBaseBranch`, `orchestration-base-branch.ts:73-93`; the orchestrator passes it as `base_branch`, `orchestrator.ts:849-851`). VERIFIED, and asserted end to end in `create-task-orchestrations.test.ts`.
- Two predecessors: B starts from the default branch with both merged in (`merge_branches`). Two leaves get an engine-added integration task. VERIFIED by test.
- Why not "merged": merge is a human step with no deadline, and ABCA learns of it only from an hourly PR sweep that never writes task status (`pr-outcome.ts:433,452`). Gating on it would stall chains for hours. The cost of the chosen rule is that B's PR is stacked on A's, so A must merge first. GitHub retargets B's PR when A's branch is deleted; nothing in ABCA does that. INFERRED from `docs/decisions/ADR-001-stacked-pull-requests.md:101,119` (DOCUMENTED) plus the absence of any retarget code (grep, VERIFIED).

## E1.c Failure, abandonment, cycles, double start

| Case | Behaviour | Evidence |
|---|---|---|
| A fails, or completes with a red build | A `failed`; every task depending on it `skipped`; nothing starts | `computeReconcilePlan`; test "A completing with a red build…" |
| A cancelled (abandoned) | Same as failure | test "A cancelled (abandoned) skips B" |
| A refused at start (guardrail, repo not onboarded, budget) | A `failed` with a reason; dependents skipped at submit | `applyTerminalCreateFailures`; test "a root refused for good…" |
| Cycle / unknown dependency / duplicate id | 400, nothing stored, nothing started | `validateDag`; three tests |
| More than 50 tasks | 400, nothing stored (cap chosen by the project owner: two 25-row DynamoDB batch writes) | `MAX_ORCHESTRATION_TASKS`; tests at 50 (accepted) and 51 (refused) |
| B started twice (stream redelivery, reconciler and sweep racing) | Atomic `blocked\|ready → releasing` claim before the irreversible create, plus a deterministic idempotency key | `orchestration-release.ts:416-447`; test "the same terminal event delivered twice at once starts B once" (fails when the claim's condition is removed, checked by mutation) |
| The same request sent twice | Same `Idempotency-Key` → same graph, 200, nothing new started (the graph is not extended) | test "a retry with the same Idempotency-Key…" |
| A lost event or a crash mid-release | Stranded sweep, now deployed in every deployment | `stacks/agent.ts` change; `deployment.test.ts` asserts it in every profile |

## Where it plugs in (files and interfaces)

| File | Change |
|---|---|
| `cdk/src/handlers/shared/orchestration-create.ts` (new) | `createOrchestration(event)`: validates at the boundary, `declarativeGraphSource` → `discoverOrchestration` → releases the roots throttled to the user's free slots |
| `cdk/src/handlers/shared/orchestration-get.ts` (new) | `getOrchestration(event)`: the caller's graph, or 404 for a missing one or another user's |
| `cdk/src/handlers/shared/orchestration-summary.ts` (new) | One response shape for both routes |
| `cdk/src/handlers/create-task.ts`, `get-task.ts` | Dispatch on `event.resource` to the two routes |
| `cdk/src/constructs/task-api.ts` | `orchestrationTable` prop; `addOrchestrationRoutes`: env and grants on the existing create/get functions, and the two routes in a nested stack on the same RestApi |
| `cdk/src/stacks/agent.ts` | Passes the table; stranded sweep unconditional |
| `cdk/src/handlers/shared/types.ts`, `cli/src/types.ts` | `CreateOrchestrationRequest`, `OrchestrationSummary` (mirrored) |
| `cli/src/commands/orchestration.ts` (new), `api-client.ts`, `format.ts`, `bin/bgagent.ts` | `bgagent orchestration submit <file>` and `bgagent orchestration status <id>` |

**Why a nested stack and the existing Lambdas:** the root stack has an enforced budget of 490 resources (`synthesis/budgets.ts`), and `main` has 5–7 left in the widest profiles (measured with `yarn census` on `main`). Routes placed directly on the TaskApi cost 8 root resources (2 resources, 4 methods with CORS OPTIONS, 2 permissions), and two new functions would cost more. So the routes, their Cognito authorizer and their method-scoped permissions live in a nested stack on the same RestApi (one URL; no CLI config change), served by `CreateTaskFn`/`GetTaskFn`. The root grows by exactly 1 resource, the nested stack (census: 463→464 default, 483→484 widest; VERIFIED). A method in another stack is not part of the API's deployment hash, so the stage deployment is salted with the route set and depends on the nested stack (both asserted; each line's removal fails a test).

## What can go wrong (residual risks)

1. **Stacked PRs and merge order.** B's PR targets A's branch. Merged out of order, or with A's branch kept, B's PR still targets a stale branch. (INFERRED)
2. **"Green" is the agent's verify step, not CI and not review.** A PR that passes `build_passed` and is later rejected has already released B. (INFERRED)
3. **Root release runs inside a 15 s API Lambda.** It is capped at the user's free slots (≤10 creates, each a full `createTaskCore` with a guardrail call). A timeout leaves the graph stored and a root in `releasing`, which the sweep recovers after its 10-minute grace; the client sees a 5xx and, if it resubmits without an `Idempotency-Key`, gets a second graph. Decision (project owner): documented, not changed; the CLI help says to pass `--idempotency-key` when a retry is possible. Latency is unmeasured. (INFERRED)
4. **Concurrent first submits with one key: fixed in follow-up commit `af0d492e`.** Both used to be able to miss the existence check and seed. A conditional claim row and a canonical hash of the request now let exactly one through; see item 7 for how, and the tests. The engine's own `seedOrchestration` is still an unconditional write, so only the API path is guarded. (VERIFIED)
5. **Body size and graph size.** The WAF's common rule set blocks bodies over 8 KB except on `/v1/tasks*` (`task-api.ts`), which would have refused realistic graphs (10,000-character descriptions are allowed). `/v1/orchestrations` now gets the same exemption (all other WAF rules, XSS included, still apply), and graphs are capped at 50 tasks. (VERIFIED by tests; found by the independent review)
6. **Diamond merges use `main` as their base.** Every caller of `releaseReadyChildren` passes `'main'`, so a repo whose default branch is different gets the wrong base for diamonds. This is pre-existing. (VERIFIED: `orchestration-reconciler.ts:917-927`, `linear-webhook-processor.ts:1260`)

7. **Engine races reachable from the API.**
   - **Same-key race: fixed in follow-up commit `af0d492e`.** Two *simultaneous* submits with one key used to both seed, and the second could rewrite rows the first had released. A conditional claim row (`claim#api`) now lets one request through. The other gets 200 with the graph, or 409 while the first is in progress, or 409 if the key was used for a different graph (canonical SHA-256 of the request). A refused or failed seed releases the claim, and a dead request's claim lapses after 30 s. Tests and mutation checks are in the PR. (VERIFIED)
   - **Child-key pre-claim: fixed in follow-up commit `2f5c9206`.** Two users' child keys cannot collide: each embeds a hash of `api:<user>:<key>` (`orchestration-create.ts:91-92`). But user B, knowing user A's Cognito `sub` *and* A's chosen key, could create a task under A's future child key first, and A's child would then get 409 on every release. `POST /v1/tasks` and the webhook now refuse a caller-supplied key that starts with `orch_` (400), because that prefix is reserved for orchestration child keys (`validation.ts`, `isReservedIdempotencyKey`). Child tasks are created through `createTaskCore` directly, so they are unaffected. I chose this over scoping the idempotency lookup per user, which would change every task path. Tests in `create-task.test.ts` and `webhook-create-task.test.ts` failed before the fix (201) and pass after it. (VERIFIED) Keys of other system namespaces (`restack_`, Linear's `iterate_`/`newwork_`/`clarify_`, `jira-`) are not reserved and could still be pre-claimed if predictable; that is pre-existing and outside E1. (INFERRED from source, found by the independent review)
   - **CLI 409 message: added in follow-up commit `33783538`.** `bgagent orchestration submit` now names the taken key on a 409, and says to rerun the same command, or to pass a new key for a different graph. (VERIFIED by `cli/test/commands/orchestration.test.ts`)
8. **No CORS preflight on the new routes** (they are on an imported API in the nested stack), so the web console cannot call them; the CLI is unaffected. The redeploy salt is a hand-kept route list: a future change to these methods must update it. (VERIFIED by reading the synthesized template)

## Tests added (all run on this machine after the last edit)

- `cdk/test/handlers/create-task-orchestrations.test.ts`: 28 tests through the real create-task entry point and the real engine, with DynamoDB as a stateful fake. Covers A→B from A's branch, red build, cancel, double delivery, cycle, unknown id, duplicate, idempotent retry, per-user scoping, throttling, fan-out integration, guardrail refusal, shared context, the 63-character id under the 128-character key limit, the 50-task cap (50 accepted, 51 refused), a missing concurrency setting (500, nothing stored), and 12 boundary refusals.
- `cdk/test/handlers/get-task-orchestrations.test.ts`: 6 tests (owner view, 404 for another user's graph, input validation, 401).
- `cdk/test/constructs/task-api.test.ts`: 8 tests (routes in the nested stack, authorizer, integration targets, method-scoped permissions, deployment ordering and redeploy salt, environment, grants on the graph table itself, no new functions, WAF body-size exemption scoped to the new path).
- `cdk/test/stacks/agent.test.ts` and `cdk/test/synthesis/legacy-state-ids.json`: one added entry each, registering the new nested stack in the alarm inventory and the state-bearing logical-ID list (no existing ID changed; precedent `e4fbf8a8`).
- Mutation-checked: removing the claim condition, replay check, ownership check, integration-suffix check, concurrency budget, route dispatch, deployment salt or dependency, either table grant, the WAF exemption or the task cap each made a test fail.
- Full cdk suite after the last code change: 299 suites passed; the only failing suite, `check-coverage-thresholds-sync`, fails all 41 tests with `spawnSync mise ENOENT` (mise is not installed here). typecheck, ESLint, knip and types-sync: clean.
- `cdk/test/synthesis/deployment.test.ts`: the stranded sweep is present in every profile. **This changes an existing assertion**, which tied the sweep to Linear or Jira.
- `cli/test/commands/orchestration.test.ts` (7) and `cli/test/api-client.test.ts` (2).

---

# Stage 4: E6, add a read-only tool through a tool server (MCP)

Repo: `agentic-platform/`, branch `feat/e6-billing-mcp-readonly`, cut from the pinned `d94cc2fe`. Code: PR https://github.com/sahit1011/sample-agentic-platform/pull/1 (commit `c61f823`).
Paths below are relative to `agentic-platform/src/agentic_platform/` unless they start with `k8s/` or `tests/`.
Labels: **VERIFIED** (read in source or tests), **PROPOSED** (this change), **INFERRED**, **UNVERIFIED**, **PLACEHOLDER** (stands in for the billing API, which does not exist in either repo).

## What already existed

| Fact | Evidence | Label |
|---|---|---|
| One MCP server (Bedrock KB) built on FastMCP, run over stdio, with no auth; it returns errors as ordinary text | `mcp_server/bedrock_kb_mcp_server/server.py:7,57-58,92-94,110-114` | VERIFIED |
| One MCP client: `jira_agent` starts the KB server as a stdio subprocess, holds it on a singleton agent and builds a Strands `Agent` per request | `agent/jira_agent/jira_agent.py` (before this change: `:37-61`); `jira_controller.py:13` | VERIFIED |
| The platform auth middleware injects a mock user `test-user-123` when `ENVIRONMENT=local`, and the test suite sets that for every test | `core/middleware/auth/auth_middleware.py:104-121`; `tests/conftest.py:18` | VERIFIED |
| `CognitoTokenVerifier` checks the RS256 signature against the pool's JWKS, with `verify_aud=False` and no `token_use` check | `core/middleware/auth/token_verifier.py:25-52` | VERIFIED |
| There is no customer or tenant concept, and Cognito has no custom attributes | grep over `src/`; `infrastructure/modules/cognito/user_pool.tf:25-36` | VERIFIED |
| The installed SDK versions are mcp 1.26.0, strands-agents 1.23.0 and httpx 0.28.1 | `uv.lock`; `.venv` (installed with `uv sync --frozen`) | VERIFIED |

## E6.a Where the tool lives, how the agent discovers it, how it is authenticated

**Where.** A new FastMCP server, `mcp_server/billing_mcp_server/`, with exactly one tool:

```
get_invoice(invoice_id: str) -> Invoice      # readOnlyHint=True; no customer and no URL parameter
```

It runs over streamable HTTP as its own deployment, using the existing `mcp-server` Helm chart with **ingress disabled**, so it is reachable only inside the cluster (`server.py:56-83`; `k8s/helm/values/applications/billing-mcp-server-values.yaml:32`). PROPOSED, implemented.

**Discovery.** The agent gets the server's URL from `BILLING_MCP_URL` and calls MCP `tools/list`. The platform has no tool registry. The billing client is created per request, and the tool is added only for a signed-in user (`jira_agent.py:76-99`).

**Authentication, end to end:**
```
user --Cognito access token--> jira_agent --(new MCP client per request, same token)--> billing_mcp_server
  billing_mcp_server: verify the token on every request (the SDK's bearer middleware calls CognitoUserTokenVerifier)
     - signature against the pool's JWKS (reuses CognitoTokenVerifier)
     - token_use == "access" (no ID tokens)
     - client_id == the user app client (no M2M tokens)
     - customer = token.sub, decided on the server
  --GET {fixed base}/v1/customers/{sub}/invoices/{id}, read-only service credential--> billing API (PLACEHOLDER)
```

| Choice | Why | Evidence |
|---|---|---|
| The server checks the token itself; it does not use `AuthMiddleware` | `AuthMiddleware` mocks a user when `ENVIRONMENT=local`. One mis-set variable on the billing pod would expose every customer's invoices, and the tests would still pass because they run with `ENVIRONMENT=local`. | `auth.py:1-8,39-63`; test "no token is 401 even with ENVIRONMENT=local" |
| `stateless_http=True` | In stateful mode, a session's server task keeps the auth context of the session's first request. A later request on that session would run as the first caller. | `server.py:64-67`; SDK `streamable_http_manager.py`; mutation test |
| The MCP client is built per request and never stored on the agent | The jira agent is a singleton, so a stored client would keep the first user's token for everyone | `jira_agent.py:76-89`; test "each request carries its own user's token" |
| Service (M2M) callers get no billing tool | An M2M token has no customer, and the billing server refuses it anyway | `jira_agent.py:86`; test "not offered to a service caller" |
| Billing credential: `BILLING_API_TOKEN` from Secrets Manager through the chart's ExternalSecret | Never in the repo. A credential that is read-only on the billing side is the real guarantee that nothing changes. | `billing_client.py:52-67`; chart `extraKeys`; `.env.example` holds names only |

## E6.b Slow, failing, huge

| Condition | Behaviour | Evidence |
|---|---|---|
| Slow | One 7 s deadline on the **whole** billing call (`anyio.fail_after`), with no retry, gives `billing_unavailable`. 7 s matches the platform's other HTTP clients. httpx's own `timeout` applies to each read separately, so a server that sends a little data at a time could otherwise hold the call far longer. | `billing_client.py:28,87,97`; test "a body sent slowly is cut off at the total deadline" |
| Fails (4xx/5xx, connection error) | `billing_unavailable` (404 gives `invoice_not_found`). The status code is logged, never the body. | `billing_client.py:89-101` |
| Bad body (not JSON, not text, nested too deeply, an integer past Python's digit limit, missing field, or a field over 64 characters) | `billing_bad_response`; an over-length value is refused, never shortened | `billing_client.py` (`except (ValueError, RecursionError)`); `models.py:19-21` |
| Huge | Refused before parsing if over 1 MiB, whether the size is declared up front or only seen while reading: `billing_response_too_large` | `billing_client.py:31,120-129` |
| Many line items / long descriptions | Kept to 100 items and 500 characters each. Each cut is flagged (`line_items_truncated`, `description_truncated`) so the model does not present partial data as complete. | `models.py:15-16,48-66` |
| Any failure | Returned as an MCP tool error (`isError: true`) carrying only a code; never upstream bodies, URLs or headers. Unlike the KB server, failures do not come back as success text. | `server.py:99-105` |

Caps marked PLACEHOLDER (`MAX_BILLING_RESPONSE_BYTES`, `MAX_LINE_ITEMS`, `MAX_DESCRIPTION_CHARS`, `MAX_FIELD_CHARS`) have no source in the repo; the billing owners should set them.

## E6.c Stopping the model from reading another customer's invoice

1. **The tool has no customer parameter.** The model supplies only `invoice_id`; the customer is the verified token's `sub`, resolved on the server (`server.py:92-97`, `auth.py:66-73`).
2. **The model cannot steer the request:**
   - The base URL is fixed configuration and must be https at startup (`server.py:123-126`).
   - `invoice_id` must match `^[A-Za-z0-9_-]{1,64}$` (PLACEHOLDER format, `billing_client.py:35`).
   - Both path segments are percent-encoded with `safe=''` (`:84`).
   - GET only, no redirects (`:65`).
3. **Ownership is checked twice.** The billing path is scoped to the customer, and the server also checks that the returned `customer_id` and `invoice_id` match (`billing_client.py:111`). "Not found" and "another customer's invoice" return the same error, so ids cannot be probed.
4. **Only end-user tokens are accepted:** ID tokens and M2M tokens are refused, `X-Service-ID` is never read, and `ENVIRONMENT` is ignored (`auth.py:47-56`).
5. **Audit:** one line per call with subject, customer, outcome and latency; never the token, headers or bodies (`server.py:112-115`).

**Where the customer id comes from (decision D2):** today it is the Cognito `sub` (one user = one customer), because nothing in the platform maps users to billing customers. If several users share a customer account, the production answer is a `customer_id` claim added to the access token. `resolve_customer_id` is the single place to change. PROPOSED.

## Where it plugs in (files and interfaces)

| File | Change |
|---|---|
| `mcp_server/billing_mcp_server/server.py` (new) | `BillingMCPServer`: the tool, `/health`, SDK bearer auth, stateless HTTP; `create_server_from_env` fails fast on any missing setting |
| `.../auth.py` (new) | `CognitoUserTokenVerifier`, `resolve_customer_id` |
| `.../billing_client.py` (new) | `BillingClient.get_invoice`: GET only, deadline, size cap, error codes, ownership check |
| `.../models.py` (new) | `Invoice`, `LineItem`, `project_invoice` (keeps only allow-listed fields, applies caps and flags) |
| `.../Dockerfile`, `requirements.txt`, `.env.example` (new) | Packaging; the env example holds variable names only |
| `agent/jira_agent/jira_agent.py` | `billing_mcp_transport`, `_billing_mcp_client`, `_enter_tool_clients` |
| `k8s/helm/charts/mcp-server/` (shared) | Optional `agentSecret.extraKeys`, default empty (the KB server renders unchanged) |
| `k8s/helm/values/applications/billing-mcp-server-values.yaml` (new); `jira-agent-values.yaml` | Release values; `BILLING_MCP_URL` left commented out until the billing server is deployed |

## Tests

89 new tests; each command below was run, after the last edit, on this machine.

| File | Tests | Covers |
|---|---|---|
| `tests/unit/mcp_server/billing_mcp_server/test_billing_client.py` | 18 (+ parametrised cases) | Fixed URL and encoding, GET only, no redirects, id validation, total deadline, status mapping, undecodable or too-deep bodies, ownership mismatch, size cap (declared and streamed) |
| `.../test_models.py` | 7 | Allow-list projection, item and description caps with flags, over-length fields refused, malformed bodies |
| `.../test_auth.py` | 5 | Expired, wrong-signature, ID, M2M and subject-less tokens refused; `ENVIRONMENT=local` ignored. Real JWTs signed in-test, verified by the real `CognitoTokenVerifier` (only its JWKS fetch is stubbed) |
| `.../test_server.py` | 13 | Through the real MCP HTTP app: 401 without a token, own invoice returned, another customer's reads as not found, one tool whose only input is `invoice_id`, stateless (no session id), no token or credential in logs |
| `tests/unit/agent/jira_agent/test_jira_agent_billing.py` | 8 | Against the real billing server under uvicorn on loopback: token forwarded, new client per request, tool not offered without a signed-in user, to a service caller, or without configuration |

- **Mutation-checked** (each break made a test fail):
  - the `ENVIRONMENT` bypass
  - bearer auth
  - the M2M check
  - ownership
  - customer encoding
  - GET only
  - id validation
  - per-request clients
  - stateless mode
  - total deadline
  - decode-error mapping
  - field caps
  - truncation flag
  - service-caller gate
- **Full unit suite** (`uv run pytest tests/unit/ --continue-on-collection-errors`): 9 failed, 163 passed, 4 errors before, against 9 failed, **251 passed**, 4 errors after. The failing set is identical (diffed); it is the pre-existing diy_agent/pydanticai_agent import errors and the litellm/memory client tests. `make lint`: 119 findings before and after, an identical set, none in E6 files.

## What can go wrong (residual risks)

1. **Billing availability: fixed in follow-up commit `666d4e5`.** An unreachable billing server, or one that refuses the token, used to fail every signed-in jira-agent request. Now `_enter_tool_clients` catches only `MCPClientInitializationError`, and only for the billing client. The request continues with the knowledge base tools, and the next request tries billing again. A failing knowledge base client still fails the request. Three tests run against the real loopback server. (VERIFIED) A later review found that the tool listing was still unguarded: a billing server that accepted the session but failed `tools/list` (`McpError`) still failed the request. PR #2 (`550cbb5`) guards it too, catching `McpError` as well, and adds a test against a real loopback server whose listing fails. A connection that closes mid-listing raises a plain `RuntimeError` in Strands and is still not caught. (VERIFIED)
2. **Token passthrough.** Cognito access tokens carry no audience, so any platform service holding a user's token can replay it to the billing server, and read only that user's invoices. A resource-scoped token needs a Cognito change. (INFERRED)
3. **Real Cognito tokens are untested.** Tests use tokens minted in-test. That real access tokens carry `client_id` and `token_use` is from Cognito's token format, not observed here. (UNVERIFIED)
4. **Invoice data in debug logs.** The mcp SDK logs SSE messages at DEBUG, and jira-agent sets DEBUG globally (`agent/jira_agent/server.py:16-18`). (VERIFIED in SDK source)
5. **Pre-existing:**
   - The jira-agent image does not copy `mcp_server/`, so its stdio KB client may not start in EKS. The billing path is therefore unverified in a real deployment. (INFERRED from `agent/jira_agent/Dockerfile:26-28`)
   - The shared KB client cannot serve two concurrent requests. (INFERRED from strands `mcp_client.py`)
6. **Prompt injection through invoice text.** Line-item descriptions are customer-written text shown to the model; the caps limit how much, not what it says. (INFERRED)
7. **Where the tool is silently absent:**
   - A jira-agent deployed with `ENVIRONMENT=agentcore` runs without `AuthMiddleware` (`core/middleware/configure_middleware.py:29-30`), so no request has a user auth context and billing is never offered.
   - The existing `RequestContextMiddleware` reads the token only from an exact `"Bearer "` prefix (`core/middleware/request_context_middleware.py:47-48`), while `AuthMiddleware` accepts any case, so `bearer <token>` authenticates but offers no billing tool.

   Both fail closed, without a wrong answer. (VERIFIED by the second independent review)
8. **Not run:** Docker build, Helm render, deploy, a real Bedrock call through `invoke()`, and the streaming path `invoke_stream`.

## Alternative considered: put the tool in ABCA

ABCA already has an MCP tool gateway (`cdk/src/constructs/tool-gateway.ts`, AgentCore Gateway, SigV4 inbound) with one Lambda target. `get_invoice` could be a second target. The blocker is E6.c: the gateway's inbound identity is the shared compute role, so no user or customer identity reaches it, and the existing `repo_config` handler serves any repo with no caller check (`cdk/src/handlers/tool-repo-config.ts:104-110`). Per-customer scoping would need the task's user carried in a verifiable form, which ABCA does not have today. (VERIFIED for the code facts; INFERRED for the conclusion)

---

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

---

## What I verified myself (Update 2)

For each fix, I broke the code on purpose and checked that a test failed. Then I put the fix back and checked that the test passed.

- **E1**
  - I ran the full cdk test suite on the main commit, and 299 suites passed. One suite, `check-coverage-thresholds-sync`, could not run because it needs `mise`, which I don't have installed.
  - After the idempotency fix (`af0d492e`), I ran the 33 orchestration test suites, 1,049 tests, and all passed. Typecheck, eslint and knip were clean.
  - After the last two fixes (reserved `orch_` keys and the CLI 409 message), I ran the full cdk suite again: 299 suites passed, and the only failure was the same `mise` one. The CLI suite passed, 1,714 tests. Typecheck, eslint, knip and the types-sync check were clean.
  - I checked the resource count with `yarn census`. It went from 483 to 484 resources, under the limit of 490.
- **E6**
  - The billing and Jira agent tests passed, 92 out of 92.
  - In the full unit suite, 255 passed. The 9 failures and 4 collection errors were already there before my change, and they are the same ones.
  - Ruff shows 119 findings, the same as before. My files have none.
  - I also ran the billing server for real on my machine, using a test signing key in place of Cognito's, to see the login check work end to end.
  - After the fix in PR #2, the billing and Jira agent tests passed, 93 out of 93, and the full unit suite had 256 passed with the same old failures. I checked that the new test fails without the fix.
- **P2**
  - The agent tests passed: 3,281 passed and 11 skipped, with 92.46% coverage. Before my change it was 3,275 passed, 11 skipped and 92.45%.
  - ruff, ruff format, ty and vulture were all clean.
- **Reviews.** I had a separate fresh review done on each of the three PRs and fixed what it found in follow-up commits.
- **What I did not do.** I did not deploy anything. I did not use a real Cognito, billing API or AWS account. I don't have `mise`, so I ran the commands it would run directly.
