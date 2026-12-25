// Le RPC della libreria delle skill: versioni, import da GitHub, catalogo. Qui
// vive anche lo stato degli staging delle anteprime (scade da solo).
// fase skill: la libreria unica (finestra «Skill»), le versioni e l'import
import {
  libraryItemsForUi, pluginSkillGroups, readSkillMd, deleteLibrarySkill, setSkillEnabledFor, setSkillEnabled,
  readSupportFile, listSkillVersions, restoreSkillVersion, previewSkillExport, exportSkillFolder, libraryDir, skillsLibrary,
  writeLibrarySkill, saveSkillVersion, assertSkillFolder, invocableSkillList, renameLibraryFolder
} from '../../main/agent/skills'
import {
  previewSkillsFromGithub, addSkillsFromStaging, previewSkillUpdate, applySkillUpdate
} from '../../main/agent/skill-github'
// fase skill · catalogo (K2/K3): il catalogo attivo (repo, o finto nei test)
import { activeSkillCatalog } from '../../main/agent/skill-catalog'
import { applySkillsImport, previewSkillsImport } from '../../main/agent/skill-import'
import { skillMdIssues, isValidSkillName, parseSkillMd } from '../../shared/skill-md'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import { UiError } from '../../shared/ui-text'
import { existsSync } from 'node:fs'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ApiContext } from './context'

// ---- fase skill (S6): gli staging delle anteprime GitHub, vivi finché
// l'utente decide (o 10 minuti); mai path al renderer, solo id opachi ----
interface PendingSkillImport {
  staging: string
  at: number
  preview?: import('../../shared/types').SkillGithubPreview
  diff?: import('../../shared/types').SkillGithubUpdatePreview
}
const skillImports = new Map<string, PendingSkillImport>()
let skillImportSeq = 0
const releaseSkillImport = (id: string): void => {
  const pending = skillImports.get(id)
  if (pending) {
    try { rmSync(pending.staging, { recursive: true, force: true }) } catch { /* già via */ }
    skillImports.delete(id)
  }
}
const pruneSkillImports = (): void => {
  const cutoff = Date.now() - 10 * 60_000
  for (const [id, pending] of skillImports) {
    if (pending.at < cutoff) releaseSkillImport(id)
  }
}
/** I test (e la sonda) clonano da file:// col flag; in produzione MAI. */
const testSkillCloneDeps = (): { allowFileUrlsForTests?: boolean } =>
  process.env.SANDBOT_TEST_ALLOW_FILE_URLS === '1' ? { allowFileUrlsForTests: true } : {}

// ---- fase skill · catalogo (K3): le anteprime delle voci vivono finché
// l'utente decide (lo staging scade comunque col TTL, come gli import) ----
interface PendingSkillCatalog {
  staging: string
  at: number
  preview: import('../../shared/types').SkillCatalogPreview
}
const skillCatalogPreviews = new Map<string, PendingSkillCatalog>()
let skillCatalogSeq = 0
const releaseSkillCatalogPreview = (id: string): void => {
  const pending = skillCatalogPreviews.get(id)
  if (pending) {
    try { rmSync(pending.staging, { recursive: true, force: true }) } catch { /* già via */ }
    skillCatalogPreviews.delete(id)
  }
}
const pruneSkillCatalogPreviews = (): void => {
  const cutoff = Date.now() - 10 * 60_000
  for (const [id, pending] of skillCatalogPreviews) {
    if (pending.at < cutoff) releaseSkillCatalogPreview(id)
  }
}

export function skillsMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  return {
    // ---- fase skill (S2/S4/S5/S6): la finestra «Skill» ----
    // la libreria unica: voci con metadati, validità e file; più i plugin
    'skills:library': () => ({
      library: libraryItemsForUi(),
      plugins: pluginSkillGroups()
    }),
    // K2: l'elenco `/` del compositore — la STESSA selezione del loop
    // (invocableSkillsOf) senza i corpi: un'unica fonte di verità
    'skills:invocable': ([agentId]) => invocableSkillList(String(agentId)),
    // PL6 (fase plugin): «Importa skill» — l'APPLY copia o collega (la HOME
    // arriva dal main, che legge le cartelle al clic dell'utente)
    'skills-import:preview': ([payload]) => {
      const { home, picks, mode, extraDirs } = payload as {
        home: string; picks: Parameters<typeof previewSkillsImport>[1]
        mode: 'copy' | 'link'; extraDirs?: Parameters<typeof previewSkillsImport>[3]
      }
      return previewSkillsImport(home, picks, mode, extraDirs)
    },
    'skills-import:apply': ([payload]) => applySkillsImport(
      String((payload as { home: string }).home),
      (payload as { picks: never[] }).picks,
      (payload as { mode: 'copy' | 'link' }).mode,
      ((payload as { extraDirs?: never[] }).extraDirs ?? [])
    ),
    // lo SKILL.md intero per l'editor (K5: il nome è una cartella valida)
    'skills:get': ([name]) => readSkillMd(assertSkillFolder(String(name))),
    /**
     * Il salvataggio dalla finestra: validazione S1 (le issue tornano al
     * campo, non come errore generico), versione precedente in .versions/,
     * rename cartella+nome insieme, enabledFor quando arriva. Le importate
     * MODIFICATE diventano source 'user' con origin conservato (S4.2).
     * K3: la rinomina usa renameLibraryFolder, che sposta ANCHE la voce del
     * setting — prima la voce nuova nasceva di default (enabledFor ['*']) e
     * quella vecchia restava orfana: una skill «solo Alfa» diventava di tutti.
     */
    'skills:save': ([rec]) => {
      const r = rec as {
        folder?: string; name: string; description: string; body: string
        frontmatter?: Record<string, unknown>; enabledFor?: string[]
      }
      const issues = skillMdIssues({ name: r.name, description: r.description, frontmatter: { ...(r.frontmatter ?? {}) } })
      if (issues.length) return { ok: false as const, issues: issues.map((i) => ({ english: i.english, uiId: i.ui.id, ...(i.ui.values ? { values: i.ui.values } : {}) })) }
      const name = String(r.name).trim()
      const folder = r.folder && isValidSkillName(r.folder) ? r.folder : name
      const skillDir = join(libraryDir(), folder)
      const entry = skillsLibrary()[folder]
      // PL6 (fase plugin): una skill COLLEGATA non si modifica (sola lettura:
      // cambia con la sua cartella originale)
      if (entry?.linkedPath) throw uiError(UI.skillErrLinkedReadonly)
      // nome già usato da UN'ALTRA skill → errore (mai sovrascrittura silenziosa)
      if (name !== folder && existsSync(join(libraryDir(), name))) {
        throw uiError(UI.skillErrDuplicateName)
      }
      if (existsSync(skillDir) && existsSync(join(skillDir, 'SKILL.md'))) saveSkillVersion(skillDir, 'user')
      if (name !== folder && existsSync(skillDir)) renameLibraryFolder(folder, name)
      const parsedOld = existsSync(join(libraryDir(), name, 'SKILL.md'))
        ? parseSkillMd(readFileSync(join(libraryDir(), name, 'SKILL.md'), 'utf8'))
        : null
      const frontmatter = r.frontmatter ?? (parsedOld?.ok ? parsedOld.skill.frontmatter : undefined)
      writeLibrarySkill(
        { name, description: String(r.description ?? ''), body: String(r.body ?? ''), ...(frontmatter ? { frontmatter } : {}) },
        {
          folder: name,
          entry: {
            // un'importata modificata diventa 'user', l'origin resta (S4.2)
            ...(entry?.source === 'github' ? { source: 'user' as const } : {}),
            ...(r.enabledFor ? { enabledFor: r.enabledFor } : {})
          }
        }
      )
      return { ok: true as const, name }
    },
    'skills:delete': ([name]) => {
      if (!deleteLibrarySkill(String(name))) throw uiError(UI.skillErrNotFound)
    },
    'skills:set-enabled-for': ([name, ids]) => setSkillEnabledFor(assertSkillFolder(String(name)), ids as string[]),
    // V5 (fase stato-vivo): l'interruttore Attivo della voce di libreria — spenta, la skill non entra nel prompt di nessun bot
    'skills:set-enabled': ([name, enabled]) => setSkillEnabled(assertSkillFolder(String(name)), Boolean(enabled)),
    'skills:read-file': ([folder, file]) => readSupportFile(assertSkillFolder(String(folder)), String(file)),
    'skills:versions': ([name]) => listSkillVersions(assertSkillFolder(String(name))),
    'skills:restore-version': ([name, file]) => {
      if (!restoreSkillVersion(assertSkillFolder(String(name)), String(file))) throw uiError(UI.skillErrNotFound)
    },
    'skills:export-preview': ([name]) => previewSkillExport(assertSkillFolder(String(name))),
    'skills:export': ([name, digest]) => exportSkillFolder(assertSkillFolder(String(name)), String(digest ?? '')),
    // ---- l'import da GitHub (S6): l'anteprima NON salva niente; lo staging
    // resta vivo finché l'utente decide (o scade dopo 10 minuti) ----
    'skills:github-preview': async ([url]) => {
      const out = await previewSkillsFromGithub(String(url), testSkillCloneDeps())
      if (!out.ok) throw new UiError('skill import failed', out.error)
      const id = `skill-import-${++skillImportSeq}`
      skillImports.set(id, { staging: out.staging, preview: out.preview, at: Date.now() })
      pruneSkillImports()
      return { id, preview: out.preview }
    },
    'skills:github-add': ([id, choices, enabledFor]) => {
      const pending = skillImports.get(String(id))
      if (!pending?.preview) throw uiError(UI.skillErrNoSkills)
      const added = addSkillsFromStaging(pending.staging, pending.preview, choices as Array<{ path: string; name?: string }>, (enabledFor as string[]) ?? ['*'])
      releaseSkillImport(String(id))
      return added
    },
    'skills:github-update-preview': async ([name]) => {
      // K5: il nome arriva dalla UI ma il daemon si difende da solo
      assertSkillFolder(String(name))
      const out = await previewSkillUpdate(String(name), { ...testSkillCloneDeps(), catalog: activeSkillCatalog() })
      if (!out.ok) throw new UiError('skill update failed', out.error)
      const id = `skill-update-${++skillImportSeq}`
      skillImports.set(id, { staging: out.staging, diff: out.diff, at: Date.now() })
      pruneSkillImports()
      return { id, diff: out.diff }
    },
    'skills:github-update-apply': ([id, name]) => {
      // K5: la guardia PRIMA di guardare lo staging (il nome è della UI)
      assertSkillFolder(String(name))
      const pending = skillImports.get(String(id))
      if (!pending?.diff) throw uiError(UI.skillErrNoOrigin)
      // K3 (fase skill · catalogo): una voce del catalogo si aggiorna col
      // catalogo attivo (le note e l'invocation seguono il catalogo nuovo)
      const r = applySkillUpdate(String(name), pending.staging, pending.diff, { catalog: activeSkillCatalog() })
      releaseSkillImport(String(id))
      // K6: l'errore umano del rifiuto (skill non valida, origine persa…)
      if (!r.ok) throw new UiError('skill update failed', r.error)
      return true
    },

    // ---- fase skill · catalogo (K2): l'elenco per Sfoglia — il catalogo
    // CURATO vive nel repo (nessuna rete: la lista arriva subito); nei test e
    // nella sonda SANDBOT_TEST_SKILL_CATALOG lo sostituisce (solo insieme a
    // SANDBOT_TEST_USER_DATA) ----
    'skills:catalog': () => activeSkillCatalog(),
    // ---- (K3): l'anteprima di una voce — staging al COMMIT FISSATO della
    // voce (uno sha diverso si rifiuta), i file che entreranno, fonte,
    // licenza e note per Homun; lo staging resta vivo finché l'utente decide ----
    'skills:catalog-preview': async ([id]) => {
      const { previewCatalogSkill } = await import('../../main/agent/skill-catalog')
      const entry = activeSkillCatalog().find((e) => e.id === String(id))
      if (!entry) throw uiError(UI.skillErrCatalogMissing)
      const out = await previewCatalogSkill(entry, testSkillCloneDeps())
      if (!out.ok) throw new UiError('catalog preview failed', out.error)
      const previewId = `skill-catalog-${++skillCatalogSeq}`
      skillCatalogPreviews.set(previewId, { staging: out.staging, preview: out.preview, at: Date.now() })
      pruneSkillCatalogPreviews()
      return { previewId, preview: out.preview }
    },
    // ---- (K3): l'installazione dalla finestra — enabledFor scelto
    // dall'utente («Tutti i bot» o un elenco), cartella = id della voce ----
    'skills:catalog-install': async ([previewId, enabledFor]) => {
      const pending = skillCatalogPreviews.get(String(previewId))
      if (!pending) throw uiError(UI.skillErrCatalogPreviewMissing)
      const ids = Array.isArray(enabledFor) ? enabledFor.map(String).filter(Boolean) : []
      if (!ids.length) throw uiError(UI.skillErrBadEnabledFor)
      if (!pending.preview.valid) throw uiError(UI.skillErrCatalogInvalidSkill)
      const { addCatalogSkillFromStaging } = await import('../../main/agent/skill-catalog')
      const r = addCatalogSkillFromStaging(pending.staging, pending.preview, ids)
      if (r.ok) releaseSkillCatalogPreview(String(previewId))
      else throw new UiError('catalog install failed', r.error)
      return { ok: true, name: r.name }
    }
  }
}
