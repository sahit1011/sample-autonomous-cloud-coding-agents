# Stage 0: assignment requirements

Source: `assignment.pdf`, 6 pages, SHA-256 `c8075926c7a9a75dc8ba238567a0994d331f9fa74790977c8fcbe973e12baaa0`,
read in full on 2026-12-09. Quoted text is verbatim from the PDF unless marked `(assignment.txt)`.
Nothing here answers a question.

---

## 1. Assignment objectives (verbatim)

Header: "Physarum Software | Final round | One assignment, about 3 to 4 hours | Take-home, discussed on the call"

"What we are trying to do, and why":
> We build software with fleets of agents, on platforms we run ourselves. The engineer we want can read an unfamiliar platform quickly, explain how a request flows through its services, decide where a new capability belongs, use developer tools well, and tell whether a solution written by an AI tool is sound. A short call cannot show this. This take-home lets you work at your own pace with your own tools, and the call becomes a conversation about your thinking. There is no single right answer.

Framing paragraphs:
> A background coding agent is a coding assistant that works without you watching. You hand it a task such as "add a health-check endpoint to the orders service". It starts a clean, isolated environment, clones the repository, edits code, runs tests and lint, and opens a pull request. A person reviews it. Nobody sits in an IDE while it runs.
>
> The engineering is in everything around the agent: how tasks arrive, how work is queued and tracked, how the environment is kept safe, how cost is limited, and how we know the pull request is any good.

> An AI agent uses a language model to decide what to do next, call tools (search, look up a record, call an API) and answer a user. A **platform** lets a company run many agents safely: who can call them, how they reach models and data, how conversations are remembered, what each call costs, and how we know an answer was good. In the second repository below, an agent never talks to the model or the database directly. It uses shared gateways. That choice drives much of its design.

Figure 1. "Flow of one background coding task (simplified)":
Task sources (Slack, Jira, CLI, webhook) → Orchestrator (admit, queue, track state) → Isolated runtime (clone, edit, test, lint) → Pull request (with test results) → Human review (merge or revise). "Policies, budgets" points into Orchestrator; "Memory of past runs" points into Isolated runtime.

Figure 2. "One agent call on an agent platform (simplified, check it against the code)":
Client (app or user) → Agent server (FastAPI, /invocations, JWT). Agent server → LLM gateway (one door to models) → Language models; → Memory gateway (conversation history) → Session store; → Retrieval gateway (knowledge base search) → Knowledge base; ↓ Tool servers (MCP) (search, lookup, actions).

---

## 2–4. Questions, sub-questions and scenarios (verbatim)

Each question has the same form in the PDF: a **What we are trying to achieve** scenario and a **Think about** list.

### Part 1. Understand the platforms (Update 1)

#### U1. Follow one background coding task (ABCA)
- **Scenario:** A developer runs the CLI with "fix the typo in the README of repo X". Walk us through what happens until a pull request exists.
- **Sub-questions:**
  - U1.a Which component receives it, what is checked before any compute is spent, and which stages follow. Name the files that own each stage (start with agent/src/pipeline.py and cdk/src/handlers/).
  - U1.b Where task state is kept, and what happens if the runtime crashes halfway.
  - U1.c What limits exist (budgets, concurrency, policy rules, isolation) and where each is enforced.

#### U2. Follow one chat message (agentic platform)
- **Scenario:** A user asks the chat agent, "Summarise what we discussed yesterday." Walk us through every service and file the request touches until the answer streams back.
- **Sub-questions:**
  - U2.a Which layer is a thin server, which holds business logic, and which holds the agent (start with src/agentic_platform/agent/agentic_chat/).
  - U2.b Where identity enters, where history is read and written, and what is sent to the model.
  - U2.c Why agents here do not hold cloud credentials and call gateways instead. What does that gain, and what does it cost?

#### U3. Put the two together
- **Scenario:** Imagine one company runs both: a fleet of background coding agents and a set of chat agents. They should not each build their own model access, memory, tools and cost tracking.
- **Sub-questions:**
  - U3.a Sketch (a box diagram is fine) which parts you would share between the two and which stay separate.
  - U3.b What would the coding agent gain from the gateways in Figure 2? What would be hard?
  - U3.c Name the two biggest risks of sharing.

### Part 2. Extend the platforms (Update 2)

Part preamble (applies to every Part 2 answer):
> Answer E1, then one of E2 to E6, then one of P1, P2, D1, D2. For each: where it plugs in (files and interfaces), what changes in data and API shapes, tests you would add, and what can go wrong.

#### E1. Required: run agents one after another, with dependencies
- **Scenario:** Task B ("add an API endpoint that uses the new column") needs task A ("add the column") to be finished first, and B must start from A's branch. Today, sub-issues of a Linear or Jira ticket are released in order. We want this for any task.
- **Sub-questions:**
  - E1.a How is a dependency captured: in the task record, in a separate table, or in the ticket? What are the tradeoffs?
  - E1.b What does "A is finished" mean: PR opened, tests green, or merged? Does it change what B starts from?
  - E1.c What if A fails, is abandoned, or two tasks depend on each other? How do you avoid starting B twice?

"Then pick one:"

#### E2. Add GitLab as another source of tasks
- **Scenario:** A team on GitLab labels an issue "agent" and expects a merge request back. Today a task is a GitHub repository plus a description, and the result is a pull request.
- **Sub-questions:**
  - E2.a What changes at intake, repository access and credentials, the publish step, and the job that checks whether a pull request was merged?
  - E2.b What new fields do records need, and what happens to old records?
  - E2.c What common interface do you build so a third provider is cheap?

#### E3. Work across more than one repository, and extend the schema
- **Scenario:** One change needs a service repository and a client library to change together. The user submits one task and expects two linked pull requests, each with an acceptance checklist.
- **Sub-questions:**
  - E3.a What does the task record look like if it names several repositories? Which shared types must stay in sync (see cdk/src/handlers/shared/types.ts and its mirrors)?
  - E3.b If one repository succeeds and the other fails, what is the final status?
  - E3.c How do old tasks keep working after the schema change?

#### E4. Capture more metrics
- **Scenario:** We want: share of agent PRs merged with no human edits, cost per merged PR, tokens per user and per agent per week, and time from submit to first PR.
- **Sub-questions:**
  - E4.a What do you record, where, and at which step? Is the right place the agent, the orchestrator or a gateway?
  - E4.b How do you avoid counting a retried task twice, or a PR merged after the sweep that looks for it?
  - E4.c Which of these numbers could mislead us, and what would you add beside cost to judge value?

#### E5. Ask a human before a risky action
- **Scenario:** A refund agent drafts a refund, then waits for a person to approve before it calls the payment API. The same pattern applies to a coding agent that wants to change a CI workflow file.
- **Sub-questions:**
  - E5.a How do you pause a task or conversation and resume it later, maybe on another server?
  - E5.b What state is stored, where, and what happens if nobody ever approves?
  - E5.c How is the approval tied to the exact change that was reviewed, so it cannot be reused for a different one?

#### E6. Add a new tool through a tool server (MCP)
- **Scenario:** An agent needs a read-only tool get_invoice(invoice_id) that calls an internal billing API and must not be able to change anything.
- **Sub-questions:**
  - E6.a Where does the tool live, how does the agent discover it, and how is it authenticated?
  - E6.b What happens when it is slow, fails, or returns something huge?
  - E6.c How do you stop the model calling it with another customer's id?

"Then pick one platform or developer-tools question:"

#### P1. Many teams, one platform
- **Scenario:** Ten teams share the platform. One team's agents must not read another team's memory, and one team must not be able to spend the whole budget.
- **Sub-questions:**
  - P1.a Where do tenant identity, quotas and budgets live, and where are they enforced?
  - P1.b What breaks first at ten times the traffic: models, queues, storage or humans?

#### P2. See one request across services
- **Scenario:** A user says "the agent gave a wrong answer at 3:10 pm yesterday." You have to find out why.
- **Sub-questions:**
  - P2.a What would you record on each hop (identifiers, inputs, tool calls, versions, cost) so the full path can be rebuilt?
  - P2.b What do the repositories already provide (look for telemetry, progress events and watch commands), and what is missing?
  - P2.c How would you replay a failed run safely?

#### D1. The developer loop
- **Scenario:** A new engineer joins and has to change the platform on day one.
- **Sub-questions:**
  - D1.a What is the fastest path to run it locally and run its tests? Read mise.toml and the Makefile, and tell us what you would change to shorten it.
  - D1.b How does a developer follow a running agent task and debug a failed one? What tool would you add?

#### D2. Quality gates for human and agent code
- **Scenario:** Both repositories ship an AGENTS.md file and run lint, tests and security scans before merge.
- **Sub-questions:**
  - D2.a What is AGENTS.md for, and what would you put in it (and keep out of it) so a coding agent behaves well in your repository?
  - D2.b Which checks must run before an agent's pull request is trusted, and which run only before merge? What would you add?

### Part 3. Judge solutions written by AI tools (Update 3)

Part preamble:
> An AI tool will often give you a confident answer. Your job is to know if it is right. Answer J1, then one of J2 or J3. Treat each snippet as if a tool gave it to you in answer to the question above it.

#### J1. The AI solution for E1 (dependencies)
- **Scenario (AI answer under review):** The tool answers: "Add a depends_on list to each task. Run a scheduled function every minute that scans all tasks and starts any whose dependencies are COMPLETED."
- **Sub-questions:**
  - J1.a What is right and what is risky? Think about scale, two scans starting the same task, and what COMPLETED means (PR open is not merged, and merged is not accepted).
  - J1.b Write the three tests you would ask for before trusting it.
  - J1.c What would you change and what would you keep?

#### J2. The AI solution for a tool (E6 or E2)
- **Scenario (AI answer under review):** The tool writes code that builds the API URL from a value the model passes in, uses a shared admin key from a .env file in the repository, stores the user's token in the task record, and logs request headers when a call fails.
- **Sub-questions:**
  - J2.a List every problem you can find and say how bad each is.
  - J2.b How should access and data scope be handled instead?

#### J3. "All 40 tests pass"
- **Scenario:** An agent opens a pull request and says "added metrics, all 40 tests pass, lint is clean". The tests mock the database, the clock and the language model.
- **Sub-questions:**
  - J3.a What do you still not know after reading that?
  - J3.b What would you check yourself, in what order, and what would make you reject it?
  - J3.c Who should check an agent's work: the same agent, another agent, or a person? Say when each is enough.

#### Reflection
> Finish with a short reflection (5 lines at most): what did you learn while working that would change one of your earlier answers?

---

## 5. Mandatory versus optional

"How it is organised" table (verbatim):

| Update | What you answer | Rough time |
|---|---|---|
| 1. Understand | U1, U2, U3 (all required) | about 1 hour, including reading |
| 2. Extend | E1 (required), plus one of E2 to E6, plus one of P1, P2, D1, D2 | about 1.5 hours |
| 3. Judge AI work | J1 (required), plus one of J2 or J3, then a short reflection | about 45 minutes |

| Item | Status in PDF | Our selection |
|---|---|---|
| U1, U2, U3 | Required | All three |
| E1 | Required | E1 |
| E2, E3, E4, E5, E6 | Choose exactly one | **E6** |
| P1, P2, D1, D2 | Choose exactly one | **P2** |
| J1 | Required | J1 |
| J2, J3 | Choose exactly one | **J2** |
| Reflection | Required ("Finish with") | Yes |
| Code | Optional ("Code is optional") | None by default |
| AI chat sharing | Conditional: "If you use GPT, Claude or a similar tool" (we do, so it applies) | Required for us |
| "what I verified myself" note | One per update | Required for us |

---

## 6. Repository links and commit constraints (verbatim)

| Item | Link / path | Commit constraint |
|---|---|---|
| Repository 1, ABCA (background coding agents on AWS) | https://github.com/aws-samples/sample-autonomous-cloud-coding-agents | **None stated.** The agent guide link points at `blob/main`. |
| Repository 2, agentic platform | https://github.com/aws-samples/sample-agentic-platform/tree/d94cc2fe58f530e47a1c51e032fa30f269690198 | "(pinned commit, please use exactly this one)" |
| ABCA docs site | https://aws-samples.github.io/sample-autonomous-cloud-coding-agents/ | n/a |
| ABCA agent guide | https://github.com/aws-samples/sample-autonomous-cloud-coding-agents/blob/main/AGENTS.md | `main` |
| ABCA design docs | "Design docs in the repo: docs/design/ARCHITECTURE.md and docs/design/ORCHESTRATOR.md." | `main` |
| Agentic platform agent guide | https://github.com/aws-samples/sample-agentic-platform/blob/d94cc2fe58f530e47a1c51e032fa30f269690198/AGENTS.md "Also src/agentic_platform/AGENTS.md in the repo." | Pinned |

Other repo paths the PDF names: `agent/src/pipeline.py`, `cdk/src/handlers/` (U1); `src/agentic_platform/agent/agentic_chat/` (U2); `cdk/src/handlers/shared/types.ts` "and its mirrors" (E3); `mise.toml`, "the Makefile" (D1); `AGENTS.md` in both repos (D2).

Infrastructure constraint: "You do not need an AWS account and you do not need to deploy anything."

---

## 7. Expected deliverables

- **Update 1:** answers to U1, U2, U3.
- **Update 2:** answers to E1, one of E2–E6, one of P1/P2/D1/D2. Each must cover "where it plugs in (files and interfaces), what changes in data and API shapes, tests you would add, and what can go wrong."
- **Update 3:** answers to J1, one of J2/J3, and a reflection of "5 lines at most".
- **Per update:** the AI chats "unedited" (share link, or pasted prompts and replies), plus "a short note per update: 'what I verified myself'".
- **Style:** "Short, specific answers beat long essays." "A clear plan with real file paths beats a half-finished patch."
- **For the call:** "Bring your notes and your chats." "No slides needed."

Evaluation criteria ("What we look at", verbatim):
- Accuracy: file paths, names and flows match the repository, not a guess.
- Depth: you followed the code, not only the README.
- Design judgment: tradeoffs, failure cases, data changes and tests are thought through.
- Reasoning with AI: good questions, checking its answers, changing your mind when a new fact appears.
- Clear writing: another engineer could act on your notes.

---

## 8. Submission instructions (verbatim)

- "Send three short updates by replying to the invitation email, as you go. Send each when it is ready."
- "If you use GPT, Claude or a similar tool for any part of this, share the chat threads (use the tool's share link) or paste the prompts and replies, unedited, for all three updates."
- "Do not paste secrets or personal data into a chat you share."
- "Questions about the task are welcome. Reply to the invitation email."

## 9. Deadlines and communication

- PDF: "spread as you like before **[deadline date and time, IST]**". The PDF date is a template placeholder.
- `(assignment.txt)`: "Send everything by Wednesday 9 December, 6:00 PM IST." and "If you need more time, please let us know."
- Updates are sent "as you go", "each when it is ready". There is no fixed time per update.
- The call: "Expect questions such as: why this design, what breaks at 100 times the load, and what you would do if a reviewer pushed back on one part." `(assignment.txt)`: "Your slot will follow separately."

---

## 10. Ambiguities that need clarification

| # | Ambiguity | Why it matters | Proposed handling |
|---|---|---|---|
| A1 | The PDF deadline is a placeholder. The concrete date appears only in the email text. | Time budget. | Treat `assignment.txt` as authoritative: 9 Dec 2026, 18:00 IST. |
| A2 | ABCA has no pinned commit; its links point at `main`. | Paths and line numbers can drift if `main` moves before review. | Pin our analysis to `681770d5`, and state that commit in every update. |
| A3 | Figure 2 says "check it against the code". | The diagram may not match the code. Repeating it uncritically would fail "Accuracy". | In U2, list confirmed and contradicted boxes and arrows explicitly. |
| A4 | E6 doesn't name a repository. Figure 2 puts "Tool servers (MCP)" on the agentic platform, while J2 (which reviews "E6 or E2") mentions "the task record", an ABCA concept. | Decides where E6 "plugs in". | **Needs your decision.** Option a: agentic platform is the primary design, with a short note on ABCA (recommended, since MCP servers already exist there). Option b: design for both. |
| A5 | P2 says "the agent gave a wrong answer", which sounds like a chat agent. But it points to "progress events and watch commands", which are ABCA features, and to "the repositories" in the plural. | Decides which request path P2 traces. | **Needs your decision.** Option a: the chat request on the agentic platform is the main case, with a section on ABCA coverage (recommended). Option b: treat both equally. |
| A6 | E1 states "Today, sub-issues of a Linear or Jira ticket are released in order." | This is a factual claim about ABCA. If it's wrong, E1's baseline is wrong. | Verify in code during Stage 1 or 2. Don't assume it. |
| A7 | J1 uses the status COMPLETED. | Whether ABCA has that exact status, and what it means there, shapes the J1 critique. | Verify the status enum in ABCA during Stage 1. |
| A8 | U1 says "the CLI" and U2 says "the chat agent". | Which CLI, and which of several chat agents? | U2 is settled by the PDF's pointer to `agentic_chat/`. For U1, find the CLI entry point in Stage 1. |
| A9 | The update format isn't specified (inline email text or attachments). | Packaging only. | Write Markdown that pastes cleanly into an email. Confirm with you before sending. |
| A10 | "use the tool's share link": Claude Code has no share link. | How to meet the chat-sharing requirement. | Use the PDF's alternative: "paste the prompts and replies, unedited". Decide the export method before Update 1. |

---

## Question coverage matrix

"Expected evidence" and "Planned deliverable" are our plan, not PDF text.

| Question ID | Exact requirement | Scenario | Mandatory/Optional | Expected evidence | Planned deliverable |
|---|---|---|---|---|---|
| U1 | Follow one background coding task (ABCA). Walk us through what happens until a pull request exists. U1.a receiving component, pre-compute checks, stages, owning files; U1.b where state is kept, crash halfway; U1.c limits and where enforced | CLI: "fix the typo in the README of repo X" | Mandatory | Call path from the CLI through `cdk/src/handlers/` to `agent/src/pipeline.py` with file:line; task state store and its schema; crash and recovery code; where each limit is enforced, with tests | Update 1: staged flow table plus a small diagram |
| U2 | Follow one chat message (agentic platform). Walk us through every service and file the request touches until the answer streams back. U2.a thin server / business logic / agent layers; U2.b identity, history read and write, model payload; U2.c why gateways, gain and cost | "Summarise what we discussed yesterday." | Mandatory | Call path from `agentic_chat/` through the gateway clients to the gateway services, with file:line; JWT handling; memory read and write calls; what goes into the LLM request; IRSA/IAM config; Figure 2 checked against the code | Update 1: hop-by-hop table, Figure 2 corrections, gain/cost table |
| U3 | Put the two together. U3.a share vs separate (box diagram); U3.b coding-agent gains from gateways, and what is hard; U3.c two biggest risks | One company runs both fleets; avoid duplicated model access, memory, tools and cost tracking | Mandatory | Derived from the U1 and U2 evidence: concrete counterpart components in each repo | Update 1: box diagram, share/separate table, two risks |
| E1 | Run agents one after another, with dependencies. E1.a how captured, tradeoffs; E1.b meaning of "finished", effect on B's start point; E1.c failure, abandonment, cycles, no double start | Task A "add the column" → Task B "add an API endpoint that uses the new column", B starts from A's branch | Mandatory | Current task record schema and status machine; current Linear/Jira sub-issue ordering code (A6); branch and PR handling; concurrency and admission code | Update 2: design (extension point, data/API changes, flow, alternatives, failures, tests) |
| E2 | Add GitLab as another source of tasks | GitLab issue labelled "agent" → merge request | Optional (pick one of E2–E6) | — | Not answered (not selected) |
| E3 | Work across more than one repository, and extend the schema | Service repo plus client library → two linked PRs with checklists | Optional (pick one of E2–E6) | — | Not answered (not selected) |
| E4 | Capture more metrics | Merged-without-edits share, cost per merged PR, tokens per user/agent/week, submit-to-first-PR | Optional (pick one of E2–E6) | — | Not answered (not selected) |
| E5 | Ask a human before a risky action | Refund approval; CI workflow file change | Optional (pick one of E2–E6) | — | Not answered (not selected) |
| E6 | Add a new tool through a tool server (MCP). E6.a where it lives, discovery, authentication; E6.b slow, failing, huge responses; E6.c stop calls with another customer's id | Read-only `get_invoice(invoice_id)` calling an internal billing API, must not change anything | Selected (pick one of E2–E6) | Existing MCP servers in `src/agentic_platform/mcp_server/`; how agents discover and authenticate to tools; identity propagation to the tool | Update 2: design in the same structure as E1 |
| P1 | Many teams, one platform | Ten teams, memory isolation, budget isolation | Optional (pick one of P1/P2/D1/D2) | — | Not answered (not selected) |
| P2 | See one request across services. P2.a what to record per hop; P2.b what exists (telemetry, progress events, watch commands) and what is missing; P2.c safe replay | "the agent gave a wrong answer at 3:10 pm yesterday." | Selected (pick one of P1/P2/D1/D2) | agentic-platform: `core/middleware/telemetry_middleware.py`, `core/observability/*`; ABCA: `cli/src/commands/watch.ts`, progress events (`agent/tests_emulator/test_progress_events.py`); trace/correlation ID propagation | Update 2: per-hop record table, existing-vs-missing table, replay design |
| D1 | The developer loop | New engineer changes the platform on day one | Optional (pick one of P1/P2/D1/D2) | — | Not answered (not selected) |
| D2 | Quality gates for human and agent code | Both repos ship AGENTS.md and run checks before merge | Optional (pick one of P1/P2/D1/D2) | — | Not answered (not selected) |
| J1 | The AI solution for E1. J1.a right vs risky (scale, double start, COMPLETED semantics); J1.b three tests; J1.c change vs keep | "Add a depends_on list to each task. Run a scheduled function every minute that scans all tasks and starts any whose dependencies are COMPLETED." | Mandatory | Contrast with our E1 design and with the real status enum (A7) and admission code | Update 3: critique table, three test specs, keep/change list |
| J2 | The AI solution for a tool (E6 or E2). J2.a every problem with severity; J2.b how access and data scope should work | Model-built URL; shared admin key in a repo `.env`; user token stored in the task record; request headers logged on failure | Selected (pick one of J2/J3) | Contrast with our E6 design and with how the platforms actually handle credentials and logging | Update 3: problem/severity table, corrected access model |
| J3 | "All 40 tests pass" | Agent PR claims 40 passing tests with DB, clock and LLM mocked | Optional (pick one of J2/J3) | — | Not answered (not selected) |
| Reflection | What did you learn while working that would change one of your earlier answers? | — | Mandatory, 5 lines at most | A real change of mind recorded during Stages 1–6 | Update 3: up to 5 lines |
| (per update) | "what I verified myself" note, plus unedited AI chats | — | Mandatory for us (we use AI) | Running log of what was checked by hand | One note per update, plus the chat export |
