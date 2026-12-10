# 31. E6 implementation plan: read-only `get_invoice` MCP tool (investigation + plan, awaiting approval)

Status: **PLAN ONLY**. Nothing in either repo was created, modified, run, built, installed or fetched. No secret values were read or copied; only variable names are cited (the one `.env.example` read was printed with values redacted).

Labels: **V** VERIFIED (lines read, `path:line`), **D** DOCUMENTED (repo docs only; untrusted data), **I** INFERRED, **P** PROPOSED, **U** UNVERIFIED. Third-party library behaviour (mcp, strands, httpx, Cognito) is **U** unless a repo call site shows it. **PLACEHOLDER** marks anything standing in for the internal billing API, which does not exist anywhere.

## 1. Scope, HEAD check, files read

- `git -C agentic-platform rev-parse HEAD` → `d94cc2fe58f530e47a1c51e032fa30f269690198` (matches the pin). ABCA HEAD → `681770d5095e21c805d9678d94a9b2ccdc8b8e03`.
- Target: `agentic-platform` (recommended; see decision D1). Paths below are relative to `agentic-platform/`, `src/` = `src/agentic_platform/`.
- Read in full: `src/mcp_server/bedrock_kb_mcp_server/{server.py, Dockerfile, requirements.txt}`, `.env.example` (names only); `src/agent/jira_agent/{jira_agent.py, server.py, jira_controller.py, requirements.txt, Dockerfile}`; `src/core/middleware/{configure_middleware.py, request_context_middleware.py}`; `src/core/middleware/auth/{auth_middleware.py, token_verifier.py, token_auth_converter.py}`; `src/core/context/request_context.py`; `src/core/models/auth_models.py`; `src/service/memory_gateway/api/caller_identity.py`; `src/core/client/memory_gateway/memory_gateway_client.py:1-80`; `src/core/client/retrieval_gateway/retrieval_gateway_client.py`; `k8s/helm/charts/mcp-server/{values.yaml, templates/deployment.yaml, templates/externalsecrets.yaml, templates/ingress.yaml}`; `k8s/helm/values/applications/bedrock-kb-mcp-server-values.yaml`; `deploy/deploy-mcp-server.sh`; `Makefile`; `pyproject.toml`; `pytest.ini`; `tests/conftest.py`; `tests/unit/service/memory_gateway/api/{conftest.py, test_caller_identity.py}`; `infrastructure/modules/cognito/{user_pool.tf, resource_server.tf, user_pool_clients.tf:1-52}`; `alembic/versions/cf7b9ef1aebd_create_user_table.py:18-45`.
- Partially read: `src/agent/agentic_chat/agent/agentic_chat_agent.py:1-80`; `src/core/converter/mcp_converters.py:1-40`; `labs/module4/notebooks/1_mcp.ipynb:190-260`; `deploy/build-container.sh:14-63` (grep); `src/agentic_platform/AGENTS.md:455-500` and `tests/AGENTS.md:5-60` (untrusted docs); `uv.lock` (package entries).
- ABCA: `agent/src/gateway_tools.py:1-66, 160-200` + grep; `cdk/src/constructs/tool-gateway.ts` (grep); `cdk/src/handlers/tool-repo-config.ts` (grep).
- Prior notes reused, not repeated: `raw/22-platform-gateway-surfaces.md` §2.4-2.5, `raw/21-abca-shared-surfaces.md` §2.3.
- **Library sources are not installed.** No `agentic-platform/.venv`; a filesystem search for an installed `mcp` / `strands` package (`find /Users/sahit2112 /opt /usr/local -type d -name mcp -path '*site-packages*'`; `find ~ -maxdepth 8 -name 'mcp-1.*'`) found none usable. Every mcp/strands/httpx API below that is not used at a repo call site is **U** and is a gate for implementation step 0 (§6).

## 2. Verified facts

| # | Claim | Evidence | Label |
|---|---|---|---|
| F1 | Locked versions: `mcp 1.26.0`, `strands-agents 1.23.0`, `httpx 0.28.1`, `pyjwt 2.10.1`, `starlette 0.46.2`, `pytest 8.3.5`, `pytest-asyncio 1.0.0`, `langchain-mcp-adapters 0.1.4`; no `fastmcp` standalone package, no `respx`, no `pytest-cov` | `uv.lock` package entries (awk over `[[package]]`) | V |
| F2 | `mcp 1.26.0` depends on `httpx`, `pyjwt[crypto]`, `starlette`, `uvicorn`, `sse-starlette`, so httpx is available at runtime without a new dependency. `httpx` is otherwise only in the dev group | `uv.lock` mcp entry; `pyproject.toml` `[dependency-groups] dev` | V |
| F3 | Existing MCP servers use `from mcp.server.fastmcp import FastMCP`, a class wrapper holding `self.mcp = FastMCP(name)`, tools registered with `@self.mcp.tool()` inside `_register_tools`, exposed by `get_server()` | `bedrock_kb_mcp_server/server.py:7, 16-25, 41-45, 96-102` | V |
| F4 | KB server reads env in `__init__` and instantiates **at import** (`mcp_server = BedrockKnowledgeBaseMCPServer()`), raising if `KNOWLEDGE_BASE_ID` is unset | `server.py:28-30, 106-107` | V |
| F5 | Transport is the first CLI arg, default `stdio`: `mcp.run(transport=transport)` | `server.py:110-114` | V |
| F6 | KB server has no auth; it returns errors as normal text results (`return f"Error accessing knowledge base: {str(e)}"`) and logs the full user query | `server.py:57-58, 92-94` | V |
| F7 | Starlette `Request`/`Response` are imported but unused (a custom HTTP route was apparently intended) | `server.py:8-9` | V / I |
| F8 | Dockerfile CMD runs the module with no transport arg, i.e. stdio, while exposing 8080 | `bedrock_kb_mcp_server/Dockerfile:33, 39` | V |
| F9 | Helm chart: no `command`/`args` in the pod spec; liveness/readiness `GET /health` on 8080; `mcp.protocol` value read by no template | `charts/mcp-server/templates/deployment.yaml:23-63`; `values.yaml:74-83` | V (raw/22 also) |
| F10 | Chart ExternalSecret maps only `LITELLM_KEY` from Secrets Manager into `<name>-agent-secret` | `charts/mcp-server/templates/externalsecrets.yaml:13-20` | V |
| F11 | Chart Ingress publishes on the shared internal ALB under `/api<path>`, HTTP:80 | `charts/mcp-server/templates/ingress.yaml:10-31` | V |
| F12 | `INTEGRATION_LAYER_ROLE_ARN` appears only in a chart comment; no Terraform defines it | `charts/mcp-server/values.yaml:47-52`; grep `INTEGRATION_LAYER_ROLE_ARN` in `infrastructure k8s` | V |
| F13 | No `NetworkPolicy` anywhere under `k8s/` | grep `NetworkPolicy` in `k8s` returned nothing | V |
| F14 | Build/deploy wiring is by name: `build-container.sh <name> mcp_server` → `src/agentic_platform/mcp_server/<name_with_underscores>/Dockerfile`; `deploy-mcp-server.sh <name>` → `helm upgrade --install <name> ./k8s/helm/charts/mcp-server -f k8s/helm/values/applications/<name>-values.yaml` | `deploy/build-container.sh:14-24`; `deploy/deploy-mcp-server.sh:39-40`; `Makefile` `build:mcp`, `deploy-eks:mcp` | V |
| F15 | Local run target: `make dev:mcp <name>` = `cd src && uv run --env-file agentic_platform/mcp_server/<name>/.env -- python -m agentic_platform.mcp_server.<name>.server` | `Makefile` `dev\:mcp` | V |
| F16 | `.env` is git-ignored | `.gitignore:134` | V |
| F17 | Only MCP client: `jira_agent` builds `MCPClient(lambda: stdio_client(StdioServerParameters(command="uv", args=[..."bedrock_kb_mcp_server.server"], env={..., **os.environ})))` | `jira_agent.py:7, 10, 37-47` | V |
| F18 | jira agent enters the client and builds a new Strands `Agent` **per request**: `with self.mcp_client: tools = self.mcp_client.list_tools_sync(); Agent(model=..., system_prompt=..., tools=tools)` | `jira_agent.py:54-61, 80-86` | V |
| F19 | jira agent is a module-level singleton; its `MCPClient` is created once in `__init__` and shared across requests | `jira_controller.py:13`; `jira_agent.py:37` | V |
| F20 | jira agent image copies `core/`, `tool/`, `agent/jira_agent/` only, not `mcp_server/`, and runs uvicorn; so its stdio MCP subprocess cannot start in the container | `agent/jira_agent/Dockerfile:26-28, 40` vs `jira_agent.py:40` | V / I |
| F21 | jira server sets root logging to DEBUG | `agent/jira_agent/server.py:16-18` | V |
| F22 | `agentic_chat` holds one Strands `Agent` for the process lifetime (`self.agent` built in `__init__`) | `agentic_chat_agent.py:43-46, 52, 71` | V |
| F23 | `core/converter/mcp_converters.py` (`MCPRequest`, `agent_request_to_mcp`) has no importers | raw/22 grep; `mcp_converters.py:13-40` | V |
| F24 | Request token plumbing: `RequestContextMiddleware` copies `request.state.auth` to `auth_context_var` and the bearer token to `auth_token_var`; `get_auth_token()` / `get_auth_context()` read them | `request_context_middleware.py:38-49`; `request_context.py:8-25` | V |
| F25 | `AuthMiddleware` is **skipped** when `ENVIRONMENT == "agentcore"` and **injects mock user `test-user-123`** when `ENVIRONMENT == "local"` | `configure_middleware.py:29-30`; `auth_middleware.py:104-121` | V |
| F26 | The root test conftest sets `ENVIRONMENT=local` for every test | `tests/conftest.py:18, 55` | V |
| F27 | `CognitoTokenVerifier.validate_token`: JWKS via `jwt.PyJWKClient`, RS256, `verify_aud=False`; no `iss`/`token_use` check; raises `fastapi.HTTPException(401)` on failure. Region/pool come from `AWS_DEFAULT_REGION` / `COGNITO_USER_POOL_ID` read at **module import** | `token_verifier.py:10-11, 25-52` | V |
| F28 | `CognitoTokenAuthConverter.convert_token` classifies by `client_id` claim vs `COGNITO_M2M_CLIENT_ID` / `COGNITO_USER_CLIENT_ID` (read at import); user → `UserAuth(user_id=sub, groups=claims['groups'])`; unknown client → `None` | `token_auth_converter.py:6-7, 18-28, 45-53` | V |
| F29 | `X-Service-ID` header (unsigned) overrides the service id for M2M tokens | `token_auth_converter.py:32-34` | V |
| F30 | Identity models: `AgenticPlatformAuth{type: service\|user\|api_key, service?, user?}`, `UserAuth{user_id, username, email, groups, provider, metadata}` | `auth_models.py:5-38` | V |
| F31 | Server-side caller scoping precedent: `get_caller_user_id()` returns the JWT user id and raises 403 for no auth, service auth, missing/empty user | `caller_identity.py:7-21`; tests `test_caller_identity.py:8-32` | V |
| F32 | Cognito: user pool schema has only `email`; **no custom attributes**; no pre-token-generation Lambda; web client scopes `email openid profile` only; resource server scopes `read`/`write`/`admin`; one M2M client with `read`,`write` | `user_pool.tf:25-36`; `user_pool_clients.tf:6-23, 26-51`; `resource_server.tf:6-25`; grep `custom:\|lambda_config\|pre_token` in `infrastructure/modules/cognito` (only `schema` hit) | V |
| F33 | No customer/tenant concept in `src/`: grep `customer\|tenant\|organization_id\|org_id\|account_id` in `src/**/*.py` returned nothing. The only `organization_id` is alembic table `platform_user(user_id, organization_id NOT NULL, ...)`, unused in `src/` and `tests/` | grep; `cf7b9ef1aebd_create_user_table.py:27-36` | V |
| F34 | HTTP client convention: `requests.post(..., timeout=DEFAULT_TIMEOUT)` with `DEFAULT_TIMEOUT = 7  # Default timeout in seconds`, then `raise_for_status()`; no retries anywhere (grep `tenacity\|retry` in `src` found none outside code_graph) | `memory_gateway_client.py:14-41`; `retrieval_gateway_client.py:5-32`; grep | V |
| F35 | No redaction/masking helper exists (grep `redact\|mask\|sanitiz` in `src`) | grep | V |
| F36 | No MCP server tests exist (`find tests -path '*mcp*'` empty, raw/22); unit tests mirror `src/` under `tests/unit/`, each dir has `__init__.py`; async tests use `@pytest.mark.asyncio` | `tests/unit/**`; `test_litellm_gateway_client.py:261`; `pytest.ini:15` | V |
| F37 | `tests/unit/agent/{diy_agent,pydanticai_agent}` import `agentic_platform.agent.diy_agent` / `.pydanticai_agent`, which do not exist in `src/agent/` | `test_diy_agent.py:5`; `test_pyai_agent.py:6`; `ls src/agentic_platform/agent` | V; so `make test-unit` will have pre-existing collection errors (I) |
| F38 | Declared commands: `make install` = `uv sync`; `make test` = `uv run pytest`; `make test-unit` = `uv run pytest tests/unit/`; `make lint` = `uv run ruff check src/`; no ruff config file; no CI test job | `Makefile`; `ls ruff.toml .ruff.toml`; `.github/workflows/*` grep | V |
| F39 | `make test-integ` (claimed in `tests/AGENTS.md:31`) does not exist in the Makefile (only `test-integ-db`) | `Makefile`; `tests/AGENTS.md:31` | V |
| F40 | In-process call precedent: `await mcp_server.call_tool(name, arguments)` on a FastMCP object returns `(content, structured)` | `labs/module4/notebooks/1_mcp.ipynb:233-236` | D (notebook comment; not executed) |
| F41 | Repo docs show `FastMCP("name", host="0.0.0.0", port=8080, stateless_http=True)` | `src/agentic_platform/AGENTS.md:469-484` | D only; no source uses these kwargs |
| F42 | ABCA uses **mcp 2.3.0** with `streamable_http_client(url, http_client=...)` + `httpx2`; agentic-platform is on **mcp 1.26.0**, so ABCA's client code is not a valid call-site precedent here | `abca/agent/src/gateway_tools.py:165-184`; `abca/agent/uv.lock` mcp entry | V |

## 3. Proposed design

### 3.0 Shape (one paragraph)
A new FastMCP server `billing_mcp_server` (P) exposes exactly one tool, `get_invoice(invoice_id)`, over **streamable HTTP** inside the cluster. It verifies the caller's **Cognito user access token** on every request itself (not via `AuthMiddleware`), derives the customer scope from the verified token on the server, and calls the billing API with a fixed base URL, `GET` only, a hard timeout and a byte cap. The agent forwards the end user's bearer token as an HTTP header on a **per-request** MCP client; the token is never stored, logged or put in a prompt.

### 3.1 E6.a Where it lives, discovery, authentication

**Where (P).** `src/agentic_platform/mcp_server/billing_mcp_server/` beside the KB server, following F3 (class wrapper + `get_server()`), F14 (Dockerfile under the server dir), F15 (`make dev:mcp billing_mcp_server`). One deliberate deviation from F4: construct the server in a factory called from `__main__`, not at import, so tests can import the module without env (F4 makes the KB module unimportable without `KNOWLEDGE_BASE_ID`).

**Tool contract (P):**
```
get_invoice(invoice_id: str) -> Invoice      # the only tool; no customer_id, no url parameter
  invoice_id: must match INVOICE_ID_PATTERN (PLACEHOLDER: ^[A-Za-z0-9_-]{1,64}$; real format unknown, decision D6)
Invoice (PLACEHOLDER fields; the real billing schema is unknown):
  invoice_id: str, status: str, currency: str, total_amount: str (decimal as string),
  issued_at: str, due_at: str | None,
  line_items: list[LineItem{description: str (<= MAX_DESCRIPTION_CHARS), quantity: str, amount: str}],
  line_items_truncated: bool
```
The response is an **allow-list projection** of the upstream JSON (unknown fields dropped), so internal fields (payment instrument, notes, other customers' refs) cannot leak to the model by accident.

**Read-only guarantees (P):** (1) the server has one tool and the billing client exposes only a `get_invoice` method that issues `GET`; a test asserts every outbound request is `GET` (§5 T6). (2) The billing credential is read-only scoped on the billing side (decision D3). (3) Tool marked `readOnlyHint=True` via MCP tool annotations **if** `@mcp.tool(annotations=...)` exists in mcp 1.26 (U, gate G1). (1) and (2) are the enforcement; (3) is advisory metadata for clients.

**Discovery (P/I).** Agents discover it through MCP `tools/list` on the server URL (`BILLING_MCP_URL`, PROPOSED env name, set via the agent's Helm `configDefaults` like `jira-agent-values.yaml:55-58`). There is no registry in agentic-platform (raw/22 §2.4), so discovery = configured URL + `list_tools_sync()` (F18). The tool description tells the model it takes only an invoice id and returns invoices of the signed-in customer only.

**Authentication, end to end (P):**
```
Browser/UI --Bearer <user access token>--> jira_agent (FastAPI)
   AuthMiddleware verifies (F27/F28) -> RequestContextMiddleware puts token in auth_token_var (F24)
jira_agent.invoke(): token = get_auth_token(); if None -> billing tool NOT offered (fail closed)
   MCPClient(lambda: <streamable-http client>(BILLING_MCP_URL, headers={"Authorization": f"Bearer {token}"}))  # per request, local var only
   --HTTP POST /mcp, Authorization: Bearer <user token>--> billing_mcp_server
billing_mcp_server: verify on every request (own verifier, NOT AuthMiddleware):
   CognitoTokenVerifier.validate_token (reuse, F27) + extra checks: token_use == "access",
   client_id == COGNITO_USER_CLIENT_ID (user tokens only; M2M rejected, X-Service-ID ignored)
   customer_id = resolve_customer_id(claims)        # server-side only (D2)
   --GET {BILLING_API_BASE_URL}/v1/customers/{customer_id}/invoices/{quote(invoice_id)}  (PLACEHOLDER contract)
     Authorization: <billing service credential, D3>  -->  billing API (PLACEHOLDER)
```
- Why not reuse `AuthMiddleware` on the MCP server: it mocks a user when `ENVIRONMENT=local` (F25) and is skipped when `ENVIRONMENT=agentcore` (F25). A mis-set env var on the billing pod would expose every customer's invoices, and the test suite runs with `ENVIRONMENT=local` (F26), so tests would pass against the mock. The billing server ignores `ENVIRONMENT` entirely.
- How the token reaches the tool code: preferred = the SDK's own auth hook (FastMCP `token_verifier=` + `AuthSettings`, and `get_access_token()` inside the tool). Fallback = read `Authorization` from the Starlette request via the FastMCP `Context` (`ctx.request_context.request`). **Both are U** for mcp 1.26 (gate G1). If neither exists, wrap `streamable_http_app()` in a Starlette middleware that verifies and returns 401 before the MCP handler, with the claims passed by contextvar; contextvar propagation into the MCP session task is U and must be proven by test T9 before relying on it.
- Why not a shared admin key / `.env` key (J2): the billing credential is injected at runtime from Secrets Manager through the chart's ExternalSecret (F10 pattern, template extended for a second key) or via IRSA (D3); it is never in the repo, and `.env` is git-ignored (F16) and used only for local dev with a stub value.
- Why the user token is not persisted (J2): it lives in the request's contextvar (F24) and a local closure for the MCP client; nothing writes it to `AgenticRequest`, memory, session context or logs. The MCP client is created per request, never on the singleton (F19); see risk R3.

### 3.2 E6.b Slow, failing, huge

| Condition | Behaviour (P) | Named constant and source |
|---|---|---|
| Slow | `httpx` client with a total timeout; on timeout return an MCP **tool error** `billing_unavailable` (no partial data, no retry) | `BILLING_TIMEOUT_S = 7`, matching the repo's existing gateway client timeout (`memory_gateway_client.py:15`, `retrieval_gateway_client.py:6`). The billing API's real SLO is unknown, so this is a **decision** (D5) |
| Agent side waiting on MCP | MCP client/session read timeout bounded above the billing timeout | `BILLING_MCP_CLIENT_TIMEOUT_S` = PLACEHOLDER (must exceed `BILLING_TIMEOUT_S`; exact kwarg name is U, gate G1) |
| 404 | tool error `invoice_not_found`, **identical** for "does not exist" and "belongs to another customer" (no enumeration oracle) | n/a |
| 401/403 from billing | tool error `billing_unavailable` and an ERROR log line with status code only (our credential is broken; not the user's fault) | n/a |
| 5xx / connection error | tool error `billing_unavailable`; no retry | No retry: no named failure justifies one yet (user rule). A single retry on connect errors for this idempotent GET is an option in D5 |
| Malformed JSON / missing required field | tool error `billing_bad_response`; never return the raw body | n/a |
| Huge response | Reject if `Content-Length` > cap; otherwise stream and abort once bytes read exceed cap → `billing_response_too_large`. Then project to `Invoice`, cap `line_items` at `MAX_LINE_ITEMS` with `line_items_truncated=true`, cap each description at `MAX_DESCRIPTION_CHARS` | `MAX_BILLING_RESPONSE_BYTES`, `MAX_LINE_ITEMS`, `MAX_DESCRIPTION_CHARS`: **PLACEHOLDER**, no source in repo (D5). Streaming read API of httpx 0.28 is U (G1) |
| Repeated failures | No circuit breaker in the slice. Tool errors carry `isError` so the model sees a failure, unlike the KB server's text-as-success (F6). A per-pod breaker is D5 option B | n/a |

Errors are raised as the SDK's tool-error type so the client gets `isError: true` (FastMCP `ToolError` in 1.26 is U, G1). Error text never contains upstream bodies, URLs with credentials, or headers.

### 3.3 E6.c Stopping cross-customer access
1. **The tool has no customer parameter.** The model can only supply `invoice_id`; the customer comes from the verified token on the server (`resolve_customer_id(claims)`).
2. **The URL is not model-built.** Base URL is fixed config (`BILLING_API_BASE_URL`, validated as absolute https URL at startup, http allowed only for the PLACEHOLDER stub if D4 picks a local stub); `invoice_id` is regex-validated and percent-encoded as one path segment (`urllib.parse.quote(..., safe="")`), so `../`, `?`, `#`, `@host` cannot change the target.
3. **Ownership checked twice.** The billing API call is scoped by customer in the path (billing system enforces); the MCP server also checks that the returned `customer_id` equals the resolved one and returns `invoice_not_found` on mismatch (defence if the billing API ignores the path scope).
4. **Only user tokens.** M2M tokens rejected (F28 `client_id`), `X-Service-ID` ignored (F29), `ENVIRONMENT` bypasses not honoured (F25).
5. **Audit.** One INFO line per call: tool, caller `sub`, resolved customer id, outcome, upstream status, latency. Never headers, tokens or bodies.

Where `customer_id` comes from is not in the repo (F32, F33): decision D2.

### 3.4 Data flow (small)
```
user --JWT--> jira_agent --(per-request MCP client, same JWT)--> billing_mcp_server
                                                     verify JWT -> resolve customer (server-side)
                                                     validate+encode invoice_id
                                                     GET fixed_base/v1/customers/{cust}/invoices/{id}  (timeout, byte cap)
                                                     project -> Invoice (capped) | tool error
agent <- tools/call result (structured Invoice or isError) <-
```

## 4. Files to add / change (P)

Slice 1 (server, runnable alone):
| File | Change |
|---|---|
| `src/agentic_platform/mcp_server/billing_mcp_server/__init__.py` | new, empty package marker (matches KB server) |
| `.../billing_mcp_server/server.py` | `BillingMCPServer` class (FastMCP, one `get_invoice` tool, auth hook, `/health` route), factory, `__main__` with transport arg |
| `.../billing_mcp_server/billing_client.py` | `BillingClient.get_invoice(customer_id, invoice_id)`: httpx, GET only, timeout, byte cap, status mapping |
| `.../billing_mcp_server/models.py` | `Invoice`, `LineItem` pydantic models + projection (PLACEHOLDER fields) |
| `.../billing_mcp_server/auth.py` | adapter around `CognitoTokenVerifier` + `token_use`/`client_id` checks + `resolve_customer_id` |
| `.../billing_mcp_server/requirements.txt` | mirror KB server list (`mcp`, `pyjwt`, `cryptography`, `pydantic`, `uvicorn`, `starlette`, `fastapi` for `HTTPException` used by the reused verifier) + `httpx`; versions from `uv.lock` |
| `.../billing_mcp_server/.env.example` | variable **names** only, values blank |
| `tests/unit/mcp_server/__init__.py`, `tests/unit/mcp_server/billing_mcp_server/__init__.py` | new test package markers |
| `tests/unit/mcp_server/billing_mcp_server/test_{billing_client,auth,models,server}.py` | §5 |

Slice 2 (agent wiring): `src/agentic_platform/agent/jira_agent/jira_agent.py` (per-request billing MCP client with forwarded token; offered only when token and `BILLING_MCP_URL` present), `jira_prompt.py` if the system prompt must mention the tool, `tests/unit/agent/jira_agent/{__init__.py,test_jira_agent_billing.py}`.

Slice 3 (packaging; needs approval, no deploy): `.../billing_mcp_server/Dockerfile` (CMD with `streamable-http`), `k8s/helm/values/applications/billing-mcp-server-values.yaml` (ingress disabled, own service account), `k8s/helm/charts/mcp-server/templates/externalsecrets.yaml` (second key, only if D3 = secret), `k8s/helm/values/applications/jira-agent-values.yaml` (`BILLING_MCP_URL`), `Makefile` help text (`MCP:` list). Chart edits affect the KB server too: shared-interface change, list in review.

No change to `core/middleware/*`, `token_verifier.py` or `caller_identity.py` (reuse only; blast radius).

## 5. Tests to add (P)

All use a **PLACEHOLDER** billing API: an `httpx.MockTransport` handler in the test (if present in httpx 0.28.1, U, G1), with fake invoices generated in the test and labelled as fakes. JWTs are signed in-test with an RSA key generated by `cryptography` (a locked dependency); the real `CognitoTokenVerifier` is used with only its `jwks_client` replaced by a stub returning that public key (`signing_key.key` per `token_verifier.py:31-36`), so the real `jwt.decode` path runs. Test file layout mirrors `src/` (F36).

| ID | Test | Proves | Fails if broken because |
|---|---|---|---|
| T1 | `test_billing_client::test_builds_fixed_url_and_encodes_id` | Request URL = base + `/v1/customers/{cust}/invoices/{encoded id}`; host never changes | Handler asserts exact URL; a model-controlled URL or unencoded `../` changes it |
| T2 | `test_invoice_id_validation` (params: `"../x"`, `"a/b"`, `"x?y"`, `"http://evil"`, `""`, 65 chars) | Rejected before any HTTP call | Handler counts calls; any call fails the test |
| T3 | `test_timeout_maps_to_tool_error` | Handler raises the httpx timeout exception → `billing_unavailable`, no retry (call count 1) | Retry or swallowed error changes count/result |
| T4 | `test_status_mapping` (404, 401, 500, bad JSON) | Correct error code; 404 text identical to ownership mismatch | Assertion on exact error codes |
| T5 | `test_oversize_response_rejected` (Content-Length over cap; and chunked body over cap) | `billing_response_too_large`, body never parsed | Assert on result and that projection was not reached |
| T6 | `test_only_get_requests` | Every outbound request method is `GET` | Handler records methods |
| T7 | `test_models::test_projection_drops_unknown_fields_and_caps_items` | Unknown keys absent; `line_items` capped; flag set | Field/length assertions |
| T8 | `test_auth` (expired, wrong signature, ID token, M2M `client_id`, missing header, `ENVIRONMENT=local` set) | All rejected; `ENVIRONMENT` ignored | The mock-user bypass (F25) would make the `ENVIRONMENT=local` case pass |
| T9 | `test_server_e2e_mcp_protocol` | Through the real MCP HTTP app in-process: no token → 401; user A token + A's invoice → structured `Invoice`; user A token + B's invoice → `invoice_not_found`; `tools/list` shows exactly one tool with only `invoice_id` in its input schema | Real protocol, real auth, PLACEHOLDER billing transport. Mechanism (ASGI transport into `streamable_http_app()`, SDK in-memory session, or loopback uvicorn) chosen after G1 |
| T10 | `test_no_secret_in_logs` (`caplog`) | Neither the bearer token nor the billing credential appears in any log record on success or failure | String search over captured records |
| T11 (slice 2) | `test_jira_agent_billing` | Token from `auth_token_var` is placed in the MCP client headers; no token → billing tool not offered; a new client per request (two requests with different tokens see different headers) | Patches the transport factory (external dep), asserts on captured headers |

## 6. Verification commands

- Gate G0 (baseline, before any edit): `make test-unit` and `make lint` once, record pre-existing failures (expected collection errors from F37; unverified until run).
- Gate G1 (read installed source, after `uv sync`): confirm in `.venv/lib/python3.12/site-packages/mcp/` for 1.26.0: `FastMCP.__init__` kwargs (`host`, `port`, `stateless_http`, `json_response`, `token_verifier`, `auth`), `custom_route`, `tool(annotations=...)`, `ToolError`, `get_access_token`, `Context.request_context.request`, the streamable-HTTP client function name and its `headers`/timeout kwargs, `create_connected_server_and_client_session`, transport-security host checks; in `strands/tools/mcp/` for `MCPClient` constructor kwargs; in `httpx` for `MockTransport` and streaming reads. Any not found → revise this plan before coding.
- Targeted: `uv run pytest tests/unit/mcp_server/billing_mcp_server/ -v` and (slice 2) `uv run pytest tests/unit/agent/jira_agent/ -v` (form declared in `tests/AGENTS.md:132-150`).
- Full: `make test-unit`; lint: `make lint` (`uv run ruff check src/`).
- Real entry point (slice 1): `make dev:mcp billing_mcp_server` needs a local `.env` and a reachable billing endpoint. With no real billing API, this needs the D4 local stub; otherwise T9 is the strongest available evidence and the manual run is "unverified".
- **Needs user approval:** `uv sync` (`make install`) downloads packages from PyPI (network) and creates `.venv` inside the pinned repo checkout. Nothing else needs network. Docker build / Helm / deploy are out of scope without explicit authorization.

## 7. Decisions for the user

**D1 Target repo.** (a) agentic-platform: matches the assignment's pinned repo; has FastMCP, Cognito, Helm chart. (b) ABCA: has a working tool-gateway pattern but IAM-only inbound and no user identity reaches it (raw/21). (c) Both. **Recommend (a)**; ABCA covered as a short note (§9).

**D2 Where customer identity comes from (nothing exists, F32/F33).** (a) Customer = Cognito user `sub`; the billing API scopes by user. Zero infra change, works with today's tokens; wrong if several users share one customer account. (b) A `customer_id` claim added to the **access token** by a Cognito pre-token-generation trigger (Terraform + Lambda; whether the pool's tier supports access-token customization is U). Correct model; infra change. (c) Server-side lookup `user_id → organization_id` in the unused `platform_user` table: data exists only as a schema; adds a Postgres dependency and population path to the MCP server. **Recommend (a) for the slice**, with `resolve_customer_id(claims)` as the single place to change, and (b) as the production answer in the write-up.

**D3 How the MCP server authenticates to the billing API (never a shared admin key).** (a) Dedicated read-only service credential in Secrets Manager, injected by the chart ExternalSecret (template change, F10); simple, static secret with rotation burden. (b) IRSA role + SigV4 to an IAM-authorized billing endpoint; no static secret; more code (no SigV4 httpx helper in this repo) and assumes the billing API is behind API Gateway/IAM. (c) Forward the user's JWT to billing (token passthrough): no service secret, but the billing API must trust Cognito and the token's audience is unchecked (F27); MCP guidance discourages passthrough. **Recommend (a) for the slice** (env name `BILLING_API_TOKEN`, PROPOSED, required at startup, fail fast if missing), (b) as the target design.

**D4 Billing API stub.** (a) Test-only `httpx.MockTransport` PLACEHOLDER: no new runtime code; manual `make dev:mcp` run stays unverified. (b) Plus a tiny local stub HTTP app (PLACEHOLDER, under `tests/`) for a manual end-to-end run. (c) Plus a stub in `docker-compose.yaml`. **Recommend (a)**; (b) if you want a manual run through the real entry point.

**D5 Limits and resilience values.** Timeout 7 s (repo precedent) vs a billing SLO you supply; byte cap / line-item cap / description cap need your numbers (PLACEHOLDER); circuit breaker (A) none, (B) per-pod breaker, (C) none now, revisit with an SLO. **Recommend 7 s, PLACEHOLDER caps confirmed by you, no retry, no breaker (C).**

**D6 `invoice_id` format.** The real format is unknown. (a) Conservative `^[A-Za-z0-9_-]{1,64}$` (PLACEHOLDER). (b) You supply the real format. **Recommend (b) if known, else (a).**

**D7 Transport.** (a) Streamable HTTP as its own deployment: real auth boundary, uses the existing chart, needs `/health` and the CMD arg (F8/F9). (b) stdio subprocess per agent (jira pattern): no network auth surface, but the user token must pass via subprocess env, a process per request, and the jira image lacks `mcp_server/` (F20). **Recommend (a)**, ingress disabled (cluster-internal only; F11/F13 mean JWT auth is the real boundary).

**D8 Which agent gets the tool.** (a) `jira_agent`: already builds the agent per request inside the MCP client context (F18), smallest diff. (b) New minimal billing agent: cleaner product story, ~6 more files. (c) `agentic_chat`: shares one `Agent` across requests (F22), so a per-user token cannot be bound without restructuring. **Recommend (a).**

## 8. Risks / what can go wrong

- R1 mcp 1.26 lacks one of the assumed hooks (auth hook, request access, custom route, tool error) → G1 catches it; plan revised before code.
- R2 Contextvar from an outer Starlette middleware may not reach the tool handler (MCP session runs in its own task) → T9 must prove it, or use the SDK hook.
- R3 Token leak via the singleton client: if the billing MCP client is built in `__init__` (F19) it would hold the first user's token for every later user. Mitigation: build per request; T11 asserts two requests use two tokens.
- R4 Logging: jira server sets DEBUG globally (F21); httpx/httpcore debug output under DEBUG is U. Billing server logs at INFO (as KB server, `server.py:12`), never logs headers; T10.
- R5 Host-header / DNS-rebinding checks in newer mcp versions may reject in-cluster `Host` values (U, G1).
- R6 Token audience not checked (F27): any valid user access token from the pool is accepted. Acceptable inside this platform's current model; resource-scoped tokens need a Cognito change (out of scope).
- R7 `ENVIRONMENT=agentcore` agent deployments have no auth middleware (F25) → no token → billing tool not offered. Correct fail-closed behaviour, but the tool will not work there.
- R8 User access tokens expire (Cognito default lifetime, not set in repo; U). A long agent turn could see 401 from the MCP server mid-conversation → tool error, not a silent fallback.
- R9 Chart template change for a second secret key (slice 3) touches the KB server's chart too.
- R10 Pre-existing test collection errors (F37) can mask new failures in `make test-unit`; use the targeted path as the primary evidence and diff against the G0 baseline.
- R11 Model prompt injection via invoice content (line-item descriptions are customer-controlled text shown to the model): caps reduce volume, not intent. Treat tool output as data in the system prompt (P).

## 9. ABCA attachment note (short)
- ABCA already has the pattern: flag-gated `ToolGateway` construct with an AgentCore Gateway, IAM (SigV4) inbound, one Lambda target `abca-repo-config` (`cdk/src/constructs/tool-gateway.ts:81, 116-128`), and an in-process agent bridge `build_gateway_server` that opens a SigV4 streamable-HTTP MCP session with a 20 s timeout and returns failures as `is_error` (`agent/src/gateway_tools.py:73, 165-184, 225-277`) (V).
- `get_invoice` would be a second Lambda target (`addLambdaTarget`) plus a second bridged tool (I). The blocker is E6.c: inbound auth is the shared compute role, so no user or customer identity reaches the gateway (raw/21 §2.3, I); the existing `repo_config` handler already returns data for any repo without a caller check (`cdk/src/handlers/tool-repo-config.ts:104-110`, V). Customer scoping would need the task's `user_id` carried in a verifiable form (SessionRole principal tags or a platform-minted task token), neither of which reaches the gateway today (raw/21 identity rows, I).
- ABCA's MCP client API (mcp 2.3.0, `streamable_http_client(url, http_client=...)`) must not be copied into agentic-platform (mcp 1.26.0) (F42).
