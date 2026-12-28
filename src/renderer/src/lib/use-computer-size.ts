import { useLingui } from '@lingui/react/macro'

export function useComputerSize() {
  const { t, i18n } = useLingui()
  return (bytes: number) => {
    const amount = (unit: number) => i18n.number(bytes / unit, { maximumFractionDigits: 1 })
    if (bytes < 1024) return t`${bytes} B`
    if (bytes < 1024 ** 2) return t`${amount(1024)} KB`
    if (bytes < 1024 ** 3) return t`${amount(1024 ** 2)} MB`
    return t`${amount(1024 ** 3)} GB`
  }
}
