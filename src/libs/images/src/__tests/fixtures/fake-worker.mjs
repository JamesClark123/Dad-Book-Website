// Test-only pool child: behaves per the job's photoId prefix so pool.test.ts
// can exercise every lifecycle without decoding images.
// Prefixes: ok | fail | hang | exit | abort | env | slow-<ms>
// Like worker-main.ts, it exits only from process.send's callback.
process.on('disconnect', () => process.exit(0));

const okResult = (extra) => ({
  derivatives: [],
  width: 1,
  height: 1,
  peakRssBytes: 1024,
  oomScoreAdjSet: true,
  pid: process.pid,
  ...extra,
});

const replyFor = (mode) => {
  if (mode === 'fail') {
    return {
      ok: false,
      error: { kind: 'decode-failed', message: 'nope at /tmp/job-x/input' },
    };
  }
  if (mode === 'env') {
    return { ok: true, result: okResult({ envKeys: Object.keys(process.env) }) };
  }
  return { ok: true, result: okResult({}) };
};

const reply = (mode) => process.send(replyFor(mode), () => process.exit(0));

process.on('message', ({ job }) => {
  const [mode, arg] = job.photoId.split('-');
  if (mode === 'hang') {
    return; // never answers; the watchdog must SIGKILL us
  }
  if (mode === 'exit') {
    process.exit(3);
  }
  if (mode === 'abort') {
    process.kill(process.pid, 'SIGABRT'); // as V8's heap-limit abort does
    return;
  }
  if (mode === 'slow') {
    setTimeout(() => reply(mode), Number(arg));
    return;
  }
  reply(mode);
});
