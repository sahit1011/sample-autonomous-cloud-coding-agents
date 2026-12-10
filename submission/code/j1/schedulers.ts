import type { Task, TaskStore } from './store.ts';

export type StartTask = (id: string) => Promise<void>;
export type Tick = (store: TaskStore, startTask: StartTask) => Promise<void>;

/**
 * The AI tool's answer, taken literally: every minute, scan all tasks and start any whose
 * dependencies are COMPLETED. Read, start, then write: nothing stops two ticks from doing
 * the same task.
 */
export const aiTick: Tick = async (store, startTask) => {
  const all = await store.scanAll();
  const byId = new Map(all.map((t) => [t.id, t]));
  for (const task of all) {
    if (task.status !== 'WAITING') continue;
    if (task.depends_on.every((d) => byId.get(d)?.status === 'COMPLETED')) {
      await startTask(task.id);
      await store.setStatus(task.id, 'RUNNING');
    }
  }
};

/** Done means the change landed and passed: merged, with required checks green. */
function isDone(dep: Task): boolean {
  return dep.status === 'COMPLETED' && dep.pr_state === 'merged' && dep.checks_passed === true;
}

/** A dependency that can never become done: its dependents must not wait for it. */
function isDead(dep: Task): boolean {
  return ['FAILED', 'CANCELLED', 'SKIPPED'].includes(dep.status)
    || dep.pr_state === 'closed'
    || (dep.pr_state === 'merged' && dep.checks_passed === false);
}

/**
 * The corrected tick: reads only waiting tasks (an index on status), claims a task with a
 * conditional write before starting it, and skips a task whose dependency can never be done.
 */
export const fixedTick: Tick = async (store, startTask) => {
  for (const task of await store.queryByStatus('WAITING')) {
    const deps = await Promise.all(task.depends_on.map((d) => store.get(d)));
    if (deps.some((d) => d === undefined || isDead(d))) {
      await store.transition(task.id, 'WAITING', 'SKIPPED');
      continue;
    }
    if (!deps.every((d) => isDone(d!))) continue;
    if (await store.transition(task.id, 'WAITING', 'STARTING')) {
      await startTask(task.id);
      await store.transition(task.id, 'STARTING', 'RUNNING');
    }
  }
};
