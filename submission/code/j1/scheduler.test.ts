// J1.b: the three tests to ask for before trusting "a scheduled function scans all tasks
// every minute and starts any whose dependencies are COMPLETED".
//
// Run: node --test scheduler.test.ts                  (the corrected scheduler: all pass)
//      J1_IMPL=ai node --test scheduler.test.ts       (the AI's design: all three fail)

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiTick, fixedTick, type Tick } from './schedulers.ts';
import { TaskStore, type Task } from './store.ts';

const tick: Tick = process.env.J1_IMPL === 'ai' ? aiTick : fixedTick;

function task(id: string, fields: Partial<Task> = {}): Task {
  return { id, status: 'WAITING', depends_on: [], pr_state: 'none', checks_passed: null, ...fields };
}

const mergedAndGreen: Partial<Task> = { status: 'COMPLETED', pr_state: 'merged', checks_passed: true };

function recorder() {
  const started: string[] = [];
  return { started, startTask: async (id: string) => { await Promise.resolve(); started.push(id); } };
}

// 1. Two scans starting the same task. A slow tick overlaps the next one, or the scheduler
//    redelivers: either way each ready task must start exactly once.
test('two overlapping ticks start each ready task exactly once', async () => {
  const store = new TaskStore();
  store.put(task('A', mergedAndGreen));
  for (const id of ['B1', 'B2', 'B3']) store.put(task(id, { depends_on: ['A'] }));
  const { started, startTask } = recorder();

  await Promise.all([tick(store, startTask), tick(store, startTask)]);

  assert.deepEqual([...started].sort(), ['B1', 'B2', 'B3']);
});

// 2. What COMPLETED means. The agent run finishing is not the change being in: an open PR
//    is not merged, and a merge whose checks fail is not accepted. A PR closed without merging
//    can never satisfy the dependency, so the dependent must be skipped, not wait forever.
test('a dependent starts only once its dependency is merged with checks green', async () => {
  const store = new TaskStore();
  store.put(task('A', { status: 'COMPLETED', pr_state: 'open' }));
  store.put(task('B', { depends_on: ['A'] }));
  const { started, startTask } = recorder();

  await tick(store, startTask);
  assert.deepEqual(started, [], 'started on an open PR');

  store.rows.get('A')!.pr_state = 'merged';
  store.rows.get('A')!.checks_passed = false;
  await tick(store, startTask);
  assert.deepEqual(started, [], 'started on a merge whose checks failed');
  assert.equal(store.rows.get('B')!.status, 'SKIPPED', 'left waiting on a dependency that cannot pass');

  store.put(task('C', mergedAndGreen));
  store.put(task('D', { depends_on: ['C'] }));
  await tick(store, startTask);
  assert.deepEqual(started, ['D']);
});

// 3. Scale. The table keeps every task ever run; a tick every minute must cost what is
//    waiting, not what is stored. 10,000 finished tasks and 2 waiting ones: a tick may read
//    the waiting tasks and their dependencies, a few rows, never the whole history.
test('a tick reads the waiting tasks and their dependencies, not the whole table', async () => {
  const store = new TaskStore();
  for (let i = 0; i < 10_000; i += 1) store.put(task(`old-${i}`, mergedAndGreen));
  store.put(task('X', { depends_on: ['old-1'] }));
  store.put(task('Y', { depends_on: ['old-2', 'old-3'] }));
  const { started, startTask } = recorder();

  await tick(store, startTask);

  assert.deepEqual([...started].sort(), ['X', 'Y']);
  assert.ok(store.rowsRead <= 10, `one tick read ${store.rowsRead} rows`);
});
