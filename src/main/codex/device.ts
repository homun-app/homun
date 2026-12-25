const DEVICE_URL = 'https://auth.openai.com/codex/device'
const USER_CODE = /^[A-Z0-9]{4}-[A-Z0-9]{4,5}$/

export function validDevice(value: unknown): { url: string; code: string } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { verificationUrl, userCode } = value as Record<string, unknown>
  if (verificationUrl !== DEVICE_URL) return null
  if (typeof userCode !== 'string' || !USER_CODE.test(userCode)) return null
  return { url: DEVICE_URL, code: userCode }
}
