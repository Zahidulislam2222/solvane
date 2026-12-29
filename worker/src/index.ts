import { createApp } from './app'
import { checkSetup, log, type Env } from './env'
import { stripeGateway } from './payment'
import { cleanup, jobFor, runJob } from './timer'

const app = createApp()

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    const job = jobFor(event.scheduledTime)
    // Deleting personal data must go on, even when the payment settings are wrong.
    if (job === 'cleanup') await cleanup(env.DB, Date.now())
    else {
      checkSetup(env)
      await runJob(job, env, stripeGateway(env), Date.now())
    }
    log('timer', { job })
  },
} satisfies ExportedHandler<Env>
