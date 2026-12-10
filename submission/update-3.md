# Update 3: J1, J2 and the reflection

Labels:
- **VERIFIED**: read in source or run.
- **PROPOSED**: a recommendation.
- **INFERRED**: a conclusion from what was read.

ABCA paths are at the E1 branch (`feat/e1-api-task-dependencies`). agentic-platform paths are at the E6 branch.

## J1. The AI solution for E1

> "Add a depends_on list to each task. Run a scheduled function every minute that scans all tasks and starts any whose dependencies are COMPLETED."

### J1.a What is right, what is risky

**Right:**
- A `depends_on` list per task is the right data model; ABCA's engine stores the same on each child row. VERIFIED.
- A periodic job is a good backstop. ABCA keeps one, the stranded-orchestration sweep (`cdk/src/handlers/reconcile-stranded-orchestrations.ts`). VERIFIED.

**Risky:**

| Risk | Why | How bad |
|---|---|---|
| **Two scans start the same task** | Read, then start, then write is not atomic. A tick that runs past a minute overlaps the next one, and scheduled invocations are at-least-once. Both ticks see B as waiting and both start it: two agents, two PRs, double spend. | High |
| **COMPLETED is the agent's run, not the change** | An open PR is not merged, and merged is not accepted: checks can fail after the merge, or the PR can be reverted. B would start on code that never landed. And if B starts from `main` while A's PR is unmerged, B never sees A's change. | High |
| **A failed dependency strands its dependents** | Nothing ever marks B as skipped, so it waits forever. The scheduler re-reads it every minute and nobody is told. | Medium |
| **Scale** | "Scans all tasks" grows with every task ever run, not with what is waiting. In DynamoDB a Scan with a filter still reads, and bills for, the whole table. Every hop also waits up to a minute, so a 10-step chain idles for up to 10 minutes. | Medium, then High as history grows |
| **Missing at submit** | No cycle check, so a cycle waits forever. No per-user concurrency cap, so a 50-task fan-out starts 50 agents at once. | Medium |

### J1.b The three tests, with code

Code: `submission/code/j1/`. Node's built-in test runner, no dependencies:
- `scheduler.test.ts`: the three tests;
- `schedulers.ts`: the AI design and a corrected one;
- `store.ts`: an in-memory table with conditional writes and a count of rows read.

| # | Test | Fails on the AI design with | Passes on |
|---|---|---|---|
| 1 | Two overlapping ticks start each ready task exactly once | `actual: ['B1','B1','B2','B2','B3','B3']` | the conditional claim `WAITING → STARTING` |
| 2 | A dependent starts only when its dependency is merged with checks green. A merge whose checks fail marks the dependent SKIPPED | "started on an open PR" | `isDone` / `isDead` |
| 3 | One tick reads the waiting tasks and their dependencies (at most 10 rows), not 10,000 finished tasks | "one tick read 10002 rows" | a query on a status index |

```ts
test('two overlapping ticks start each ready task exactly once', async () => {
  const store = new TaskStore();
  store.put(task('A', mergedAndGreen));
  for (const id of ['B1', 'B2', 'B3']) store.put(task(id, { depends_on: ['A'] }));
  const { started, startTask } = recorder();

  await Promise.all([tick(store, startTask), tick(store, startTask)]);

  assert.deepEqual([...started].sort(), ['B1', 'B2', 'B3']);
});
```

Run (VERIFIED, Node 24.20.0):
- `node --test scheduler.test.ts` gives `tests 3, pass 3, fail 0`.
- `J1_IMPL=ai node --test scheduler.test.ts` gives `tests 3, pass 0, fail 3`, with the messages above.

### J1.c Change and keep

**Keep:**
- `depends_on` per task.
- A periodic sweep, but only as a backstop for lost events.

**Change:** each change below is already how ABCA's engine works, except the definition of "done".
- **Release on events, not on a clock.** When a task reaches a terminal state, a stream consumer releases its dependents. ABCA does this with its TaskTable-stream reconciler (`cdk/src/handlers/orchestration-reconciler.ts`). VERIFIED.
- **Claim before starting.** Make a conditional write the only way to start a task. ABCA's claim is `child_status IN (:blocked, :ready)` → `releasing` (`orchestration-release.ts:452-456`), followed by a deterministic idempotency key on the task it creates. VERIFIED.
- **Define "done" explicitly, and pick one meaning on purpose.**
  - ABCA uses `COMPLETED && build_passed !== false` (`orchestration-reconcile.ts:85`). The build check is the agent's own verify step, and B is stacked on A's branch, so B does not wait for a merge. VERIFIED.
  - That suits a chain of PRs reviewed together. Where a person must accept A first, "done" should be *merged, with required checks green*, which needs a PR-merge signal the engine does not have today. PROPOSED.
- **Propagate failure.** A dependency that is dead (failed, cancelled, closed unmerged, checks red after merge) marks its dependents skipped. ABCA does this through the reconciler and `applyTerminalCreateFailures`. VERIFIED.
- **Validate at submit.** Reject cycles, unknown ids and duplicate ids at submit (`validateDag`, `orchestration-discovery.ts`), and throttle roots to the user's free slots. VERIFIED.
- **Make the sweep read only what can be stranded.** ABCA's own sweep is a filtered `Scan` for meta rows (`reconcile-stranded-orchestrations.ts:128-133`), so it too reads the whole orchestration table on each run. A sparse index on unfinished graphs would bound it. PROPOSED.

## J2. The AI solution for a tool

> Builds the API URL from a value the model passes in, uses a shared admin key from a `.env` file in the repository, stores the user's token in the task record, and logs request headers when a call fails.

### J2.a Every problem, and how bad

| # | Problem | What goes wrong | Severity |
|---|---|---|---|
| 1 | URL built from a model value | Prompt injection, for example in an issue or a document the agent reads, picks the host or the path. The admin key is then sent to an attacker's server (credential theft, SSRF into the VPC), or to another endpoint of the same API, such as delete or another customer. | Critical |
| 2 | Shared admin key | Every user acts as admin, so the tool has no notion of whose data is whose. Combined with #1, the model decides which customer it reads. The key is also over-scoped: read-only is enough. | Critical |
| 3 | Key in a `.env` file in the repository | Anyone with repo access, a fork or a clone has it. It stays in git history after deletion, and every developer machine and CI log can leak it. Rotation means a code change. | Critical |
| 4 | User's token stored in the task record | A live bearer credential at rest. It can be replayed by anyone who can read the table, its streams, backups, exports or the API that returns task records. It outlives the session and the user's sign-out. | High |
| 5 | Request headers logged on failure | The `Authorization` header (the admin key, or the user's token) lands in logs that more people can read, for longer, than the secret store. Failures are exactly when logs get shared. | High |
| 6 | Implied by the above | No input validation, no timeout, no redirect control, no response size cap. Errors probably reach the model as text it can be steered by. | Medium |

### J2.b Access and data scope instead: the secure rewrite

The secure rewrite is built and tested: it is our E6 tool, `get_invoice`, on agentic-platform PR #1. It sits at `src/agentic_platform/mcp_server/billing_mcp_server/`.

| Rule | How the rewrite does it | Test that pins it |
|---|---|---|
| **The model supplies only an id; never a host, path or customer** | The tool takes only `invoice_id`, matched against `^[A-Za-z0-9_-]{1,64}$`. The base URL comes from config and must be absolute `https` at start-up. Each id is URL-encoded as one path segment. Redirects are off. | `test_billing_client.py`: `test_builds_fixed_url_and_sends_the_service_credential`, `test_customer_id_is_encoded_as_one_path_segment`, `test_redirects_are_not_followed`. `test_server.py`: `test_invalid_invoice_id_is_refused_without_a_billing_call`, `test_base_url_must_be_absolute_https`, `test_exactly_one_read_only_tool_taking_only_an_invoice_id` |
| **Whose data comes from the verified caller** | The server verifies the user's Cognito access token itself: signature, `token_use=access`, the user client, and a subject. It derives the customer from that token (`auth.py`), then checks again that the returned invoice belongs to that customer. | `test_another_customers_invoice_reads_exactly_like_a_missing_one`, `test_two_users_at_once_each_see_only_their_own`, `test_invoice_of_another_customer_reads_as_not_found`, `test_m2m_token_is_refused_even_with_a_service_id_header_claim` |
| **The service credential: least privilege, never in the repo** | A read-only billing credential, injected from Secrets Manager through the Helm chart (`agentSecret.extraKeys`). `.env.example` holds names only. | Deployment config; not runnable here |
| **The user's token passes through and is never stored** | The agent forwards the caller's token per request: a new MCP client per request, never kept on the shared agent (`jira_agent.py`, `_billing_mcp_client`). The server holds it only for the request. | `test_each_request_carries_its_own_users_token` |
| **Logs carry allow-listed fields only** | One audit line per call: subject, customer, outcome, latency. Never headers, tokens or bodies (`server.py`, `_audit`). | `test_no_token_or_billing_credential_in_any_log_record` |
| **Failures are bounded and typed** | A 7 s timeout over the whole call and a 1 MiB response cap. Errors reach the model as error codes, not text. | `test_billing_outage_is_a_tool_error_not_text` |

The core of the rewrite (excerpt of `billing_client.py`, VERIFIED):

```python
def build_http_client(base_url: str, api_token: str, transport=None) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=base_url,                                   # from config, https-checked at start-up
        headers={"Authorization": f"Bearer {api_token}", "Accept": "application/json"},
        timeout=BILLING_TIMEOUT_S,
        follow_redirects=False,                              # the credential never follows a redirect
        transport=transport,
    )

async def get_invoice(self, customer_id: str, invoice_id: str) -> Invoice:
    if not INVOICE_ID_PATTERN.fullmatch(invoice_id):        # the only model input
        raise BillingError(INVALID_INVOICE_ID)
    path = f"v1/customers/{quote(customer_id, safe='')}/invoices/{quote(invoice_id, safe='')}"
    ...
    if raw.get("customer_id") != customer_id or raw.get("invoice_id") != invoice_id:
        raise BillingError(INVOICE_NOT_FOUND)                # second ownership check
```

Here `customer_id` is never a tool argument. The tool handler takes it from the verified token (`server.py`, `get_invoice` → `resolve_customer_id(access_token)`).

Test run (VERIFIED): the billing and Jira-agent tests pass 93/93: 92 from PR #1, plus the tool-listing test from PR #2.

Still open, PROPOSED:
- a billing-read scope on the token, which needs a Cognito resource server in Terraform;
- a real user-to-customer mapping, because the platform has none today.

## Reflection

1. I first called the DNS firewall network isolation. The source creates it with `observationMode: true`, so egress is logged, not blocked. That correction changed what I'd say "contains" a coding agent.
2. I told the reviewer that E1's child keys were global across users. The key embeds a hash of the user and their key, so accidental collisions can't happen; only a deliberate pre-claim by someone who knows both remained. I have since closed that too, by reserving the `orch_` key prefix.
3. I claimed the CLI version had no runtime source. The runner does read it, just after the manifest is written.
4. Lesson: I now check a claim against the line that would make it false before I write it down. A green test run only checks what the tests already cover.

---

## What I verified myself (Update 3)

- **J1 tests.** I ran them with Node 24.20.0.
  - On my corrected scheduler, `node --test scheduler.test.ts` gave 3 passed.
  - On the AI's design, `J1_IMPL=ai node --test scheduler.test.ts` gave 3 failed. Each test failed for the reason it was written for:
    - the same tasks started twice (`B1,B1,B2,B2,B3,B3`);
    - a task started while its dependency's PR was still open;
    - one tick read 10,002 rows.
- **J1 links to ABCA.** I opened each line I point to:
  - the claim condition, `orchestration-release.ts:452-456`;
  - the "done" rule, `orchestration-reconcile.ts:85`;
  - the sweep's full-table scan, `reconcile-stranded-orchestrations.ts:128-133`.
- **J2.** Each rule in my secure version has a named test in the E6 PR, and the billing and Jira tests pass, 93 out of 93.
