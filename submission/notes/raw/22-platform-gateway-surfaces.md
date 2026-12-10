# 22. agentic-platform gateway surfaces as reusable platform services (Stage 3, input to U3)

Repo: `/Users/sahit2112/physarum_ai/agentic-platform`. `git rev-parse HEAD` returned `d94cc2fe58f530e47a1c51e032fa30f269690198` at the start. Read-only: nothing was run, built, installed or fetched, and no secret values were copied (variable names only). Paths are relative to the repo root; `src/` means `src/agentic_platform/`.

Labels: **V** = VERIFIED (I read the lines). **D** = DOCUMENTED (docs only). **I** = INFERRED (a conclusion from the cited V evidence; the reasoning is named). **U** = UNVERIFIED. "Boundary" means behaviour of a third-party product (LiteLLM, Cognito, Bedrock, AgentCore, Starlette, FastMCP, ALB). It is not in the repo, so it is marked U.

"Machine caller" in the reuse columns means a background coding job: non-interactive, machine-initiated, running Claude Code through the Claude Agent SDK, up to hours long, about 100 model turns per task. Everything in those columns is **I**.

## 1. Scope and files read

**Read in full at this SHA:**
- LiteLLM config and deployment:
  - `src/service/litellm_gateway/{litellm_config.yaml, README.md}`
  - `k8s/helm/charts/litellm/{values.yaml, templates/configmap.yaml, deployment.yaml, ingress.yaml, service.yaml, externalsecrets.yaml}`
  - `infrastructure/modules/litellm/{agent-secret.tf, litellm-secret.tf, main.tf, outputs.tf}`
  - `infrastructure/modules/ecs/litellmconfig.tf`
  - `infrastructure/modules/ecs/ecs-service.tf:80-131` (plus a grep of the rest)
  - `infrastructure/modules/ecs/{autoscaling.tf, variables.tf (grep)}`
  - `infrastructure/modules/cloudfront/{vpc_origins.tf, distribution.tf:28-90}`
  - `infrastructure/stacks/platform-agentcore/main.tf:140-340`
- LLM clients and models:
  - `src/core/client/llm_gateway/{llm_gateway_client.py, litellm_gateway_client.py}`
  - `src/core/models/{llm_models.py, model_config.py, auth_models.py, memory_models.py:138-232, vectordb_models.py, api_models.py:90-102}`
  - `src/core/converter/litellm_converters.py:78-112` (plus a grep)
  - `src/core/converter/mcp_converters.py:1-40` (plus a grep)
- Memory gateway:
  - `src/service/memory_gateway/{server.py, api/*.py, client/memory/memory_client.py, pg_memory_client.py, bedrock_agentcore_memory_client.py}`
  - `alembic/versions/{ceb61c324258_create_memory_tables.py, cf7b9ef1aebd_create_user_table.py}` (upgrade functions)
  - `infrastructure/modules/agentcore-memory/{main.tf, variables.tf}`
- Retrieval gateway:
  - `src/service/retrieval_gateway/{server.py, api/retrieve_controller.py, client/kb_client.py, client/vectorsearch_client.py}`
  - `src/core/client/{memory_gateway/memory_gateway_client.py, retrieval_gateway/retrieval_gateway_client.py}`
- MCP:
  - `src/mcp_server/bedrock_kb_mcp_server/{server.py, Dockerfile:25-39}`
  - `src/mcp_server/code_graph_mcp_server/server.py:1-70, 400-431`
  - `k8s/helm/charts/mcp-server/{values.yaml, templates/deployment.yaml, ingress.yaml, configmap.yaml}`
  - `deploy/deploy-mcp-server.sh`
  - `src/agent/jira_agent/jira_agent.py:1-80`
- Auth and Cognito:
  - `src/core/middleware/{configure_middleware.py, auth/auth_middleware.py:20-133, auth/token_auth_converter.py, auth/token_verifier.py:1-40}`
  - `infrastructure/modules/cognito/{resource_server.tf, user_pool_clients.tf, user_groups.tf, secrets.tf (grep)}`
- Helm values and charts:
  - `k8s/helm/values/applications/{memory-gateway, retrieval-gateway, bedrock-kb-mcp-server}-values.yaml`
  - `k8s/helm/charts/agentic-service/templates/deployment.yaml:20-50`
- Observability:
  - `k8s/helm/charts/otel/templates/{collector-traces.yaml, collector-logs.yaml:39-85, collector-metrics.yaml:20-37}`
- Tests:
  - `tests/unit/service/memory_gateway/api/test_caller_identity.py` and `test_*_controller.py` (grep)
  - `tests/integ/gateways/{retrieval_gateway/test_retrieval_gateway.py:1-40, memory_gateway/test_memory_gateway.py (grep)}`

**Greps run.** All were across `src k8s infrastructure tests` unless noted:
- LiteLLM features: `pass_through|/v1/messages|guardrail|callbacks|rpm|tpm|max_budget|key/generate|team_id|virtual key|litellm_settings|num_retries|fallbacks`
- Usage consumers: `\.usage|Usage\(`
- Caller metadata on LLM calls: `"user":|user=|extra_headers|x-litellm`
- Delegation: `scope|on_behalf|X-User|impersonat|delegat`
- Quotas and tenancy: `quota|tenant|ratelimit|slowapi`
- `registry|discover|list_tools`
- `llm-gateway|LLM_GATEWAY_ENDPOINT`
- `KNOWLEDGE_BASE_ID|knowledge-layer-config`
- `expir|ttl|retention`
- `HorizontalPodAutoscaler|PodDisruptionBudget`
- Observability wiring: `opentelemetry-instrument|OTEL_`
- Client callers: `MemoryGatewayClient|RetrievalGatewayClient`

**Prior notes relied on and re-verified here:** `raw/02` §3.6-3.11, `raw/14` F6-F8, F13 and §4.

**Not read:** Starlette, LiteLLM, FastMCP, Strands and bedrock-agentcore library source. None of them is installed for this repo, so their behaviour is a boundary (U).

---

## 2. Capabilities

### 2.1 LLM gateway (LiteLLM proxy)

**Three configs, three different contents:**

| Item | Local `src/service/litellm_gateway/litellm_config.yaml` | EKS `k8s/helm/charts/litellm/templates/configmap.yaml` | ECS `infrastructure/modules/ecs/litellmconfig.tf` (AgentCore stack) |
|---|---|---|---|
| Used by | `docker-compose.yaml:47-58` | `deploy/deploy-litellm.sh` (Helm) | `platform-agentcore/main.tf:175-213` → S3 object (`litellmconfig.tf:105-111`) |
| Model names | 13 entries (1-55), including `anthropic.claude-sonnet-4-20250514-v1:0`, `anthropic.claude-sonnet-4-5-…`, `anthropic.claude-haiku-4-5-…`. These are `bedrock/converse/us.*` with `api_key: os.environ/AWS_BEARER_TOKEN_BEDROCK` (5,10,15). | 12 entries (10-57). Uses `us.anthropic.claude-sonnet-4-5…`, `us.anthropic.claude-haiku-4-5…`, mostly `bedrock/` (invoke) rather than converse. **No `anthropic.claude-sonnet-4-20250514-v1:0`.** | 9 entries (49-84). **Has `anthropic.claude-sonnet-4-20250514-v1:0`** (50). No 4.5 models. |
| `general_settings` | `ui: true`, `master_key: os.environ/LITELLM_MASTER_KEY` (57-59) | Same, plus `health_check_details: false`, `disable_spend_logs: true`, `public_routes: [/health, /health/livenessz, /health/readiness]` (59-66) | Same as EKS (86-91) |
| `router_settings` | Redis host, password, port literals (61-64) | Redis from env (73-76) | Redis from env (97-100) |
| Other | none | `health_check: enable_health_check: true, interval 30` (69-71) | Same (93-95). Container env adds `LITELLM_CACHE=True`, `LITELLM_CACHE_TYPE=redis`, `LITELLM_MAX_BUDGET=100`, `LITELLM_BUDGET_DURATION=1h`, `LITELLM_SET_VERBOSE=True` (`ecs-service.tf:95-118`) |

All rows above are **V**.

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| No virtual-key, team, user, budget, rpm/tpm, callback, guardrail, fallback, retry or pass-through settings in any LiteLLM config | grep (§1) returned no hits in config files. `guardrail` hits are retrieval-only (`kb_client.py:64,101`). | n/a | None configured | V (absence) |
| Spend logs are disabled on EKS and ECS but not locally | `configmap.yaml:64`; `litellmconfig.tf:90`; absent from local yaml | `disable_spend_logs` | — | V |
| ECS sets budget env vars `LITELLM_MAX_BUDGET=100`, `LITELLM_BUDGET_DURATION=1h` | `ecs-service.tf:111-118` | env | Whether this LiteLLM image honours these env names, and at what scope (global or per key), is not shown in the repo | V (env set). Effect U (boundary). |
| No `database_url` or `store_model_in_db` in `general_settings`. The DB comes from env `DATABASE_URL`. | `litellm-secret.tf:38` (`DATABASE_URL` key in the LiteLLM secret); `deployment.yaml:70-74` (`envFrom` `litellm-secret`); `ecs-service.tf:139-140` | n/a | An init container creates `litellm_db` and user `litellm` (`deployment.yaml:21-63`) | V |
| The proxy needs Postgres and Redis | `litellm-secret.tf:37-44`; `configmap.yaml:73-76` | n/a | — | V |
| Proxy image is unpinned: `ghcr.io/berriai/litellm:main-latest`, `pullPolicy: Always` | `values.yaml:12-15`; `ecs-service.tf:66`; `docker-compose.yaml:48` | n/a | — | V. `uv.lock` pins the LiteLLM *SDK*, not the proxy image. |
| Anthropic-native `/v1/messages` or Bedrock pass-through route | grep `/v1/messages\|pass_through` found nothing | n/a | Not configured. Whether the unpinned image serves `/v1/messages` by default is a LiteLLM built-in. | V (absence in config). Built-in U (boundary). |
| The client uses only the OpenAI-compatible `/v1/chat/completions` (sync, sync-stream, async-stream) and `/v1/embeddings` | `litellm_gateway_client.py:51-55, 77-82, 116-121, 157-161` | `LiteLLMGatewayClient.*` | — | V |
| Frameworks get `base_url=<endpoint>/v1` plus the key | `litellm_gateway_client.py:179-189`; `llm_models.py:32-34` | `get_client`, `LiteLLMClientInfo` | Used by agentic_chat and agentic_rag (`agentic_chat_agent.py:28`, `agentic_rag_agent.py:28`) | V |
| Auth header is always `Bearer <LITELLM_KEY>`. The context token is not used. | `litellm_gateway_client.py:18, 31, 33-41` | `_get_headers` | The comment at 35 says it tries the context token first, but the code does not. `get_auth_token` is imported (11) but unused. | V |
| `LITELLM_KEY` equals the master key | `agent-secret.tf:17-19` vs `litellm-secret.tf:9-12, 30` (both `"sk-${random_string.litellm_master_key_suffix.result}"`) | n/a | One key for every agent, both gateways and the MCP chart (`charts/mcp-server/templates/externalsecrets.yaml:17-20`). The comment at `agent-secret.tf:1-3` says to add a secret per agent "to throttle them individually". | V |
| No per-caller key resources exist | grep `key/generate\|virtual` returned nothing; only one `agent_secret` resource | n/a | — | V |
| Request payload carries no user or agent attribution | `litellm_converters.py:88-92` (`model`, `messages`, `**hyperparams`, optional `tools`/`tool_choice`); grep `"user":\|extra_headers` found nothing | `convert_llm_request` | A `user` field is sent only if a caller places one in `hyperparams`. The memory gateway uses `BasePrompt.hyperparams` defaults `{temperature: 0.5, maxTokens: 1000}` (`core/models/prompt_models.py:13-16`), so no `user` field. | V |
| Usage is parsed but never consumed | `llm_models.py:10-20`; `litellm_converters.py:140-146, 237-244`; grep `\.usage` outside converters found nothing | `Usage` | Tokens are returned in `LLMResponse.usage`, then dropped | V |
| No timeout on the sync calls; the async stream uses the httpx default | `litellm_gateway_client.py:51-55, 157-161` (no `timeout=`); `115` (`httpx.AsyncClient()` with no timeout) | `chat_invoke`, `embed_invoke` | The `requests` default is no timeout (I, library). The httpx default (U, library). The Strands agent sets `timeout: 30` (`agentic_chat_agent.py:39`, raw/14 F13). | V / I |
| Errors raise a bare `Exception` carrying status and body. There is no retry. | `litellm_gateway_client.py:58-60, 85-87, 124-127, 164-166` | — | — | V |
| Bedrock credentials live only on the proxy | EKS: `irsa/litellm.tf:11-13, 26-28` (InvokeModel and stream; list/get FM). Local: `AWS_BEARER_TOKEN_BEDROCK`. ECS: task role (not read). | — | — | V (EKS, local) |
| Exposure on EKS | `charts/litellm/templates/ingress.yaml:11-35` (internal ALB, HTTP:80, path `/api/litellm`, group `platform`); `service.yaml` ClusterIP :80→4000; `SERVER_ROOT_PATH=/api/litellm` (`deployment.yaml:77-79`) | — | — | V |
| Exposure on the AgentCore/ECS stack | `ecs/alb.tf:12` (`internal = true`); `platform-agentcore/main.tf:280-299` (`vpc_origin_arns = [module.ecs_litellm.load_balancer_arn]`); `cloudfront/distribution.tf:70-84` (`/api/*` → VPC origin, all methods, caching disabled, HTTPS) | — | I: LiteLLM is reachable from the internet over CloudFront HTTPS at `/api/*`, protected only by the master key | V (config). The reachability is I. |
| EKS can also put CloudFront in front of the shared `platform` ALB, but only if `alb_arn` is set | `platform-eks/variables.tf:236-240` (default null); `main.tf:358` | — | — | V |
| Scaling | EKS: `replicaCount: 1` (`values.yaml:9`); no HPA (grep found nothing); memory limit 1Gi (`values.yaml:26-31`). ECS: `desired_count` default 1, autoscaling 1-3 on CPU 70% / memory 80% (`ecs/variables.tf:104-125`; `autoscaling.tf:3-47`). | — | — | V |
| Every helm upgrade rolls the pod | `deployment.yaml:17-18` (`timestamp: now`) | — | I: in-flight streams are cut on each LiteLLM redeploy | V / I |
| Tests | `tests/unit/core/client/test_litellm_gateway_client.py`. raw/14 F13 found that 4 assertions contradict the code (they expect JWT forwarding and `LITELLM_MASTER_KEY`). | — | Not run | V (raw/14) |

**Reuse constraints (LLM gateway):**

| Constraint | Evidence | Impact on a machine-initiated, long-running caller (I) |
|---|---|---|
| Only an OpenAI-compatible surface is configured; no Anthropic Messages route or Bedrock pass-through | config table above | Claude Code / Agent SDK speaks Anthropic Messages or calls Bedrock directly (boundary). Pointing it at this proxy needs a LiteLLM `/v1/messages` capability that the repo neither configures nor pins (image `main-latest`), or a translation layer. Not provable from the repo. |
| The only credential is the master key | `agent-secret.tf:19` = `litellm-secret.tf:30` | A coding fleet would receive admin credentials on the proxy (master-key semantics are boundary). No isolation from chat agents, and no revocation per job. |
| No per-caller attribution or quota; spend logs off; `usage` dropped | config table; `disable_spend_logs: true`; `Usage` unused | Fleet cost cannot be separated from chat cost. One runaway job (about 100 turns, large contexts) shares the same Bedrock quota as chat with nothing to throttle it. |
| Model-alias drift across the three configs | config table | The coding agent's model names would have to be added to the Helm ConfigMap and the ECS tf, and kept in sync with local. The EKS chart already lacks agentic_chat's alias (raw/14 F13). |
| Single replica, no HPA on EKS; pod rolls on every upgrade | `values.yaml:9`; `deployment.yaml:17-18` | Hours-long jobs see proxy restarts and a single point of failure. Each turn is a separate HTTP call, so retry is per turn, but streams in flight are lost. |
| No server-side request-timeout config; client-side 30 s in Strands | `agentic_chat_agent.py:39` | Long Claude turns with large outputs can exceed 30 s. The coding agent would need its own client timeout, and the ALB idle timeout is not set in the repo (boundary default). |
| Region: model ids use `us.` inference profiles | all three configs | US geography only, as configured |

### 2.2 Memory gateway

**API contract** (all **V**; `src/service/memory_gateway/server.py:19-53`, prefix `/api/memory-gateway`, uvicorn on 8080 per `Dockerfile:39`):

| Route | Request model (fields) | Response | Controller |
|---|---|---|---|
| `POST /get-session-context` | `GetSessionContextRequest{user_id?: str, session_id?: str}` (`memory_models.py:191-193`) | `{results: [SessionContext]}` | `get_session_controller.py:10-13` |
| `POST /upsert-session-context` | `UpsertSessionContextRequest{session_context: SessionContext}` (198-199) | `{session_context}` | `upsert_session_controller.py:12-20` |
| `POST /get-memories` | `GetMemoriesRequest{user_id?, session_id?, agent_id?, embedding?: List[float], limit: int = 2}`. The validator on `agent_id` requires `session_id` or `user_id` (204-218). | `{memories: [Memory]}` | `get_memory_controller.py:10-13` |
| `POST /create-memory` | `CreateMemoryRequest{session_id: str, user_id: str, agent_id: str, session_context}`. All are **required** (223-227). | `{memory: Memory}` | `create_memory_controller.py:10-15` |
| `GET /health` | n/a | `{"status":"healthy"}` | `server.py:44-49` |

Related models:
- `SessionContext` = `{session_id: str (default uuid4), user_id?, agent_id?, messages: [Message], system_prompt?, session_metadata?: dict}` (`memory_models.py:155-163`). There is no timestamp field.
- `Memory` = `{memory_id, session_id, user_id, agent_id, content, embedding_model, created_at, updated_at, embedding?, similarity}` (178-188).

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Every route is scoped to the JWT user. The body's `user_id` is overwritten. | `api/*_controller.py` (above lines); `caller_identity.py:7-21` | `get_caller_user_id` | Returns `auth.user.user_id`. Raises 403 when there is no auth, `type != "user"`, the user is None, or `user_id` is empty. | V. Tests: `test_caller_identity.py:8-32` (including `test_service_auth_is_forbidden`) and `test_*_controller.py` `test_service_auth_is_forbidden` (e.g. `test_create_memory_controller.py:69-73`). |
| An M2M/service token gets 403 on every memory route | same | — | No service-identity or on-behalf-of path | V |
| `agent_id` is free-form and never enforced | controllers set only `user_id` | — | PG get-memories filters on it if supplied (`pg_memory_client.py:183-192`). A non-UUID string is mapped with `uuid5(NAMESPACE_DNS, s)` (186-191, 290-296). | V |
| `session_id` must be a UUID on PG | `alembic/.../ceb61c324258…:31,48` (`session_id UUID PRIMARY KEY`; `memory.session_id UUID`); `pg_memory_client.py:48,61` | — | I: a non-UUID key such as a repo name fails at the DB (Postgres type error, so a 500) | V (schema). The failure is I. |
| PG owner guard on upsert | `pg_memory_client.py:134-153` | `upsert_session_context` | `ON CONFLICT … WHERE user_id = caller`. Zero rows gives `PermissionError`, which the controller turns into 403. | V |
| Upsert replaces the whole `messages` JSONB array | `pg_memory_client.py:126-142` | — | No append and no versioning | V |
| `get_session_context` has no limit or pagination | `memory_models.py:191-193` (no `limit`); `pg_memory_client.py:101` (`hasattr(request,'limit')` is always False) | — | Returns all of the caller's sessions, newest first | V |
| `get_memories` (PG): similarity only if the **caller supplies an embedding vector**. Otherwise newest first. Default limit 2. | `pg_memory_client.py:165-209`; `memory_models.py:209` | `get_memories` | `1 - (embedding <=> :embedding)` cosine. The server does not embed query text. | V |
| No vector index; no TTL or retention in the PG schema | alembic upgrade: btree indexes only on user_id, agent_id, session_id, type, created_at; grep `expir\|ttl\|retention` in service/core returned nothing | — | — | V |
| `create_memory` (PG) calls LiteLLM twice: once to summarise with `HAIKU_LITELLM_MODEL_ID` (default `BasePrompt.model_id`, `prompt_models.py:12`) and once to embed with Titan v2 (`EMBEDDING_MODEL`, 35). It stores the raw messages JSON as `content`. | `pg_memory_client.py:250-305` | `create_memory` | The LLM key is the static `LITELLM_KEY`. `memory-gateway-values.yaml:59-60` wires the agent secret. | V |
| EKS LiteLLM has no `anthropic.claude-haiku-4-5-…` alias (it has `us.anthropic.claude-haiku-4-5-…`) | `model_config.py:14` vs `configmap.yaml:15` | — | I: PG `create_memory` would fail on EKS (moot by default: EKS uses AgentCore) | V / I |
| Provider switch | `memory_client.py:16-24`; `memory-gateway-values.yaml:54-55` | `_get_provider` | EKS default `bedrock_agentcore`. Unset gives `ValueError`. | V |
| AgentCore provider: `actor_id = user_id`; reads need `session_id` (else `[]`); `get_memories` ignores `embedding` (it lists events, `max_results=limit`); text only (`msg.text`, so tool calls and tool results are dropped); read errors are swallowed and return `[]` | `bedrock_agentcore_memory_client.py:67-72, 109-111, 128-131, 154-168, 199-201`; `memory_models.py:141-148` (`text` joins text blocks only) | — | — | V |
| AgentCore memory resource: env `BEDROCK_AGENTCORE_MEMORY_ID`, else the first listed, else create `AgenticPlatformMemory` | `bedrock_agentcore_memory_client.py:40-58` | `_get_memory_id` | No K8s values set `BEDROCK_AGENTCORE_MEMORY_ID` (grep) | V |
| AgentCore event expiry, Terraform path only: `event_expiry_duration = var.expiration_duration` (default 7) | `modules/agentcore-memory/main.tf:6-9`; `variables.tf:8-11`; used by `stacks/agentcore-runtime/main.tf:35-39` (one per agent) | — | Unit is boundary (U). The EKS auto-created resource uses SDK defaults (U). | V / U |
| The client exists but has zero callers. Timeout 7 s. Forwards the contextvar JWT or no header. | `memory_gateway_client.py:14-77`; grep found no callers | `MemoryGatewayClient` | — | V |
| Routes are `async def` calling sync DB/boto3/HTTP code | `server.py:24-42`; `pg_memory_client.py:105,129`; `pg_memory_client.py:263,283` | — | I: each call blocks the event loop. One worker, 1 replica (`memory-gateway-values.yaml:9`; `Dockerfile:39`). | V / I |
| DB pool 10 + 15 overflow, IAM token refresh 290 s, connect timeout 10 s | `core/db/postgres.py:56-59, 91, 120-122` | `PostgresDB` | — | V |

**Reuse constraints (memory gateway):**

| Constraint | Evidence | Impact on a machine-initiated, long-running caller (I) |
|---|---|---|
| User-only identity; M2M gets 403; no on-behalf-of mechanism | `caller_identity.py:16-20`; tests | A background job holding a service token cannot read or write memory at all. Using it would require forwarding a user's access token. The web-client access-token validity is not set in the repo (Cognito default, boundary), so a job lasting hours would outlive a forwarded user token. |
| Memory can only be keyed by user | controllers overwrite `user_id`; `agent_id` is free-form | No repository- or task-scoped memory shared across users. "What we learned about repo X" cannot be stored under the repo without a code change. |
| PG `session_id` must be a UUID | alembic `session_id UUID` | Task ids must be UUIDs, or be mapped to them. |
| Whole-array upsert, no limit or pagination, single replica, 7 s client timeout | `pg_memory_client.py:126-142`; `memory_gateway_client.py:15` | A 100-turn transcript with tool output is re-sent in full on every upsert. Large payloads against a 7 s timeout and one blocking worker is a latency and size risk. No request-size limit was found (grep). |
| The EKS default backend drops tool calls/results and timestamps, and swallows read errors | `bedrock_agentcore_memory_client.py:93-96, 109-111, 130` | A coding transcript is mostly tool use, and most of it would be lost. A failed read looks like "no memory" (fail-open on read). |
| No semantic recall on the EKS default backend; on PG the caller must embed | `bedrock_agentcore_memory_client.py:161-168`; `pg_memory_client.py:165-173` | The coding agent would need its own embedding call via LiteLLM (Titan) to use recall. |

### 2.3 Retrieval gateway

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Route: `POST /retrieve` (prefix `/api/retrieval-gateway`), plus `GET /health` | `retrieval_gateway/server.py:7-23` | `retrieve` | — | V |
| Request `RetrieveRequest{vectorsearch_request: VectorSearchRequest}`; response `RetrieveResponse{vectorsearch_results: VectorSearchResponse}` | `api_models.py:96-102` | — | — | V |
| `VectorSearchRequest{query: str, filters?: [FilterCondition{field, operator, value}], limit: int=10, search_type?: str}`, `extra="allow"` | `vectordb_models.py:4-17` | — | — | V |
| `VectorSearchResponse{results: [VectorSearchResult{text, score, metadata, source_location?, content_type?}], guardrail_action?}` | `vectordb_models.py:19-30` | — | — | V |
| The controller passes straight through with no auth context read | `retrieve_controller.py:7-11` | `RetrieveController.retrieve` | Any valid JWT, user or M2M, is accepted (the middleware only authenticates) | V |
| Single KB from env `KNOWLEDGE_BASE_ID`. The boto3 region is **hard-coded `us-west-2`**. | `kb_client.py:11, 14` | module globals | — | V |
| Pagination up to `limit`; page size `min(limit, 20)`; filters map to Bedrock operators (`andAll` for several); `search_type` → `overrideSearchType`; guardrail is a TODO | `kb_client.py:20-65, 67-108, 110-145` | `BedrockKnowledgeBaseClient` | — | V |
| No tenancy filter is injected server-side; filters are caller-supplied | `kb_client.py:84-88` | — | — | V |
| EKS gets no `KNOWLEDGE_BASE_ID` | `agentic-service/templates/deployment.yaml:27-33` (`envFrom`: agent-secret, `<app>-config`, `agentic-platform-config` only); `platform-eks/main.tf:410` (KB id commented out); `retrieval-gateway-values.yaml` has no `configDefaults` and no `additionalConfigMaps`. `knowledge-layer-config` is loaded only by the MCP chart (`bedrock-kb-mcp-server-values.yaml:48-49`). | — | I: on EKS, `knowledgeBaseId=None` and the call fails (boto3 validation, boundary) | V / I |
| The client and server payloads do not match | `retrieval_gateway_client.py:23-32` (posts a bare `VectorSearchRequest`, parses `VectorSearchResponse`) vs the server's wrapped models | `RetrievalGatewayClient.retrieve` | The only importer is `tool/retrieval/retrieval_tool.py:17`, which calls a non-existent `.search` | V |
| Tests | `tests/unit/service/retrieval_gateway/{api/test_retrieve_controller.py, client/test_kb_client.py, client/test_vectorsearch_client.py}`; `tests/integ/gateways/retrieval_gateway/test_retrieval_gateway.py` (controller with mocks) | — | Not run. No HTTP-level or auth test. | V |

**Reuse constraints (retrieval gateway):**

| Constraint | Evidence | Impact on a machine-initiated, long-running caller (I) |
|---|---|---|
| Accepts M2M tokens; no per-caller authorization | `retrieve_controller.py:7-11` | Easiest gateway for a machine caller to use, but every caller sees the whole KB. |
| One KB, one hard-coded region, KB id not wired on EKS | `kb_client.py:11,14`; deployment envFrom | Cannot serve per-repository indexes without a code change. It does not work on EKS as deployed. |
| The shipped client is broken | client/server mismatch | A coding agent would need to write its own HTTP client or MCP tool. |
| A natural-language KB over S3 documents (`kb_client.py:154-158` handles text, binary and row content) | — | Not a code index. Usefulness for code tasks is limited to docs and runbooks. |

### 2.4 Tool servers (MCP)

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Runtime MCP server: `bedrock_kb_mcp_server`, one tool `query_knowledge_base(query: str) -> str` | `bedrock_kb_mcp_server/server.py:41-94` | `_register_tools` | Bedrock KB `retrieve`, `numberOfResults: 5`. Returns joined text. **Errors are returned as strings** (92-94). | V |
| Region from `AWS_REGION`, default `us-east-1`; `KNOWLEDGE_BASE_ID` required at import | `server.py:28-34` | `__init__` | Note the different region default from the retrieval gateway (`us-west-2`) | V |
| No auth on the server | `server.py:1-114` (no middleware or token check). `starlette` `Request`/`Response` are imported (8-9) but no custom route is defined. | — | — | V |
| Transport defaults to stdio; the container CMD passes no argument | `server.py:110-114`; `Dockerfile:39` | `__main__` | — | V |
| The Helm chart has `mcp.protocol: "http"`, but no template reads it, and the deployment sets no `args`/`command` | `charts/mcp-server/values.yaml:74-76`; grep `protocol` in templates hit only ingress/service annotations; `deployment.yaml:23-65` | — | I: the pod runs stdio, so nothing listens on 8080, and liveness/readiness `/health:8080` (`deployment.yaml:50-63`) would fail. There is also no `/health` route in the server. | V / I |
| Ingress: internal ALB, HTTP:80, `/api/bedrock-kb-mcp-server`, group `platform` | `charts/mcp-server/templates/ingress.yaml:10-31`; values `path` | — | Unauthenticated if it were reachable | V |
| IRSA: shares `retrieval-gateway-role` | `bedrock-kb-mcp-server-values.yaml:34-39`; `irsa/retrieval_gateway.tf:64-67` | — | — | V |
| The chart's defaults point `LLM_GATEWAY_ENDPOINT` at `http://llm-gateway.default.svc…`, a service that does not exist (the LiteLLM service is `litellm`) | `charts/mcp-server/values.yaml:68-71`; `charts/agentic-service/values.yaml:66`; only consumer `bedrock_gateway_client.py:16` (dead) | — | — | V |
| No registry or discovery mechanism | grep `registry\|discover\|list_tools` found only `jira_agent.py:55,81` (`list_tools_sync`) and AgentCore JWT `discovery_url` | — | Tools are wired per agent in code | V |
| The only MCP client is jira_agent over a **stdio subprocess** inside the agent container, with all of `os.environ` passed | `jira_agent.py:37-47, 54-61` | `MCPClient(stdio_client(...))` | — | V |
| `core/converter/mcp_converters.py` has no importers | grep in `src tests` found nothing | `MCPRequest`, `agent_request_to_mcp` | Dead code | V |
| `code_graph_mcp_server` is a developer tool: local code-graph queries over stdio, set up into a Kiro IDE config | `code_graph_mcp_server/server.py:1-40, 430-431`; `setup.sh:65-88` | `CodeGraphMCPServer` | Not in any Helm values or deploy script (grep) | V |
| Deploy: `deploy/deploy-mcp-server.sh:39-40` (`helm upgrade --install <name> ./k8s/helm/charts/mcp-server -f <name>-values.yaml`); `Makefile:126-131` | — | — | — | V |
| Tests for MCP servers | `find tests -path '*mcp*'` returned nothing | — | None | V |

**Reuse constraints (MCP):**

| Constraint | Evidence | Impact on a machine-initiated, long-running caller (I) |
|---|---|---|
| No network MCP server actually runs as deployed (stdio CMD) | `server.py:112`; `Dockerfile:39`; chart has no args | Nothing shared exists today. The only working pattern is the agent spawning the server as a subprocess, which Claude Code can also do. That is per-process, not a shared service. |
| No auth, no caller identity, no registry | `server.py`; grep | If exposed over HTTP, any network peer could call the tools with the retrieval role's KB permissions. There is no way to restrict which tools a coding fleet may use. |
| Errors are returned as tool text | `server.py:92-94` | A failure looks like an answer to the model. A long unattended job has no way to tell. |

### 2.5 Identity and service-to-service auth

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Identity model: `AgenticPlatformAuth{type: "service"\|"user"\|"api_key", service?: ServiceAuth, user?: UserAuth}` | `auth_models.py:25-38` | — | `ServiceAuth{service_id, name, namespace?, groups, provider, metadata}` (5-12); `UserAuth{user_id, username?, email?, groups, provider, metadata}` (15-22). `api_key` is never produced (grep of the converter). | V |
| Classification is by `client_id` claim. The M2M client maps to service auth, with `service_id` = header `X-Service-ID`, else `client_id`. The user client maps to user auth with `user_id = sub`. Anything else returns `None`. | `token_auth_converter.py:6-7, 31-53` | `convert_token` | `X-Service-ID` is a caller-controlled, unsigned header (32-34) | V |
| A `None` result reaches `auth_result.type`, likely giving a 500 | `auth_middleware.py:66, 76` | `store_auth_result` | — | I (raw/14 F6) |
| Verification: Cognito JWKS, RS256, `verify_aud=False`, no `iss` or `token_use` check | `token_verifier.py:25-39` | `validate_token` | — | V |
| **No scope enforcement anywhere** | grep `scope` in core/service found only path-scope and the scoping comments | — | The Cognito `read`/`write`/`admin` scopes exist but are never checked | V |
| Resource server scopes `read`, `write`, `admin` | `cognito/resource_server.tf:6-25` | — | — | V |
| M2M client: `client_credentials`, scopes `read` and `write` only, access token validity 1440 min (24 h) | `user_pool_clients.tf:26-52` | `m2m_client` | **One** M2M client for the whole platform. No per-service clients. | V |
| Web (user) client: SRP/password/refresh flows, OAuth `code`/`implicit`, scopes `email openid profile`; no access-token validity set | `user_pool_clients.tf:6-23` | `web_client` | Lifetime is the Cognito default (boundary, U) | V / U |
| M2M credentials are stored in Secrets Manager `…m2mcreds-…` (`client_id`, `client_secret`, `token_url`, scopes) | `cognito/secrets.tf:6-26` | — | Readable by the bastion and one IRSA path (`platform-eks/main.tf:239, 307`). No service code fetches it (grep `client_credentials` found only `labs/module5/notebooks/2_llm_gateway.ipynb:573`). | V |
| User groups `super_admin`, `platform_admin`, `platform_user` | `user_groups.tf:6-25` | — | Parsed from the `groups` claim (`token_auth_converter.py:23`); never enforced. I (Cognito naming): groups arrive as `cognito:groups`, so the list is likely empty. | V / I |
| No on-behalf-of mechanism. A service token carries no user. Nothing reads an end-user header. | grep `on_behalf\|X-User\|impersonat\|delegat` found nothing; `convert_m2m_token` | — | — | V |
| Bypass modes: `ENVIRONMENT=local` injects mock user `test-user-123`; `ENVIRONMENT=agentcore` mounts no auth | `auth_middleware.py:104-121`; `configure_middleware.py:29-30` | — | — | V |

**How a non-interactive machine caller would authenticate today (I, from the rows above):**

| Gateway | Credential it would need | Accepts service identity? |
|---|---|---|
| LiteLLM | Static `LITELLM_KEY`, which is the master key. Cognito is not involved. | Yes, as the master key. There is no identity. |
| Memory gateway | Cognito **user** access token | **No** (403) |
| Retrieval gateway | Any Cognito access token from the two configured clients; M2M via `client_credentials` | Yes. It authenticates only and does not authorise. |
| KB MCP server | None (stdio subprocess, or unauthenticated HTTP if it were fixed) | n/a |

### 2.6 Cost and usage tracking

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| LiteLLM spend logs disabled on EKS and ECS | `configmap.yaml:64`; `litellmconfig.tf:90` | — | — | V |
| No key, team or user entities exist to attribute to | §2.1 grep | — | — | V |
| `LLMResponse.usage` (prompt/completion/total tokens) is filled but never read | `llm_models.py:10-20`; grep | — | — | V |
| Strands paths drop `metadata` events, which carry usage | `strands_converter.py:89-163` (raw/02 §3.9) | — | — | V (raw/02) |
| No usage table. `platform_user(user_id, organization_id, …)` exists in alembic but is unused in `src/`. | `cf7b9ef1aebd_create_user_table.py` upgrade; grep `platform_user` in src (raw/02 §3.11) | — | — | V |
| No OTel metrics are emitted for tokens or cost | `otel_provider.py` defines only `get_meter` (118); the facade is broken (`observability_facade.py:27-30` calls public `setup_*` that do not exist); no instrumentation in images (grep `opentelemetry-instrument\|OTEL_` found only `irsa/outputs.tf:55`) | — | — | V |
| ECS `LITELLM_MAX_BUDGET=100`/`1h` is the only budget-like setting | `ecs-service.tf:111-118` | — | Effect is boundary (U). Not per caller (I, nothing to attach it to). | V / U |

**Reuse constraint:** today there is no mechanism, on either the chat side or the platform side, that could attribute spend to a coding job, a repository or a user. Sharing the proxy would merge fleet spend into one unlabelled total (I).

### 2.7 Observability

| Claim | Path:lines | Symbol | What the code does | Label |
|---|---|---|---|---|
| Gateways emit only stdlib logs and `print` | `retrieve_controller.py:10`; `kb_client.py:42-59` (print); `pg_memory_client.py:82,127,213` (log/print, including full request bodies and messages) | — | — | V |
| Log collector: DaemonSet `filelog` on `/var/log/pods/*/*/*.log` → CloudWatch `/aws/containerinsights/<cluster>/application` | `collector-logs.yaml:39-84` | — | — | V |
| Trace collector: OTLP 4317/4318 plus awsxray → X-Ray; metrics: OTLP → EMF | `collector-traces.yaml`; `collector-metrics.yaml:20-37` | — | No app emits OTLP (§2.6) | V |
| No trace propagation | `memory_gateway_client.py:24-29`, `retrieval_gateway_client.py:15-20`, `litellm_gateway_client.py:33-41` set only `Authorization`/`Content-Type` | — | — | V |
| No correlation id | grep `request_id\|correlation` (raw/02 §3.10) | — | — | V (raw/02) |
| `LITELLM_SET_VERBOSE=True` on ECS | `ecs-service.tf:103-106` | — | I: prompt content may be logged (boundary) | V / U |

**Reuse constraint (I):** a job's 100 turns could not be stitched into one trace across agent → LiteLLM → Bedrock. The only correlation available is pod logs, and memory-gateway logs contain message bodies.

### 2.8 Tenancy

| Claim | Path:lines | Label |
|---|---|---|
| No tenant, org or team concept in `src/`, `k8s/` or `infrastructure/` | grep `quota\|tenant\|ratelimit\|slowapi` returned no hits; the only `organization_id` is in alembic `platform_user` (unused) | V |
| Everything runs in namespace `default` | all values files `namespace: "default"`; `kubernetes/configmap.tf:6` comment ("all run in the same namespace for easy discoverability") | V |
| No per-caller rate limits or quotas at any gateway | grep (above); no LiteLLM rpm/tpm | V |
| The only data partition is memory by JWT `sub` | `caller_identity.py`; `pg_memory_client.py:146` | V |
| Agent IRSA trust is wildcarded to `default:*agent-sa` | `irsa/agent.tf:17-20` (raw/14 F14) | V (raw/14) |

### 2.9 Deployment and ops characteristics

| Item | Value | Evidence | Label |
|---|---|---|---|
| Replicas | 1 each: LiteLLM, memory, retrieval, KB MCP. No HPA or PDB in `k8s/`. | `values.yaml:9` (litellm); `memory-gateway-values.yaml:9`; `retrieval-gateway-values.yaml:9`; `bedrock-kb-mcp-server-values.yaml:4`; grep | V |
| ECS LiteLLM autoscaling | 1-3 tasks, CPU 70% / memory 80% | `ecs/variables.tf:104-125`; `autoscaling.tf` | V |
| Resources | LiteLLM 100m CPU / 512Mi request, 1Gi limit. Gateways and MCP 100m / 256Mi, 512Mi limit. | values files | V |
| Uvicorn workers | Single process (no `--workers`) | `memory_gateway/Dockerfile:39`; `retrieval_gateway/Dockerfile:39` | V |
| Rollout | `timestamp: now` annotation rolls pods on every helm upgrade (litellm, agentic-service, mcp-server charts) | `litellm/deployment.yaml:17-18`; `agentic-service/deployment.yaml:18`; `mcp-server/deployment.yaml:19-20` | V |
| Ingress | One internal ALB group `platform`, HTTP:80 only, TLS lines commented out. CloudFront `/api/*` sits in front only on the AgentCore stack (always) or on EKS if `alb_arn` is set. | ingress templates; `cloudfront/distribution.tf:70-84` | V |
| Client timeouts | Memory and retrieval clients 7 s; Strands → LiteLLM 30 s; LiteLLM sync client none; DB connect 10 s | `memory_gateway_client.py:15`; `retrieval_gateway_client.py:6`; `agentic_chat_agent.py:39`; `litellm_gateway_client.py:51-55`; `postgres.py:91` | V |
| Region assumptions | KB gateway `us-west-2` hard-coded; KB MCP `AWS_REGION` default `us-east-1`; LiteLLM models `us.*` profiles; JWKS from `AWS_DEFAULT_REGION` | `kb_client.py:14`; MCP `server.py:33`; configs; `token_verifier.py:10,25` | V |
| Fail-open vs fail-closed | Memory auth fails closed (403). AgentCore memory reads fail open (empty). MCP errors fail open (error as text). LiteLLM client fails closed (raises). Retrieval gateway fails closed (boto3 raises, unhandled). | `caller_identity.py:16-20`; `bedrock_agentcore_memory_client.py:109-111,199-201`; MCP `server.py:92-94`; `litellm_gateway_client.py:58-60` | V |
| Image tags | `latest` / `main-latest`, `pullPolicy: Always` | values files | V |

---

## 3. Summary matrix

| Gateway | API contract | Auth accepted | Identity semantics | Per-caller attribution / quota | Ready for non-chat callers? |
|---|---|---|---|---|---|
| LLM (LiteLLM) | OpenAI `/v1/chat/completions`, `/v1/embeddings` (client). No Anthropic `/v1/messages` or Bedrock pass-through configured. | Static bearer = **master key** (one for all) | None. The proxy cannot tell callers apart. | None: spend logs off, no virtual keys, `usage` dropped, no rpm/tpm | **Partly.** Any process holding the key can call it. But Claude Code needs an Anthropic/Bedrock-shaped API (not configured), and sharing means admin credentials, no isolation and no cost split. |
| Memory | 4 POST routes, `SessionContext` / `Memory` models | Cognito JWT, **user only** | `user_id = sub`, enforced. `agent_id` free-form. PG `session_id` must be a UUID. | Partition by user only; no quota | **No.** M2M gets 403; no on-behalf-of; no repo/task keying; the EKS backend drops tool calls; 7 s client timeout with whole-transcript upserts. |
| Retrieval | `POST /retrieve` `{vectorsearch_request}` → `{vectorsearch_results}` | Any Cognito JWT (user or M2M) | Authenticated, not authorised | None | **Partly.** Accepts M2M. But single KB, hard-coded region, KB id not wired on EKS, shipped client broken. |
| Tool servers (MCP) | One tool `query_knowledge_base(query)` | None | None | None | **No** as a shared service. Stdio-only CMD, no auth, no registry. Usable only as a subprocess per agent. |
| Identity layer | Cognito JWKS middleware in each FastAPI service | One user client, one M2M client | `type=user\|service`; `X-Service-ID` unsigned override; scopes and groups not enforced | n/a | **Partly.** M2M tokens (24 h) exist, but only the retrieval gateway honours them, and nothing carries an end user alongside a service. |
| Cost / observability | Collectors exist; apps emit no OTLP | n/a | n/a | No usage store | **No** |

## 4. Doc-vs-code conflicts

| Doc claim | Doc location | Code reality | Evidence |
|---|---|---|---|
| Local LiteLLM config "is a 1:1 mapping of the config stored in the Kubernetes ConfigMap" | `src/service/litellm_gateway/README.md:3` | Different model lists, providers (converse vs invoke), `api_key` and `general_settings` | §2.1 config table |
| "All inter-service communication is authenticated via JWT tokens"; "Agents don't hold IAM roles directly" | `README.md:68` | Agent → LiteLLM uses a static master key. MCP has no auth. Agents hold an IRSA role (secrets-only). | `litellm_gateway_client.py:33-41`; MCP `server.py`; `irsa/agent.tf` |
| "LLM Gateway: Handles AI model invocations and rate limiting" | `deploy/README.md:143` | No rate limits configured | §2.1 grep |
| "PostgreSQL … store API keys, usage logs"; "Redis … rate limiting and caching" | `k8s/helm/charts/litellm/README.md:97-98` | No keys generated, spend logs disabled, no rate limits. Caching env only on ECS. | `configmap.yaml:59-76`; `ecs-service.tf:95-102` |
| Chart README references `./deploy/update-litellm-config.sh` and `./deploy/debug-litellm.sh` | `k8s/helm/charts/litellm/README.md:52, 60, 119` | Neither file exists (`ls deploy`) | V |
| Lab: OAuth M2M token against `/llm-gateway/model/{id}/converse` | `labs/module5/notebooks/2_llm_gateway.ipynb:573-610` | No such service in `src/service/` (only `litellm_gateway`, `memory_gateway`, `retrieval_gateway`). `BedrockGatewayClient` is dead code. | `ls src/service`; `llm_gateway_client.py:11` |
| MCP chart `mcp.protocol: "http"` implies an HTTP MCP server | `charts/mcp-server/values.yaml:74-76` | Not used by any template. Server CMD runs stdio. | §2.4 |
| `agent-secret.tf` comment: add one secret per agent "to throttle them individually" | `infrastructure/modules/litellm/agent-secret.tf:1-3` | The secret holds the master key. Per-agent throttling would need LiteLLM virtual keys, which do not exist. | `agent-secret.tf:19` |
| Unit tests expect the LiteLLM client to forward the context JWT and read `LITELLM_MASTER_KEY` | `tests/unit/core/client/test_litellm_gateway_client.py:102-148` | The code uses the static `LITELLM_KEY` | raw/14 F13 |

## 5. Open questions

1. Does the `ghcr.io/berriai/litellm:main-latest` image serve Anthropic `/v1/messages`, and does it honour `LITELLM_MAX_BUDGET`/`LITELLM_BUDGET_DURATION` as env vars? This is not determinable from the repo because the image is unpinned. Confirm against a pinned image version's docs or a live `/openapi.json`.
2. What is the Cognito web-client access-token lifetime? It is not set in `user_pool_clients.tf:6-23`, so the Cognito default applies (boundary). This decides whether forwarding a user token could cover a job lasting hours.
3. What event expiry does the EKS memory gateway's auto-created AgentCore Memory resource get (`bedrock_agentcore_memory_client.py:53-56`)? It uses SDK defaults, which I did not read.
4. Is the EKS retrieval gateway expected to load `knowledge-layer-config`? Today only the MCP chart does.
5. Will the KB MCP server pod pass its probes as deployed? Inferred no (stdio CMD); confirm with a deploy or a local `docker run` and an HTTP probe.
6. What timeout does the ALB or CloudFront apply in front of LiteLLM? It is not set in the repo, so AWS defaults apply (boundary). This matters for long streaming turns.
