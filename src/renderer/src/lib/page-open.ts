import { useStore } from '../store'

/** A page of the sidebar is over the chat: «Da approvare», Plugin, Attività or Libreria. The chat below is not where you are. */
export function usePageOpen(): boolean {
  return useStore((s) => s.approvalsOpen || s.pluginOpen || s.activityOpen || s.openLibraryId !== null)
}
