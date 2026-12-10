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
 * POST /v1/orchestrations, through the create-task Lambda entry point that serves
 * it, end to end through the real orchestration engine:
 * discovery, DAG validation, seeding, root release, and then the live
 * TaskTable-stream reconciler gating and stacking the dependents. DynamoDB is a
 * stateful in-memory fake shared by both handlers, so a write by one is what the
 * other reads. Only task creation (createTaskCore) and the reconciler's budget
 * and metrics side steps are stubbed.
 */

import type { APIGatewayProxyEvent, DynamoDBRecord } from 'aws-lambda';

interface Row { [k: string]: unknown }
const orch = new Map<string, Row>(); // OrchestrationTable, key = `${orchestration_id} ${sub_issue_id}`
const concurrency = new Map<string, Row>(); // UserConcurrencyTable, key = user_id

/** Split on a separator at parenthesis depth 0. */
function splitTop(expression: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expression.length; i += 1) {
    if (expression[i] === '(') {depth += 1;} else if (expression[i] === ')') {depth -= 1;} else if (depth === 0 && expression.startsWith(separator, i)) {
      parts.push(expression.slice(start, i));
      start = i + separator.length;
    }
  }
  parts.push(expression.slice(start));
  return parts.map((p) => p.trim());
}

/** The condition syntax the engine writes with: AND / OR, parentheses, =, <>, <, IN, attribute_not_exists. */
function holds(row: Row, expression: string, vals: Row): boolean {
  const ands = splitTop(expression, ' AND ');
  if (ands.length > 1) return ands.every((c) => holds(row, c, vals));
  const ors = splitTop(expression, ' OR ');
  if (ors.length > 1) return ors.some((c) => holds(row, c, vals));
  if (expression.startsWith('(') && expression.endsWith(')')) return holds(row, expression.slice(1, -1), vals);
  const absent = /^attribute_not_exists\((\w+)\)$/.exec(expression);
  if (absent) return row[absent[1]] === undefined;
  const match = /^(\w+) (=|<>|<|IN) (.+)$/.exec(expression);
  if (!match) throw new Error(`fake: unsupported condition ${expression}`);
  const [, attr, op, rhs] = match;
  if (op === 'IN') return rhs.slice(1, -1).split(', ').some((v) => row[attr] === vals[v]);
  if (op === '<') return (row[attr] as number) < (vals[rhs] as number);
  return (row[attr] === vals[rhs]) === (op === '=');
}

function conditionFailed(): Error {
  const e = new Error('The conditional request failed');
  e.name = 'ConditionalCheckFailedException';
  return e;
}

const fakeSend = jest.fn(async (cmd: { _type: string; input: Record<string, unknown> }) => {
  const { _type, input } = cmd;
  const table = input.TableName as string | undefined;
  switch (_type) {
    case 'Get': {
      const k = input.Key as Row;
      if (table === 'UserConcurrency') return { Item: concurrency.get(String(k.user_id)) };
      const item = orch.get(`${k.orchestration_id} ${k.sub_issue_id}`);
      return { Item: item && { ...item } };
    }
    case 'Put': {
      const item = input.Item as Row;
      const key = `${item.orchestration_id} ${item.sub_issue_id}`;
      const vals = (input.ExpressionAttributeValues ?? {}) as Row;
      if (input.ConditionExpression && !holds(orch.get(key) ?? {}, String(input.ConditionExpression), vals)) throw conditionFailed();
      orch.set(key, { ...item });
      return {};
    }
    case 'Delete': {
      const k = input.Key as Row;
      orch.delete(`${k.orchestration_id} ${k.sub_issue_id}`);
      return {};
    }
    case 'BatchWrite': {
      const requests = (input.RequestItems as Record<string, Array<{ PutRequest: { Item: Row } }>>).OrchestrationTable;
      for (const { PutRequest } of requests) {
        orch.set(`${PutRequest.Item.orchestration_id} ${PutRequest.Item.sub_issue_id}`, { ...PutRequest.Item });
      }
      return { UnprocessedItems: {} };
    }
    case 'Query': {
      const vals = input.ExpressionAttributeValues as Row;
      if (input.IndexName) {
        // ChildTaskIndex: task id -> child row
        return { Items: [...orch.values()].filter((r) => r.child_task_id === vals[':tid']).map((r) => ({ ...r })) };
      }
      return { Items: [...orch.values()].filter((r) => r.orchestration_id === vals[':oid']).map((r) => ({ ...r })) };
    }
    case 'Update': {
      const k = input.Key as Row;
      const key = `${k.orchestration_id} ${k.sub_issue_id}`;
      const vals = (input.ExpressionAttributeValues ?? {}) as Row;
      const row = { ...(orch.get(key) ?? k) };
      if (input.ConditionExpression && !holds(row, String(input.ConditionExpression), vals)) throw conditionFailed();
      const expression = String(input.UpdateExpression);
      for (const assignment of /SET (.+?)(?= REMOVE |$)/.exec(expression)?.[1].split(', ') ?? []) {
        const [attr, value] = assignment.split(' = ');
        row[attr] = vals[value];
      }
      for (const attr of /REMOVE (.+?)(?= SET |$)/.exec(expression)?.[1].split(', ') ?? []) delete row[attr];
      orch.set(key, row);
      return {};
    }
    default:
      throw new Error(`fake: unhandled ${_type}`);
  }
});

jest.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: jest.fn(() => ({})) }));
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: { from: jest.fn(() => ({ send: fakeSend })) },
  GetCommand: jest.fn((input: unknown) => ({ _type: 'Get', input })),
  PutCommand: jest.fn((input: unknown) => ({ _type: 'Put', input })),
  BatchWriteCommand: jest.fn((input: unknown) => ({ _type: 'BatchWrite', input })),
  BatchGetCommand: jest.fn((input: unknown) => ({ _type: 'BatchGet', input })),
  QueryCommand: jest.fn((input: unknown) => ({ _type: 'Query', input })),
  UpdateCommand: jest.fn((input: unknown) => ({ _type: 'Update', input })),
  DeleteCommand: jest.fn((input: unknown) => ({ _type: 'Delete', input })),
}));

/** Every task the engine asked for, in order. Each gets a task id and a branch. */
const createTaskCoreMock = jest.fn();
jest.mock('../../src/handlers/shared/create-task-core', () => ({
  createTaskCore: (...args: unknown[]) => createTaskCoreMock(...args),
}));
jest.mock('../../src/handlers/budget-rollup', () => ({ rollupTaskCost: jest.fn().mockResolvedValue(false) }));
jest.mock('../../src/handlers/scoreboard-metrics', () => ({ publishTaskMetrics: jest.fn().mockResolvedValue(false) }));
jest.mock('../../src/handlers/shared/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

process.env.ORCHESTRATION_TABLE_NAME = 'OrchestrationTable';
process.env.TASK_TABLE_NAME = 'TaskTable';
process.env.USER_CONCURRENCY_TABLE_NAME = 'UserConcurrency';
process.env.MAX_CONCURRENT_TASKS_PER_USER = '10';

import { handler } from '../../src/handlers/create-task';
import { handler as reconcilerHandler } from '../../src/handlers/orchestration-reconciler';
import { releaseChild } from '../../src/handlers/shared/orchestration-release';
import { isValidIdempotencyKey } from '../../src/handlers/shared/validation';

/** ``userId: null`` sends no authorizer claims. */
function postEvent(body: unknown, opts: { userId?: string | null; idempotencyKey?: string } = {}): APIGatewayProxyEvent {
  return {
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {},
    httpMethod: 'POST',
    path: '/v1/orchestrations',
    resource: '/orchestrations',
    pathParameters: null,
    requestContext: { authorizer: opts.userId === null ? {} : { claims: { sub: opts.userId ?? 'user-1' } } },
  } as unknown as APIGatewayProxyEvent;
}

/** A TaskTable stream record for a child task reaching a terminal status (production shape). */
function terminalRecord(taskId: string, orchestrationId: string, status: string, buildPassed: boolean, seq: string): DynamoDBRecord {
  return {
    eventName: 'MODIFY',
    dynamodb: {
      SequenceNumber: seq,
      NewImage: {
        task_id: { S: taskId },
        status: { S: status },
        build_passed: { BOOL: buildPassed },
        channel_metadata: { M: { orchestration_id: { S: orchestrationId } } },
      },
      OldImage: { task_id: { S: taskId }, status: { S: 'RUNNING' } },
    },
  } as unknown as DynamoDBRecord;
}

const chain = {
  repo: 'org/repo',
  tasks: [
    { id: 'add-column', task_description: 'Add the archived_at column to the orders table' },
    { id: 'add-endpoint', task_description: 'Add GET /orders?archived=true using archived_at', depends_on: ['add-column'] },
  ],
};

const statusOf = (oid: string, id: string) => orch.get(`${oid} ${id}`)?.child_status;
const childArgs = (call: number) => createTaskCoreMock.mock.calls[call][1] as {
  userId: string; channelSource: string; channelMetadata: Record<string, string>; idempotencyKey: string;
};

beforeEach(() => {
  orch.clear();
  concurrency.clear();
  fakeSend.mockClear();
  let n = 0;
  createTaskCoreMock.mockReset();
  createTaskCoreMock.mockImplementation(async () => {
    n += 1;
    return { statusCode: 201, body: JSON.stringify({ data: { task_id: `task-${n}`, branch_name: `bgagent/task-${n}` } }) };
  });
});

describe('POST /v1/orchestrations', () => {
  test('starts only the root; B starts after A succeeds, from A\'s branch', async () => {
    const res = await handler(postEvent(chain));
    expect(res.statusCode).toBe(201);
    const { data } = JSON.parse(res.body);
    expect(data.repo).toBe('org/repo');
    expect(data.children).toEqual([
      { id: 'add-column', status: 'released', depends_on: [], task_id: 'task-1' },
      { id: 'add-endpoint', status: 'blocked', depends_on: ['add-column'] },
    ]);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    const root = childArgs(0);
    expect(root.userId).toBe('user-1');
    expect(root.channelSource).toBe('api');
    expect(root.channelMetadata.orchestration_id).toBe(data.orchestration_id);
    expect(root.channelMetadata.orchestration_sub_issue_id).toBe('add-column');
    expect(root.channelMetadata).not.toHaveProperty('orchestration_base_branch');
    // No Linear fields leak onto a task the API seeded.
    expect(Object.keys(root.channelMetadata).filter((k) => k.startsWith('linear_'))).toEqual([]);

    // A finishes with its build green: the live reconciler releases B on A's branch.
    const out = await reconcilerHandler({ Records: [terminalRecord('task-1', data.orchestration_id, 'COMPLETED', true, '1')] });
    expect(out.batchItemFailures).toEqual([]);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(2);
    expect(childArgs(1).channelMetadata.orchestration_base_branch).toBe('bgagent/task-1');
    expect((createTaskCoreMock.mock.calls[1][0] as { task_description: string }).task_description)
      .toContain('Add GET /orders?archived=true');
    expect(statusOf(data.orchestration_id, 'add-column')).toBe('succeeded');
    expect(statusOf(data.orchestration_id, 'add-endpoint')).toBe('released');
  });

  test('A completing with a red build does not start B; B is skipped', async () => {
    const { data } = JSON.parse((await handler(postEvent(chain))).body);
    await reconcilerHandler({ Records: [terminalRecord('task-1', data.orchestration_id, 'COMPLETED', false, '1')] });
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    expect(statusOf(data.orchestration_id, 'add-column')).toBe('failed');
    expect(statusOf(data.orchestration_id, 'add-endpoint')).toBe('skipped');
  });

  test('A cancelled (abandoned) skips B', async () => {
    const { data } = JSON.parse((await handler(postEvent(chain))).body);
    await reconcilerHandler({ Records: [terminalRecord('task-1', data.orchestration_id, 'CANCELLED', false, '1')] });
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    expect(statusOf(data.orchestration_id, 'add-endpoint')).toBe('skipped');
  });

  test('the same terminal event delivered twice at once starts B once', async () => {
    const { data } = JSON.parse((await handler(postEvent(chain))).body);
    const record = terminalRecord('task-1', data.orchestration_id, 'COMPLETED', true, '1');
    // eslint-disable-next-line @cdklabs/promiseall-no-unbounded-parallelism -- fixed 2-element array (two deliveries of one record), not input-derived
    await Promise.all([reconcilerHandler({ Records: [record] }), reconcilerHandler({ Records: [record] })]);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(2); // A at submit, B once
    expect(statusOf(data.orchestration_id, 'add-endpoint')).toBe('released');
  });

  test('a cycle is refused before anything is stored or started', async () => {
    const res = await handler(postEvent({
      repo: 'org/repo',
      tasks: [
        { id: 'a', task_description: 'one', depends_on: ['b'] },
        { id: 'b', task_description: 'two', depends_on: ['a'] },
      ],
    }));
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error.code).toBe('VALIDATION_ERROR');
    expect(orch.size).toBe(0);
    expect(createTaskCoreMock).not.toHaveBeenCalled();
  });

  test('a dependency on an id not in the request is refused', async () => {
    const res = await handler(postEvent({
      repo: 'org/repo',
      tasks: [
        { id: 'a', task_description: 'one', depends_on: ['missing'] },
      ],
    }));
    expect(res.statusCode).toBe(400);
    expect(orch.size).toBe(0);
  });

  test('a duplicate task id is refused', async () => {
    const res = await handler(postEvent({
      repo: 'org/repo',
      tasks: [
        { id: 'a', task_description: 'one' },
        { id: 'a', task_description: 'two' },
      ],
    }));
    expect(res.statusCode).toBe(400);
    expect(orch.size).toBe(0);
  });

  test('a retry with the same Idempotency-Key returns the same graph and starts nothing new', async () => {
    const first = await handler(postEvent(chain, { idempotencyKey: 'k-1' }));
    // The same request, its object keys and its tasks in another order.
    const reordered = { tasks: [...chain.tasks].reverse().map((t) => ({ ...t })), repo: chain.repo };
    const second = await handler(postEvent(reordered, { idempotencyKey: 'k-1' }));
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    const a = JSON.parse(first.body).data;
    const b = JSON.parse(second.body).data;
    expect(b.orchestration_id).toBe(a.orchestration_id);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
  });

  test('the same Idempotency-Key with a different graph is refused with 409 and changes nothing', async () => {
    const first = await handler(postEvent(chain, { idempotencyKey: 'k-1' }));
    const second = await handler(postEvent({ ...chain, tasks: [...chain.tasks, { id: 'extra', task_description: 'x' }] }, { idempotencyKey: 'k-1' }));
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(409);
    expect(JSON.parse(second.body).error.code).toBe('DUPLICATE_TASK');
    const { orchestration_id: oid } = JSON.parse(first.body).data;
    expect(statusOf(oid, 'extra')).toBeUndefined();
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
  });

  test('two simultaneous submits with one Idempotency-Key seed and start the graph once', async () => {
    // eslint-disable-next-line @cdklabs/promiseall-no-unbounded-parallelism -- fixed 2-element array (two concurrent submits), not input-derived
    const [a, b] = await Promise.all([
      handler(postEvent(chain, { idempotencyKey: 'k-race' })),
      handler(postEvent(chain, { idempotencyKey: 'k-race' })),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    const { orchestration_id: oid } = JSON.parse((a.statusCode === 201 ? a : b).body).data;
    expect(statusOf(oid, 'add-column')).toBe('released');
    // Once the first has finished, the second's retry gets the graph.
    const retry = await handler(postEvent(chain, { idempotencyKey: 'k-race' }));
    expect(retry.statusCode).toBe(200);
    expect(JSON.parse(retry.body).data.orchestration_id).toBe(oid);
  });

  test('a submit whose seeding failed is completed by an immediate retry', async () => {
    const send = fakeSend.getMockImplementation()!;
    let failMeta = true;
    fakeSend.mockImplementation(async (cmd) => {
      if (failMeta && cmd._type === 'Put' && (cmd.input.Item as Row | undefined)?.sub_issue_id === '#meta') {
        failMeta = false;
        throw new Error('ProvisionedThroughputExceededException');
      }
      return send(cmd);
    });
    try {
      expect((await handler(postEvent(chain, { idempotencyKey: 'k-seed' }))).statusCode).toBe(503);
      const retry = await handler(postEvent(chain, { idempotencyKey: 'k-seed' }));
      expect(retry.statusCode).toBe(201);
      const { orchestration_id: oid } = JSON.parse(retry.body).data;
      expect(statusOf(oid, 'add-column')).toBe('released');
      expect(statusOf(oid, 'add-endpoint')).toBe('blocked');
      expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    } finally {
      fakeSend.mockImplementation(send);
    }
  });

  test('a submit that died after claiming its key is completed by a retry once the claim has lapsed', async () => {
    const send = fakeSend.getMockImplementation()!;
    let failQuery = true;
    fakeSend.mockImplementation(async (cmd) => {
      if (failQuery && cmd._type === 'Query') {
        failQuery = false;
        throw new Error('socket hang up');
      }
      return send(cmd);
    });
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      expect((await handler(postEvent(chain, { idempotencyKey: 'k-crash' }))).statusCode).toBe(500);
      // That request could still be running: a retry right away is told to wait.
      expect((await handler(postEvent(chain, { idempotencyKey: 'k-crash' }))).statusCode).toBe(409);
      clock.mockReturnValue(now + 60_000);
      const retry = await handler(postEvent(chain, { idempotencyKey: 'k-crash' }));
      expect(retry.statusCode).toBe(201);
      expect(statusOf(JSON.parse(retry.body).data.orchestration_id, 'add-column')).toBe('released');
      expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
      fakeSend.mockImplementation(send);
    }
  });

  test('two users with the same task ids get different child idempotency keys', async () => {
    await handler(postEvent(chain, { idempotencyKey: 'k-1', userId: 'user-1' }));
    await handler(postEvent(chain, { idempotencyKey: 'k-1', userId: 'user-2' }));
    expect(childArgs(0).idempotencyKey).not.toBe(childArgs(1).idempotencyKey);
  });

  test('the same Idempotency-Key from two users files two separate graphs', async () => {
    const a = JSON.parse((await handler(postEvent(chain, { idempotencyKey: 'k-1', userId: 'user-1' }))).body).data;
    const b = JSON.parse((await handler(postEvent(chain, { idempotencyKey: 'k-1', userId: 'user-2' }))).body).data;
    expect(a.orchestration_id).not.toBe(b.orchestration_id);
    expect(childArgs(1).userId).toBe('user-2');
  });

  test('roots are throttled to the user\'s free slots; the rest wait ready', async () => {
    concurrency.set('user-1', { user_id: 'user-1', active_count: 9 });
    const res = await handler(postEvent({
      repo: 'org/repo',
      tasks: [
        { id: 'r1', task_description: 'one' },
        { id: 'r2', task_description: 'two' },
        { id: 'join', task_description: 'three', depends_on: ['r1', 'r2'] },
      ],
    }));
    const { data } = JSON.parse(res.body);
    expect(createTaskCoreMock).toHaveBeenCalledTimes(1);
    expect(data.children.find((c: { id: string }) => c.id === 'r1').status).toBe('released');
    expect(data.children.find((c: { id: string }) => c.id === 'r2').status).toBe('ready');
  });

  test('a fan-out gets the engine\'s integration task, which merges both branches once both succeed', async () => {
    const { data } = JSON.parse((await handler(postEvent({
      repo: 'org/repo',
      tasks: [
        { id: 'api', task_description: 'API half' },
        { id: 'ui', task_description: 'UI half' },
      ],
    }))).body);
    const ids = data.children.map((c: { id: string }) => c.id);
    expect(ids).toEqual(['api', 'ui', `${data.orchestration_id}__integration`]);
    await reconcilerHandler({ Records: [terminalRecord('task-1', data.orchestration_id, 'COMPLETED', true, '1')] });
    expect(createTaskCoreMock).toHaveBeenCalledTimes(2);
    await reconcilerHandler({ Records: [terminalRecord('task-2', data.orchestration_id, 'COMPLETED', true, '2')] });
    expect(createTaskCoreMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(childArgs(2).channelMetadata.orchestration_merge_branches).sort())
      .toEqual(['bgagent/task-1', 'bgagent/task-2']);
  });

  test('a root refused for good (guardrail) fails with a reason and skips its dependent', async () => {
    createTaskCoreMock.mockReset();
    createTaskCoreMock.mockResolvedValue({
      statusCode: 400,
      body: JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'Task description was blocked by content policy.' } }),
    });
    const { data } = JSON.parse((await handler(postEvent(chain))).body);
    const [a, b] = data.children;
    expect(a.status).toBe('failed');
    expect(a.failure_reason).toMatch(/content policy/);
    expect(b.status).toBe('skipped');
    expect(statusOf(data.orchestration_id, 'add-endpoint')).toBe('skipped');
  });

  test('the longest task id still makes a key createTaskCore accepts, also when a retry salts it', async () => {
    const longest = 'a'.repeat(63);
    const { data } = JSON.parse((await handler(postEvent({
      repo: 'org/repo',
      tasks: [{ id: longest, task_description: 'x' }],
    }))).body);
    expect(isValidIdempotencyKey(childArgs(0).idempotencyKey)).toBe(true);

    // A re-release of a child that already ran salts the key with its previous task id (a ULID).
    const row = orch.get(`${data.orchestration_id} ${longest}`)!;
    orch.set(`${data.orchestration_id} ${longest}`, { ...row, child_status: 'ready', child_task_id: '01J0000000000000000000000Z' });
    await releaseChild({
      ddb: { send: fakeSend } as never,
      tableName: 'OrchestrationTable',
      row: orch.get(`${data.orchestration_id} ${longest}`) as never,
      platformUserId: 'user-1',
      createTaskCore: createTaskCoreMock as never,
      now: new Date().toISOString(),
      channelSource: 'api',
    });
    const salted = childArgs(1).idempotencyKey;
    expect(salted.length).toBe(128);
    expect(isValidIdempotencyKey(salted)).toBe(true);
  });

  test('shared title and description reach every task', async () => {
    await handler(postEvent({ ...chain, title: 'Archive orders', description: 'Column is archived_at, nullable timestamp.' }));
    const description = (createTaskCoreMock.mock.calls[0][0] as { task_description: string }).task_description;
    expect(description).toContain('Archive orders');
    expect(description).toContain('Column is archived_at, nullable timestamp.');
    expect(description).toContain('Add the archived_at column');
  });

  test.each([
    ['no auth', postEvent(chain, { userId: null }), 401],
    ['bad json', postEvent('{'), 400],
    ['bad repo', postEvent({ ...chain, repo: 'not a repo' }), 400],
    ['empty tasks', postEvent({ repo: 'org/repo', tasks: [] }), 400],
    ['id with a #', postEvent({ repo: 'org/repo', tasks: [{ id: 'a#b', task_description: 'x' }] }), 400],
    ['id over 63 chars', postEvent({ repo: 'org/repo', tasks: [{ id: 'a'.repeat(64), task_description: 'x' }] }), 400],
    ['id with the integration suffix', postEvent({ repo: 'org/repo', tasks: [{ id: 'x__integration', task_description: 'x' }] }), 400],
    ['blank description', postEvent({ repo: 'org/repo', tasks: [{ id: 'a', task_description: '  ' }] }), 400],
    ['description too long', postEvent({ repo: 'org/repo', tasks: [{ id: 'a', task_description: 'x'.repeat(10_001) }] }), 400],
    ['depends_on not a list', postEvent({ repo: 'org/repo', tasks: [{ id: 'a', task_description: 'x', depends_on: 'b' }] }), 400],
    ['bad Idempotency-Key', postEvent(chain, { idempotencyKey: 'has space' }), 400],
    ['51 tasks, one over the cap', postEvent({
      repo: 'org/repo',
      tasks: Array.from({ length: 51 }, (_, i) => ({ id: `t${i}`, task_description: 'x' })),
    }), 400],
  ])('refuses %s', async (_name, event, status) => {
    const res = await handler(event);
    expect(res.statusCode).toBe(status);
    expect(orch.size).toBe(0);
    expect(createTaskCoreMock).not.toHaveBeenCalled();
  });

  test('a graph of exactly 50 tasks is accepted', async () => {
    const res = await handler(postEvent({
      repo: 'org/repo',
      tasks: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, task_description: 'x' })),
    }));
    expect(res.statusCode).toBe(201);
    // The 50 tasks, plus the engine's integration task that merges their 50 leaves.
    const ids = (JSON.parse(res.body).data.children as Array<{ id: string }>).map((c) => c.id);
    expect(ids).toHaveLength(51);
    expect(ids.filter((id) => id.endsWith('__integration'))).toHaveLength(1);
  });

  test('a function without its concurrency cap stores and starts nothing', async () => {
    const saved = process.env.MAX_CONCURRENT_TASKS_PER_USER;
    delete process.env.MAX_CONCURRENT_TASKS_PER_USER;
    try {
      const res = await handler(postEvent(chain));
      expect(res.statusCode).toBe(500);
    } finally {
      process.env.MAX_CONCURRENT_TASKS_PER_USER = saved;
    }
    expect(orch.size).toBe(0);
    expect(createTaskCoreMock).not.toHaveBeenCalled();
  });
});
