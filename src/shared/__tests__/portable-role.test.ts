import { describe, expect, it } from 'vitest'
import { parseRole } from '../portable-role'

type Role = ReturnType<typeof parseRole>

const SIZE_LIMIT = 128 * 1024

const ROUTINE = {
  title: 'Daily digest',
  prompt: 'Summarize the open queue.',
  schedule: '0 9 * * 1-5',
} as const

// Five single-space separated cron fields, 120 and 121 characters long.
const SCHEDULE_AT_120 = '1,'.repeat(55) + '10 9 * * 1'
const SCHEDULE_AT_121 = '1,'.repeat(55) + '10 10 * * 1'

function roleText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    format: 'homun-role',
    version: 1,
    name: 'Analyst',
    instructions: 'Be concise and cite sources.',
    ...overrides,
  })
}

function routineText(overrides: Record<string, unknown> = {}): string {
  return roleText({ routine: { ...ROUTINE, ...overrides } })
}

function routineOf(role: Role) {
  if (!role.routine) throw new Error('expected routine to be present')
  return role.routine
}

const invalidJsonCases: Array<[string, string]> = [
  ['empty text', ''],
  ['whitespace-only text', ' \n\t '],
  ['truncated object', '{"format":"homun-role","version":1'],
  ['plain words', 'not json at all'],
  ['top-level array wrapping a valid role', `[${roleText()}]`],
  ['empty array', '[]'],
  ['top-level null', 'null'],
  ['top-level number', '42'],
  ['top-level string', '"homun-role"'],
  ['top-level boolean', 'true'],
  ['trailing comma', '{"format":"homun-role","version":1,"name":"Analyst","instructions":"Be concise.",}'],
  ['single-quoted keys', "{format:'homun-role'}"],
  ['unquoted keys', '{format:"homun-role"}'],
  ['two concatenated objects', `${roleText()}${roleText()}`],
]

const wrongTypeCases: Array<[string, string]> = [
  ['missing format', roleText({ format: undefined })],
  ['format with wrong case', roleText({ format: 'Homun-Role' })],
  ['format with wrong value', roleText({ format: 'homun-role-v2' })],
  ['format as number', roleText({ format: 1 })],
  ['format as null', roleText({ format: null })],
  ['missing version', roleText({ version: undefined })],
  ['version zero', roleText({ version: 0 })],
  ['version two', roleText({ version: 2 })],
  ['version as string', roleText({ version: '1' })],
  ['version as float', roleText({ version: 1.5 })],
  ['version as null', roleText({ version: null })],
  ['version as boolean', roleText({ version: true })],
  ['missing name', roleText({ name: undefined })],
  ['name as number', roleText({ name: 7 })],
  ['name as null', roleText({ name: null })],
  ['name as boolean', roleText({ name: false })],
  ['name as object', roleText({ name: { first: 'Analyst' } })],
  ['missing instructions', roleText({ instructions: undefined })],
  ['instructions as number', roleText({ instructions: 42 })],
  ['instructions as null', roleText({ instructions: null })],
  ['instructions as boolean', roleText({ instructions: true })],
  ['instructions as object', roleText({ instructions: { text: 'Be concise.' } })],
  ['routine as null', roleText({ routine: null })],
  ['routine as number', roleText({ routine: 0 })],
  ['routine as boolean', roleText({ routine: false })],
  ['routine as string', roleText({ routine: 'none' })],
  ['routine as empty object', roleText({ routine: {} })],
  ['missing routine title', routineText({ title: undefined })],
  ['routine title as number', routineText({ title: 3 })],
  ['routine title as null', routineText({ title: null })],
  ['missing routine prompt', routineText({ prompt: undefined })],
  ['routine prompt as number', routineText({ prompt: 10 })],
  ['routine prompt as null', routineText({ prompt: null })],
  ['missing routine schedule', routineText({ schedule: undefined })],
  ['routine schedule as number', routineText({ schedule: 5 })],
  ['routine schedule as null', routineText({ schedule: null })],
]

const blankStringCases: Array<[string, string]> = [
  ['empty name', roleText({ name: '' })],
  ['whitespace-only name', roleText({ name: ' \t\n ' })],
  ['empty instructions', roleText({ instructions: '' })],
  ['whitespace-only instructions', roleText({ instructions: '\n\t ' })],
  ['empty routine title', routineText({ title: '' })],
  ['whitespace-only routine title', routineText({ title: '   ' })],
  ['empty routine prompt', routineText({ prompt: '' })],
  ['whitespace-only routine prompt', routineText({ prompt: ' \n ' })],
  ['empty routine schedule', routineText({ schedule: '' })],
  ['whitespace-only routine schedule', routineText({ schedule: ' ' })],
]

const arrayCases: Array<[string, string]> = [
  ['top-level array', `[${roleText()}]`],
  ['empty top-level array', '[]'],
  ['format as array', roleText({ format: ['homun-role'] })],
  ['version as array', roleText({ version: [1] })],
  ['name as array', roleText({ name: ['Analyst'] })],
  ['instructions as array', roleText({ instructions: ['Be concise and cite sources.'] })],
  ['routine as array', roleText({ routine: [ROUTINE] })],
  ['routine as flat array', roleText({ routine: ['Daily digest', 'Summarize the open queue.', '0 9 * * 1-5'] })],
  ['routine title as array', routineText({ title: ['Daily digest'] })],
  ['routine prompt as array', routineText({ prompt: ['Summarize the open queue.'] })],
  ['routine schedule as array', routineText({ schedule: ['0 9 * * 1-5'] })],
]

const unknownFieldCases: Array<[string, string]> = [
  ['unknown top-level field', roleText({ nickname: 'Queue Bot' })],
  ['unknown top-level field holding null', roleText({ extra: null })],
  ['unknown top-level field holding zero', roleText({ extra: 0 })],
  ['unknown top-level field holding false', roleText({ extra: false })],
  ['unknown top-level field holding empty string', roleText({ extra: '' })],
  ['unknown top-level field holding empty array', roleText({ extra: [] })],
  ['unknown top-level field holding empty object', roleText({ extra: {} })],
  ['nested unexpected settings object', roleText({ settings: { theme: 'dark' } })],
  ['nested unexpected settings holding null', roleText({ settings: null })],
  ['nested unexpected settings with deeper levels', roleText({ settings: { general: { telemetry: true } } })],
  ['unknown field inside routine', routineText({ accent: 'blue' })],
  ['unknown field inside routine holding zero', routineText({ extra: 0 })],
  ['nested unexpected settings inside routine', routineText({ settings: { locale: 'en' } })],
  ['deeply nested unexpected settings inside routine', routineText({ settings: { general: { telemetry: true } } })],
]

const bidiControls: Array<[string, string]> = [
  ['U+202A LEFT-TO-RIGHT EMBEDDING', '\u202A'],
  ['U+202B RIGHT-TO-LEFT EMBEDDING', '\u202B'],
  ['U+202C POP DIRECTIONAL FORMATTING', '\u202C'],
  ['U+202D LEFT-TO-RIGHT OVERRIDE', '\u202D'],
  ['U+202E RIGHT-TO-LEFT OVERRIDE', '\u202E'],
  ['U+2066 LEFT-TO-RIGHT ISOLATE', '\u2066'],
  ['U+2067 RIGHT-TO-LEFT ISOLATE', '\u2067'],
  ['U+2068 FIRST STRONG ISOLATE', '\u2068'],
  ['U+2069 POP DIRECTIONAL ISOLATE', '\u2069'],
]

const bidiTargets: Array<[string, (control: string) => string]> = [
  ['name', (control) => roleText({ name: `Analyst${control}` })],
  ['instructions', (control) => roleText({ instructions: `Be concise.${control}` })],
  ['routine.title', (control) => routineText({ title: `Daily digest${control}` })],
  ['routine.prompt', (control) => routineText({ prompt: `Summarize the open queue.${control}` })],
  ['routine.schedule', (control) => routineText({ schedule: `0 9 * * 1-5${control}` })],
]

const bidiCases: Array<[string, string]> = [
  ...bidiTargets.flatMap(([field, build]) =>
    bidiControls.map(([control, char]) => [`${field} ending with ${control}`, build(char)] as [string, string]),
  ),
  ['name made only of an override', roleText({ name: '\u202E' })],
]

const boundaryViolationCases: Array<[string, string]> = [
  ['name one character over the limit', roleText({ name: 'n'.repeat(81) })],
  ['routine title one character over the limit', routineText({ title: 't'.repeat(81) })],
  ['instructions one character over the limit', roleText({ instructions: 'i'.repeat(16001) })],
  ['routine prompt one character over the limit', routineText({ prompt: 'p'.repeat(4001) })],
  ['schedule at 121 characters', routineText({ schedule: SCHEDULE_AT_121 })],
  ['schedule with four fields', routineText({ schedule: '0 9 * *' })],
  ['schedule with six fields', routineText({ schedule: '0 9 * * 1 5' })],
]

describe('parseRole', () => {
  describe('valid roles', () => {
    it('parses name and instructions without routine', () => {
      const role = parseRole(roleText())
      expect(role.format).toBe('homun-role')
      expect(role.version).toBe(1)
      expect(role.name).toBe('Analyst')
      expect(role.instructions).toBe('Be concise and cite sources.')
      expect(role.routine).toBeUndefined()
    })

    it('parses a complete role with routine', () => {
      const role = parseRole(routineText())
      expect(role).toEqual({
        format: 'homun-role',
        version: 1,
        name: 'Analyst',
        instructions: 'Be concise and cite sources.',
        routine: {
          title: 'Daily digest',
          prompt: 'Summarize the open queue.',
          schedule: '0 9 * * 1-5',
        },
      })
      expect(Object.keys(role).sort()).toEqual(['format', 'instructions', 'name', 'routine', 'version'])
      const routine = routineOf(role)
      expect(Object.keys(routine).sort()).toEqual(['prompt', 'schedule', 'title'])
    })

    it('accepts keys in any order', () => {
      const text = JSON.stringify({
        routine: ROUTINE,
        instructions: 'Be concise.',
        name: 'Analyst',
        version: 1,
        format: 'homun-role',
      })
      const role = parseRole(text)
      expect(role.name).toBe('Analyst')
      expect(routineOf(role).schedule).toBe('0 9 * * 1-5')
    })

    it('ignores whitespace surrounding the JSON text', () => {
      const role = parseRole(`\n\t  ${roleText()}  \n`)
      expect(role.name).toBe('Analyst')
    })

    it('trims surrounding whitespace from every string', () => {
      const role = parseRole(
        roleText({
          name: '  Analyst  ',
          instructions: '\n  Be concise and cite sources.  \n',
          routine: {
            title: '  Daily digest  ',
            prompt: '\tSummarize the open queue.\t',
            schedule: '  0 9 * * 1-5  ',
          },
        }),
      )
      expect(role.name).toBe('Analyst')
      expect(role.instructions).toBe('Be concise and cite sources.')
      const routine = routineOf(role)
      expect(routine.title).toBe('Daily digest')
      expect(routine.prompt).toBe('Summarize the open queue.')
      expect(routine.schedule).toBe('0 9 * * 1-5')
    })

    it('preserves multiline unicode content exactly', () => {
      const instructions = 'Line one: café ☕\nLine two: 任务 🧭\nLine three: e\u0301 combining'
      const prompt = '检查队列 ✓\nThen summarize.'
      const role = parseRole(
        roleText({
          name: 'Rôle-🧭-01',
          instructions,
          routine: { title: 'Ründel — 日程', prompt, schedule: '*/15 * * * *' },
        }),
      )
      expect(role.name).toBe('Rôle-🧭-01')
      expect(role.instructions).toBe(instructions)
      const routine = routineOf(role)
      expect(routine.title).toBe('Ründel — 日程')
      expect(routine.prompt).toBe(prompt)
      expect(routine.schedule).toBe('*/15 * * * *')
    })

    it('returns a fresh object on every call', () => {
      const text = routineText()
      const first = parseRole(text)
      const second = parseRole(text)
      expect(first).not.toBe(second)
      expect(first).toEqual(second)
      const firstRoutine = routineOf(first)
      const secondRoutine = routineOf(second)
      expect(firstRoutine).not.toBe(secondRoutine)
      first.name = 'Changed'
      firstRoutine.title = 'Changed'
      expect(second.name).toBe('Analyst')
      expect(secondRoutine.title).toBe('Daily digest')
      expect(routineOf(parseRole(text)).title).toBe('Daily digest')
    })

    it('accepts name and routine title at exactly 80 characters', () => {
      const name = 'n'.repeat(80)
      const title = 't'.repeat(80)
      const role = parseRole(roleText({ name, routine: { ...ROUTINE, title } }))
      expect(role.name).toBe(name)
      expect(routineOf(role).title).toBe(title)
    })

    it('accepts instructions at exactly 16000 characters', () => {
      const instructions = 'i'.repeat(16000)
      const role = parseRole(roleText({ instructions }))
      expect(role.instructions).toHaveLength(16000)
      expect(role.instructions).toBe(instructions)
    })

    it('accepts routine prompt at exactly 4000 characters', () => {
      const prompt = 'p'.repeat(4000)
      const routine = routineOf(parseRole(routineText({ prompt })))
      expect(routine.prompt).toHaveLength(4000)
      expect(routine.prompt).toBe(prompt)
    })

    it('accepts schedule at exactly 120 characters with five fields', () => {
      expect(SCHEDULE_AT_120).toHaveLength(120)
      expect(SCHEDULE_AT_120.split(' ')).toHaveLength(5)
      const routine = routineOf(parseRole(routineText({ schedule: SCHEDULE_AT_120 })))
      expect(routine.schedule).toBe(SCHEDULE_AT_120)
    })

    it('accepts JSON text of exactly 128 KiB', () => {
      const base = roleText()
      const text = base + ' '.repeat(SIZE_LIMIT - base.length)
      expect(text).toHaveLength(SIZE_LIMIT)
      expect(parseRole(text).name).toBe('Analyst')
    })
  })

  it.each([
    ...invalidJsonCases, ...wrongTypeCases, ...blankStringCases, ...arrayCases,
    ...unknownFieldCases, ...bidiCases, ...boundaryViolationCases,
  ])('rejects %s', (_label, text) => {
    expect(() => parseRole(text)).toThrow()
  })

  it('counts UTF-8 bytes before decoding the object', () => {
    const base = roleText({ name: '日' })
    expect(() => parseRole(base.padEnd(SIZE_LIMIT, ' '))).toThrow()
    expect(() => parseRole(roleText().padEnd(SIZE_LIMIT + 1, ' '))).toThrow()
  })
})
