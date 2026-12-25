import type { TaskInfo } from '../../../shared/types'

type TaskLabel = Pick<TaskInfo, 'id' | 'agentId' | 'title'>

export function taskTitle(task: TaskLabel, tasks: readonly TaskLabel[]): string {
  const title = task.title.trim()
  const repeated = tasks.some(t => t.id !== task.id && t.agentId === task.agentId && t.title.trim() === title)
  return repeated ? `#${task.id} · ${title}` : title
}

function priority(task: TaskInfo): number {
  return task.status === 'needs_input' ? 0 : task.status === 'working' ? 1 : 2
}

// An open task stays reachable even when newer tasks finish or the day changes.
export function recentTasks(tasks: readonly TaskInfo[], agentId: string, today?: (at: number) => boolean) {
  return tasks
    .filter(t => t.agentId === agentId && (!today || priority(t) < 2 || today(t.updatedAt)))
    .sort((a, b) => priority(a) - priority(b) || b.updatedAt - a.updatedAt || b.id - a.id)
    .slice(0, 5)
}
