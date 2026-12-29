import type { JobState } from '../components/ui/job-sign'
import type { ActivityRow } from './activity-rows'
import type { BotJob } from './bot-jobs'

/** The sign of a row of work. What may have happened already is not a failure: it has a sign of its own. */
export function rowSign(row: Pick<ActivityRow, 'status' | 'reason'>): JobState {
  if (row.status === 'failed') return row.reason === 'unverified' ? 'unsure' : 'failed'
  return row.status === 'input_requested' ? 'unsure' : row.status
}

/** The same for a job of the column, where one that has not begun is waiting in line. */
export const jobSign = (job: BotJob): JobState => job.group === 'working' && !job.now ? 'queued' : rowSign(job.row)
