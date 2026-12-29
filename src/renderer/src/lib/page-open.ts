import { useStore } from '../store'

type Pages = Pick<ReturnType<typeof useStore.getState>, 'approvalsOpen' | 'pluginOpen' | 'openLibraryId'>

/** A page of the sidebar is over the chat: «Da approvare», Plugin or Libreria. The chat below is not where you are. */
export const pageOpen = (s: Pages): boolean => s.approvalsOpen || s.pluginOpen || s.openLibraryId !== null

export function usePageOpen(): boolean {
  return useStore(pageOpen)
}
