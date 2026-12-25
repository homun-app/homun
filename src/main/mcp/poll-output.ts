// Polls read a dataset, while a chat may need the accompanying human summary.
// Keep the original JSON when both representations exist. Never merge them.
export function pollOutput(text: string, structured: unknown, idField: string): string {
  if (!structured || typeof structured !== 'object' || Array.isArray(structured)) return text
  if (text) {
    try {
      JSON.parse(text)
      return text
    } catch {
      // A server can provide prose alongside its machine-readable result.
    }
  }
  // Existing no-text responses allowed paths rooted in the MCP envelope.
  // Preserve those paths without forwarding metadata or other content.
  return JSON.stringify(idField.startsWith('structuredContent.')
    ? { structuredContent: structured } : structured)
}
