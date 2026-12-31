// A SKILL.md that expands in memory must be refused, and Homun must stay up, on every road a skill file arrives
// from: a repository, the catalog, another app's folder, the update of an installed skill. Repositories are local.
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TMP_BASE } from './lib/primo-avvio.mjs'

const skill = (name) => `---\nname: ${name}\ndescription: una skill di prova\n---\nRispondi in tre punti.\n`
// 250 KB on disk, almost 5 GB once the aliases in the keys are written out: 12 strings, each under the engine's own limit
const bomb = (name) => `---\nname: ${name}\ndescription: una skill di prova\nbase: &a ${'x'.repeat(100_000)}\n${Array.from({ length: 12 }, (_, i) => `? [${i},${'*a,'.repeat(4_000)}]\n: 1\n`).join('')}---\nTesto.\n`
// the same trick under the size limit: only the YAML library can stop it
const small = (name) => `---\nname: ${name}\ndescription: una skill di prova\nbase: &a ${'x'.repeat(40_000)}\n? [${'*a,'.repeat(18_000)}]\n: 1\n---\nTesto.\n`
// a few hundred characters that become gigabytes when Homun writes the file again, to give the skill its folder's name
const nested = (name) => `---\nname: ${name}\ndescription: una skill di prova\na0: &a0 [x,x,x,x,x,x,x,x,x,x]\n${Array.from({ length: 8 }, (_, i) => `a${i + 1}: &a${i + 1} [${Array(10).fill(`*a${i}`).join(',')}]\n`).join('')}---\nTesto.\n`

const work = mkdtempSync(join(TMP_BASE, 'skill-size-'))
const repo = join(work, 'repo')
const put = (root, name, text) => { mkdirSync(join(root, name), { recursive: true }); writeFileSync(join(root, name, 'SKILL.md'), text) }
const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: repo }).toString().trim()
put(join(repo, 'skills'), 'enorme', bomb('enorme'))
put(join(repo, 'skills'), 'gonfia', nested('gonfia'))
put(join(repo, 'skills'), 'piccola', skill('piccola'))
git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'one')
const entry = (id) => ({
  id, license: 'MIT', category: 'work', reviewed: '2026-11-06',
  source: { repo: `file://${repo}`, commit: git('rev-parse', 'HEAD'), path: `skills/${id}` },
  description: { it: 'Una skill di prova.', en: 'A test skill.' }, files: { exclude: [] }, homunNotes: 'Prova.'
})
const catalog = join(work, 'catalog.json')
writeFileSync(catalog, JSON.stringify({ version: 1, reviewedAt: '2026-11-06', categories: ['writing', 'work', 'thinking', 'research', 'career'], skills: [entry('enorme'), entry('piccola')] }))

const model = modelloFinto({})
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({
  prefix: 'sandbot-skill-size-' + process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url, SANDBOT_TEST_ALLOW_FILE_URLS: '1', SANDBOT_TEST_SKILL_CATALOG: catalog }
})
const wait = (expr, motivo) => s.attendi(expr, { entro: 20_000, motivo })
const pid = () => JSON.parse(readFileSync(join(s.data, 'data', 'daemon.lock'), 'utf8')).pid
const shots = join(ROOT, 'docs', 'catture', 'skill-size')
mkdirSync(shots, { recursive: true })
const shot = async (name) => writeFileSync(join(shots, name + '.png'), await s.screenshotRaw())
let porta
let first
const alive = async (road) => {
  assert.equal(pid(), first, `${road}: the background process was restarted`)
  assert.ok((await s.rpc('listAgents()')).length > 0)
  console.log('OK', road)
}
const TOO_LARGE = /troppo (lungo|grande)/i
try {
  porta = (await s.avvia()).porta
  await preparaDeterministica(s, { providerPort })
  await s.viewport(1200, 820, { scala: 1 })
  first = pid()

  // 1. a repository
  const { id, preview } = await s.rpc(`skillsGithubPreview(${JSON.stringify('file://' + repo)})`)
  const of = (name) => preview.skills.find((x) => x.path === `skills/${name}`)
  assert.equal(of('enorme').valid, false)
  assert.equal(of('gonfia').valid, false)
  assert.equal(of('piccola').valid, true)
  await alive('repository')
  await s.rpc(`skillsGithubAdd(${JSON.stringify(id)}, [{ path: 'skills/piccola' }], ['*'])`)

  // 2. the catalog, from the page
  const openPlugins = async () => {
    await s.eval(`[...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Plugin').click(); return true`)
    await wait(`!!document.querySelector('[data-testid="plugin-segments"]')`, 'the Plugin page')
  }
  await openPlugins()
  await s.eval(`[...document.querySelectorAll('[data-testid="plugin-segments"] button, [data-testid="plugin-segments"] [role="tab"]')].find(x => x.innerText.trim().startsWith('Skill')).click(); return true`)
  await wait(`!!document.querySelector('[data-testid="plugin-catalog-enorme"]')`, 'the catalog')
  await s.eval(`const row = document.querySelector('[data-testid="plugin-catalog-enorme"]'); (row.matches('button') ? row : row.querySelector('button') ?? row).click(); return true`)
  await wait(`document.querySelector('[data-testid="skills-catalog-add"]')?.disabled === true`, 'the refused preview')
  assert.match(await s.eval(`return document.querySelector('[data-testid="skills-catalog-preview"]').innerText`), TOO_LARGE)
  await shot('catalog')
  await alive('catalog')
  await s.clic('skills-catalog-back')

  // 3. the folders of the other apps, in the fake home
  const apps = join(dirname(s.data), 'home', '.claude', 'skills')
  put(apps, 'enorme-altrove', bomb('enorme-altrove'))
  put(apps, 'sotto-limite', small('sotto-limite'))
  put(apps, 'buona', skill('buona'))
  await s.clic('plugin-add')
  await s.clic('plugin-add-skill-import')
  await wait(`document.querySelectorAll('[data-testid="plugin-skill-import-row"]').length === 3`, 'the three skills found')
  const rows = await s.eval(`return [...document.querySelectorAll('[data-testid="plugin-skill-import-row"]')].map(x => x.innerText)`)
  assert.match(rows.find((r) => r.includes('enorme-altrove')), /non valida/)
  assert.doesNotMatch(rows.find((r) => r.includes('buona')), /non valida/)
  await shot('import')
  await alive('another app')

  // 4. the update of an installed skill
  put(join(repo, 'skills'), 'piccola', bomb('piccola'))
  git('commit', '-qam', 'two')
  const refused = await s.eval(`try { await window.sandbot.skillsGithubUpdatePreview('piccola'); return '' } catch (e) { return String(e.message) }`)
  assert.ok(refused, 'the update was accepted')
  console.log('update refused:', refused)
  await alive('update')
  console.log('PASS skill size')
} finally {
  const clean = await s.fine({ porta })
  rmSync(work, { recursive: true, force: true })
  assert.equal(clean.conteggio, 0)
  model.chiudi(); await local.chiudi()
}
process.exit(0)
