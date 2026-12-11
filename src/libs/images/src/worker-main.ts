/**
 * The forked child entry (research R8 step 10): raises oom_score_adj,
 * processes exactly one job from IPC, reports small JSON back, and exits —
 * also on parent disconnect, so no orphan survives a crashed parent. It
 * exits only from `process.send`'s callback, once the reply has been
 * handed to the IPC channel, so a large reply is never cut off by the
 * exit (the pool settles on 'close', after the channel drains).
 * Process-glue over the unit-tested `processJob` and `failureReply`
 * (coverage-excluded; README).
 */

import { failureReply, type WorkerReply } from './job-failures.js';
import type { ImageJob } from './types.js';
import { processJob, setOomScoreAdj } from './worker.js';

interface WorkerRequest {
  readonly job: ImageJob;
}

const exitCleanly = (): void => {
  process.exit(0);
};

/** One job per process: exit once the reply is sent, so WASM memory is returned. */
const replyAndExit = (reply: WorkerReply): void => {
  if (typeof process.send !== 'function') {
    exitCleanly();
    return;
  }
  process.send(reply, exitCleanly);
};

const runJob = async (job: ImageJob, oomScoreAdjSet: boolean): Promise<WorkerReply> => {
  try {
    const output = await processJob(job);
    const maxRssKb = process.resourceUsage().maxRSS;
    const result = { ...output, peakRssBytes: maxRssKb * 1024, oomScoreAdjSet };
    // ICO jobs report null width/height (no page uses); they cross as-is.
    return { ok: true, result } as WorkerReply;
  } catch (error) {
    return failureReply(error);
  }
};

const runAsChild = (): void => {
  const oomScoreAdjSet = setOomScoreAdj();
  process.on('disconnect', exitCleanly);
  process.on('message', (message: WorkerRequest) => {
    void runJob(message.job, oomScoreAdjSet).then(replyAndExit);
  });
};

if (process.env.TMS_IMAGE_WORKER === '1' && typeof process.send === 'function') {
  runAsChild();
}
