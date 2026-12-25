import { BOT_COLORS, BOT_FAMILIES } from '../../../shared/avatar'
import type { AgentAvatar } from '../../../shared/types'

export function nextLook({ family, color }: AgentAvatar, random = Math.random): AgentAvatar {
  function different<T>(values: readonly T[], current: T): T {
    const choices = values.filter(value => value !== current)
    return choices[Math.floor(random() * choices.length)] ?? current
  }
  return { family: different(BOT_FAMILIES, family), color: different(BOT_COLORS, color) }
}
