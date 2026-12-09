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
import { Command } from 'commander';
import { ApiClient } from '../api-client';
import { ApiError, CliError, mapApiError } from '../errors';
import { formatJson, formatOrchestration } from '../format';
import { CreateOrchestrationRequest } from '../types';

/**
 * Read a graph file. Only that it is a JSON object is checked here: the server
 * validates the graph itself (ids, cycles, unknown dependencies) and answers
 * with the reason, so the rules live in one place.
 */
function readGraphFile(file: string): CreateOrchestrationRequest {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf-8');
  } catch (err) {
    throw new CliError(`Cannot read graph file ${file}: ${(err as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new CliError(`Graph file ${file} is not valid JSON: ${(err as Error).message}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CliError(`Graph file ${file} must hold a JSON object with "repo" and "tasks".`);
  }
  return parsed as CreateOrchestrationRequest;
}

/**
 * A 409 on submit means the Idempotency-Key is taken: by a request still being
 * stored, or by a different graph. Both cases share one error code, so the hint
 * covers both.
 */
function mapSubmitError(err: ApiError, idempotencyKey: string | undefined): CliError {
  return mapApiError(err, {
    409: (e) => `${e.message} (Idempotency-Key ${idempotencyKey}).\n`
      + 'If an earlier submit of this graph is still running, run the same command again: it returns that graph once it is stored. '
      // The server's claim lease, CLAIM_LEASE_MS in cdk/src/handlers/shared/orchestration-create.ts.
      + 'A submit that died holds the key for up to 30 seconds. To submit a different graph, pass a new --idempotency-key.',
  });
}

export function makeOrchestrationCommand(): Command {
  const orchestration = new Command('orchestration')
    .description('Run tasks one after another: each task starts from its predecessors\' branches once they succeed');

  orchestration.addCommand(
    new Command('submit')
      .description('Submit a dependency graph from a JSON file: {"repo", "title"?, "description"?, "tasks": [{"id", "task_description", "depends_on"?}]}')
      .argument('<file>', 'Graph file (JSON)')
      .option('--idempotency-key <key>', 'Idempotency key: a retry with the same key returns the same graph instead of a second one. Pass one if you may retry, e.g. after a timeout')
      .option('--output <format>', 'Output format (text or json)', 'text')
      .action(async (file: string, opts) => {
        const graph = readGraphFile(file);
        let result;
        try {
          result = await new ApiClient().createOrchestration(graph, opts.idempotencyKey);
        } catch (err) {
          if (err instanceof ApiError) throw mapSubmitError(err, opts.idempotencyKey);
          throw err;
        }
        console.log(opts.output === 'json' ? formatJson(result) : formatOrchestration(result));
      }),
  );

  orchestration.addCommand(
    new Command('status')
      .description('Show each task of a dependency graph with its status')
      .argument('<orchestration-id>', 'Orchestration id (orch_...)')
      .option('--output <format>', 'Output format (text or json)', 'text')
      .action(async (orchestrationId: string, opts) => {
        const result = await new ApiClient().getOrchestration(orchestrationId);
        console.log(opts.output === 'json' ? formatJson(result) : formatOrchestration(result));
      }),
  );

  return orchestration;
}
