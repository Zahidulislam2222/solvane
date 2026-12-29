// Asks the real AI the 60 written questions. Costs roughly 0.25 US dollars per run.
// GUIDE_ONLY=fog,uv asks only these.
import { spawnSync } from 'node:child_process'
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--project', 'worker', 'tests/worker/guide-live.test.ts', '--reporter=default', '--reporter=./tools/guide-reporter.mjs'],
  { stdio: 'inherit', env: { ...process.env, GUIDE_LIVE: '1' } })
process.exit(run.status ?? 1)
