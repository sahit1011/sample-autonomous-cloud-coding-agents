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

import type { OrchestrationChildRow } from './orchestration-store';
import type { OrchestrationChildStatus, OrchestrationSummary } from './types';

/**
 * The API view of an orchestration's rows, shared by the create and get
 * handlers so both answer in one shape.
 */
export function toOrchestrationSummary(
  orchestrationId: string,
  repo: string,
  children: readonly OrchestrationChildRow[],
): OrchestrationSummary {
  return {
    orchestration_id: orchestrationId,
    repo,
    children: children.map((c) => {
      // Fails to compile if the store gains a status the API type does not name.
      const status: OrchestrationChildStatus = c.child_status;
      return {
        id: c.sub_issue_id,
        status,
        depends_on: c.depends_on,
        ...(c.child_task_id && { task_id: c.child_task_id }),
        ...(c.child_branch_name && { branch_name: c.child_branch_name }),
        ...(c.failure_reason && { failure_reason: c.failure_reason }),
      };
    }),
  };
}
