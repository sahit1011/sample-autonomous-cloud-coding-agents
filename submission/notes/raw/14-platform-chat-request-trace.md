# P1: agentic_chat request path, identity, gateways and credentials (U2)

Repo: `/Users/sahit2112/physarum_ai/agentic-platform`. HEAD `d94cc2fe58f530e47a1c51e032fa30f269690198` was checked at start and at end, and `git status --short` returned 0 lines both times. All paths below are relative to the repo root. `src/` stands for `src/agentic_platform/`.

Labels:
- **V** (VERIFIED): I read these exact lines at this SHA.
- **D** (DOCUMENTED): the claim comes from docs only.
- **I** (INFERRED): a conclusion drawn from the cited V evidence plus named library or platform semantics.
- **U** (UNVERIFIED): not confirmed.

Nothing was run, installed or downloaded. strands-agents (lock 1.23.0, `uv.lock:3983-3984`), starlette (0.46.2, `uv.lock:3971-3972`) and LiteLLM (1.80.0) are not installed for this repo. I searched `find ~/.cache/uv ~/Library/Caches/uv /Users/sahit2112/physarum_ai -path '*strands/agent/agent.py'` and it returned nothing.

## 1. Scope and files read

**Read in full:**
- agentic_chat:
  - `src/agent/agentic_chat/{server.py, controller/agentic_chat_controller.py, agent/agentic_chat_agent.py, streaming/strands_converter.py, prompt/agentic_chat_prompt.py, Dockerfile, requirements.txt}`
- Middleware, auth and context:
  - `src/core/middleware/{configure_middleware.py, path_middleware.py, request_context_middleware.py, auth/auth_middleware.py, auth/token_verifier.py, auth/token_auth_converter.py}`
  - `src/core/context/request_context.py`
  - `src/core/models/{auth_models.py, api_models.py, streaming_models.py, model_config.py}`
  - `src/core/models/memory_models.py:1-230`
  - `src/core/decorator/api_error_decorator.py`
- Gateway clients:
  - `src/core/client/llm_gateway/{llm_gateway_client.py, litellm_gateway_client.py}`
  - `src/core/client/memory_gateway/memory_gateway_client.py`
  - `src/core/client/retrieval_gateway/retrieval_gateway_client.py`
- Memory gateway service:
  - `src/service/memory_gateway/{server.py, api/caller_identity.py, api/get_session_controller.py, api/upsert_session_controller.py, client/memory/memory_client.py}`
  - `pg_memory_client.py:1-305`
  - `bedrock_agentcore_memory_client.py:1-160`
- LiteLLM configuration:
  - `src/service/litellm_gateway/litellm_config.yaml`
  - `k8s/helm/charts/litellm/{values.yaml, templates/configmap.yaml, deployment.yaml, externalsecrets.yaml, service.yaml, ingress.yaml, serviceaccount.yaml}`
- agentic-service Helm chart and values:
  - `k8s/helm/charts/agentic-service/templates/{ingress, deployment, service, configmap, externalsecrets, secretstore, serviceaccount, _helpers.tpl}`
  - `k8s/helm/values/applications/agentic-chat-values.yaml`
- IAM and AgentCore:
  - `infrastructure/modules/irsa/{agent.tf, litellm.tf}`
  - `infrastructure/modules/agentcore/main.tf:1-200`
  - `infrastructure/modules/kubernetes/configmap.tf`
- Deploy scripts:
  - `deploy/deploy-litellm.sh:1-20`
  - `deploy/deploy-application.sh:1-45`

**Partly read or grepped:**
- `infrastructure/stacks/platform-eks/main.tf:340-445`
- `infrastructure/modules/{cognito,litellm,irsa}/outputs.tf` (the `config` outputs)
- `infrastructure/modules/litellm/{agent-secret.tf, litellm-secret.tf}`: keys only; no values were copied
- `infrastructure/modules/irsa/{memory_gateway.tf, retrieval_gateway.tf, otel_collector.tf}` (grep, plus `retrieval_gateway.tf:60-70`)
- `infrastructure/modules/ecs/litellmconfig.tf` (grep)
- `infrastructure/stacks/agentcore-runtime/{variables.tf:24-31, agent.tfvars.example}`
- `infrastructure/stacks/platform-agentcore/main.tf:300-330`
- `Makefile:128-140`
- `README.md:68`
- Other agents (grep): `langgraph_chat/chat_controller.py:20-60`, `strands_glue_athena/agent_service.py:40-102`, `jira_agent/jira_agent.py:49-66`
- Tests: `tests/unit/core/client/test_litellm_gateway_client.py` (96-148 and 386-410), `tests/unit/service/memory_gateway/api/*`, `tests/integ/gateways/memory_gateway/test_memory_gateway_pg_scoping.py:1-138`, `tests/integ/conftest.py:1-80`

**Stage 1 claims re-verified here:** the text-only payload, the singleton agent, the static LiteLLM key, the RS256 / `verify_aud=False` check, the agentcore middleware skip, the agent IRSA scope, the AgentCore role permissions, `caller_identity`, and the `MEMORY_PROVIDER` default.

---

## 2. Ordered findings (nine fields each)

### F1. Network entry (EKS)

| Field | Value |
|---|---|
| Source / symbol / lines | `k8s/helm/charts/agentic-service/templates/ingress.yaml:11-35` (Ingress); `service.yaml:9-14`; `deployment.yaml:20-36`; `agentic-chat-values.yaml:19-22,37-39,42-45`; `agentic_chat/Dockerfile:34,40` |
| Caller → callee | Client (no in-repo client: grep for `agentic-chat` outside k8s/docs found only Makefile, values, tfvars example and server.py) → ALB (`ingressClassName: alb`, `group.name: platform`) → Service `agentic-chat` :80 → targetPort 8080 → uvicorn `agentic_platform.agent.agentic_chat.server:app` on 0.0.0.0:8080 |
| Input / output | HTTP `POST /api/agentic-chat/invocations` or `/api/agentic-chat/stream` (Prefix rule `/api{{ingress.path}}` = `/api/agentic-chat`). The path is forwarded unchanged; it is not rewritten at the ALB. |
| State | None |
| External deps | AWS Load Balancer Controller (boundary) |
| Failure | ALB health check is `/health`, success code 200 (`ingress.yaml:17,19`). Probes are `/health` (`deployment.yaml:38-49`). |
| Notes | V: `scheme: internal` and `listen-ports HTTP:80` (12,14); the TLS cert and redirect lines are commented out (15-16). There are no auth annotations on the ALB, so JWT checking happens only in-process. V: the release name is the service name (`_helpers.tpl:1-3`; `deploy-application.sh:44-45` runs `helm upgrade --install $SERVICE_NAME ... -f ${SERVICE_NAME}-values.yaml`). V: `deployment.yaml:17-18` sets the annotation `timestamp: now`. I: every `helm upgrade` therefore rolls the pod, and with it any in-process state. |
| Tests | None (grep of `tests/` for ingress or helm returned nothing). |

### F2. Environment sources

| Field | Value |
|---|---|
| Source | `deployment.yaml:27-36`; `externalsecrets.yaml:1-21`; `secretstore.yaml:1-14`; `configmap.yaml:1-11`; `agentic-chat-values.yaml:50-58`; `infrastructure/modules/kubernetes/configmap.tf:5-19`; `platform-eks/main.tf:366-412,419-427`; `cognito/outputs.tf:95-117`; `litellm/outputs.tf:40-49`; `irsa/outputs.tf:49-63`; `platform-eks/variables.tf:11-15` |
| Chain | Terraform builds `parameter_store.configuration_sections` (infrastructure + eks/cognito/postgres/redis/litellm/irsa/...). `module.kubernetes` then writes `configuration_data = jsondecode(module.parameter_store.configuration_json)` into ConfigMap `agentic-platform-config` in namespace `default`. |
| Keys the chat path uses | `ENVIRONMENT = var.environment` (default `"dev"`, main.tf:382); `AWS_DEFAULT_REGION` (380); `COGNITO_USER_POOL_ID`, `COGNITO_USER_CLIENT_ID`, `COGNITO_M2M_CLIENT_ID` (cognito/outputs.tf:99-102); `AGENT_LITELLM_SECRET_ARN` (litellm/outputs.tf:46); `AGENT_ROLE_ARN` (irsa/outputs.tf:59). `LITELLM_API_ENDPOINT` is not in the central config. It comes only from the per-app ConfigMap `agentic-chat-config` (`values:56`, `http://litellm.default.svc.cluster.local:80`). |
| Secret | ExternalSecret → k8s Secret `agentic-chat-agent-secret`, key `LITELLM_KEY`. It reads remote key `index $configMap.data "AGENT_LITELLM_SECRET_ARN"`, property `LITELLM_KEY`, with `refreshInterval 15m`. The SecretStore authenticates with the agent ServiceAccount's JWT (`secretstore.yaml:11-14`), so the read uses the agent IRSA role (F14). |
| State | None at runtime |
| Failure | V: the ExternalSecret renders only `if $configMap` (Helm `lookup`). I: if the ConfigMap is absent at install time, no Secret is created and the pod's `secretRef` fails. This is k8s behaviour (boundary). |
| Notes | V: `values.env` (24-26) is unused by the template, which hard-codes PYTHONPATH at deployment.yaml:34-36. I (k8s semantics): on duplicate keys, the last `envFrom` source wins, which here is `agentic-platform-config`. |

### F3. Process start: module-level construction happens before any request

| Field | Value |
|---|---|
| Source | `server.py:13,21,24`; `controller/agentic_chat_controller.py:12-13`; `agent/agentic_chat_agent.py:24-46`; `llm_gateway_client.py:12,26-28`; `litellm_gateway_client.py:17-18,26-31,179-189`; `llm_models.py:32-34`; `token_verifier.py:10-11,19-26`; `configure_middleware.py:10` |
| Caller → callee | uvicorn imports `server` → imports controller → `agent = StrandsAgenticChatAgent()` → `LLMGatewayClient.get_client_info()` → module singleton `litellm_client.get_client()` → `LiteLLMClientInfo(api_key=LITELLM_KEY, api_endpoint=LITELLM_API_ENDPOINT + "/v1")` → `OpenAIModel(model_id=SONNET_LITELLM_MODEL_ID, client_args={api_key, base_url, timeout: 30})` → `Agent(model=self.model, tools=[calculator])` |
| Input / output | Env vars are read once, at import time. Output is one process-wide Strands `Agent`. |
| State | Singleton `agent` (controller:13) and singleton `litellm_client` (llm_gateway_client:12). These are process state shared by all requests. |
| External deps | `strands.Agent`, `strands.models.litellm.OpenAIModel`, `strands_tools.calculator` (boundary) |
| Failure | V: `LiteLLMClientInfo.api_key: str` (llm_models.py:33). I (pydantic): if `LITELLM_KEY` is unset, validation fails at import and the app never starts. V: `ENVIRONMENT`, `AWS_DEFAULT_REGION`, `COGNITO_USER_POOL_ID` and the client IDs are also captured at import. If they are unset, the JWKS URL contains the literal `None`. |
| Notes | V: no `system_prompt` is passed to `Agent(...)`. `AgenticChatPrompt` / `SYSTEM_PROMPT` (prompt file 4-61) has zero references outside its own file (grep over `src tests labs`). |
| Tests | None for agentic_chat (grep of `tests/` for `agentic_chat` returned nothing). |

### F4. Middleware order and CORS

| Field | Value |
|---|---|
| Source | `configure_middleware.py:12-43` |
| Order added | RequestContext (23), Auth (30, only `if ENVIRONMENT != 'agentcore'`), PathTransform (33), CORS (35-41) |
| Execution order | CORS → PathTransform → Auth → RequestContext → route. I: Starlette `add_middleware` makes the last-added middleware the outermost. The code comment says "LIFO" (V, line 15). Starlette source was not inspected. |
| CORS | `allow_origins=["*"]`, `allow_credentials=True`, methods GET/POST/PUT/DELETE/OPTIONS, headers `Authorization, Content-Type, X-Service-ID` (V) |
| Tests | None. Grep for `configuration_server_middleware|AuthMiddleware|PathTransform|RequestContextMiddleware` in `tests/` returned nothing. |

### F5. PathTransformMiddleware.dispatch

| Field | Value |
|---|---|
| Source | `path_middleware.py:25-38,40-67` |
| Input / output | `scope["path"]` matching `^/api/agentic\-chat(/.*)` is rewritten to the captured group, so `/api/agentic-chat/invocations` becomes `/invocations`. A path with no match is passed through unchanged. |
| State | Mutates `request.scope["path"]`. Sets `request.state.original_path` and `request.state.path_prefix`. |
| Failure | None raised |

### F6. AuthMiddleware.dispatch and authenticate_request

| Field | Value |
|---|---|
| Source | `auth_middleware.py:20-24,26-31,42-54,56-68,70-87,89-133` |
| Flow | 1. Read the (already rewritten) path. Skip if excluded: default `["/health","/docs","/openapi.json"]`, matched with `startswith`, because server.py:24 passes `excluded_paths=None`. `/ping` is not excluded. 2. Skip `OPTIONS`. 3. If `os.getenv("ENVIRONMENT","").lower()=="local"`, store mock `UserAuth(user_id="test-user-123", username="test-user", email="test@example.com", provider="local")` and continue. 4. `check_auth_configuration()`. 5. `extract_token_from_header`, then `validate_token`, then `convert_token(payload, request.headers)`. 6. `store_auth_result`. |
| Required headers | `Authorization: Bearer <JWT>` (exactly two space-separated parts; scheme compared case-insensitively). Also `Content-Type: application/json` for the body. `X-Service-ID` is optional and only consulted for M2M tokens. |
| Output (identity object) | `request.state.auth = AgenticPlatformAuth(type="user", user=UserAuth(user_id=payload["sub"], username=payload.get("username"), email=payload.get("email"), groups=payload.get("groups", []), provider="cognito", metadata=<entire payload>))`. Also `request.state.user = {user_id, attributes}`. For M2M: `type="service"`, `service_id = X-Service-ID header or payload client_id`. |
| State | `request.state.auth`, `.user` or `.service` |
| External deps | Cognito JWKS endpoint over HTTPS (boundary) |
| Failure | `HTTPException(401)` for a missing or malformed header (47, 52). I/U: because this is raised inside a `BaseHTTPMiddleware`, outside FastAPI's exception middleware, the client may see a 500 rather than a 401. Starlette source was not inspected and no test covers it. V: `convert_token` returns `None` when `client_id` matches neither configured ID (token_auth_converter.py:53), and `store_auth_result` then reads `auth_result.type` (76), which is an AttributeError. I: that gives a 500. |
| Notes | I (Cognito claim naming is external): access tokens carry `client_id`; ID tokens carry `aud` instead. So only access tokens from the two configured clients are accepted. Cognito puts groups in `cognito:groups` and access tokens carry no `email`, so `groups` is likely `[]` and `email` likely `None`. I: if `COGNITO_M2M_CLIENT_ID` were unset, a token with no `client_id` would satisfy `None == None` and be mapped to a service identity (token_auth_converter.py:46-49). On EKS both IDs are set. |

### F7. CognitoTokenVerifier.validate_token

| Field | Value |
|---|---|
| Source | `token_verifier.py:10-11,18-52` |
| Input / output | Raw JWT in, decoded payload dict out |
| Checks | JWKS URL `https://cognito-idp.{AWS_DEFAULT_REGION}.amazonaws.com/{COGNITO_USER_POOL_ID}/.well-known/jwks.json`. `PyJWKClient.get_signing_key_from_jwt` matches the key by `kid`. `jwt.decode(..., algorithms=["RS256"], options={"verify_aud": False})`. No `issuer=` argument and no `token_use` check (V). I (PyJWT defaults): `exp` is verified. Because the key comes from the pool's JWKS, the issuer is effectively pinned. |
| State | The PyJWKClient key cache (comment at 23) |
| Failure | `PyJWKClientError` → 401 "Invalid authentication token". `InvalidKeyError` → 401. Any `PyJWTError` → 401 with `str(e)`. See F6 for how these may surface. |

### F8. RequestContextMiddleware and contextvars

| Field | Value |
|---|---|
| Source | `request_context_middleware.py:29-54`; `request_context.py:8-25` |
| Flow | If `request.state.auth` exists: `set_auth_context(auth)`. If the header starts with `"Bearer "`: `set_auth_token(token)`. |
| State | `auth_context_var` and `auth_token_var` (ContextVar, default `None`) |
| Consumers | V: grep for `get_auth_token|get_auth_context` in `src tests` finds `memory_gateway_client.py:26`, `retrieval_gateway_client.py:17`, `bedrock_gateway_client.py:69`, `caller_identity.py:15`, and an unused import in `litellm_gateway_client.py:11`. Nothing on the agentic_chat path reads either contextvar. |
| Failure | None. In `ENVIRONMENT=agentcore` mode, Auth is not mounted, so nothing is set (V). |

### F9. Request model and text extraction

| Field | Value |
|---|---|
| Source | `api_models.py:22-33`; `memory_models.py:103-153` |
| AgenticRequest | `message: Message` (required). `session_id: Optional[str]` defaults to `str(uuid4())`, a new random id per request if omitted. `stream: bool=False`. `max_tokens: Optional[int]=None`. `include_thinking: bool=False`. `context: Optional[Dict]={}`. |
| Message | `role: Literal["user","assistant"]`; `content: Optional[List[Text\|Image\|Audio\|Json]]` (discriminated by `type`); `tool_calls`; `tool_results`; `timestamp: float` (default now) |
| `get_text_content()` | Returns the first `type=="text"` block or `None` (122-130). It is not the `.text` aggregate (141-148), so extra text blocks are dropped. |
| Failure | Invalid body → 422 (FastAPI, I). I (pydantic): an explicit `"session_id": null` is accepted (Optional), but `AgenticResponse.session_id: str` (63) and `BaseStreamEvent.session_id: str` (streaming_models.py:30) then fail validation, giving a 500 on /invocations and an error frame on /stream. |
| Tests | `tests/unit/core/models/test_api_models.py` (serialization; `session_id` is always given); `test_memory_models.py:48-57` (`get_text_content`). No test covers the uuid default. |

### F10. server.invoke and server.stream

| Field | Value |
|---|---|
| Source | `server.py:26-33` (`/invocations` and `/invoke`, with `@handle_exceptions` commented out at line 28); `server.py:36-68` (`/stream`, wrapped by `handle_exceptions` from `api_error_decorator.py:5-25`) |
| Caller → callee | `invoke` → `await agentic_chat_controller.invoke(request)`. `stream` → `StreamingResponse(event_generator())`, which iterates `agentic_chat_controller.create_stream(request)`. |
| Output | `/invocations`: JSON `AgenticResponse`. `/stream`: `text/event-stream`. Each frame is `event: <type>\ndata: <model_dump(mode='json')>\n\n` (47-50). Headers: `Cache-Control: no-cache`, `Connection: keep-alive`. |
| Failure | `/invocations`: any exception propagates; I: FastAPI returns 500. `/stream`: an exception during iteration is caught at 51-58 and becomes `event: error` with `{type, session_id, error}`. The HTTP status is already 200. `handle_exceptions` only covers constructing the StreamingResponse, not the generator body (I, from code structure). |

### F11. Controller

| Field | Value |
|---|---|
| Source | `agentic_chat_controller.py:16-26` |
| Logic | `invoke`: `if request.stream: raise ValueError(...)`, which gives a 500 via F10. It then calls the synchronous `agent.invoke(request)` from inside an `async def`. `create_stream`: re-yields `agent.invoke_stream`. |
| Notes | I: the synchronous Strands call runs on the event loop and blocks other requests for its duration (U: depends on Strands internals). No auth, memory or prompt logic lives here. |

### F12. StrandsAgenticChatAgent.invoke and invoke_stream: the model handoff

| Field | Value |
|---|---|
| Source | `agentic_chat_agent.py:48-63,65-86` |
| What reaches Strands | Only `request.message.get_text_content().text`, passed as `self.agent(text)` (52) or `self.agent.stream_async(text)` (71). |
| Ignored request fields | `max_tokens`, `include_thinking`, `context`, `stream` (except the controller check), `message.role`, `message.timestamp`, non-text content, extra text blocks. `session_id` is used only to label output events and the response, never as a key for state. |
| Identity | Not read. The user's `sub`/JWT reaches neither Strands nor LiteLLM nor any store (V, F8 consumers grep). |
| Output | invoke: `AgenticResponse(message=Message(role="assistant", content=[TextContent(text=str(result))]), session_id=request.session_id, metadata={"agent_type":"strands_agentic_chat"})`. U: what `str(AgentResult)` renders. |
| State | U/I: Strands `Agent` keeps a `messages` list on the instance and appends each turn. With the singleton from F3, that would be one conversation shared across all users and sessions in the pod, lost on restart (F1), and trimmed by Strands' default conversation manager. **Confirm** by reading `strands/agent/agent.py` (`__call__`, `stream_async`, `messages`, `conversation_manager`) at strands-agents 1.23.0, or with a two-request test against a stub OpenAI endpoint that checks the second request body contains the first turn. |
| Failure | No text block → `None.text` → AttributeError. On /invocations that is a 500. On /stream, line 68 is outside the `try` at 70, so the error is caught by server.py:51 and becomes an error frame. Errors from Strands or the model during streaming become `ErrorEvent` (79-86), and no `done` follows. |

### F13. LLM gateway hop (agent → LiteLLM → Bedrock)

| Field | Value |
|---|---|
| Source | `litellm_gateway_client.py:17-18,33-41,179-189`; `model_config.py:13-15`; LiteLLM chart `values.yaml:12-23`; `templates/configmap.yaml:9-76`; `deployment.yaml:64-107`; `externalsecrets.yaml:1-40`; `deploy/deploy-litellm.sh:11`; `litellm/agent-secret.tf:15-19`; `litellm/litellm-secret.tf:9-11,26-44`; `irsa/litellm.tf:2-37,42-136` |
| Handoff | Strands `OpenAIModel` with `base_url = http://litellm.default.svc.cluster.local:80/v1`, `api_key = LITELLM_KEY`, `timeout 30`, `model_id = "anthropic.claude-sonnet-4-20250514-v1:0"`. U: the exact HTTP request (I: OpenAI SDK, `POST .../v1/chat/completions` with `Authorization: Bearer <LITELLM_KEY>`). |
| Key | V: the agent secret's `LITELLM_KEY = "sk-" + random_string.litellm_master_key_suffix.result` (agent-secret.tf:19). The LiteLLM secret's `LITELLM_MASTER_KEY` uses the same expression (litellm-secret.tf:30). **The agent key is the master key.** The comment at agent-secret.tf:18 says "LiteLLM master key". |
| LiteLLM config on EKS | It comes from the Helm chart's ConfigMap (`deploy-litellm.sh:11` installs the chart with default values). It is not `src/service/litellm_gateway/litellm_config.yaml`, which is used only by docker-compose (`docker-compose.yaml:52`). The chart model list (configmap.yaml:10-57) **does not contain `anthropic.claude-sonnet-4-20250514-v1:0`**; grep for that id finds only `litellm_config.yaml:2`, `ecs/litellmconfig.tf:50` and `model_config.py`. I: on EKS, agentic_chat's model alias matches no configured `model_name`, so LiteLLM would reject the call. The exact error is LiteLLM behaviour (boundary). |
| Tracking settings | `general_settings`: `master_key: os.environ/LITELLM_MASTER_KEY`, `disable_spend_logs: true`, `public_routes` for health. `router_settings`: Redis from env. A `DATABASE_URL` for a `litellm_db` is provisioned (litellm-secret.tf:38; init container in deployment.yaml:21-63). Grep for `key/generate|virtual.key|max_budget|litellm_settings|success_callback` found nothing. So there are no virtual keys, budgets, callbacks or per-user tracking. Strands is not passed any `user` field (V, F12). |
| Bedrock credentials | LiteLLM pod SA `litellm-sa` → `litellm-role` (trust `StringEquals sub system:serviceaccount:default:litellm-sa`, 129-133). Policy: `bedrock:InvokeModel`, `InvokeModelWithResponseStream` on `model/*`, `inference-profile/*` and `foundation-model/*` in all regions (11-22); `ListFoundationModels`/`GetFoundationModel` (25-34); Secrets Manager (42-66); `rds-db:connect` (68-89); `elasticache:Connect` (91-115). The local yaml uses `api_key: os.environ/AWS_BEARER_TOKEN_BEDROCK` for the Claude 4.x aliases (litellm_config.yaml:5,10,15). |
| Failure | No retry or timeout logic in repo code beyond `timeout: 30`. U: OpenAI SDK default retries. |
| Tests | `tests/unit/core/client/test_litellm_gateway_client.py`. Not run. Several assertions contradict the code: `test_get_headers_with_auth_token` (127-148) expects `Bearer context-token`, but the code always uses `self.api_key`. `test_init_with_env_vars` (102-116) sets `LITELLM_MASTER_KEY`, but the code reads `LITELLM_KEY`. `test_get_client` (388-396) expects a dict with `headers` and no `/v1`. `test_get_openai_client` (398-410) calls a method that does not exist. I: these four would fail. They record an intended JWT-forwarding design that the code does not implement. |

### F14. Agent IAM on EKS

| Field | Value |
|---|---|
| Source | `irsa/agent.tf:1-58`; `agentic-chat-values.yaml:42-45`; `serviceaccount.yaml:9-12`; `platform-eks/main.tf` irsa module call (`agent_secret_arns = [module.litellm.agent_secret_arn]`, around line 246) |
| Role | `agent-role`. Trust: `StringEquals aud sts.amazonaws.com` plus `StringLike sub system:serviceaccount:default:*agent-sa` (15-20). Policy: only `secretsmanager:GetSecretValue` on the agent secret (29-57). |
| Used by | The SecretStore (ESO, F2). I (EKS pod-identity webhook): the agent process itself could also assume the role, but it can only read that one secret. |
| Notes | V: the wildcard trust means any ServiceAccount in `default` whose name ends in `agent-sa` gets the role. |

### F15. AgentCore deployment path

| Field | Value |
|---|---|
| Source | `modules/agentcore/main.tf:16-49,52-71,74-190`; `stacks/agentcore-runtime/variables.tf:24-31`; `agent.tfvars.example`; `Makefile:133-138` |
| Facts | V: the runtime role is assumed by `bedrock-agentcore.amazonaws.com`. It holds `bedrock:InvokeModel`/`WithResponseStream` on `foundation-model/*` and account resources in the region (163-174), `bedrock:Retrieve*` and KB list/get on `knowledge-base/*` (175-187), ECR, logs, X-Ray, CloudWatch metrics, and `GetWorkloadAccessToken*`. The JWT authorizer is set only if `runtime_authorizer_configuration` is non-null (34-40). Default runtime env is `{LOG_LEVEL, ENV}` (variables.tf:27-30). The example tfvars have only a placeholder. |
| Inferred consequences | Nothing in the repo sets `ENVIRONMENT=agentcore`, `LITELLM_KEY` or `LITELLM_API_ENDPOINT` for the runtime. If they are not supplied, F3 fails at import (`LITELLM_KEY` unset). If `ENVIRONMENT` is not `agentcore`, AuthMiddleware stays mounted with an unset Cognito configuration. Even when configured, the agent never calls Bedrock directly, so the runtime role's Bedrock permissions are unused by agentic_chat. |

---

## 3. Hop table

| # | Service / process | file:symbol:lines | Input | Output | Identity carried | State read / written | Failure behaviour |
|---|---|---|---|---|---|---|---|
| 0 | Client (not in repo) | none | User text | HTTP POST | Cognito access token (user client) | none | n/a |
| 1 | Internal ALB | `agentic-service/templates/ingress.yaml:11-35` | `POST /api/agentic-chat/{invocations\|stream}` on HTTP:80 | Forwarded to Service :80 → pod :8080 | Header passed through (no ALB auth) | none | ALB health `/health` |
| 2 | Pod env | `deployment.yaml:27-36`; `externalsecrets.yaml:13-20`; `kubernetes/configmap.tf:5-19` | ConfigMaps plus ExternalSecret | Env: `LITELLM_KEY`, `LITELLM_API_ENDPOINT`, `ENVIRONMENT=dev`, `COGNITO_*` | Pod SA → agent-role (ESO) | Secrets Manager read (ESO) | Missing Secret means the pod does not start (I) |
| 3 | Startup | `agentic_chat_controller.py:13`; `agentic_chat_agent.py:24-46`; `litellm_gateway_client.py:17-18,186-189` | Env | Singleton Strands Agent (no system prompt, calculator tool) | None | Process-wide `agent` | `LITELLM_KEY` unset → ValidationError at import (I) |
| 4 | CORSMiddleware | `configure_middleware.py:35-41` | Request | Request | n/a | none | n/a |
| 5 | PathTransformMiddleware | `path_middleware.py:40-67` | `/api/agentic-chat/X` | `/X` | n/a | `request.scope.path`, `state.original_path` | none |
| 6 | AuthMiddleware | `auth_middleware.py:89-133`; `token_verifier.py:28-52`; `token_auth_converter.py:45-53` | `Authorization: Bearer` JWT | `AgenticPlatformAuth` | user_id=`sub`, username, (email/groups likely empty), metadata=claims | `request.state.auth/user/service` | 401 HTTPException (may surface as 500, U); unknown client_id → 500 (I); `local` → mock user; `agentcore` → not mounted |
| 7 | RequestContextMiddleware | `request_context_middleware.py:38-50` | `request.state.auth` | contextvars | Auth object plus raw JWT | `auth_context_var`, `auth_token_var` | none |
| 8 | FastAPI route | `server.py:26-33` / `36-68` | JSON → `AgenticRequest` | `AgenticResponse` / SSE | **dropped**: the handler never reads auth | none | 422 on bad body (I); /invocations 500 on any error |
| 9 | Controller | `agentic_chat_controller.py:16-26` | AgenticRequest | AgenticResponse / StreamEvents | none | none | `stream=True` on /invocations → ValueError → 500 |
| 10 | Agent wrapper | `agentic_chat_agent.py:48-86` | AgenticRequest | Text to Strands; result wrapped | none (session_id only echoed) | U: Strands `agent.messages` (in-memory, shared) | No text block → AttributeError; stream errors → ErrorEvent |
| 11 | Strands → OpenAI client (boundary) | `agentic_chat_agent.py:34-46` | Text (+ U: accumulated messages) | HTTP to LiteLLM | **Static `Bearer LITELLM_KEY` = master key** | U | `timeout 30`; U: SDK retries |
| 12 | LiteLLM proxy (boundary) | `charts/litellm/templates/configmap.yaml:9-76`; `deployment.yaml:64-107` | OpenAI chat request, model `anthropic.claude-sonnet-4-20250514-v1:0` | Bedrock call | Master key only | Redis router; `litellm_db` (spend logs disabled) | **Alias missing on EKS** (V) → rejection (I) |
| 13 | Amazon Bedrock (boundary) | `irsa/litellm.tf:2-37,117-136` | Converse / InvokeModel | Tokens | litellm-role (IRSA) | none | boundary |
| 14 | Response | `server.py:42-68`; `strands_converter.py:89-163` | Strands events / result | JSON or SSE frames | session_id echoed | **Nothing persisted** | Error frame, 200 already sent |

---

## 4. History: where it is read and written

**agentic_chat reads and writes no durable history. (V)**
- Grep for `session|memory|Memory|history|messages` in `src/agent/agentic_chat/*.py` hits only `session_id` labelling and `memory_models` imports.
- `MemoryGatewayClient` has no callers. Grep for `MemoryGatewayClient|memory_gateway_client` across the repo finds only its definition (`memory_gateway_client.py:17`), an unrelated test fixture name (`tests/integ/conftest.py:37`, a plain HTTP helper) and a code-graph parser comment.
- `session_id` is not bound to the user and is not a state key.
- The only possible "history" is the in-process Strands `Agent.messages` on the singleton (F12, U/I). It is shared across all users, lost on pod restart or on every helm upgrade (F1), has no timestamps visible to the model (U), and no system prompt tells the model the current date.

**For "Summarise what we discussed yesterday"** (I): the model receives that single sentence, plus possibly whatever the shared in-process buffer still holds. It has no reliable way to identify "yesterday" or "we". A correct answer is not achievable on this code path.

**The memory gateway path exists but is unused (comparison):**

| Step | Evidence | Behaviour | Label |
|---|---|---|---|
| Client | `memory_gateway_client.py:14-77` | Four classmethods POST to `MEMORY_GATEWAY_ENDPOINT/{get-session-context, upsert-session-context, get-memories, create-memory}` with timeout 7s. They forward `Authorization: Bearer <get_auth_token()>`, the user's JWT from F8, or send no header. They call `raise_for_status()`. | V |
| Endpoint config | `agentic-chat-values.yaml:58`: `http://memory-gateway.default.svc.cluster.local:80/api/memory-gateway` | Configured but unused | V |
| Server | `service/memory_gateway/server.py:19-49` | Same middleware stack (prefix `/api/memory-gateway`). Synchronous controller calls inside `async def`. | V |
| Identity | `api/caller_identity.py:7-21`; `get_session_controller.py:10-13`; `upsert_session_controller.py:12-20` | `user_id` is overwritten with the JWT `sub`. Service tokens and no-auth calls get 403. Upsert `PermissionError` becomes 403. | V |
| Provider | `memory_client.py:16-24`; `memory-gateway-values.yaml:55` | `MEMORY_PROVIDER` unset → ValueError. `bedrock_agentcore` → AgentCore client. Anything else → Postgres. EKS uses `bedrock_agentcore`. | V |
| PG read ("yesterday"?) | `pg_memory_client.py:77-117`; `memory_models.py:191-193` | `GetSessionContextRequest` has only `user_id` and `session_id`: no time range and no `limit` (the `hasattr(request,'limit')` at 101 is always False). It returns all of the user's sessions, ordered by session `created_at` desc. `SessionContext` (155-163) has no `created_at`/`updated_at` field, so the row timestamps are dropped from the response (I: pydantic ignores extra fields by default). Only per-`Message.timestamp` floats inside the `messages` JSONB survive. So "yesterday" would need client-side filtering on message timestamps. | V / I |
| PG write | `pg_memory_client.py:119-157` | Upsert replaces the whole `messages` array. An owner guard `WHERE user_id = caller` applies; 0 rows → PermissionError. | V |
| AgentCore read | `bedrock_agentcore_memory_client.py:60-111` | **Returns `[]` if `session_id` is absent** (67-69), so a user-wide "yesterday" query is impossible on the EKS default provider. It rebuilds messages with `Message.from_text`, which gives a timestamp of now, so the original time is lost. **All exceptions are swallowed and return `[]`** (109-111). | V |
| AgentCore write | same file:113-145 | `create_event` with all messages on each upsert. I: re-sending full history creates duplicates. Errors re-raise. | V / I |
| Long-term memory | `pg_memory_client.py:229-305` | `create_memory` calls LiteLLM (chat) to summarise, then the Titan embed, stores the raw messages as `content`, and calls LiteLLM with the master key (the memory gateway also receives `LITELLM_KEY` via `memory-gateway-values.yaml:59-60`). | V |
| Tests | `tests/unit/service/memory_gateway/api/test_caller_identity.py:9-32`; `test_get_session_controller.py:16-61`; `tests/integ/gateways/memory_gateway/test_memory_gateway_pg_scoping.py:139-219` | The integration test sets `auth_context_var` directly (85-95). **No test exercises middleware → contextvar → controller**, and no test calls `MemoryGatewayClient`. The integration test skips under `make test` (line 11, 22). | V |

**Other agents (V):**
- langgraph_chat sends `"chat_history": ''` with `TODO: Implement memory retrieval` / `Append to the message history` (`chat_controller.py:30-31,40,56`).
- agentic_rag uses the same singleton pattern as chat (`agentic_rag_controller.py:12-13`) and passes text only (`agentic_rag_agent.py:51,73`).
- jira_agent builds a new `Agent` per request inside `with self.mcp_client` (`jira_agent.py:54-61`), so it keeps no cross-request state.
- strands_glue_athena has a singleton (`agent_controller.py:12`) and ignores `session_id` (`agent_service.py:71-83`).
- None of them calls the memory gateway.

## 5. What exactly is sent to the model

| Element | Value | Label |
|---|---|---|
| Endpoint | `LITELLM_API_ENDPOINT + "/v1"`; EKS: `http://litellm.default.svc.cluster.local:80/v1` | V |
| Auth | `api_key = LITELLM_KEY` (the LiteLLM master key value) | V. That it is sent as an `Authorization: Bearer` header is I (OpenAI SDK) |
| Model | `anthropic.claude-sonnet-4-20250514-v1:0` (`model_config.py:15`). Absent from the EKS LiteLLM model list. | V |
| System prompt | None (`Agent(model, tools=[calculator])`; prompt module unreferenced) | V |
| User turn | `request.message.get_text_content().text`, e.g. "Summarise what we discussed yesterday." | V |
| Prior turns | U/I: Strands in-process `messages` from any user since the pod started (trimmed by the conversation manager) | U |
| Tools | `strands_tools.calculator` spec | V (list); spec contents U |
| Not sent | user id/JWT, session_id, `max_tokens`, `include_thinking`, `context`, date/time, retrieval results, stored history | V |
| Client timeout | 30s (`agentic_chat_agent.py:39`) | V |

**Streaming event sequence for a plain-text answer** (mapping V at `strands_converter.py:89-163`; whether Strands emits these raw events is U). The client receives:

`start` (on `messageStart`) → `content_block_start {content_type:"text"}` → `text_delta`×N → `content_block_end` → `done {metadata.stop_reason}` (on `messageStop`).

- `metadata` events are dropped.
- `message` chunks with text only yield nothing; only `toolUse`/`toolResult` content becomes `tool_call`/`tool_result`.
- Unknown chunk shapes yield `[]`.
- A calculator round-trip would add `tool_call`/`tool_result` and (I) a second start…done cycle.
- On error: `event: error`, with no `done`.
- **The final message is not persisted anywhere by repo code. (V)**

## 6. Credentials by service (U2.c)

| Service | K8s SA → IAM role | AWS permissions | Secrets in env | Auth to downstream | Inbound auth | Evidence |
|---|---|---|---|---|---|---|
| agentic-chat (EKS) | `agentic-chat-agent-sa` → `agent-role` (trust `*agent-sa`, ns default) | `secretsmanager:GetSecretValue` on the agent secret only | `LITELLM_KEY` (= master key value) | LiteLLM: static key. Memory/retrieval: would forward the user JWT, but they are not called. | Cognito JWT (AuthMiddleware) | `irsa/agent.tf:2-57`; `agent-secret.tf:19`; `litellm-secret.tf:30` |
| LiteLLM (EKS) | `litellm-sa` → `litellm-role` | Bedrock InvokeModel(+Stream) all regions; list/get FM; secrets; rds-db:connect; elasticache:Connect | `LITELLM_MASTER_KEY`, `DATABASE_URL`, `REDIS_*`, PG master secret | Bedrock via IRSA (boundary) | Master key; health routes public | `irsa/litellm.tf`; `charts/litellm/templates/*` |
| memory-gateway (EKS) | `memory-gateway-sa` → `memory-gateway-role` | Secrets (postgres, litellm, agent); `rds-db:connect`; managed `CloudWatchLogsFullAccess`, `BedrockAgentCoreFullAccess` | `LITELLM_KEY` | LiteLLM: static key; Aurora: IAM token; AgentCore Memory: IRSA | JWT; user-only (403 otherwise) | `irsa/memory_gateway.tf:12-24,46,58-70`; `caller_identity.py:7-21` |
| retrieval-gateway (EKS) | `retrieval-gateway-sa` and `bedrock-kb-mcp-server-sa` → `retrieval-gateway-role` | `bedrock:Retrieve`, `RetrieveAndGenerate`, KB list/get; `bedrock:InvokeModel`; secrets (litellm, agent) | `LITELLM_KEY` | Bedrock KB via IRSA | JWT (any identity; no per-user check, Stage 1) | `irsa/retrieval_gateway.tf:11-41,64-67,92-96` |
| OTel | `opentelemetry-operator-system:opentelemetry-operator-controller-manager` → otel role | `es:ESHttpPost/Put/Get` on OpenSearch domain (or `*`) | none | n/a | n/a | `irsa/otel_collector.tf:2-19,38` |
| AgentCore runtime | Service principal `bedrock-agentcore.amazonaws.com` → runtime role | **Bedrock InvokeModel(+Stream) and KB Retrieve directly**, plus ECR/logs/X-Ray/metrics/workload tokens | Only tfvars (placeholder) | Not provisioned for LiteLLM (I) | Optional runtime JWT authorizer (null default) | `agentcore/main.tf:34-40,74-187` |
| Key rotation | none | none | none | none | none | Grep for `secretsmanager_secret_rotation` in `infrastructure/` found nothing |

**Gains, as evidenced:**
- On EKS the agent pod cannot call Bedrock, KB, Aurora or AgentCore Memory itself (agent.tf). A compromised or buggy agent is limited to the LiteLLM proxy and one secret.
- Model permissions sit in one role (`litellm-role`), and KB permissions in one role.
- Model aliases are switched in one config (`model_config.py:4-6,13-15`).
- Per-user history isolation is enforced server-side by the memory gateway, regardless of the agent (`caller_identity.py`, `pg_memory_client.py:146-153`).
- A Redis router is shared (`configmap.yaml:73-76`).

**Costs, as evidenced:**
- The agent still holds a long-lived bearer secret, and it is the proxy master key: shared by every agent and both gateways, with no rotation resource. I: it gives admin rights on LiteLLM (LiteLLM semantics, boundary).
- User identity is dropped at the LLM hop, and `disable_spend_logs: true` is set with no virtual keys or budgets. So there is no per-user or per-agent attribution, quota or audit.
- There is an extra hop plus extra services to run: LiteLLM, its Postgres init container, Redis.
- Configuration drift across three LiteLLM configs (local yaml, Helm ConfigMap, ECS tf) leaves agentic_chat's alias missing on EKS.
- The pattern is not enforced. jira_agent, strands_glue_athena and agentic_rag call Bedrock or KB directly (Stage 1), and they lack the IAM permissions for that on EKS (I). On AgentCore the runtime role holds Bedrock and KB permissions directly.
- D: README.md:68 says "Agents don't hold IAM roles directly … All inter-service communication is authenticated via JWT tokens". This conflicts with the code on both counts: the agent has an IRSA role (Secrets only), and agent → LiteLLM uses a static key.

## 7. Figure 2 check

| Figure element | Code counterpart | Status | Evidence |
|---|---|---|---|
| Client | No in-repo client; internal ALB `/api/agentic-chat` | Differs: internal HTTP:80 only | `ingress.yaml:12-16,29` |
| Agent server (FastAPI) | `agentic_chat/server.py:21` `app` | Confirmed | V |
| `/invocations` | `server.py:26-27` (+ `/invoke`); streaming is a separate `POST /stream` | Differs (extra route) | V |
| JWT | In-process Cognito JWKS validation (RS256, no aud/iss/token_use check); skipped for `local` (mock user) and `agentcore`. The identity is computed but **never used** by agentic_chat. | Differs | F6-F8, F12 |
| Agent → LLM gateway | Strands `OpenAIModel` → LiteLLM `/v1` with the static master key | Confirmed arrow; differs in auth; **the EKS model alias is missing** | F13 |
| LLM gateway → Language models | LiteLLM → Bedrock via `litellm-role` IRSA | Confirmed (config); runtime is a boundary | `irsa/litellm.tf` |
| Agent → Memory gateway | None. `MemoryGatewayClient` has zero callers. | **Absent** | §4 grep |
| Memory gateway → Session store | Service exists. Providers: Aurora `session_context` or AgentCore Memory (EKS default). It also calls LiteLLM (not drawn). | Exists, but unreachable from the agent; the default store differs | §4 |
| Agent → Retrieval gateway → KB | Not called by agentic_chat. The gateway exists with IRSA KB access. | **Absent** for this path | `agentic_chat_agent.py:43-46` |
| Agent → Tool servers (MCP) | The only tool is the in-process `strands_tools.calculator`. No MCP client. | **Absent** (in-process tool instead) | V |
| Not drawn | In-process conversation state (U), secrets plumbing (ESO/SM), AgentCore runtime role with direct Bedrock/KB permissions | Missing from the figure | F12, F2, F15 |

## 8. Boundaries (handoff, then stop)

| Boundary | What is handed off | Where it stops |
|---|---|---|
| Strands framework | Text string → `Agent.__call__` / `stream_async`; `OpenAIModel(model_id, client_args)` | Message accumulation, request body, event shapes, retries, and whether concurrent calls on the singleton are safe: all U |
| OpenAI SDK | `api_key`, `base_url`, `timeout` | HTTP form, retries: U |
| LiteLLM proxy | Chat request with model alias and master key | Model-not-found error, key semantics, DB usage: U |
| Bedrock / AgentCore / Cognito | IRSA- or role-signed calls; JWKS fetch | Service behaviour: U |
| Starlette / FastAPI | Middleware ordering; HTTPException inside BaseHTTPMiddleware; contextvar propagation into handler | I, not inspected (starlette 0.46.2 is locked but not installed) |
| Kubernetes / ESO / ALB | envFrom precedence, `lookup`, IRSA webhook, rollouts | I |

## 9. Verified vs assumptions

**VERIFIED:**
- Text-only handoff (`agentic_chat_agent.py:51-52,68-71`).
- Singleton Agent (`controller:13`).
- No system prompt; prompt module unreferenced.
- calculator is the only tool.
- Identity is stored but unused on the chat path (consumer grep).
- `session_id` defaults to a new uuid4 and is only echoed.
- No persistence of the answer.
- Static LiteLLM key, equal to the master key expression.
- EKS LiteLLM model list lacks the agentic_chat alias.
- `disable_spend_logs: true`; no virtual keys or budgets.
- RS256, `verify_aud=False`, no issuer/token_use check.
- `convert_token` can return `None`.
- `local` mock user; `agentcore` skips Auth.
- Excluded paths and `/ping` not excluded.
- Agent IRSA is secrets-only, with wildcard trust.
- AgentCore role holds Bedrock and KB permissions.
- Memory gateway user scoping.
- AgentCore read requires `session_id` and swallows errors.
- No time-range or limit in `GetSessionContextRequest`.
- `MemoryGatewayClient` has no callers.
- Four LiteLLM client unit tests contradict the code.
- No tests for agentic_chat or the middleware.

**INFERRED:**
- Starlette middleware order.
- 401 may surface as 500.
- `None.type` gives a 500.
- An explicit `session_id: null` breaks the response.
- A missing `LITELLM_KEY` prevents startup.
- The sync call blocks the event loop.
- LiteLLM rejects the missing alias.
- The pod restarts on every helm upgrade.
- On AgentCore, env is not provisioned.
- The master key confers proxy admin rights.
- The other agents' direct Bedrock calls lack EKS IAM permissions.

**UNVERIFIED:**
- That Strands `Agent.messages` accumulates across requests and is therefore shared across users.
- `str(AgentResult)` contents.
- Strands raw stream event names.
- OpenAI SDK retries.
- Whether concurrent calls to the singleton are safe.

## 10. Open questions

1. Strands 1.23.0: does `Agent.__call__`/`stream_async` append to `self.messages`, which conversation manager is the default, and is concurrent invocation on one instance allowed? To confirm: read `strands/agent/agent.py` and `agent/conversation_manager/*`, or run a two-call test against a stub endpoint.
2. Is an EKS deployment expected to add `anthropic.claude-sonnet-4-20250514-v1:0` to the LiteLLM chart (via the UI/DB), or is agentic_chat simply broken on EKS? To confirm: a live call, or the LiteLLM `/v1/models` listing.
3. Starlette 0.46.2: what status does an `HTTPException` raised in `BaseHTTPMiddleware.dispatch` produce, and do contextvars set there reach the endpoint? To confirm: a TestClient test with `ENVIRONMENT` unset and a bad token.
4. How is agentic_chat on AgentCore meant to get `LITELLM_KEY`, `LITELLM_API_ENDPOINT` and `ENVIRONMENT=agentcore`? The repo provides only a placeholder.
5. Was the token-forwarding design in `test_litellm_gateway_client.py:127-148` intentionally abandoned for the shared key?
