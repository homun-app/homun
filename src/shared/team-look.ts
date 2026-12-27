// The icon and color a person gives a team. They belong to the team, not to
// the bot that coordinates it. Nothing chosen means the people icon, no color.
// No green: in the sidebar green means that something waits for the person.
// Pure values: the renderer draws them, the engine and the copies check them.

/** Lucide names, in the order of the approved picker. The first is what a team without a choice shows. */
export const TEAM_ICONS = [
  'users', 'shopping-cart', 'store', 'package', 'truck', 'factory', 'receipt', 'wallet',
  'hand-coins', 'chart-column', 'scale', 'landmark', 'briefcase', 'folder', 'file-text', 'clipboard',
  'list-checks', 'calendar', 'clock', 'mail', 'phone', 'megaphone', 'send', 'globe',
  'monitor', 'wrench', 'hammer', 'key', 'shield', 'target', 'flag', 'star',
  'heart', 'zap', 'lightbulb', 'palette', 'image', 'camera', 'book-open', 'graduation-cap',
  'presentation', 'map-pin', 'house', 'utensils', 'coffee', 'leaf', 'gift', 'sun'
] as const
export const TEAM_COLORS = ['gray', 'red', 'orange', 'ochre', 'sky', 'blue', 'violet', 'pink'] as const

export type TeamIcon = (typeof TEAM_ICONS)[number]
export type TeamColor = (typeof TEAM_COLORS)[number]

/** A name this version does not know, say from a later Homun, reads as nothing chosen. */
export const teamIconOf = (v: unknown): TeamIcon | null => TEAM_ICONS.find((i) => i === v) ?? null
export const teamColorOf = (v: unknown): TeamColor | null => TEAM_COLORS.find((c) => c === v) ?? null
