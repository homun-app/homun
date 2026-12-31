// Diagrams in a Library page, in the real app: each one must be drawn. Flowcharts use the ELK layout engine (elkjs).
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { preparaDeterministica } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const diagrams = {
  flow: 'flowchart TD\n  A[Richiesta] --> B{Chiara?}\n  B -->|si| C[Lavoro]\n  B -->|no| D[Domanda]\n  D --> A',
  elkConfig: '---\nconfig:\n  layout: elk\n---\nflowchart LR\n  A[Bot] --> B[Computer]\n  A --> C[Libreria]\n  B --> D[Documento]\n  C --> D',
  elkKeyword: 'flowchart-elk TD\n  A[Uno] --> B[Due]\n  A --> C[Tre]\n  B --> D[Quattro]\n  C --> D',
  sequence: 'sequenceDiagram\n  Fabio->>Bot: Cerca un treno\n  Bot-->>Fabio: Ecco gli orari',
  gantt: 'gantt\n  dateFormat YYYY-MM-DD\n  section Viaggio\n  Andata :a, 2027-01-04, 1d\n  Ritorno :after a, 1d',
  dagre: '---\nconfig:\n  layout: dagre\n---\nflowchart LR\n  A[Bot] --> B[Computer]\n  A --> C[Libreria]\n  B --> D[Documento]\n  C --> D'
}
const content = '# Diagrammi\n\n' + Object.entries(diagrams).map(([k, v]) => `## ${k}\n\n\`\`\`mermaid\n${v}\n\`\`\``).join('\n\n')
const model = modelloFinto({})
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({ prefix: 'sandbot-page-diagrams-' + process.pid, envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url } })
const wait = (expr, motivo) => s.attendi(expr, { entro: 30_000, motivo })
let porta
try {
  porta = (await s.avvia()).porta
  await preparaDeterministica(s, { providerPort })
  await s.viewport(1200, 820, { scala: 1 })
  model.mode = 'tools'
  model.script.push(
    { toolCalls: [{ name: 'find_tools', args: { group: 'documents' } }] },
    { toolCalls: [{ name: 'document', args: { action: 'write', title: 'Diagrammi', content } }] },
    { text: 'Pagina salvata.' })
  await s.invia('Salva una pagina con sei diagrammi.')
  await wait(`(await window.sandbot.libraryList()).some(i => i.title === 'Diagrammi')`, 'the page is saved')
  const { id } = (await s.rpc('libraryList()')).find(i => i.title === 'Diagrammi')
  await s.eval(`[...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Libreria').click(); return true`)
  await s.clic('library-open-' + id)
  const page = `document.querySelector('[data-testid=page-view]')`
  await wait(`${page}?.querySelectorAll('img[src^="data:image/svg"]').length + ${page}?.querySelectorAll('figcaption').length >= ${Object.keys(diagrams).length} && !${page}.innerText.includes('…grafico…')`, 'every diagram is drawn or refused')
  const drawn = await s.eval(`return [...${page}.querySelectorAll('img[src^="data:image/svg"]')].map(i => ({ w: i.naturalWidth, h: i.naturalHeight, svg: i.src.includes('base64,') ? atob(i.src.split('base64,')[1]) : decodeURIComponent(i.src) })).map(({ w, h, svg }) => ({ w, h, error: svg.includes('Syntax error'), lines: [...svg.matchAll(/ d="([^"]+)"/g)].map(m => m[1]).join('|') }))`)
  console.log('diagrams', JSON.stringify(drawn.map(({ w, h, error }) => ({ w, h, error }))))
  assert.equal(drawn.length, Object.keys(diagrams).length, 'a diagram was not drawn')
  for (const d of drawn) assert.ok(d.w > 100 && d.h > 20 && !d.error) // a gantt with two bars is only 37 points high
  // Mermaid lays out flowcharts with ELK by default; the same graph asked with dagre must have different lines, or ELK did nothing
  console.log('lines', JSON.stringify(drawn.map(d => d.lines.length)))
  assert.ok(drawn[1].lines && drawn[1].lines !== drawn[5].lines, 'the ELK engine did not lay out the diagram')
  // the captures: the page is taller than the window, so each half is shown
  const shots = join(ROOT, 'docs', 'catture', 'diagrams')
  mkdirSync(shots, { recursive: true })
  for (const [name, i] of [['first', 0], ['last', drawn.length - 1]]) {
    await s.eval(`${page}.querySelectorAll('img[src^="data:image/svg"]')[${i}].scrollIntoView({ block: 'center' }); return true`)
    await new Promise((done) => setTimeout(done, 400))
    writeFileSync(join(shots, name + '.png'), await s.screenshotRaw())
  }
  console.log('OK every diagram is drawn, ELK included')
} finally {
  const clean = await s.fine({ porta })
  assert.equal(clean.conteggio, 0)
  await model.chiudi?.(); await local.chiudi?.()
}
process.exit(0)
