# Stage 1 Part B: agentic-platform repository onboarding report

## 1. Header

| Item | Value |
|---|---|
| Repo | `/Users/sahit2112/physarum_ai/agentic-platform` (aws-samples "sample-agentic-platform", per README.md:130) |
| Pinned commit | `d94cc2fe58f530e47a1c51e032fa30f269690198`. `git rev-parse HEAD` returned exactly this SHA. `git status --short` was empty at the start and at the end, so nothing was modified. |
| Date | 2026-12-09 |
| Mode | Read-only. No tests or builds were run, because pytest would write `.pytest_cache` into the repo. No network access. |
| Labels | VERIFIED = I read the code lines. DOCUMENTED = the claim comes only from docs. INFERRED = my conclusion from cited evidence. UNVERIFIED = not confirmed. |

**Files read in full:**
- `src/agentic_platform/agent/agentic_chat/{server.py, controller/agentic_chat_controller.py, agent/agentic_chat_agent.py, prompt/agentic_chat_prompt.py, streaming/strands_converter.py, Dockerfile, requirements.txt}`
- `src/agentic_platform/agent/agentic_rag/{server.py, controller/agentic_rag_controller.py, agent/agentic_rag_agent.py, tool/kb_tool.py}`
- `src/agentic_platform/agent/langgraph_chat/{server.py, chat_controller.py, chat_workflow.py}`
- `src/agentic_platform/core/client/llm_gateway/{llm_gateway_client.py, litellm_gateway_client.py, bedrock_gateway_client.py}`
- `src/agentic_platform/core/client/memory_gateway/memory_gateway_client.py`
- `src/agentic_platform/core/client/retrieval_gateway/retrieval_gateway_client.py`
- `src/agentic_platform/core/context/request_context.py`
- `src/agentic_platform/core/middleware/{configure_middleware.py, path_middleware.py, request_context_middleware.py, telemetry_middleware.py, auth/auth_middleware.py, auth/token_verifier.py, auth/token_auth_converter.py}`
- `src/agentic_platform/core/observability/{observability_facade.py, provider/otel_provider.py, provider/base_observability_provider.py}`
- `src/agentic_platform/core/models/{api_models.py, auth_models.py, memory_models.py, streaming_models.py, llm_models.py, model_config.py}`
- `src/agentic_platform/core/decorator/api_error_decorator.py`
- `src/agentic_platform/core/db/postgres.py`
- `src/agentic_platform/service/memory_gateway/{server.py, api/*.py, client/memory/{memory_client.py, pg_memory_client.py, bedrock_agentcore_memory_client.py}, Dockerfile}`
- `src/agentic_platform/service/retrieval_gateway/{server.py, api/retrieve_controller.py, client/kb_client.py, client/vectorsearch_client.py}`
- `src/agentic_platform/service/litellm_gateway/litellm_config.yaml`
- `src/agentic_platform/tool/retrieval/retrieval_tool.py`
- `src/agentic_platform/mcp_server/bedrock_kb_mcp_server/{server.py, Dockerfile}`
- `Makefile`, `pyproject.toml`, `pytest.ini`, `docker-compose.yaml`, `README.md`
- `k8s/helm/values/applications/{agentic-chat, memory-gateway, retrieval-gateway}-values.yaml`
- `k8s/helm/charts/agentic-service/templates/{deployment, ingress, serviceaccount, configmap, externalsecrets, secretstore, _helpers.tpl}`
- `infrastructure/modules/irsa/{agent.tf, memory_gateway.tf, retrieval_gateway.tf}`
- `infrastructure/modules/litellm/agent-secret.tf`
- `alembic/versions/ceb61c324258_create_memory_tables.py` (upgrade function)
- `tests/unit/service/memory_gateway/api/test_caller_identity.py`

**Files skimmed or partly read:**
- `AGENTS.md`: lines 1–300 and 462–570, plus all headings.
- `src/agentic_platform/AGENTS.md`: all headings, plus lines 48–90, 203–262, 412–470, 520–546 and 679–706.
- `agent/jira_agent/jira_agent.py`: lines 1–90.
- `agent/strands_glue_athena/agent_service.py`: lines 1–75.
- `mcp_server/code_graph_mcp_server/server.py`: lines 1–160 and 400–431.
- `infrastructure/modules/irsa/litellm.tf`: grep only.
- `infrastructure/modules/agentcore/main.tf`: lines 1–60 and 160–190.
- `infrastructure/stacks/agentcore-runtime/variables.tf`: lines 40–49.
- `infrastructure/stacks/platform-eks/main.tf`: lines 360–412.
- `k8s/helm/charts/otel/templates/collector-traces.yaml`: lines 1–35.
- `tests/conftest.py`: lines 1–80.
- `tests/integ/.../test_memory_gateway_pg_scoping.py`: lines 1–60.
- `media/agent-design.png`: viewed.
- `uv.lock`: grep for versions only.

**Not read:** `tests/AGENTS.md`, `k8s/AGENTS.md`, `infrastructure/AGENTS.md`, `labs/`, `bootstrap/`, `DEPLOYMENT.md`, `deploy/*.sh`, `core/converter/*` (signatures only), the code_graph tool internals, and the `strands_glue_athena` tools beyond grep.

Graph tools were used only as a cross-check. `gitnexus context MemoryGatewayClient` returned `"incoming": {}`, which matches the grep result.

---

## 2. Component map

| Component | Directory | Language/runtime | Responsibility | Key entry file(s) | Label |
|---|---|---|---|---|---|
| agentic_chat agent server | `src/agentic_platform/agent/agentic_chat/` | Python 3.12, FastAPI, Strands | `/invocations` (alias `/invoke`), `/stream` (SSE), `/health` (alias `/ping`) | `server.py:21-85`, `controller/agentic_chat_controller.py:13-26`, `agent/agentic_chat_agent.py:21-86` | VERIFIED |
| agentic_rag agent | `agent/agentic_rag/` | FastAPI, Strands | RAG agent. Its KB tool calls Bedrock KB with boto3 directly. | `server.py:27-34`, `agent/agentic_rag_agent.py:22-45`, `tool/kb_tool.py:16-37` | VERIFIED |
| langgraph_chat agent | `agent/langgraph_chat/` | FastAPI, LangGraph | Single-node graph that calls `LLMGatewayClient.chat_invoke` | `server.py:20-28`, `chat_workflow.py:19-44` | VERIFIED |
| jira_agent | `agent/jira_agent/` | FastAPI, Strands, MCP stdio | Uses `BedrockModel` directly and starts the KB MCP server as a stdio subprocess | `jira_agent.py:29-47` | VERIFIED |
| strands_glue_athena | `agent/strands_glue_athena/` | FastAPI, Strands | Uses a Bedrock model id directly; boto3 Glue/Athena tools | `agent_service.py:49-69`, `server.py:24,33` (`/chat`, `/chat/stream`) | VERIFIED |
| Core library | `src/agentic_platform/core/` | Python | Models, gateway clients, middleware, observability, DB. Copied into every image. | `agentic_chat/Dockerfile:26` | VERIFIED |
| LLM gateway (LiteLLM proxy) | `service/litellm_gateway/` (config only); `k8s/helm/charts/litellm/` | Third-party LiteLLM image | OpenAI-compatible proxy to Bedrock | `litellm_config.yaml:1-64`, `docker-compose.yaml:46-61` | VERIFIED (config). No in-repo server code. |
| LLM gateway client | `core/client/llm_gateway/` | Python | HTTP client to LiteLLM `/v1/chat/completions` and `/v1/embeddings`; also exposes endpoint and key to frameworks | `litellm_gateway_client.py:21-189`, `llm_gateway_client.py:16-28` | VERIFIED |
| Memory gateway service | `service/memory_gateway/` | FastAPI, SQLAlchemy/pgvector or AgentCore Memory | Session-context and memory CRUD, scoped to the JWT caller | `server.py:19-49`, `api/caller_identity.py:7-21` | VERIFIED |
| Memory gateway client | `core/client/memory_gateway/` | Python requests | POSTs to the memory gateway and forwards the bearer token | `memory_gateway_client.py:17-77` | VERIFIED. It has zero callers in `src/`. |
| Retrieval gateway service | `service/retrieval_gateway/` | FastAPI, boto3 | `/retrieve` endpoint that calls the Bedrock KB `retrieve` API | `server.py:12-15`, `client/kb_client.py:16-65` | VERIFIED |
| Retrieval gateway client | `core/client/retrieval_gateway/` | Python requests | POSTs to `/retrieve` | `retrieval_gateway_client.py:22-32` | VERIFIED. Its request body does not match the server's schema (see §8). |
| Bedrock KB MCP server | `mcp_server/bedrock_kb_mcp_server/` | FastMCP | Tool `query_knowledge_base(query)` that calls Bedrock KB `retrieve` | `server.py:25-94`, `server.py:110-114` | VERIFIED |
| Code graph MCP server | `mcp_server/code_graph_mcp_server/` | FastMCP, stdio | Developer tool for code-graph queries; not part of runtime | `server.py:59,431` | VERIFIED |
| Postgres (Aurora) | `core/db/postgres.py`, `alembic/` | SQLAlchemy | `session_context` and `memory` tables; IAM auth to Aurora | `postgres.py:153-197`, `pg_memory_client.py:46-70` | VERIFIED |
| Helm charts | `k8s/helm/charts/{agentic-service, litellm, mcp-server, otel}` | Helm | Deployment, ALB ingress, IRSA service account, ExternalSecret | `agentic-service/templates/*` | VERIFIED |
| Terraform | `infrastructure/{stacks, modules}` | Terraform | EKS, IRSA, Cognito, Aurora, LiteLLM secrets, AgentCore runtime | `modules/irsa/*.tf`, `modules/agentcore/main.tf` | VERIFIED (parts read) |
| OTel collectors | `k8s/helm/charts/otel/templates/` | OpenTelemetry Operator CRs | OTLP receiver, X-Ray exporter | `collector-traces.yaml:7-35` | VERIFIED |

ASCII diagram. Every box and arrow is cited in this section or in §3. The EKS path is shown.

```
Client --(ALB internal, /api/agentic-chat/*)--> [agentic_chat FastAPI]            ingress.yaml:12,29; server.py:24
   [CORS -> PathTransform -> AuthMiddleware(Cognito JWKS) -> RequestContext]       configure_middleware.py:23-41
   server.invoke/stream -> controller -> StrandsAgenticChatAgent (module singleton) controller.py:13-26
        |
        +--(OpenAI-compatible HTTP, Bearer LITELLM_KEY)--> [LiteLLM proxy] --(IRSA litellm-role)--> Bedrock
        |        agentic_chat_agent.py:28-41; litellm_gateway_client.py:186-189; irsa/litellm.tf:2-33,52
        +--> strands_tools.calculator (in-process tool)                            agentic_chat_agent.py:8,45
        X  no call to MemoryGatewayClient / RetrievalGatewayClient / MCP from agentic_chat (grep, §3.7-3.8)

[memory_gateway FastAPI] (same middleware; caller_identity scoping)  <-- no in-repo caller
        +--> PGMemoryClient --(IAM token)--> Aurora Postgres                       pg_memory_client.py; postgres.py:153-197
        +--> BedrockAgentCoreMemoryClient --> AgentCore Memory (EKS default)       memory_client.py:16-24; memory-gateway-values.yaml:55
        +--> LiteLLM (create_memory: summarize + embed)                            pg_memory_client.py:263,283
[retrieval_gateway FastAPI] --(IRSA retrieval-gateway-role)--> Bedrock KB          kb_client.py:14,38; irsa/retrieval_gateway.tf
[bedrock_kb_mcp_server FastMCP] --(same IRSA role)--> Bedrock KB                   server.py:34,62; irsa/retrieval_gateway.tf:64-67
```

---

## 3. The 11 "Identify" items

### 3.1 Application layers

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| The server layer is thin | `agent/agentic_chat/server.py:26-34` | `invoke` | Both routes go to one handler that only awaits `agentic_chat_controller.invoke(request)` | VERIFIED |
| The controller layer is a thin pass-through with no business logic | `agent/agentic_chat/controller/agentic_chat_controller.py:13-26` | `agent`, `invoke`, `create_stream` | Creates a module-level `StrandsAgenticChatAgent()`. `invoke` rejects `stream=True` (18-19) and calls `agent.invoke`. `create_stream` re-yields `agent.invoke_stream`. | VERIFIED |
| The agent layer holds the framework code | `agent/agentic_chat/agent/agentic_chat_agent.py:21-86` | `StrandsAgenticChatAgent` | Builds the Strands `OpenAIModel` and `Agent`. Extracts the text, calls the agent, and wraps the result as `AgenticResponse` | VERIFIED |
| Docs say "Server → Controller → Agent; business logic in controllers" | `src/agentic_platform/AGENTS.md:681-683`; `AGENTS.md:92` | n/a | Docs describe the controller as holding the business logic | DOCUMENTED. Conflict: the agentic_chat controller contains no logic. |
| The shared core library is copied into each image | `agentic_chat/Dockerfile:26-28` | n/a | COPY `core/`, `tool/` and the agent directory | VERIFIED |
| The prompt module is not wired into the agent | `prompt/agentic_chat_prompt.py:58-61`; grep `AgenticChatPrompt` finds only its definition | `AgenticChatPrompt` | `Agent(...)` at `agentic_chat_agent.py:43-46` gets no `system_prompt`. The prompt class is dead code. | VERIFIED |

### 3.2 HTTP entry points

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| agentic_chat exposes `POST /invocations` and `POST /invoke` | `agentic_chat/server.py:26-27` | `invoke` | Request `AgenticRequest`, response `AgenticResponse`. `@handle_exceptions` is commented out (28). | VERIFIED |
| agentic_chat exposes `POST /stream` (SSE) | `server.py:37-69` | `stream` | Wrapped by `@handle_exceptions` | VERIFIED |
| agentic_chat exposes `GET /health` and `GET /ping` | `server.py:72-81` | `health` | Returns `{"status":"healthy"}` | VERIFIED |
| The external path is `/api/agentic-chat/...`, rewritten to the route path | `server.py:24`; `path_middleware.py:37,49-55`; `ingress.yaml:29`; `agentic-chat-values.yaml:39` | `PathTransformMiddleware` | ALB rule `/api` + `/agentic-chat`; the middleware strips the prefix | VERIFIED |
| Container port 8080; `__main__` uses 8003 | `Dockerfile:34,40`; `server.py:85` | n/a | The uvicorn CMD binds 8080. Direct `python server.py` uses 8003. | VERIFIED |
| Request schema | `core/models/api_models.py:22-33` | `AgenticRequest` | `message: Message`, `session_id` (defaults to a new uuid4), `stream`, `max_tokens`, `include_thinking`, `context` | VERIFIED |
| `max_tokens`, `include_thinking` and `context` are ignored by agentic_chat | `agentic_chat_agent.py:48-86` | `invoke`, `invoke_stream` | Only `request.message.get_text_content().text` and `session_id` are read | VERIFIED |
| Memory gateway routes | `service/memory_gateway/server.py:24-49` | n/a | `POST /get-session-context`, `/upsert-session-context`, `/get-memories`, `/create-memory`; `GET /health`. Prefix `/api/memory-gateway` (22). | VERIFIED |
| Retrieval gateway routes | `service/retrieval_gateway/server.py:12-23` | n/a | `POST /retrieve`, `GET /health`. Prefix `/api/retrieval-gateway` (10). | VERIFIED |
| Other agents | `langgraph_chat/server.py:20-21`; `agentic_rag/server.py:27-37`; `jira_agent/server.py:26-36`; `strands_glue_athena/server.py:24,33` | n/a | langgraph: `/invocations`, `/chat`. rag/jira: `/invocations`, `/invoke`, `/stream`. glue_athena: `/chat`, `/chat/stream` only, with no `/invocations`. | VERIFIED |

### 3.3 Authentication and middleware

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| All servers share one middleware stack | `core/middleware/configure_middleware.py:12-43` | `configuration_server_middleware` | Adds RequestContext, then Auth (unless `ENVIRONMENT=='agentcore'`), then PathTransform, then CORS | VERIFIED |
| Execution order is CORS, then PathTransform, then Auth, then RequestContext, then route | same | n/a | Starlette `add_middleware` makes the last-added middleware the outermost | INFERRED from Starlette semantics. Installed source not inspected. |
| CORS is wide open | `configure_middleware.py:35-41` | `CORSMiddleware` | `allow_origins=["*"]`, `allow_credentials=True` | VERIFIED |
| JWT is validated in each FastAPI service, not at an ALB or edge | `auth/auth_middleware.py:56-68,89-133`; `ingress.yaml:11-22` | `AuthMiddleware.authenticate_request` | Extracts the Bearer token, validates it, converts it to `AgenticPlatformAuth`, and stores it in `request.state.auth`. The ingress has no auth annotations. | VERIFIED |
| Token verification uses Cognito JWKS, RS256 and no audience check | `auth/token_verifier.py:10-11,25-26,31-39` | `CognitoTokenVerifier.validate_token` | JWKS URL is built from `AWS_DEFAULT_REGION` and `COGNITO_USER_POOL_ID`. `jwt.decode(..., algorithms=["RS256"], options={"verify_aud": False})`. No explicit issuer or `token_use` check. | VERIFIED |
| Claims are mapped by `client_id` | `auth/token_auth_converter.py:6-7,45-53` | `CognitoTokenAuthConverter.convert_token` | `COGNITO_M2M_CLIENT_ID` maps to service auth (with an `X-Service-ID` header override at 32-34). `COGNITO_USER_CLIENT_ID` maps to user auth with `user_id=sub`. Any other value returns `None`. | VERIFIED |
| An unknown `client_id`, or an ID token with no `client_id` claim, likely causes an `AttributeError` and a 500, not a 401 | `auth_middleware.py:66,76`; `token_auth_converter.py:53` | `store_auth_result` | Reads `auth_result.type` on `None` | INFERRED |
| HTTPException raised inside `BaseHTTPMiddleware.dispatch` may surface as a 500 | `auth_middleware.py:47,52`; `token_verifier.py:44-52` | n/a | Raised outside FastAPI's exception middleware | UNVERIFIED (Starlette behaviour, not tested here) |
| `ENVIRONMENT=local` skips verification and injects a mock user | `auth_middleware.py:104-121` | `dispatch` | Mock `UserAuth(user_id="test-user-123", provider="local")` | VERIFIED |
| `ENVIRONMENT=agentcore` adds no AuthMiddleware | `configure_middleware.py:29-30` | n/a | Relies on the AgentCore runtime authorizer | VERIFIED |
| The AgentCore runtime JWT authorizer defaults to null | `infrastructure/stacks/agentcore-runtime/variables.tf:45-49`; `modules/agentcore/main.tf:34-40` | `authorizer_configuration` | A `custom_jwt_authorizer` is set only if supplied | VERIFIED |
| Excluded paths default to `/health`, `/docs`, `/openapi.json`; `/ping` is not excluded | `auth_middleware.py:22,26-31` | `is_path_excluded` | agentic_chat passes `excluded_paths=None` (`server.py:24`). Uses a `startswith` match. | VERIFIED |
| The raw token and auth context are placed in contextvars | `request_context_middleware.py:38-49`; `core/context/request_context.py:8-25` | `RequestContextMiddleware.dispatch`, `set_auth_token`, `set_auth_context` | Set only if `request.state.auth` exists. In agentcore mode it never does, so there is no token to forward. | VERIFIED. The agentcore consequence is INFERRED. |
| EKS sets `ENVIRONMENT=dev` through the central ConfigMap, so auth is enforced | `stacks/platform-eks/main.tf:382`; `variables.tf:11-15`; `deployment.yaml:32-33` | n/a | `agentic-platform-config` is loaded via `envFrom` | VERIFIED |
| `TelemetryMiddleware` is never registered | grep `TelemetryMiddleware` finds only its own file | n/a | It is not in `configure_middleware` or any server | VERIFIED |

### 3.4 Controller responsibilities

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| The agentic_chat controller only routes and rejects stream-flagged requests on `/invoke` | `agentic_chat_controller.py:16-26` | `invoke`, `create_stream` | No memory, auth or prompt logic | VERIFIED |
| The controller owns the agent's lifecycle: one process-wide instance | `agentic_chat_controller.py:12-13` | `agent` | `StrandsAgenticChatAgent()` is built at import time | VERIFIED |
| The langgraph controller has memory TODOs and empty history | `langgraph_chat/chat_controller.py:30-31,39-42,56` | `ChatController.chat` | `"chat_history": ''` with comments "TODO: Implement memory retrieval" and "TODO: Append to the message history" | VERIFIED |
| Memory gateway controllers enforce caller scoping | `service/memory_gateway/api/{get_session,get_memory,upsert_session,create_memory}_controller.py` | `*Controller` | Overwrite `user_id` with `get_caller_user_id()`. Upsert maps `PermissionError` to 403 (`upsert_session_controller.py:16-20`). | VERIFIED |

### 3.5 Agent framework and execution

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| agentic_chat uses Strands `Agent` with `OpenAIModel` pointed at the LiteLLM proxy | `agentic_chat_agent.py:7-9,28-46` | `__init__` | `OpenAIModel(model_id=SONNET_LITELLM_MODEL_ID, client_args={api_key, base_url, timeout:30})`; `Agent(model, tools=[calculator])` | VERIFIED |
| Model id is `anthropic.claude-sonnet-4-20250514-v1:0` (LiteLLM alias) | `core/models/model_config.py:15`; `litellm_config.yaml:2-5` | `SONNET_LITELLM_MODEL_ID` | LiteLLM maps it to `bedrock/converse/us.anthropic.claude-sonnet-4-20250514-v1:0` | VERIFIED |
| The sync path calls `self.agent(text)`; the stream path uses `self.agent.stream_async(text)` | `agentic_chat_agent.py:51-52,71` | `invoke`, `invoke_stream` | Only the current user text is passed. No history and no session id goes to the framework. | VERIFIED |
| The singleton Strands `Agent` keeps conversation state in-process and shares it across all users and sessions | `agentic_chat_controller.py:13`; `agentic_chat_agent.py:43` | n/a | Strands `Agent` keeps `messages` between calls; the agent is never reset per request | INFERRED from Strands framework semantics. Strands source is not installed (no `.venv`, not in uv cache), so this is UNVERIFIED in installed code. High importance for the "yesterday" question. |
| A message with no text content crashes the request | `agentic_chat_agent.py:51,68`; `memory_models.py:129-130` | `get_text_content` | Returns `None`, then `.text` raises `AttributeError` | VERIFIED |
| Locked framework versions | `uv.lock:3983-3984,1802-1803,1875-1876,2247-2248,427-428` | n/a | strands-agents 1.23.0, langgraph 0.3.25, litellm 1.80.0, mcp 1.26.0, bedrock-agentcore 1.0.3 | VERIFIED |
| The agentic_chat image pins `strands-agents[litellm,openai]>=0.1.6` separately from the root project | `agentic_chat/requirements.txt:9-11`; `pyproject.toml:45` | n/a | The image installs from its own requirements file, not the lockfile | VERIFIED |
| Frameworks differ per agent: LangGraph (langgraph_chat), Strands (others). PydanticAI and DIY appear only in docs and stale tests. | `langgraph_chat/chat_workflow.py:31-44`; `tests/unit/agent/{diy_agent,pydanticai_agent}` import missing modules | n/a | `agentic_platform.agent.diy_agent` and `.pydanticai_agent` do not exist in `src/` | VERIFIED |

### 3.6 LLM gateway

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| The LLM gateway is a third-party LiteLLM proxy, not code in this repo | `service/litellm_gateway/` contains only `README.md` and `litellm_config.yaml`; `docker-compose.yaml:46-58` | n/a | Runs `ghcr.io/berriai/litellm:main-latest` with the config. EKS deploys it via `k8s/helm/charts/litellm`. | VERIFIED |
| The facade always routes to LiteLLM; the Bedrock client is commented out | `core/client/llm_gateway/llm_gateway_client.py:11-28` | `LLMGatewayClient` | `chat_invoke`, `embed_invoke` and `get_client_info` all delegate to `LiteLLMGatewayClient` | VERIFIED |
| The LiteLLM client authenticates with a static key, not the user JWT | `litellm_gateway_client.py:17-18,33-41` | `_get_headers` | `Authorization: Bearer <LITELLM_KEY env>`. The comment says it tries the context token first, but the code never does. `get_auth_token` is imported but unused. | VERIFIED |
| The endpoint is `LITELLM_API_ENDPOINT` (default `http://localhost:4000`) plus `/v1` | `litellm_gateway_client.py:17,179-189` | `get_client` | Strands receives `base_url=<endpoint>/v1` | VERIFIED |
| On EKS, the agent's `LITELLM_KEY` is the LiteLLM master key | `infrastructure/modules/litellm/agent-secret.tf:15-19`; `litellm-secret.tf` (both reference `random_string.litellm_master_key_suffix.result`); `externalsecrets.yaml:17-20` | n/a | The agent secret is derived from the same random string as `LITELLM_MASTER_KEY`. ExternalSecret injects it as env `LITELLM_KEY`. | VERIFIED. The comment at `agent-secret.tf:1-3` says all agents share one key. |
| The LiteLLM pod holds the Bedrock IAM permissions | `infrastructure/modules/irsa/litellm.tf:2-33,52` | `litellm_role` | `bedrock:InvokeModel*` for service account `litellm-sa` | VERIFIED |
| `BedrockGatewayClient` (unused) shows an alternative design that forwards the user JWT to an `LLM_GATEWAY_ENDPOINT` | `bedrock_gateway_client.py:16,40-71` | `_add_headers` | Unsigned boto3 calls plus a Bearer token from the contextvar | VERIFIED. The client is dead code. |
| Some agents bypass the LLM gateway | `jira_agent/jira_agent.py:29-32` (`BedrockModel`); `strands_glue_athena/agent_service.py:56-58` (raw Bedrock model id) | n/a | Direct Bedrock calls through Strands | VERIFIED |

### 3.7 Memory gateway

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| agentic_chat never reads or writes history through the memory gateway | grep `MemoryGatewayClient` in `src/` finds only its definition (`memory_gateway_client.py:17`); gitnexus `incoming: {}` | n/a | No caller in any agent, tool, lab or test | VERIFIED |
| Client API: four classmethods that POST JSON with the forwarded Bearer token | `memory_gateway_client.py:14-77` | `get_session_context`, `upsert_session_context`, `get_memories`, `create_memory` | Base URL from `MEMORY_GATEWAY_ENDPOINT`. Timeout 7s. Omits the header if there is no token. | VERIFIED |
| The server scopes every operation to the JWT user and rejects service tokens | `api/caller_identity.py:7-21` | `get_caller_user_id` | 403 unless `auth.type=="user"` and a `user_id` is present | VERIFIED. Tested in `tests/unit/.../test_caller_identity.py:8-32`. |
| Provider selected by `MEMORY_PROVIDER` | `client/memory/memory_client.py:16-24` | `_get_provider` | `bedrock_agentcore` selects AgentCore; any other value selects Postgres; unset raises | VERIFIED |
| The EKS default provider is AgentCore Memory | `k8s/helm/values/applications/memory-gateway-values.yaml:54-55` | n/a | `MEMORY_PROVIDER: "bedrock_agentcore"` | VERIFIED |
| Postgres get-session filters by `session_id` and/or `user_id`, newest first | `pg_memory_client.py:78-117` | `get_session_context` | Uses the read engine. `GetSessionContextRequest` has no `limit` field. | VERIFIED |
| Postgres upsert is owner-guarded | `pg_memory_client.py:120-157` | `upsert_session_context` | `ON CONFLICT ... DO UPDATE ... WHERE user_id = caller`. Zero rows raises `PermissionError`. | VERIFIED |
| `create_memory` summarises with an LLM, embeds the summary, but stores the raw messages as `content` | `pg_memory_client.py:250-305` | `create_memory` | LLM via LiteLLM (263), embed with `amazon.titan-embed-text-v2:0` (35, 283), `content=messages_json` (302) | VERIFIED |
| AgentCore Memory client swallows read errors | `bedrock_agentcore_memory_client.py:109-111,199-201` | `get_session_context`, `get_memories` | Logs, then returns an empty result | VERIFIED |
| AgentCore Memory client auto-creates or picks a memory resource | `bedrock_agentcore_memory_client.py:40-58` | `_get_memory_id` | Uses env `BEDROCK_AGENTCORE_MEMORY_ID`, else the first listed memory, else creates `AgenticPlatformMemory` | VERIFIED |
| AgentCore Memory keys data by actor and session; `actor_id = user_id` | `bedrock_agentcore_memory_client.py:72-80,123-140` | n/a | Falls back to `"default_user"`, but the controller always sets `user_id` | VERIFIED |
| DB tables | `alembic/versions/ceb61c324258_create_memory_tables.py:27-63`; `pg_memory_client.py:46-70` | `session_context`, `memory` | `session_context(session_id uuid PK, user_id, agent_id, system_prompt, messages jsonb, ...)`; `memory(..., embedding vector(1024))` | VERIFIED |

### 3.8 Retrieval and MCP integration

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| A retrieval gateway service exists and wraps Bedrock KB `retrieve` | `service/retrieval_gateway/server.py:12-15`; `api/retrieve_controller.py:8-11`; `client/kb_client.py:14,20-65` | `RetrieveController.retrieve`, `BedrockKnowledgeBaseClient.retrieve` | Paginates up to `request.limit`. Region is hard-coded to `us-west-2` (14). KB id comes from env `KNOWLEDGE_BASE_ID`. | VERIFIED |
| The client and server disagree on the payload | `retrieval_gateway_client.py:22-32` vs `api_models.py:96-102` and `server.py:13` | `RetrievalGatewayClient.retrieve` | The client posts a bare `VectorSearchRequest` and parses `VectorSearchResponse`. The server expects `{vectorsearch_request: ...}` and returns `{vectorsearch_results: ...}`. | VERIFIED (mismatch) |
| The shared retrieval tool calls a non-existent method | `tool/retrieval/retrieval_tool.py:17` | `retrieve_and_answer` | Calls `RetrievalGatewayClient.search`, which does not exist; only `retrieve` does. This tool has no importers in `src/`. | VERIFIED |
| The retrieval gateway has no per-user authorization; any valid token can query the KB | `retrieve_controller.py:8-11` | n/a | Uses no auth context | VERIFIED |
| agentic_chat has no retrieval and no MCP | `agentic_chat_agent.py:43-46` | n/a | The only tool is `strands_tools.calculator` | VERIFIED |
| agentic_rag calls Bedrock KB directly with boto3, not through the gateway or MCP | `agentic_rag/tool/kb_tool.py:11-16,29-37` | `search_knowledge_base` | `boto3.client('bedrock-agent-runtime').retrieve` | VERIFIED |
| The only MCP tool server in runtime code is `bedrock_kb_mcp_server`, with one tool | `mcp_server/bedrock_kb_mcp_server/server.py:44-94` | `query_knowledge_base` | Calls Bedrock KB `retrieve` with 5 results. Errors are returned as strings. | VERIFIED |
| The MCP server defaults to stdio transport; the container CMD passes no transport | `server.py:110-114`; `bedrock_kb_mcp_server/Dockerfile:39` | `__main__` | `transport = argv[1] if given else "stdio"` | VERIFIED. How the EKS chart makes it network-reachable is UNVERIFIED (`mcp-server` chart not read). |
| The MCP server has no auth layer | `server.py:16-107` | n/a | No middleware or token check | VERIFIED |
| The MCP server shares the retrieval gateway's IRSA role | `infrastructure/modules/irsa/retrieval_gateway.tf:64-67`; `bedrock-kb-mcp-server-values.yaml:37` | n/a | `retrieval_gateway_role` trusts `bedrock-kb-mcp-server-sa` | VERIFIED |
| The only MCP client is jira_agent, over stdio subprocess (not a network tool server) | `jira_agent/jira_agent.py:37-47,54-61` | `MCPClient(stdio_client(...))` | Runs `uv run python -m ...bedrock_kb_mcp_server.server` in the same container and passes all of `os.environ` | VERIFIED |

### 3.9 Streaming

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| SSE frames have the form `event: <type>\ndata: <json>\n\n` | `agentic_chat/server.py:43-59,61-69` | `stream.event_generator` | `StreamingResponse(media_type="text/event-stream")` | VERIFIED |
| Strands events are mapped to the platform `StreamEvent` union | `agentic_chat/streaming/strands_converter.py:89-163` | `StrandsStreamingConverter` | Maps `messageStart`, `contentBlockStart`, `contentBlockDelta`, `contentBlockStop`, `messageStop` and full messages (toolUse/toolResult). Drops metadata events. | VERIFIED |
| Event types | `core/models/streaming_models.py:14-25,79-93` | `StreamEventType`, `StreamEvent` | start, content_block_start/end, text_delta, thinking_delta, tool_call, tool_call_delta, tool_result, error, done | VERIFIED |
| Errors become an in-band `error` event, so HTTP status stays 200 once the stream starts | `server.py:52-59`; `agentic_chat_agent.py:79-86` | n/a | Two layers of try/except | VERIFIED |
| The converter is duplicated: agentic_chat has its own copy, other agents use the core copy | `agentic_chat/streaming/strands_converter.py:17` vs `core/converter/strands_converters.py:17` | `StrandsStreamingConverter` | Same method set (signatures compared; bodies not diffed) | VERIFIED (signatures) |
| Streaming does not persist the final assistant message anywhere | `agentic_chat_agent.py:65-86` | n/a | No memory write | VERIFIED |

### 3.10 Observability

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| An OTel provider exists (OTLP gRPC traces and metrics, log formatter) | `core/observability/provider/otel_provider.py:25-147` | `OpenTelemetryProvider` | Endpoint is `OTEL_EXPORTER_OTLP_ENDPOINT` or `http://localhost:4317` (39) | VERIFIED |
| The facade is broken: it calls methods the provider lacks | `observability_facade.py:27-30` vs `otel_provider.py:59-61,66,78,92` | `ObservabilityFacade.__init__` | Calls `provider.setup_tracing()`, but the provider defines only `_setup_tracing` (private). This would raise `AttributeError`. | VERIFIED |
| `TelemetryMiddleware` would catch that error and set telemetry to `None`, but it is never mounted | `telemetry_middleware.py:31-45`; grep | `TelemetryMiddleware` | It also creates no spans itself ("auto-instrumentation creates spans", 54) | VERIFIED |
| No auto-instrumentation is activated in the agent image | `agentic_chat/Dockerfile:40`; `requirements.txt:11`; `deployment.yaml:13-36` | n/a | `aws-opentelemetry-distro` is installed but CMD is plain `uvicorn`, not `opentelemetry-instrument`. No inject annotation. No `OTEL_*` env in values (grep for `OTEL_` found only `otel_provider.py:39` and an IRSA output). | VERIFIED. That no traces are emitted on EKS is INFERRED. |
| No trace-context propagation in outbound calls | `memory_gateway_client.py:24-41`; `litellm_gateway_client.py:33-41` | n/a | Only the `Authorization` header is set; no `traceparent`. `requests` is not instrumented. | VERIFIED (absence) |
| Collectors exist on the cluster | `k8s/helm/charts/otel/templates/collector-traces.yaml:7-35`; `collector-{metrics,logs}.yaml:7` | `OpenTelemetryCollector` | The traces collector runs in `deployment` mode with OTLP 4317/4318 and the awsxray receiver, exporting to X-Ray. The metrics and logs collectors run as DaemonSets. | VERIFIED |
| The AgentCore runtime role can write X-Ray, CloudWatch logs and metrics | `infrastructure/modules/agentcore/main.tf:133` (and surrounding statements) | `runtime_role` | `xray:PutTraceSegments` etc. | VERIFIED |
| Logging is plain stdlib at DEBUG with no correlation id | `agentic_chat/server.py:16-18` | n/a | `logging.basicConfig(level=DEBUG)` | VERIFIED |

### 3.11 Multi-tenancy and authorization boundaries

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| There is no tenant or org concept in the runtime code | grep `tenant\|org_id\|organization` finds only `alembic/.../cf7b9ef1aebd_create_user_table.py:30` (`platform_user.organization_id`, a table unused in `src/`) | n/a | No tenant id in models, auth or queries | VERIFIED |
| The only data-level authorization is the memory gateway's per-user scoping | `caller_identity.py:7-21`; `pg_memory_client.py:146-153` | n/a | `user_id = JWT sub`; owner-guarded upsert | VERIFIED. The integration test is `tests/integ/gateways/memory_gateway/test_memory_gateway_pg_scoping.py:1-12`, which skips under a normal `make test`. |
| Groups and roles are parsed but never enforced | `token_auth_converter.py:23,37`; grep `groups` finds no enforcement | n/a | `UserAuth.groups` is unused | INFERRED (grep for consumers of `get_auth_context` finds only `caller_identity.py:15`) |
| An agent's identity to LiteLLM is a single shared master key, so there is no per-user or per-agent attribution or quota | §3.6 rows | n/a | All agents share one key | VERIFIED |
| `session_id` is client-supplied and not bound to the user inside agentic_chat; the in-process Strands agent is shared across all callers | `api_models.py:25`; `agentic_chat_controller.py:13` | n/a | Cross-user context bleed is possible (see §3.5) | INFERRED |
| Cloud permissions per service on the EKS path | `irsa/agent.tf:29-57` (agents: only `secretsmanager:GetSecretValue` on the agent secret); `irsa/litellm.tf` (Bedrock invoke); `irsa/memory_gateway.tf:2-72` (`rds-db:connect`, secrets, `CloudWatchLogsFullAccess`, `BedrockAgentCoreFullAccess`); `irsa/retrieval_gateway.tf:2-107` (Bedrock KB `Retrieve` and `InvokeModel`) | IAM roles | Agents hold no Bedrock or DB permissions on EKS | VERIFIED |
| Consequence: on EKS, agentic_rag's direct KB call and jira/glue's direct Bedrock calls would lack IAM permission | `kb_tool.py:16`; `irsa/agent.tf` | n/a | No agentic-rag values file exists under `k8s/helm/values/applications/` | INFERRED |
| On the AgentCore path, the agent runtime role itself holds Bedrock `InvokeModel` and KB `Retrieve` | `infrastructure/modules/agentcore/main.tf:164-187` | `runtime_role_policy` | Agents hold cloud permissions directly | VERIFIED |
| The agent IRSA trust is wildcarded to any `*agent-sa` in the `default` namespace | `irsa/agent.tf:17-20` | `agent_role` | `StringLike sub system:serviceaccount:default:*agent-sa` | VERIFIED |

---

## 4. Preliminary Figure-2 check

| Figure element | Code counterpart (path:symbol) | Status | Label |
|---|---|---|---|
| Client (app or user) | ALB ingress `/api/agentic-chat` (`ingress.yaml:12,29`, internal scheme); Cognito user client (`token_auth_converter.py:7`) | exists. The ALB is internal-only. | VERIFIED |
| Agent server (FastAPI) | `agentic_chat/server.py:21` `app` | exists | VERIFIED |
| `/invocations` | `server.py:26` | exists (plus the `/invoke` alias). Streaming is a separate `/stream`, not `/invocations`. | VERIFIED |
| JWT | `AuthMiddleware` in-process (`auth_middleware.py:56-68`), Cognito JWKS (`token_verifier.py:25-39`) | differs in detail. JWT is validated in every FastAPI service, including the gateways. It is skipped for `ENVIRONMENT=local` (mock user) and `agentcore` (delegated to the runtime authorizer, null by default). | VERIFIED |
| Agent server → LLM gateway arrow | `agentic_chat_agent.py:28-41` → LiteLLM `/v1` | exists, but it is authenticated with the shared LiteLLM master key, not the user JWT | VERIFIED |
| LLM gateway ("one door to models") | LiteLLM proxy (`litellm_config.yaml`, `docker-compose.yaml:46`, `k8s/helm/charts/litellm`) | exists as third-party LiteLLM; no in-repo service code. Not the only door: jira and glue_athena call Bedrock directly. | VERIFIED |
| LLM gateway → Language models | `litellm_config.yaml:1-55` (bedrock/converse models); IRSA `litellm.tf` | exists | VERIFIED |
| Agent server → Memory gateway arrow | none. `MemoryGatewayClient` has no callers. | **not found** for agentic_chat (and for every agent) | VERIFIED |
| Memory gateway (conversation history) | `service/memory_gateway/server.py` | exists as a service | VERIFIED |
| Memory gateway → Session store | `pg_memory_client.py` (Aurora `session_context`) or `bedrock_agentcore_memory_client.py` (AgentCore Memory; the EKS default) | exists. There are two backends, and the EKS default is AgentCore Memory, not Postgres. | VERIFIED |
| Agent server → Retrieval gateway arrow | none for agentic_chat. The client is broken (payload mismatch); `retrieval_tool` calls a missing `.search` | **not found** for agentic_chat | VERIFIED |
| Retrieval gateway (KB search) | `service/retrieval_gateway/server.py:12` | exists | VERIFIED |
| Retrieval gateway → Knowledge base | `kb_client.py:38` Bedrock KB `retrieve` | exists. KB id is commented out of the EKS central config (`platform-eks/main.tf:409-410`). | VERIFIED |
| Agent server → Tool servers (MCP) arrow | none for agentic_chat; the only tool is an in-process calculator. jira_agent uses MCP over stdio subprocess. | **not found** for agentic_chat; differs elsewhere | VERIFIED |
| Tool servers (MCP: search, lookup, actions) | `bedrock_kb_mcp_server` (one KB search tool, no auth); `code_graph_mcp_server` (developer tool, stdio) | partially exists. No lookup or action tools exist. | VERIFIED |
| Hidden in figure: Memory gateway → LLM gateway | `pg_memory_client.py:263,283` | exists but is not drawn | VERIFIED |
| Hidden in figure: telemetry | `otel` chart collectors | Collectors exist, but app-side emission is not wired | VERIFIED |

---

## 5. Technology inventory

| Tech | Declared at | Label |
|---|---|---|
| Python ==3.12.8 | `pyproject.toml:6`; images use `python3.12-bookworm-slim` (`agentic_chat/Dockerfile:3`) | VERIFIED |
| uv (package manager and workspace) | `pyproject.toml:54-60`; `Makefile:48`; `uv.lock` | VERIFIED |
| setuptools build | `pyproject.toml:62-68` | VERIFIED |
| FastAPI / uvicorn | `pyproject.toml:11,16`; `agentic_chat/requirements.txt:1-2` (fastapi 0.115.12, uvicorn 0.34.0) | VERIFIED |
| Strands Agents and tools | `pyproject.toml:45-46` (lock 1.23.0); `agentic_chat/requirements.txt:9-10` | VERIFIED |
| LangGraph | `pyproject.toml:13` (lock 0.3.25) | VERIFIED |
| PydanticAI (labs and stale tests only) | `pyproject.toml:24,28` | VERIFIED |
| LiteLLM (SDK dependency plus proxy image) | `pyproject.toml:42`; `docker-compose.yaml:47` | VERIFIED |
| MCP SDK (FastMCP) | `pyproject.toml:14` (lock 1.26.0); `bedrock_kb_mcp_server/server.py:7` | VERIFIED |
| bedrock-agentcore SDK | `pyproject.toml:49`; `bedrock_agentcore_memory_client.py:15` | VERIFIED |
| boto3 | `pyproject.toml:9` | VERIFIED |
| PyJWT + cryptography | `pyproject.toml:40-41`; `token_verifier.py:1` | VERIFIED |
| SQLAlchemy, psycopg/psycopg2, pgvector, Alembic | `pyproject.toml:34-37,47`; `alembic/versions/*` | VERIFIED |
| Redis (LiteLLM router) | `pyproject.toml:38`; `litellm_config.yaml:61-64` | VERIFIED |
| OpenTelemetry SDK and OTLP exporter; aws-opentelemetry-distro | `pyproject.toml:29-33`; `agentic_chat/requirements.txt:11` | VERIFIED |
| pytest (+ pytest-asyncio, httpx) | `pyproject.toml:15,71-75`; `pytest.ini:1-16` | VERIFIED |
| ruff (lint) | `pyproject.toml:39`; `Makefile:64-65` | VERIFIED |
| gitleaks / checkov / bandit | `Makefile:67-68`; `README.md:157-159` | VERIFIED (gitleaks in Makefile); the others are DOCUMENTED |
| Terraform (aws and awscc providers) | `infrastructure/modules/agentcore/main.tf:16` (`awscc_bedrockagentcore_runtime`) | VERIFIED |
| Helm, ALB Ingress, External Secrets, OTel Operator CRDs | `k8s/helm/charts/*`; `ingress.yaml:25`; `externalsecrets.yaml:3`; `collector-traces.yaml:1` | VERIFIED |
| Docker Compose for local dependencies | `docker-compose.yaml:6-98`; `Makefile:75-80` | VERIFIED |
| Make targets | `Makefile:47-153` (test, test-unit, test-integ-db, test-cov, lint, security, dev, dev:mcp, service, build, deploy-eks, deploy-ac, deploy-gateways) | VERIFIED |

---

## 6. Important source-file index

| Path | Why it matters | Key symbols (lines) |
|---|---|---|
| `src/agentic_platform/agent/agentic_chat/server.py` | Entry point for the trace | `app` 21, `invoke` 26-34, `stream` 37-69, `health` 72-81 |
| `src/agentic_platform/agent/agentic_chat/controller/agentic_chat_controller.py` | Singleton agent | `agent` 13, `invoke` 16-20, `create_stream` 23-26 |
| `src/agentic_platform/agent/agentic_chat/agent/agentic_chat_agent.py` | Model wiring and the payload sent to the model | `__init__` 24-46, `invoke` 48-63, `invoke_stream` 65-86 |
| `src/agentic_platform/agent/agentic_chat/streaming/strands_converter.py` | Shape of streamed events | `convert_chunks_to_events` 149-163 |
| `src/agentic_platform/core/middleware/configure_middleware.py` | Middleware stack | `configuration_server_middleware` 12-43 |
| `src/agentic_platform/core/middleware/auth/auth_middleware.py` | JWT entry | `dispatch` 89-133, `authenticate_request` 56-68 |
| `src/agentic_platform/core/middleware/auth/token_verifier.py` | Cognito JWKS | `CognitoTokenVerifier` 18-52 |
| `src/agentic_platform/core/middleware/auth/token_auth_converter.py` | Claim to identity mapping | `convert_token` 45-53 |
| `src/agentic_platform/core/middleware/request_context_middleware.py` + `core/context/request_context.py` | Token propagation via contextvars | `dispatch` 29-54; `auth_token_var` 8, `get_auth_token` 15-17 |
| `src/agentic_platform/core/client/llm_gateway/litellm_gateway_client.py` | LLM gateway calls | `_get_headers` 33-41, `chat_invoke` 43-66, `get_client` 179-189 |
| `src/agentic_platform/core/client/memory_gateway/memory_gateway_client.py` | Memory client (unused) | 17-77 |
| `src/agentic_platform/service/memory_gateway/server.py` + `api/caller_identity.py` | Memory routes and authorization | 24-49; `get_caller_user_id` 7-21 |
| `src/agentic_platform/service/memory_gateway/client/memory/pg_memory_client.py` | Session store SQL | tables 46-70, `get_session_context` 78-117, `upsert_session_context` 120-157, `create_memory` 230-323 |
| `src/agentic_platform/service/memory_gateway/client/memory/bedrock_agentcore_memory_client.py` | EKS-default backend | `_get_memory_id` 40-58, `get_session_context` 61-111 |
| `src/agentic_platform/core/db/postgres.py` | Aurora IAM auth | `_create_aurora_engine` 153-186, singleton 232-234 |
| `src/agentic_platform/service/retrieval_gateway/{server.py, client/kb_client.py}` | Retrieval | `retrieve` 12-15; `BedrockKnowledgeBaseClient.retrieve` 20-65 |
| `src/agentic_platform/mcp_server/bedrock_kb_mcp_server/server.py` | Template for adding `get_invoice` | `_register_tools` 41-94, `__main__` 110-114 |
| `src/agentic_platform/core/observability/{observability_facade.py, provider/otel_provider.py}` + `core/middleware/telemetry_middleware.py` | Telemetry (broken and unused) | facade 27-30; provider 25-147; middleware 13-56 |
| `src/agentic_platform/core/models/{api_models.py, memory_models.py, streaming_models.py}` | Contracts | `AgenticRequest` 22-33; `Message` 103-153, `SessionContext` 155-176; `StreamEvent` 79-93 |
| `k8s/helm/values/applications/agentic-chat-values.yaml` | Agent env and IRSA | 42-58 |
| `k8s/helm/charts/agentic-service/templates/{deployment,externalsecrets,ingress}.yaml` | Runtime config | deployment 27-33; externalsecrets 17-20; ingress 11-29 |
| `infrastructure/modules/irsa/{agent,litellm,memory_gateway,retrieval_gateway}.tf` | Who holds which cloud permissions | see §3.11 |
| `infrastructure/modules/agentcore/main.tf` | AgentCore path: authorizer and IAM | 16-49, 164-187 |
| `infrastructure/modules/litellm/agent-secret.tf` | Agent's LiteLLM key | 15-19 |

---

## 7. External dependencies

| Dependency | Integrated at (path:symbol) | Authentication mechanism (names only) | Label |
|---|---|---|---|
| Amazon Bedrock (LLMs, Titan embeddings) | LiteLLM proxy (`litellm_config.yaml`); direct from `jira_agent.py:29` `BedrockModel` and `strands_glue_athena/agent_service.py:56` | LiteLLM pod IRSA `litellm-role` (`irsa/litellm.tf:38-52`). Config also references `AWS_BEARER_TOKEN_BEDROCK` for some models (`litellm_config.yaml:5,10,15`). Agents call LiteLLM with `LITELLM_KEY` (from Secrets Manager secret `AGENT_LITELLM_SECRET_ARN`). | VERIFIED |
| Amazon Cognito | `token_verifier.py:CognitoTokenVerifier`; `infrastructure/modules/cognito` | JWKS public keys. Env: `COGNITO_USER_POOL_ID`, `AWS_DEFAULT_REGION`, `COGNITO_USER_CLIENT_ID`, `COGNITO_M2M_CLIENT_ID` (`cognito/outputs.tf:99-102`) | VERIFIED |
| Aurora PostgreSQL + pgvector | `core/db/postgres.py:PostgresDB`; `pg_memory_client.py` | Non-local: RDS IAM token (`generate_db_auth_token`, 188-197), env `PG_WRITER_ENDPOINT`, `PG_READER_ENDPOINT`, `PG_USER`, `PG_READ_ONLY_USER`, `PG_DATABASE`; IRSA `rds-db:connect` (`irsa/memory_gateway.tf:18-25`). Local: password env `PG_PASSWORD`, `PG_READ_ONLY_PASSWORD`, `PG_CONNECTION_URL`. | VERIFIED |
| Bedrock AgentCore Memory | `bedrock_agentcore_memory_client.py:BedrockAgentCoreMemoryClient` | IRSA `memory-gateway-role` with `BedrockAgentCoreFullAccess` (`irsa/memory_gateway.tf:69-72`); env `BEDROCK_AGENTCORE_MEMORY_ID`, `AWS_DEFAULT_REGION` | VERIFIED |
| Bedrock AgentCore Runtime | `infrastructure/modules/agentcore/main.tf:awscc_bedrockagentcore_runtime` | Runtime role assumed by `bedrock-agentcore.amazonaws.com`; optional `custom_jwt_authorizer` (null by default) | VERIFIED |
| Bedrock Knowledge Base | `retrieval_gateway/client/kb_client.py`; `bedrock_kb_mcp_server/server.py`; `agentic_rag/tool/kb_tool.py` | IRSA `retrieval-gateway-role` (shared with the MCP service account); env `KNOWLEDGE_BASE_ID` | VERIFIED |
| OpenSearch | Mentioned in `README.md:68` and `src/agentic_platform/AGENTS.md:432`; test env vars in `tests/conftest.py:29-31` | NOT FOUND in runtime code (grep `opensearch` in `src/*.py` finds no client) | DOCUMENTED only |
| ElastiCache / Redis | LiteLLM router (`litellm_config.yaml:61-64`); `irsa/litellm.tf` redis policy | Redis password configured for LiteLLM (value not reproduced) | VERIFIED (LiteLLM only; no app code uses Redis) |
| AWS Secrets Manager | `externalsecrets.yaml`, `secretstore.yaml` | External Secrets uses the service-account JWT (IRSA `AGENT_ROLE_ARN`); key `LITELLM_KEY` | VERIFIED |
| AWS X-Ray / CloudWatch | OTel collector exporters (`collector-traces.yaml:27-29`); AgentCore runtime role (`agentcore/main.tf:133`) | `OTEL_COLLECTOR_ROLE_ARN` IRSA (`irsa/outputs.tf:55`) | VERIFIED |
| AWS Glue / Athena | `strands_glue_athena/tools/{glue_tools,athena_tools}.py` (`boto3.client('glue'/'athena')`) | Ambient credentials | VERIFIED (grep) |

---

## 8. Doc-vs-code conflicts

| # | Doc claim | Code reality | Evidence |
|---|---|---|---|
| 1 | "Agents don't hold IAM roles directly — they connect to AWS resources through gateway services" (README.md:68); "Never call AWS services directly from agents" (src AGENTS.md:685-690) | agentic_rag calls Bedrock KB with boto3. jira and glue_athena call Bedrock directly. On the AgentCore path, the runtime role grants Bedrock invoke and KB retrieve. On EKS, agents do have an IRSA role, limited to Secrets Manager. | `kb_tool.py:16,29`; `jira_agent.py:29`; `agentcore/main.tf:164-187`; `irsa/agent.tf:2-57` |
| 2 | "All inter-service communication is authenticated via JWT tokens" (README.md:68) | Agent → LiteLLM uses a static shared master key, not a JWT. The MCP server has no auth. | `litellm_gateway_client.py:33-41`; `agent-secret.tf:19`; `bedrock_kb_mcp_server/server.py` |
| 3 | Middleware gives "Telemetry: OpenTelemetry tracing" to all agents (AGENTS.md:533-540, 84) | `configure_middleware` adds no telemetry; `TelemetryMiddleware` is unused; the facade is broken | `configure_middleware.py:23-41`; `observability_facade.py:28-30` |
| 4 | `ObservabilityFacade()` with no arguments (AGENTS.md:550-567) | Constructor requires `(service_name, provider)` | `observability_facade.py:14` |
| 5 | `LLMGatewayClient.get_client()` / `.chat_completion(...)` (AGENTS.md:503-513) | Methods are `chat_invoke`, `embed_invoke`, `get_client_info` | `llm_gateway_client.py:18-28` |
| 6 | `MemoryGatewayClient().get_memory(session_id=...)` (AGENTS.md:515-522); `client.get_session_context(session_id)` (src AGENTS.md:222-232) | Classmethods take request models; there is no `get_memory` | `memory_gateway_client.py:31-77` |
| 7 | `RetrievalGatewayClient().search(query, top_k=5)` (AGENTS.md:524-531) or `.retrieve(query, top_k=5)` (src AGENTS.md:234-243) | Only `retrieve(VectorSearchRequest)` exists, and its payload mismatches the server | `retrieval_gateway_client.py:22-32`; `api_models.py:96-102` |
| 8 | `service/litellm_gateway/` is a service on port 4000; all services on port 4000 (src AGENTS.md:426-432) | litellm_gateway is config only. Gateway containers listen on 8080; `__main__` ports are 4000 or 8000. | `memory_gateway/Dockerfile:33,39`; `memory_gateway/server.py:53`; `retrieval_gateway/server.py:27` |
| 9 | Retrieval gateway does "OpenSearch, Bedrock KB" (src AGENTS.md:432); telemetry pushed to OpenSearch (README.md:68) | Only Bedrock KB; no OpenSearch client | `kb_client.py` |
| 10 | Auth "skipped in local" (src AGENTS.md:255,702) | In local mode a mock user `test-user-123` is injected, which is a different behaviour | `auth_middleware.py:104-121` |
| 11 | `/ping` is a health path (src AGENTS.md:62) | `/ping` is not excluded from auth, so it needs a JWT in non-local mode | `auth_middleware.py:22` |
| 12 | Every agent implements `/invocations` (README.md:49,89) | strands_glue_athena exposes only `/chat` and `/chat/stream` | `strands_glue_athena/server.py:24,33` |
| 13 | Folder tree lists `.env` per agent; `make dev agentic_chat` uses `--env-file agentic_platform/agent/agentic_chat/.env` | No `.env` files are committed (only `bedrock_kb_mcp_server/.env.example`) | `Makefile:86`; `find -name ".env*"` |
| 14 | `Message.role` may be `"system"` (AGENTS.md:493) | `Literal["user","assistant"]` | `memory_models.py:105` |
| 15 | Frameworks include PydanticAI and DIY agents (AGENTS.md:93) | No such agents in `src/`; the tests importing them are stale | `tests/unit/agent/diy_agent/*`, `pydanticai_agent/*` |
| 16 | Diagram `media/agent-design.png` shows an "Otel Daemon Set" and an "OTEL Facade" in the core package | The traces collector is a Deployment; the facade is never instantiated | `collector-traces.yaml:7` |
| 17 | `docker-compose` memory-gateway builds `docker/memory-gateway/Dockerfile` | There is no `docker/` directory; the real file is `src/agentic_platform/service/memory_gateway/Dockerfile` | `docker-compose.yaml:67`; `ls docker` returned an error |
| 18 | Comment says "Try to get auth token from context, fall back to configured API key" | It always uses the configured key | `litellm_gateway_client.py:35-36` |
| 19 | The agentic_chat system prompt says StrandsAgent "does not retain information across chats" | The prompt is not wired; the singleton agent likely retains state across all chats | `agentic_chat_prompt.py:39`; `agentic_chat_agent.py:43` |

---

## 9. Architectural uncertainties

| Item | What I searched | Status |
|---|---|---|
| Does the Strands `Agent` singleton accumulate `messages` across requests? | `.venv` not present; uv cache has no `strands/agent/agent.py`; `uv.lock:3984` pins 1.23.0 | UNVERIFIED in installed source. Strongly INFERRED from framework semantics. |
| Does `from strands.models.litellm import OpenAIModel` resolve (re-export)? | Same as above | UNVERIFIED |
| HTTP status when `AuthMiddleware` raises `HTTPException` (401 or 500) | Starlette source not available; no tests cover `AuthMiddleware` (grep in `tests/` for `AuthMiddleware`, `CognitoTokenVerifier` returned nothing) | UNVERIFIED |
| How the KB MCP server is exposed on EKS (stdio default vs HTTP) | `mcp-server` chart and `deploy-mcp-server.sh` not read | UNVERIFIED |
| How `KNOWLEDGE_BASE_ID` reaches the retrieval gateway on EKS (commented out at `platform-eks/main.tf:409-410`) | Knowledge-layer stack not read | UNVERIFIED |
| Is a JWT authorizer set for AgentCore deployments in practice? | `agent.tfvars.example` only has placeholder env vars | UNVERIFIED (default null) |
| Is `ENVIRONMENT=agentcore` set for AgentCore runtimes? | grep `ENVIRONMENT` in tf/sh/yaml finds only `platform-eks`, `platform-agentcore` and `parameter-store` | UNVERIFIED. If not set, AuthMiddleware stays active inside AgentCore. |
| LiteLLM chart details (virtual keys, DB, Redis) | `k8s/helm/charts/litellm/*` not read | UNVERIFIED |
| Body of `core/converter/litellm_converters.py` (exact model payload for `chat_invoke`) | Signatures only (lines 6-183) | UNVERIFIED. Not on the agentic_chat path, which uses Strands' OpenAI client. |
| Whether any frontend or UI client sends `session_id` consistently | No UI code found in `src/`; a CloudFront SPA bucket exists in Terraform (`platform-eks/main.tf:396-405`) | UNVERIFIED |

---

## 10. Next files to inspect

| Topic | Files |
|---|---|
| "Summarise what we discussed yesterday" end to end | `agentic_chat/server.py:26-69` → `controller/agentic_chat_controller.py:13-26` → `agent/agentic_chat_agent.py:48-86` → Strands `Agent.__call__`/`stream_async` and `OpenAIModel` (installed package, strands-agents 1.23.0) → LiteLLM proxy (`litellm_config.yaml:2-5`) → Bedrock. Also confirm that no memory call exists (`memory_gateway_client.py`, zero callers). For a contrast design, see `pg_memory_client.get_session_context` 78-117 and `bedrock_agentcore_memory_client.get_session_context` 61-111. |
| Identity and JWT propagation | `configure_middleware.py:12-43`, `auth/auth_middleware.py:89-133`, `auth/token_verifier.py:28-52`, `auth/token_auth_converter.py:45-53`, `request_context_middleware.py:29-54`, `core/context/request_context.py`, `memory_gateway_client.py:23-29`, `memory_gateway/api/caller_identity.py`, `infrastructure/modules/cognito/*`, `infrastructure/modules/agentcore/main.tf:34-40` |
| Memory read and write | `service/memory_gateway/server.py`, `api/*_controller.py`, `client/memory/memory_client.py`, `pg_memory_client.py`, `bedrock_agentcore_memory_client.py`, `core/db/postgres.py`, `alembic/versions/ceb61c324258_create_memory_tables.py`, `tests/unit/service/memory_gateway/**`, `tests/integ/gateways/memory_gateway/test_memory_gateway_pg_scoping.py` |
| LLM call payload | `agentic_chat_agent.py:28-46` (Strands `OpenAIModel` request format, in the installed package), `litellm_gateway_client.py:43-66,179-189`, `core/converter/litellm_converters.py:80-107`, `core/models/llm_models.py:24-34`, `core/models/model_config.py`, `service/litellm_gateway/litellm_config.yaml`, `tests/unit/core/client/test_litellm_gateway_client.py`, `tests/unit/core/converter/test_litellm_converters.py` |
| MCP tool integration (`get_invoice`) | `mcp_server/bedrock_kb_mcp_server/{server.py, Dockerfile, requirements.txt}`, `k8s/helm/charts/mcp-server/*`, `k8s/helm/values/applications/bedrock-kb-mcp-server-values.yaml`, `deploy/deploy-mcp-server.sh`, `jira_agent/jira_agent.py:37-61` (the only MCP client pattern), `core/converter/mcp_converters.py`, `infrastructure/modules/irsa/retrieval_gateway.tf:64-67` |
| Telemetry and trace propagation | `core/observability/*`, `core/middleware/telemetry_middleware.py`, `agentic_chat/Dockerfile:40` + `requirements.txt:11`, `k8s/helm/charts/otel/{values.yaml, templates/*}`, `infrastructure/modules/irsa/otel_collector.tf`, `labs/module5` (OpenTelemetry lab, per README.md:111), `k8s/helm/charts/agentic-service/templates/deployment.yaml` (no instrumentation annotation) |
