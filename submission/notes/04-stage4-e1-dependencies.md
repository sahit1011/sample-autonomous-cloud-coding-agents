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
