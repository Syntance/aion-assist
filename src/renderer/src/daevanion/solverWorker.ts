/// <reference lib="webworker" />
import { solve, type Plan, type SolveInput } from '@shared/daevanion/solver';

/** Runs the path search off the window's main thread (large KR/TW pools take seconds). */
self.onmessage = (e: MessageEvent<SolveInput>) => {
  let plan: Plan;
  try {
    plan = solve(e.data);
  } catch {
    plan = { status: 'limit', steps: [], cost: 0, score: 0 };
  }
  self.postMessage(plan);
};
