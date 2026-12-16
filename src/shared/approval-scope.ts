// These paths have dedicated guards. They never consult a generic tool grant.
// Both the renderer and the daemon must use the same permission vocabulary.
export function dedicatedApproval(tool: string): boolean {
  return tool.startsWith('browser_') || tool === 'computer_act' || tool === 'update_memory'
}
