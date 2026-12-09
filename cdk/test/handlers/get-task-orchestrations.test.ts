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

import type { APIGatewayProxyEvent } from 'aws-lambda';

/**
 * GET /v1/orchestrations/{orchestration_id}, through the get-task Lambda entry
 * point that serves it.
 */

interface Row { [k: string]: unknown }
const rows: Row[] = [];

const fakeSend = jest.fn(async (cmd: { _type: string; input: Record<string, unknown> }) => {
  if (cmd._type !== 'Query') throw new Error(`fake: unhandled ${cmd._type}`);
  const oid = (cmd.input.ExpressionAttributeValues as Row)[':oid'];
  return { Items: rows.filter((r) => r.orchestration_id === oid).map((r) => ({ ...r })) };
});

jest.mock('@aws-sdk/client-dynamodb', () => ({ DynamoDBClient: jest.fn(() => ({})) }));
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: { from: jest.fn(() => ({ send: fakeSend })) },
  QueryCommand: jest.fn((input: unknown) => ({ _type: 'Query', input })),
}));
jest.mock('../../src/handlers/shared/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

process.env.ORCHESTRATION_TABLE_NAME = 'OrchestrationTable';

import { handler } from '../../src/handlers/get-task';

const OID = `orch_${'a'.repeat(32)}`;

function getEvent(orchestrationId: string | undefined, userId: string | null = 'user-1'): APIGatewayProxyEvent {
  return {
    httpMethod: 'GET',
    resource: '/orchestrations/{orchestration_id}',
    pathParameters: orchestrationId === undefined ? null : { orchestration_id: orchestrationId },
    requestContext: { authorizer: userId === null ? {} : { claims: { sub: userId } } },
  } as unknown as APIGatewayProxyEvent;
}

beforeEach(() => {
  rows.length = 0;
  rows.push(
    { orchestration_id: OID, sub_issue_id: '#meta', repo: 'org/repo', platform_user_id: 'user-1', channel_source: 'api', child_count: 2 },
    {
      orchestration_id: OID,
      sub_issue_id: 'add-column',
      depends_on: [],
      child_status: 'succeeded',
      child_task_id: 'task-1',
      child_branch_name: 'bgagent/task-1',
      repo: 'org/repo',
    },
    { orchestration_id: OID, sub_issue_id: 'add-endpoint', depends_on: ['add-column'], child_status: 'blocked', repo: 'org/repo' },
  );
});

describe('GET /v1/orchestrations/{orchestration_id}', () => {
  test('returns the owner\'s graph with each task\'s status, task and branch', async () => {
    const res = await handler(getEvent(OID));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).data).toEqual({
      orchestration_id: OID,
      repo: 'org/repo',
      children: [
        { id: 'add-column', status: 'succeeded', depends_on: [], task_id: 'task-1', branch_name: 'bgagent/task-1' },
        { id: 'add-endpoint', status: 'blocked', depends_on: ['add-column'] },
      ],
    });
  });

  test('another user\'s graph answers exactly like a missing one', async () => {
    const other = await handler(getEvent(OID, 'user-2'));
    const missing = await handler(getEvent(`orch_${'b'.repeat(32)}`));
    expect(other.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(JSON.parse(other.body).error.code).toBe('ORCHESTRATION_NOT_FOUND');
    expect(JSON.parse(missing.body).error.code).toBe('ORCHESTRATION_NOT_FOUND');
  });

  test.each([
    ['missing id', undefined],
    ['not an orchestration id', 'task-1'],
    ['uppercase hex', `orch_${'A'.repeat(32)}`],
  ])('refuses a %s with 400 and no read', async (_name, id) => {
    const res = await handler(getEvent(id));
    expect(res.statusCode).toBe(400);
    expect(fakeSend).not.toHaveBeenCalled();
  });

  test('no auth is 401', async () => {
    expect((await handler(getEvent(OID, null))).statusCode).toBe(401);
  });
});

afterEach(() => fakeSend.mockClear());
