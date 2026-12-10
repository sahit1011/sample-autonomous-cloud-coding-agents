/**
 *  MIT No Attribution
 *
 *  Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
 *
 *  Permission is hereby granted, free of charge, to any person obtaining a copy of
 *  the Software without restriction, including without limitation the rights to
 *  use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 *  the Software, and to permit persons to whom the Software is furnished to do so.
 *
 *  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *  SOFTWARE.
 */

/**
 * POST /v1/orchestrations — submit tasks with dependencies between them.
 *
 * The declarative tier of the orchestration graph source: the caller supplies
 * the DAG, and the same executor that runs Linear and Jira epics validates,
 * seeds, gates, stacks and releases it. Only the roots are started here; the
 * TaskTable-stream reconciler starts each dependent once all its predecessors
 * succeeded, and the stranded-orchestration sweep recovers lost events.
 *
 * Served by the create-task Lambda (create-task.ts dispatches on the route)
 * rather than a function of its own: the root stack is at its CloudFormation
 * resource budget (synthesis/budgets.ts), and a new function costs a role, a
 * policy and a permission on top of the routes.
 */

import { createHash } from 'crypto';
import { DeleteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { ulid } from 'ulid';
import { createTaskCore } from './create-task-core';
import { extractUserId, getHeader } from './gateway';
import { logger } from './logger';
import { discoverOrchestration } from './orchestration-discovery';
import { declarativeGraphSource } from './orchestration-graph-source';
import { INTEGRATION_NODE_SUFFIX } from './orchestration-integration-node';
import {
  applyTerminalCreateFailures,
  isConditionalCheckFailed,
  readConcurrencyBudget,
  releaseReadyChildren,
} from './orchestration-release';
import { deriveOrchestrationId, loadOrchestration, type OrchestrationReleaseContext } from './orchestration-store';
import { toOrchestrationSummary } from './orchestration-summary';
import { ErrorCode, errorResponse, successResponse } from './response';
import type { CreateOrchestrationRequest } from './types';
import { makeDocClient } from './ua';
import {
  isValidIdempotencyKey,
  isValidRepo,
  isValidTaskDescriptionLength,
  MAX_TASK_DESCRIPTION_LENGTH,
  parseBody,
} from './validation';

const ddb = makeDocClient();
const ORCHESTRATION_TABLE = process.env.ORCHESTRATION_TABLE_NAME!;
const USER_CONCURRENCY_TABLE = process.env.USER_CONCURRENCY_TABLE_NAME!;

/**
 * Most tasks one graph may hold. Chosen by the project owner (2026-12-09): two DynamoDB
 * BatchWriteItem calls of 25 rows seed it, well inside the 15 s API request. It bounds how much
 * work one request creates now that the route is exempt from the WAF's 8 KB body limit
 * (task-api.ts); the body itself is bounded by API Gateway's payload limit, and the shared title
 * and description are cut visibly at seed (orchestration-store.ts, PARENT_CONTEXT_MAX_CHARS).
 */
const MAX_ORCHESTRATION_TASKS = 50;

/** The per-user slot count roots are throttled to; the TaskApi construct sets it with the routes. */
function maxConcurrentTasksPerUser(): number {
  const raw = process.env.MAX_CONCURRENT_TASKS_PER_USER;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`MAX_CONCURRENT_TASKS_PER_USER must be a positive integer, got ${raw}`);
  }
  return value;
}

/**
 * A task id becomes the row's sort key and part of the child's idempotency key,
 * ``orch_<32 hex>_<id>_<26-char ULID salt>``, which createTaskCore caps at 128
 * characters of ``[A-Za-z0-9_-]`` (orchestration-release.ts). 128 - 37 - 1 - 1 - 26 = 63.
 */
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,63}$/;

/** The engine's default branch for diamond merges; every other caller passes the same. */
const DEFAULT_BRANCH = 'main';

/**
 * The row that claims a graph's id for one request before anything is seeded. A ``<kind>#``
 * sort key, like the engine's dedup markers: ``loadOrchestration`` does not read it as a task and
 * the stranded sweep, which scans for ``#meta`` rows, never sees it. Task ids cannot contain ``#``.
 */
const CLAIM_SK = 'claim#api';

/**
 * How long a claim keeps a second request with the same key out. Twice the create-task Lambda's
 * 15 s timeout (task-api.ts, API_HANDLER_TIMEOUT_SECONDS), so a lapsed claim belongs to a request
 * that has ended, with room for clock skew between Lambda hosts. A request that died while
 * seeding leaves the claim to lapse; the next retry then seeds again (the seed is idempotent).
 */
const CLAIM_LEASE_MS = 30_000;

/**
 * SHA-256 of the request's graph in one canonical form: fields in a fixed order, tasks sorted by
 * id and dependencies sorted, so the same graph sent with its keys or its tasks in another order
 * hashes the same.
 */
function graphHash(body: CreateOrchestrationRequest): string {
  const tasks = [...body.tasks]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((t) => [t.id, t.task_description, [...(t.depends_on ?? [])].sort()]);
  const canonical = JSON.stringify([body.repo, body.title ?? null, body.description ?? null, tasks]);
  return createHash('sha256').update(canonical).digest('hex');
}

type Claim = { readonly kind: 'claimed' } | { readonly kind: 'refused'; readonly response: APIGatewayProxyResult };

/**
 * Take the graph id for this request. Two requests with one key race here, and DynamoDB lets one
 * through: the other is told the graph exists (200), is still being made (409, retry), or was
 * made from a different request (409).
 */
async function claimGraph(orchestrationId: string, hash: string, requestId: string): Promise<Claim> {
  const now = Date.now();
  try {
    await ddb.send(new PutCommand({
      TableName: ORCHESTRATION_TABLE,
      Item: { orchestration_id: orchestrationId, sub_issue_id: CLAIM_SK, payload_sha256: hash, lease_expires_at: now + CLAIM_LEASE_MS },
      ConditionExpression: 'attribute_not_exists(sub_issue_id) OR (payload_sha256 = :hash AND lease_expires_at < :now)',
      ExpressionAttributeValues: { ':hash': hash, ':now': now },
    }));
    return { kind: 'claimed' };
  } catch (err) {
    if (!isConditionalCheckFailed(err)) throw err;
  }
  const claim = await ddb.send(new GetCommand({
    TableName: ORCHESTRATION_TABLE,
    Key: { orchestration_id: orchestrationId, sub_issue_id: CLAIM_SK },
    ConsistentRead: true,
  }));
  if (claim.Item?.payload_sha256 !== hash) {
    return { kind: 'refused', response: errorResponse(409, ErrorCode.DUPLICATE_TASK, 'This Idempotency-Key was already used for a different request.', requestId) };
  }
  const existing = await loadOrchestration(ddb, ORCHESTRATION_TABLE, orchestrationId);
  if (existing) {
    return { kind: 'refused', response: successResponse(200, toOrchestrationSummary(orchestrationId, existing.meta.repo, existing.children), requestId) };
  }
  return { kind: 'refused', response: errorResponse(409, ErrorCode.DUPLICATE_TASK, 'A request with this Idempotency-Key is still being processed; retry later.', requestId) };
}

/** Give the key back when the graph was refused and nothing was stored. */
async function releaseClaim(orchestrationId: string): Promise<void> {
  await ddb.send(new DeleteCommand({
    TableName: ORCHESTRATION_TABLE,
    Key: { orchestration_id: orchestrationId, sub_issue_id: CLAIM_SK },
  }));
}

/** Where a request's graph is filed: per user, per idempotency key. */
function parentRef(userId: string, key: string): string {
  return `api:${userId}:${key}`;
}

/** Boundary validation of the parts the engine does not check itself. Returns an error message or null. */
function validateRequest(body: CreateOrchestrationRequest): string | null {
  if (typeof body.repo !== 'string' || !isValidRepo(body.repo)) {
    return 'repo must be in owner/repo format.';
  }
  if (body.title !== undefined && typeof body.title !== 'string') return 'title must be a string.';
  if (body.description !== undefined && typeof body.description !== 'string') return 'description must be a string.';
  if (!Array.isArray(body.tasks) || body.tasks.length === 0) {
    return 'tasks must be a non-empty array.';
  }
  if (body.tasks.length > MAX_ORCHESTRATION_TASKS) {
    return `a graph may hold at most ${MAX_ORCHESTRATION_TASKS} tasks.`;
  }
  for (const task of body.tasks) {
    if (typeof task !== 'object' || task === null) return 'each task must be an object.';
    if (typeof task.id !== 'string' || !TASK_ID_PATTERN.test(task.id)) {
      return 'each task id must be 1-63 characters of letters, digits, "-" or "_".';
    }
    // The engine recognises its synthetic fan-in node by this suffix and gives
    // it a merge-only prompt, so a caller's task must not carry it.
    if (task.id.endsWith(INTEGRATION_NODE_SUFFIX)) {
      return `task id ${task.id} must not end with "${INTEGRATION_NODE_SUFFIX}".`;
    }
    if (typeof task.task_description !== 'string' || task.task_description.trim().length === 0) {
      return `task ${task.id} needs a task_description.`;
    }
    if (!isValidTaskDescriptionLength(task.task_description)) {
      return `task ${task.id}: task_description exceeds maximum length of ${MAX_TASK_DESCRIPTION_LENGTH} characters.`;
    }
    if (task.depends_on !== undefined
      && (!Array.isArray(task.depends_on) || !task.depends_on.every((d: unknown) => typeof d === 'string'))) {
      return `task ${task.id}: depends_on must be an array of task ids.`;
    }
  }
  return null;
}

export async function createOrchestration(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  const requestId = ulid();

  try {
    // Read before anything is stored, so a misconfigured function seeds nothing.
    const maxConcurrent = maxConcurrentTasksPerUser();
    const userId = extractUserId(event);
    if (!userId) {
      return errorResponse(401, ErrorCode.UNAUTHORIZED, 'Missing or invalid authentication.', requestId);
    }

    const body = parseBody<CreateOrchestrationRequest>(event.body);
    if (!body) {
      return errorResponse(400, ErrorCode.VALIDATION_ERROR, 'Request body must be valid JSON.', requestId);
    }
    const invalid = validateRequest(body);
    if (invalid) {
      return errorResponse(400, ErrorCode.VALIDATION_ERROR, invalid, requestId);
    }

    const idempotencyKey = getHeader(event.headers, 'Idempotency-Key');
    if (idempotencyKey !== undefined && !isValidIdempotencyKey(idempotencyKey)) {
      return errorResponse(400, ErrorCode.VALIDATION_ERROR, 'Idempotency-Key must be 1-128 characters of letters, digits, "-" or "_".', requestId);
    }
    const ref = parentRef(userId, idempotencyKey ?? requestId);

    const orchestrationId = deriveOrchestrationId(ref);
    const claim = await claimGraph(orchestrationId, graphHash(body), requestId);
    if (claim.kind === 'refused') return claim.response;

    // A repeated request returns the graph it created, unchanged. Going through
    // discovery would EXTEND an existing graph with any task it lacks, which is
    // right for a re-labelled epic and wrong for an idempotent retry.
    const existing = await loadOrchestration(ddb, ORCHESTRATION_TABLE, orchestrationId);
    if (existing) {
      logger.info('Orchestration submit replay', {
        orchestration_id: existing.meta.orchestration_id, user_id: userId, request_id: requestId,
      });
      return successResponse(200, toOrchestrationSummary(existing.meta.orchestration_id, existing.meta.repo, existing.children), requestId);
    }

    const releaseContext: OrchestrationReleaseContext = {
      platform_user_id: userId,
      channel_source: 'api',
      ...((body.title || body.description) && {
        parent_context: {
          ...(body.title && { title: body.title }),
          ...(body.description && { description: body.description }),
        },
      }),
    };

    const discovery = await discoverOrchestration({
      ddb,
      tableName: ORCHESTRATION_TABLE,
      parentIssueRef: ref,
      credentialsRef: `api:${userId}`,
      repo: body.repo,
      now: new Date().toISOString(),
      releaseContext,
      graphSource: declarativeGraphSource(body.tasks.map((t) => ({
        id: t.id,
        description: t.task_description,
        depends_on: t.depends_on ?? [],
      }))),
    });

    switch (discovery.kind) {
      case 'rejected':
        // Cycle, dependency on an unknown id, or duplicate id. Nothing was stored.
        await releaseClaim(orchestrationId);
        return errorResponse(400, ErrorCode.VALIDATION_ERROR, discovery.message, requestId);
      case 'error':
        await releaseClaim(orchestrationId);
        return errorResponse(503, ErrorCode.SERVICE_UNAVAILABLE, discovery.message, requestId);
      case 'single_task':
        // declarativeGraphSource answers no_children only for an empty list,
        // which validateRequest refuses.
        throw new Error('Orchestration discovery found no tasks in a validated non-empty request');
      case 'extended': {
        // A concurrent request with the same key seeded first.
        const raced = await loadOrchestration(ddb, ORCHESTRATION_TABLE, discovery.orchestrationId);
        if (!raced) throw new Error(`Orchestration ${discovery.orchestrationId} vanished after seeding`);
        return successResponse(200, toOrchestrationSummary(discovery.orchestrationId, raced.meta.repo, raced.children), requestId);
      }
      case 'seeded':
        break;
    }

    const snapshot = await loadOrchestration(ddb, ORCHESTRATION_TABLE, discovery.orchestrationId);
    if (!snapshot) throw new Error(`Orchestration ${discovery.orchestrationId} not readable after seeding`);

    // Roots only, throttled to the user's free slots; the rest stay ready for
    // the reconciler (a sibling finishing) or the stranded sweep.
    const budget = await readConcurrencyBudget(ddb, USER_CONCURRENCY_TABLE, userId, maxConcurrent);
    const now = new Date().toISOString();
    const results = await releaseReadyChildren(
      ddb, ORCHESTRATION_TABLE, snapshot.children, snapshot.meta.release_context,
      createTaskCore, now, snapshot.children, DEFAULT_BRANCH, budget,
    );
    // A root refused for good (guardrail, repo not onboarded, budget) never
    // becomes a task, so no task event will skip its dependents: do it here.
    const settled = await applyTerminalCreateFailures(
      ddb, ORCHESTRATION_TABLE, discovery.orchestrationId, snapshot.children, results, now,
    );
    const started = new Map(results.flatMap((r) => (r.kind === 'released' ? [[r.subIssueId, r.taskId] as const] : [])));
    const view = settled.map((c) => {
      const taskId = started.get(c.sub_issue_id);
      return taskId ? { ...c, child_status: 'released' as const, child_task_id: taskId } : c;
    });

    logger.info('Orchestration submitted', {
      orchestration_id: discovery.orchestrationId,
      user_id: userId,
      repo: body.repo,
      child_count: discovery.childCount,
      roots_started: started.size,
      concurrency_budget: budget,
      request_id: requestId,
    });
    return successResponse(201, toOrchestrationSummary(discovery.orchestrationId, body.repo, view), requestId);
  } catch (err) {
    logger.error('Failed to create orchestration', { error: String(err), request_id: requestId });
    return errorResponse(500, ErrorCode.INTERNAL_ERROR, 'Internal server error.', requestId);
  }
}
