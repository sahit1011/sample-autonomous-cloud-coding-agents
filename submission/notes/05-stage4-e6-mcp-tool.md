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
