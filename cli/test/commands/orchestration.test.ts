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

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ApiClient } from '../../src/api-client';
import { makeOrchestrationCommand } from '../../src/commands/orchestration';
import { ApiError, CliError } from '../../src/errors';

jest.mock('../../src/api-client');

const summary = {
  orchestration_id: 'orch_0123456789abcdef0123456789abcdef',
  repo: 'org/repo',
  children: [
    { id: 'add-column', status: 'released', depends_on: [], task_id: 'task-1' },
    { id: 'add-endpoint', status: 'blocked', depends_on: ['add-column'] },
  ],
};

describe('orchestration command', () => {
  let consoleSpy: jest.SpiedFunction<typeof console.log>;
  let dir: string;
  const mockCreate = jest.fn();
  const mockGet = jest.fn();

  beforeEach(() => {
    consoleSpy = jest.spyOn(console, 'log').mockImplementation();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgagent-orch-'));
    mockCreate.mockReset().mockResolvedValue(summary);
    mockGet.mockReset().mockResolvedValue(summary);
    (ApiClient as jest.MockedClass<typeof ApiClient>).mockImplementation(() => ({
      createOrchestration: mockCreate,
      getOrchestration: mockGet,
    }) as unknown as ApiClient);
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const write = (name: string, text: string) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };

  test('submit sends the file\'s graph and the idempotency key, and shows each task', async () => {
    const graph = {
      repo: 'org/repo',
      tasks: [
        { id: 'add-column', task_description: 'Add the column' },
        { id: 'add-endpoint', task_description: 'Add the endpoint', depends_on: ['add-column'] },
      ],
    };
    const file = write('graph.json', JSON.stringify(graph));

    await makeOrchestrationCommand().parseAsync(['node', 'test', 'submit', file, '--idempotency-key', 'k-1']);

    expect(mockCreate).toHaveBeenCalledWith(graph, 'k-1');
    const output = consoleSpy.mock.calls[0][0] as string;
    expect(output).toContain(summary.orchestration_id);
    expect(output).toMatch(/add-column\s+released\s+-\s+task-1/);
    expect(output).toMatch(/add-endpoint\s+blocked\s+add-column/);
  });

  test('submit --output json prints the response as JSON', async () => {
    const file = write('graph.json', JSON.stringify({ repo: 'org/repo', tasks: [] }));
    await makeOrchestrationCommand().parseAsync(['node', 'test', 'submit', file, '--output', 'json']);
    expect(JSON.parse(consoleSpy.mock.calls[0][0] as string)).toEqual(summary);
  });

  test.each([
    ['a missing file', () => path.join(dir, 'nope.json'), /Cannot read graph file/],
    ['invalid JSON', () => write('bad.json', '{'), /not valid JSON/],
    ['a JSON array', () => write('list.json', '[]'), /must hold a JSON object/],
  ])('submit refuses %s before calling the API', async (_name, file, message) => {
    await expect(makeOrchestrationCommand().parseAsync(['node', 'test', 'submit', file()])).rejects.toThrow(message);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test('submit answered 409 says which key is taken, and how to retry or start a new graph', async () => {
    mockCreate.mockRejectedValue(new ApiError(409, 'DUPLICATE_TASK', 'A request with this Idempotency-Key is still being processed; retry later.', 'req-1'));
    const file = write('graph.json', JSON.stringify({ repo: 'org/repo', tasks: [] }));

    const run = makeOrchestrationCommand().parseAsync(['node', 'test', 'submit', file, '--idempotency-key', 'k-1']);

    await expect(run).rejects.toThrow(CliError);
    await expect(run).rejects.toThrow(/still being processed[\s\S]*Idempotency-Key k-1[\s\S]*same command[\s\S]*new --idempotency-key/);
  });

  test('status shows the graph of the given id', async () => {
    await makeOrchestrationCommand().parseAsync(['node', 'test', 'status', summary.orchestration_id]);
    expect(mockGet).toHaveBeenCalledWith(summary.orchestration_id);
    expect(consoleSpy.mock.calls[0][0]).toContain('add-endpoint');
  });
});
