// In-memory stand-in for the task table, with what the tests need from DynamoDB: a
// conditional update (the write succeeds only if the row still holds the expected status),
// a full scan, a query on the status index, and a count of the rows each call reads.
// Every call yields to the event loop first, so two scheduler ticks started together
// interleave the way two Lambda invocations would.

export type RunStatus = 'WAITING' | 'STARTING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'SKIPPED';
export type PrState = 'none' | 'open' | 'merged' | 'closed';

export interface Task {
  id: string;
  status: RunStatus;
  depends_on: string[];
  pr_state: PrState;
  // Required checks on the merged commit (CI, not only the agent's own build).
  checks_passed: boolean | null;
}

export class TaskStore {
  readonly rows = new Map<string, Task>();
  rowsRead = 0;

  put(task: Task): void {
    this.rows.set(task.id, { ...task });
  }

  async get(id: string): Promise<Task | undefined> {
    await Promise.resolve();
    this.rowsRead += 1;
    const row = this.rows.get(id);
    return row && { ...row };
  }

  async scanAll(): Promise<Task[]> {
    await Promise.resolve();
    this.rowsRead += this.rows.size;
    return [...this.rows.values()].map((r) => ({ ...r }));
  }

  async queryByStatus(status: RunStatus): Promise<Task[]> {
    await Promise.resolve();
    const hits = [...this.rows.values()].filter((r) => r.status === status);
    this.rowsRead += hits.length;
    return hits.map((r) => ({ ...r }));
  }

  /** Unconditional write: what the AI's design does. */
  async setStatus(id: string, status: RunStatus): Promise<void> {
    await Promise.resolve();
    this.rows.get(id)!.status = status;
  }

  /** Write only if the row still holds `expected`. Returns whether this caller won. */
  async transition(id: string, expected: RunStatus, next: RunStatus): Promise<boolean> {
    await Promise.resolve();
    const row = this.rows.get(id)!;
    if (row.status !== expected) return false;
    row.status = next;
    return true;
  }
}
