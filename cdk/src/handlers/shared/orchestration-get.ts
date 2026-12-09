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

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { ulid } from 'ulid';
import { extractUserId } from './gateway';
import { logger } from './logger';
import { loadOrchestration } from './orchestration-store';
import { toOrchestrationSummary } from './orchestration-summary';
import { ErrorCode, errorResponse, successResponse } from './response';
import { makeDocClient } from './ua';

const ddb = makeDocClient();
const ORCHESTRATION_TABLE = process.env.ORCHESTRATION_TABLE_NAME!;

/** The shape ``deriveOrchestrationId`` produces: ``orch_`` + 32 hex characters. */
const ORCHESTRATION_ID_PATTERN = /^orch_[0-9a-f]{32}$/;

/**
 * GET /v1/orchestrations/{orchestration_id} — the caller's own orchestration.
 *
 * Another user's orchestration answers 404, the same as a missing one, so the
 * route does not tell a caller which ids exist (the approvals routes do the same).
 *
 * Served by the get-task Lambda (get-task.ts dispatches on the route), for the
 * same resource-budget reason as orchestration-create.ts.
 */
export async function getOrchestration(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  const requestId = ulid();

  try {
    const userId = extractUserId(event);
    if (!userId) {
      return errorResponse(401, ErrorCode.UNAUTHORIZED, 'Missing or invalid authentication.', requestId);
    }

    const orchestrationId = event.pathParameters?.orchestration_id;
    if (!orchestrationId || !ORCHESTRATION_ID_PATTERN.test(orchestrationId)) {
      return errorResponse(400, ErrorCode.VALIDATION_ERROR, 'orchestration_id must look like orch_<32 hex characters>.', requestId);
    }

    const snapshot = await loadOrchestration(ddb, ORCHESTRATION_TABLE, orchestrationId);
    if (!snapshot || snapshot.meta.release_context.platform_user_id !== userId) {
      return errorResponse(404, ErrorCode.ORCHESTRATION_NOT_FOUND, `Orchestration ${orchestrationId} not found.`, requestId);
    }

    return successResponse(200, toOrchestrationSummary(orchestrationId, snapshot.meta.repo, snapshot.children), requestId);
  } catch (err) {
    logger.error('Failed to get orchestration', { error: String(err), request_id: requestId });
    return errorResponse(500, ErrorCode.INTERNAL_ERROR, 'Internal server error.', requestId);
  }
}
