import { useLingui } from '@lingui/react/macro'

/** How long it has been: «9 min», «20 ore», «2 giorni». */
export function useAgo(): (since: number, now: number) => string {
  const { t } = useLingui()
  return (since, now) => {
    const s = Math.max(0, Math.round((now - since) / 1000))
    if (s < 60) return t`${s} s`
    const m = Math.round(s / 60)
    if (m < 60) return t`${m} min`
    const h = Math.round(m / 60)
    if (h < 24) return t`${h} h`
    return t`${Math.round(h / 24)} g`
  }
}
