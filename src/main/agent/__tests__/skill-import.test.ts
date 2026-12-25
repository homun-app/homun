// PL6 (fase plugin): «Importa skill» da altre app — la scansione delle
// cartelle con SKILL.md (~/.claude/skills, ~/.codex/skills, ~/.zcode/skills,
// ~/.cursor/skills e una cartella scelta) parte SOLO al clic; i doppioni si
// uniscono; importare COPIA nella libreria oppure COLLEGA in sola lettura la
// cartella originale. MAI script eseguiti all'import: solo file di testo
// (un file con l'estensione da eseguire si COPIA, non si esegue — il marker
// che scriverebbe non appare). Tutto su cartelle finte in TEST_TMP_BASE.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest'
import { readFileSync, symlinkSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../../test-tmp'
import { scanSkillsImport, scanSkillFolderImport, previewSkillsImport, applySkillsImport } from '../skill-import'
import { previewSkillExport, exportSkillFolder, readSupportFile, isThirdPartySkill, listLibrarySkills, skillsLibrary, readSkillMd, LINKED_SKILL_REFUSAL } from '../skills'
import { setSetting } from '../../store/db'

let HOME = ''
let LIB = ''
const TMPs: string[] = []

function fakeHome(): string {
  const h = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-skill-import-home-'))
  TMPs.push(h)
  return h
}

function skill(home: string, source: string, name: string, description: string, extra?: Record<string, string>): void {
  const dir = join(home, `.${source}`, 'skills', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\nLe istruzioni della skill ${name}.\n`)
  for (const [f, c] of Object.entries(extra ?? {})) writeFileSync(join(dir, f), c)
}

beforeAll(async () => {
  HOME = fakeHome()
  // la libreria di Homun su una cartella dati FINTA (setDataDir, come gli
  // altri test delle skill)
  LIB = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-skill-import-lib-'))
  TMPs.push(LIB)
  const { setDataDir } = await import('../../store/db')
  setDataDir(LIB)
})
afterAll(() => {
  for (const t of TMPs) rmSync(t, { recursive: true, force: true })
})

describe('PL6: la scansione delle skill delle altre app (solo al clic)', () => {
  it('trova le cartelle con SKILL.md nelle quattro app e nella cartella scelta; quelle rotte si dichiarano', () => {
    skill(HOME, 'claude', 'lavoro', 'Riassume le email di lavoro')
    skill(HOME, 'zcode', 'lavoro', 'Riassume le email di lavoro') // doppione esatto
    skill(HOME, 'codex', 'rotta', '') // descrizione mancante: non valida
    mkdirSync(join(HOME, '.codex', 'skills', 'senza-skill-md'), { recursive: true }) // saltata
    const scan = scanSkillsImport(HOME)
    const names = scan.rows.map((r) => r.name)
    expect(names).toContain('lavoro')
    expect(names).toContain('rotta')
    expect(names).not.toContain('senza-skill-md')
    const rotta = scan.rows.find((r) => r.name === 'rotta')!
    expect(rotta.valid).toBe(false)
    // la cartella scelta dall'utente si scansiona uguale
    const picked = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-skill-import-pick-'))
    TMPs.push(picked)
    writeFileSync(join(picked, 'SKILL.md'), '---\nname: scelta\ndescription: Quella scelta\n---\nCorpo')
    const extra = scanSkillFolderImport('folder', picked)
    expect(extra.rows.map((r) => r.name)).toEqual(['scelta'])
  })

  it('i DOPPIONI si uniscono: una riga con ancheIn, mai due righe uguali', () => {
    const scan = scanSkillsImport(HOME)
    const rows = scan.rows.filter((r) => r.name === 'lavoro')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.sources).toContain('claude')
    expect(rows[0]!.sources).toContain('zcode')
  })
})

function reviewed(source: 'cursor' | 'claude', name: string, mode: 'copy' | 'link') {
  const pick = { sources: [source], name }
  const [preview] = previewSkillsImport(HOME, [pick], mode)
  return [{ ...pick, digest: preview.digest }]
}

describe('PL6: importare — copia oppure collega, mai eseguire', () => {
  it('Copia: la skill finisce nella LIBRERIA con l\'origine dichiarata (source app)', () => {
    skill(HOME, 'cursor', 'prezzi', 'Confronta i prezzi', { 'run.sh': 'touch /tmp/PL6-MARKER-MAI-CREATO\n' })
    setSetting('skills.library', {})
    const out = applySkillsImport(HOME, reviewed('cursor', 'prezzi', 'copy'), 'copy')
    expect(out).toEqual([{ name: 'prezzi', outcome: 'created' }])
    // la cartella in libreria esiste con SKILL.md e i file di supporto COPIATI (testo)
    const lib = skillsLibrary()
    expect(lib['prezzi']).toMatchObject({ source: 'app', importedFromApp: 'Cursor' })
    expect(readSkillMd('prezzi')).toMatch(/Confronta i prezzi/)
    // lo script è stato COPIATO, non eseguito: il marker non c'è
    expect(existsSync('/tmp/PL6-MARKER-MAI-CREATO')).toBe(false)
    const listed = listLibrarySkills().find((s) => s.folder === 'prezzi')!
    expect(listed.usable).toBe(true)
    expect(listed.files).toContain('run.sh')
  })

  it('«Usa la cartella originale»: il COLLEGAMENTO in sola lettura, la skill si legge ma la cartella resta dov\'è', () => {
    setSetting('skills.library', {})
    const out = applySkillsImport(HOME, reviewed('claude', 'lavoro', 'link'), 'link')
    expect(out).toEqual([{ name: 'lavoro', outcome: 'linked' }])
    const entry = skillsLibrary()['lavoro']!
    expect(entry.linkedPath).toBe(join(HOME, '.claude', 'skills', 'lavoro'))
    // si legge dalla cartella ORIGINALE (nessuna copia in libreria)
    const listed = listLibrarySkills().find((s) => s.folder === 'lavoro')!
    expect(listed.usable).toBe(true)
    expect(listed.description).toMatch(/Riassume le email di lavoro/)
    expect(existsSync(join(LIB, 'lavoro'))).toBe(false)
  })

  it('una skill GIÀ in libreria non si sovrascrive («già presente»)', () => {
    setSetting('skills.library', {})
    const picks = reviewed('claude', 'lavoro', 'copy')
    applySkillsImport(HOME, picks, 'copy')
    const again = applySkillsImport(HOME, picks, 'copy')
    expect(again).toEqual([{ name: 'lavoro', outcome: 'duplicate' }])
  })

  it('una skill NON VALIDA non si importa', () => {
    const out = applySkillsImport(HOME, [{ sources: ['codex'], name: 'rotta' }], 'copy')
    expect(out).toEqual([{ name: 'rotta', outcome: 'invalid' }])
  })

  it('il collegamento rifiuta le modifiche (in sola lettura) e si toglie senza toccare l\'originale', () => {
    expect(LINKED_SKILL_REFUSAL).toMatch(/read-only|sola lettura/i)
  })
})

describe('portable local skills', () => {
  it('round trips the reviewed files without metadata, activation or overwrites', () => {
    const home = fakeHome()
    const old = process.env.HOME
    process.env.HOME = home
    try {
      const dir = join(home, 'manual')
      mkdirSync(join(dir, 'examples'), { recursive: true })
      const md = '\uFEFF---\r\nname: appunti\r\ndescription: Appunti locali\r\nmetadata:\r\n  owner: sample\r\n---\r\nNote\r\n'
      writeFileSync(join(dir, 'SKILL.md'), md)
      writeFileSync(join(dir, 'examples', 'a.md'), 'città\r\n')
      const folders = [{ source: 'folder' as const, dir }]
      const pick = { name: 'appunti', sources: ['folder' as const] }
      const [preview] = previewSkillsImport(home, [pick], 'copy', folders)
      expect(existsSync(preview.destination)).toBe(false)
      const reviewed = [{ ...pick, digest: preview.digest }]
      expect(applySkillsImport(home, [pick], 'copy', folders)[0].outcome).toBe('invalid')
      expect(applySkillsImport(home, reviewed, 'link', folders)[0].outcome).toBe('invalid')
      writeFileSync(join(dir, 'examples', 'a.md'), 'bittà\r\n')
      expect(applySkillsImport(home, reviewed, 'copy', folders)[0].outcome).toBe('invalid')
      expect(existsSync(preview.destination)).toBe(false)
      writeFileSync(join(dir, 'examples', 'a.md'), 'città\r\n')
      expect(applySkillsImport(home, reviewed, 'copy', folders)[0].outcome).toBe('created')
      const entry = skillsLibrary().appunti
      expect(entry).toMatchObject({ enabled: false, enabledFor: [], invocation: 'user' })
      expect(isThirdPartySkill(entry)).toBe(true)
      expect(readSkillMd('appunti')).toBe(md)
      expect(readSupportFile('appunti', 'examples/a.md')).toBe('città\r\n')
      const exp = previewSkillExport('appunti')
      expect(existsSync(exp.destination)).toBe(false)
      expect(exp.files).toEqual(preview.files)
      expect(() => exportSkillFolder('appunti', '')).toThrow()
      const result = exportSkillFolder('appunti', exp.digest)
      expect(readFileSync(join(result.path, 'SKILL.md'), 'utf8')).toBe(md)
      expect(readFileSync(join(result.path, 'examples/a.md'), 'utf8')).toBe('città\r\n')
      expect(() => exportSkillFolder('appunti', exp.digest)).toThrow()
      expect(existsSync(result.path + '-2')).toBe(false)
    } finally {
      if (old === undefined) delete process.env.HOME
      else process.env.HOME = old
    }
  })

  it('reads linked support files from the original and refuses later symlinks', () => {
    const home = fakeHome()
    skill(home, 'cursor', 'supporto', 'Lettura', { 'guida.md': 'prima' })
    const pick = { name: 'supporto', sources: ['cursor' as const] }
    const [preview] = previewSkillsImport(home, [pick], 'link')
    const picked = [{ ...pick, digest: preview.digest }]
    expect(applySkillsImport(home, picked, 'link')[0].outcome).toBe('linked')
    expect(readSupportFile('supporto', 'guida.md')).toBe('prima')
    const guide = join(preview.source, 'guida.md')
    writeFileSync(guide, 'seconda')
    expect(readSupportFile('supporto', 'guida.md')).toBe('seconda')
    expect(previewSkillExport('supporto').files.find(f => f.path === 'guida.md')?.text).toBe('seconda')
    rmSync(guide)
    symlinkSync(join(preview.source, 'SKILL.md'), guide)
    expect(readSupportFile('supporto', 'guida.md')).toBeNull()
    expect(() => previewSkillExport('supporto')).toThrow()
    expect(listLibrarySkills().find(s => s.folder === 'supporto')?.usable).toBe(false)
  })

  it('does not fall back to another app after review or leak excluded files', () => {
    const home = fakeHome()
    skill(home, 'claude', 'manuale', 'Prima fonte')
    skill(home, 'cursor', 'manuale', 'Seconda fonte')
    const pick = { name: 'manuale', sources: ['claude' as const, 'cursor' as const] }
    const [preview] = previewSkillsImport(home, [pick], 'copy')
    rmSync(preview.source, { recursive: true })
    expect(applySkillsImport(home, [{ ...pick, digest: preview.digest }], 'copy')[0].outcome).toBe('invalid')
    const second = { ...pick, sources: ['cursor' as const] }
    const [{ source }] = previewSkillsImport(home, [second], 'copy')
    for (const [file, text] of [['.env', 'private'], ['binary', 'a\0b']]) {
      writeFileSync(join(source, file), text)
      expect(() => previewSkillsImport(home, [second], 'copy')).toThrow()
      rmSync(join(source, file))
    }
    symlinkSync(join(source, 'SKILL.md'), join(source, 'external'))
    expect(() => previewSkillsImport(home, [second], 'copy')).toThrow()
    expect(existsSync(preview.destination)).toBe(false)
  })
})

it('reuses an exported skill on a clean profile only after assigning and enabling it', async () => {
  const originalHome = process.env.HOME
  const publisher = fakeHome()
  const recipient = fakeHome()
  try {
    vi.resetModules()
    process.env.HOME = publisher
    const db1 = await import('../../store/db')
    db1.setDataDir(join(publisher, 'profile'))
    const one = await import('../skills')
    one.writeLibrarySkill({ name: 'sintesi', description: 'Sintesi locali', body: 'Testo pubblico' },
      { entry: { enabledFor: ['bot-origin'], homunNotes: 'private-note', invocation: 'user' } })
    writeFileSync(join(one.libraryDir(), 'sintesi', 'guida.md'), 'Guida')
    const preview = one.previewSkillExport('sintesi')
    expect(JSON.stringify(preview.files)).not.toMatch(/bot-origin|private-note/)
    const { path } = one.exportSkillFolder('sintesi', preview.digest)
    vi.resetModules()
    process.env.HOME = recipient
    const db2 = await import('../../store/db')
    db2.setDataDir(join(recipient, 'profile'))
    const two = await import('../skills')
    const transfer = await import('../skill-import')
    expect(two.skillsLibrary()).toEqual({})
    const pick = { name: 'sintesi', sources: ['folder' as const] }
    const dirs = [{ source: 'folder' as const, dir: path }]
    const [review] = transfer.previewSkillsImport(recipient, [pick], 'copy', dirs)
    expect(review.files).toEqual(preview.files)
    expect(transfer.applySkillsImport(recipient, [{ ...pick, digest: review.digest }], 'copy', dirs)[0].outcome).toBe('created')
    expect(two.readSkillFor('recipient', 'sintesi')).toBeNull()
    two.setSkillEnabledFor('sintesi', ['recipient'])
    expect(two.readSkillFor('recipient', 'sintesi')).toBeNull()
    two.setSkillEnabled('sintesi', true)
    expect(two.readSkillFor('recipient', 'sintesi')).toMatchObject({ userOnly: true, webContent: true, files: ['guida.md'] })
    expect(two.readSkillFileFor('recipient', 'sintesi', 'guida.md')?.output).toBe('Guida')
    expect(two.readSkillFor('bot-origin', 'sintesi')).toBeNull()
    expect(two.skillsLibrary().sintesi.homunNotes).toBeUndefined()
    expect(one.skillsLibrary().sintesi.homunNotes).toBe('private-note')
  } finally {
    if (originalHome === undefined) delete process.env.HOME
    else process.env.HOME = originalHome
    vi.resetModules()
  }
})
