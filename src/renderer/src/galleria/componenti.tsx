// F2 (fase fondamenta): LA PAGINA DEI COMPONENTI — solo di sviluppo e di
// test. Mostra OGNI componente di components/ui/ in OGNI stato, in chiaro e
// in scuro (il tema lo cambia la galleria con la classe `dark`): gli stati
// difficili da raggiungere navigando l'app si vedono qui, isolati.
//
// G2 (fase fondamenta-galleria): UNA SEZIONE PER VOLTA. Lo stato dell'arte
// (Storybook, Chromatic, toHaveScreenshot) è una cattura per STORIA: un pezzo
// piccolo e stabile per ogni gruppo di stati, non una pagina lunga in una
// foto sola (che non sta nel viewport e l'ultima demo la copre tutta). La
// galleria apre UNA sezione per scena: __galleriaComponenti.apri(sezione),
// con l'elenco da sezioni(). La radice della sezione porta il testid
// galleria-componenti-contenuto e l'id in data-sezione: la galleria controlla
// che stia INTERA nel viewport (niente pezzi tagliati in silenzio).
//
// NON entra nel build di produzione: la galleria compila questo modulo a
// parte (scripts/galleria-modulo.config.mjs) e lo carica con un import()
// dinamico dietro il controllo SANDBOT_TEST_GALLERIA=1 (App.tsx). Il
// marcatore «galleria-componenti» NON deve comparire in out/ — il test lo
// verifica a ogni fase.
//
// Regola per il futuro (docs/FATTO.md): un componente NUOVO in
// components/ui/ entra in questa pagina con tutti i suoi stati, in una
// SEZIONE che lo dichiara in `componenti` (la guardia componenti.test.ts
// controlla che ogni file di ui/ sia dichiarato da almeno una sezione).
//
// K1 (fase conversione-chat): le sezioni «Card in chat» (card-*, in
// card-in-chat.tsx) sono il PRIMA delle card della chat, quelle che le tappe
// K2–K5 convertono al catalogo: le card non si toccano, si mostrano com'è.
import { useState } from 'react'
import { FileRows } from '../components/ui/chat-files'
import { useDraftSheets } from '../components/ui/draft-sheets'
import { SheetGrid, emptyGrid } from '../components/ui/sheet-grid'
import { Tools } from '../components/ui/preview-tools'
import { MediaPreview } from '../components/ui/media-preview'
import { Source } from '../components/ui/text-preview'
import { initialView } from '../../../shared/preview-formats'
import { createRoot } from 'react-dom/client'
import { I18nProvider } from '@lingui/react'
import { i18n, activateUiLanguage } from '../lib/i18n'
// il CSS del modulo: tailwind lo scansiona dal sorgente; la galleria lo
// inietta a runtime (è un sovrainsieme identico del foglio dell'app: i token
// e le utility, già deduplicati per nome)
import '../styles.css'
import { Loader2, TriangleAlert, CircleHelp, CheckCircle2, Plus, Settings, Plug, Check, X, ArrowDown, ChevronUp, ChevronDown, ScrollText, Wrench, Ellipsis, Info } from 'lucide-react'
import { Button } from '../components/ui/button'
import { Stack } from '../components/ui/stack'
import { Row } from '../components/ui/row'
import { Grid } from '../components/ui/grid'
import { Text } from '../components/ui/text'
import { Icon } from '../components/ui/icon'
import { AppLogo } from '../components/ui/app-logo'
import { BotDot } from '../components/ui/bot-dot'
import { Avatar } from '../components/ui/avatar'
import { ListRow } from '../components/ui/list-row'
import { GuideStep, ServiceMark, StepRow } from '../components/ui/step-row'
import { StepLine } from '../components/ui/step-line'
import { UserBubble } from '../components/ui/user-bubble'
import { ListGroup } from '../components/ui/list-group'
import { Trans } from '@lingui/react/macro'
import { Bot } from '../bot/Bot'
import { WidgetCard } from '../components/WidgetCard'
import { ChatHead } from '../components/ui/chat-head'
import { File as FileIcon, LayoutGrid, List, ListChecks, RefreshCw } from '../components/ui/glyphs'
import { JobSign } from '../components/ui/job-sign'
import { PanelTabs, PanelTabsEnd } from '../components/ui/panel-tabs'
import { SideAction, SideEdit, SideSection, SideTitle, SideUndo } from '../components/ui/side-list'
import { PanelAlert, PanelAsk, PanelBack, PanelBody, PanelButton, PanelColumn, PanelFoot, PanelGroup, PanelList, PanelNote, PanelRow, PanelScreen, PanelSearch, PanelSheet, PanelStatus, PanelStep, PanelSteps, PanelStrip, PanelThumb, WorkChip } from '../components/ui/side-panel'
import { ScreenBar, ScreenFrame, ScreenPlace, ScreenStill } from '../components/ui/screen'
import { Card } from '../components/ui/card'
import { EmptyState } from '../components/ui/empty-state'
import { Field } from '../components/ui/field'
import { Textarea } from '../components/ui/textarea'
import { Switch } from '../components/ui/switch'
import { Segmented } from '../components/ui/segmented'
import { ChoiceCards } from '../components/ui/choice-cards'
import { Identity } from '../components/ui/identity'
import { FaceFrame, TeamBoard } from '../components/ui/team-board'
import { Checkbox } from '../components/ui/checkbox'
import { FloatingSearch } from '../components/ui/floating-search'
import { InlineImage } from '../components/ui/inline-image'
import { ReviewDetails, ReviewDialogContent, ReviewFiles, ReviewHeading, ReviewList } from '../components/ui/review'
import { SettingsBlock } from '../components/ui/settings-block'
import { SearchField } from '../components/ui/search-field'
import { SearchGroup, SearchNote, SearchWindow } from '../components/ui/search-window'
import { TEAM_COLORS, TEAM_ICONS } from '../../../shared/team-look'
import { ComposerAttachment, ComposerBar, ComposerField, ComposerFrame, ComposerPill, ComposerRequest, ComposerSend, ComposerStop, ContextRing, ComposerLine } from '../components/ui/composer'
import { TeamLookButton, TeamLookPicker, TeamMark } from '../components/ui/team-look'
import { FilterChipsScelta, FilterChipsMenu, FilterChipsInterruttore } from '../components/ui/filter-chips'
import { PageToolbar } from '../components/ui/page-toolbar'
import { ProposalCard } from '../components/ui/proposal-card'
import { ChatCard, CardBlock, ReplySurface } from '../components/ui/chat-card'
import { Tag } from '../components/ui/tag'
// K4a (fase conversione-chat): la riga-scelta di una domanda in chat
import { ChoiceRow } from '../components/ui/choice-row'
import { Disclosure, DisclosureSummary, DisclosurePlain } from '../components/ui/disclosure'
import { Code } from '../components/ui/code'
import { TechDetails } from '../components/ui/tech-details'
import { catalogLogoUrl } from '../lib/app-logos'
import { ListPage } from '../components/ui/list-page'
import { RequestButton, RequestCard, RequestCode, RequestLater, RequestPaper, RequestPlace } from '../components/ui/request-card'
import { PageEmpty, PageFilter, PageGroup, PageIdea, PageIdeas, PageMark, PageRow, PageSearch, PageViews, WidePage } from '../components/ui/wide-page'
import { WeekBoard, WeekDay, WeekStart } from '../components/ui/week-board'
import { DetailPage } from '../components/ui/detail-page'
import { DetailColumn } from '../components/ui/detail-column'
import { DocumentPage } from '../components/ui/document-page'
import { Input, FIELD_CLASS } from '../components/ui/input'
import { Select } from '../components/ui/select'
import { Notice } from '../components/ui/notice'
import { DataTable, Cell } from '../components/ui/data-table'
import { FlatList, FlatRow } from '../components/ui/flat-list'
import { Section } from '../components/ui/section'
import { PageHeader } from '../components/ui/page-header'
import { ColumnHead } from '../components/ui/column-head'
import { UnderlineTabs } from '../components/ui/underline-tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from '../components/ui/dialog'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '../components/ui/dropdown-menu'
import { ModelPicker } from '../components/ui/ModelPicker'
import { ModelSelect } from '../components/ui/ModelSelect'
import { PageShell, PageColumn, type PageWidth } from '../components/ui/page-shell'
import { DocumentBody } from '../components/DocumentMarkdown'
import { CardInChat, isSezioneCard, seminaCard } from './card-in-chat'
import { StartMission } from '../components/TeamMission'
import { BOT_FAMILIES, BOT_COLORS } from '../../../shared/avatar'

/** Le stesse tinte dei puntini di stato dei bot (Sidebar, ColorDot): 8 px, contrasto ≥ 3:1 in entrambi i temi. */
const PUNTINI = BOT_COLORS

/** Il markdown della sezione, in due parti (una pagina sola non sta in 800 px). */
const MD_PRIMA_PARTE = `# Il documento di prova

Tutti i casi del markdown, divisi in due scene.

## Titolo di secondo livello

Un paragrafo con del **grassetto** e del *corsivo* e un [collegamento](https://esempio.invalid), e un pezzo di \`codice in linea\`.

## Gli elenchi

Stretti (una riga per voce, con grassetto che NON deve spezzarli):

- la **prima** voce dell'elenco
- la seconda voce, pure con **due parole in grassetto**
- la terza

Larghi (più testo per voce):

- una voce con un testo molto più lungo che racconta due righe e ci sta, con **grassetto** in mezzo, perché la larghezza della pagina lo consente
- l'altra voce lunga, che si spezza quando serve e non prima
`

const MD_SECONDA_PARTE = `## Gli elenchi annidati

1. il primo passo
   - il primo sotto-passo
   - il secondo sotto-passo
2. il secondo passo

## Una tabella

| Voce | Importo | Nota |
|---|---|---|
| Materiali | 1.240 € | consegnati |
| Trasporti | 310 € | in ritardo |
| Totale | 1.550 € | |

## Una citazione

> Chi scrive regole piccole, le rispetta piccole.

\`\`\`sh
curl -s https://esempio.invalid/feed | head -n 20
\`\`\`
`

/** Una riga di etichetta: la scritta corta grigia sopra ogni campione. */
const Etichetta = ({ children }: { children: React.ReactNode }) => (
  <div className="text-caption text-muted-foreground mb-2">{children}</div>
)

/** Una riga di campioni: i pezzi affiancati, il testo sotto. data-testid
 *  «galleria-row»: è UNA RIGA — il controllo dei duplicati della galleria
 *  (fase linguaggio-ritocchi R2) scusa i campioni ripetuti una volta per
 *  riga, come le righe di ogni lista. */
const Riga = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="mb-8" data-testid="galleria-row">
    <Etichetta>{label}</Etichetta>
    <div className="flex flex-wrap items-center gap-4">{children}</div>
  </div>
)

import type { ModelInfo } from '../../../shared/types'
const MODELLI: ModelInfo[] = [
  { id: 'finto', label: 'Finto locale', source: 'live', contextWindow: 131_072, vision: null, tools: null, thinkingLevels: [], cost: null, costSource: null, local: true },
  { id: 'finto-grande', label: 'Finto grande', source: 'live', contextWindow: 262_144, vision: null, tools: null, thinkingLevels: [], cost: null, costSource: null, local: true },
  { id: 'finto-remoto', label: 'Finto remoto', source: 'live', contextWindow: 65_536, vision: null, tools: null, thinkingLevels: [], cost: null, costSource: null, local: false }
]

/**
 * LE SEZIONI della pagina: la galleria fa UNA SCENA per sezione (in chiaro e
 * in scuro). `componenti` dichiara i file di components/ui/ che la sezione
 * mostra: la guardia (src/__tests__/guardie/componenti.test.ts) fallisce se
 * un file di ui/ non è dichiarato da NESSUNA sezione — un componente nuovo
 * entra qui con tutti i suoi stati.
 */
export const SEZIONI = [
  { id: 'impaginazione', titolo: 'stack, row e grid — impaginare', componenti: ['stack', 'row', 'grid'] },
  { id: 'testo', titolo: 'text e icon — testo e icone', componenti: ['text', 'icon'] },
  { id: 'identita', titolo: 'app-logo, bot-dot e avatar — identità', componenti: ['app-logo', 'bot-dot', 'avatar'] },
  { id: 'squadra', titolo: 'team-look — icona e colore di una squadra', componenti: ['team-look'] },
  { id: 'campo-scrittura', titolo: 'composer — il campo di scrittura', componenti: ['composer'] },
  { id: 'bottoni', titolo: 'button', componenti: ['button'] },
  { id: 'campi', titolo: 'input e select', componenti: ['input', 'select'] },
  { id: 'controlli-locali', titolo: 'Impostazioni, immagini e ricerca in chat', componenti: ['checkbox', 'settings-block', 'inline-image', 'floating-search'] },
  { id: 'revisione', titolo: 'Revisione del bot', componenti: ['review', 'checkbox'] },
  { id: 'revisione-file', titolo: 'Revisione dei file', componenti: ['review'] },
  { id: 'modulo', titolo: 'field, textarea, switch, segmented, choice-cards e identity', componenti: ['field', 'textarea', 'switch', 'segmented', 'choice-cards', 'identity'] },
  { id: 'avvisi', titolo: 'notice', componenti: ['notice'] },
  { id: 'tabella', titolo: 'data-table', componenti: ['data-table'] },
  { id: 'elenchi', titolo: 'flat-list, list-row e list-group', componenti: ['flat-list', 'list-row', 'list-group'] },
  { id: 'passi', titolo: 'step-row', componenti: ['step-row'] },
  { id: 'testate', titolo: 'section, page-header, column-head', componenti: ['section', 'page-header', 'column-head'] },
  { id: 'colonna-destra', titolo: <Trans>Colonna a destra</Trans>, componenti: ['side-panel', 'panel-tabs', 'job-sign', 'chat-head'] },
  { id: 'colonna-sinistra', titolo: <Trans>Colonna a sinistra</Trans>, componenti: ['side-list'] },
  { id: 'schermo', titolo: <Trans>Schermo</Trans>, componenti: ['screen'] },
  { id: 'team-board', titolo: 'Mappa del team', componenti: ['team-board'] },
  { id: 'ricerca', titolo: 'search-field, filter-chips e page-toolbar', componenti: ['search-field', 'filter-chips', 'page-toolbar'] },
  { id: 'proposta', titolo: 'proposal-card — il bot propone, tu clicchi', componenti: ['proposal-card'] },
  // K2 (fase conversione-chat): il guscio di ogni card in chat (su di lui sta ProposalCard) e l'etichetta di stato
  { id: 'card-in-chat', titolo: 'chat-card — il guscio di ogni card in chat', componenti: ['chat-card'] },
  { id: 'tag', titolo: 'tag — le etichette di stato', componenti: ['tag'] },
  // K3 (fase conversione-chat): il corpo di una card in chat — il titolo grande, l'incavo, la riga che si apre, il codice, i dettagli tecnici
  { id: 'card-corpo', titolo: 'chat-card, disclosure, code, tech-details — il corpo di una card in chat', componenti: ['chat-card', 'disclosure', 'code', 'tech-details'] },
  // K4a (fase conversione-chat): la riga-scelta della domanda (ChoiceRow) con la risposta libera (Input dashed), la fascia d'attesa (CardBlock tone waiting) e la bozza in modifica (Textarea surface card)
  { id: 'scelta', titolo: 'choice-row — la domanda con le scelte e i pezzi del corpo delle card', componenti: ['choice-row'] },
  { id: 'prima-chat', titolo: 'La prima chat — le scelte con un esempio', componenti: ['choice-row'] },
  { id: 'superfici', titolo: 'card e empty-state — superfici', componenti: ['card', 'empty-state'] },
  { id: 'schede', titolo: 'underline-tabs', componenti: ['underline-tabs'] },
  { id: 'dialogo', titolo: 'dialog aperto', componenti: ['dialog'] },
  { id: 'finestra-ricerca', titolo: 'search-window aperta', componenti: ['search-window'] },
  { id: 'menu', titolo: 'dropdown-menu aperto', componenti: ['dropdown-menu'] },
  { id: 'modelli', titolo: 'ModelPicker e ModelSelect', componenti: ['ModelPicker', 'ModelSelect'] },
  { id: 'modelli-aperto', titolo: 'i selettori APERTI', componenti: ['ModelPicker', 'ModelSelect'] },
  { id: 'pillole', titolo: 'pillole e badge', componenti: [] },
  { id: 'pagina-larga', titolo: 'wide-page: Libreria e Da approvare', componenti: ['wide-page', 'week-board', 'request-card'] },
  { id: 'gusci', titolo: 'page-shell, list-page, detail-page, document-page e detail-column', componenti: ['page-shell', 'list-page', 'detail-page', 'document-page', 'detail-column'] },
  { id: 'anteprime', titolo: 'Allegati locali in bozza', componenti: ['chat-files', 'draft-sheets', 'sheet-grid', 'preview-tools', 'media-preview', 'text-preview'] },
  { id: 'markdown-1', titolo: 'DocumentBody — titoli, grassetti ed elenchi', componenti: [] },
  { id: 'markdown-2', titolo: 'DocumentBody — elenchi annidati, tabella, citazione e codice', componenti: [] },
  // K1 (fase conversione-chat): «Card in chat» — IL PRIMA di ogni card della chat, uno stato per campione, prima della conversione al catalogo (galleria/card-in-chat.tsx). `componenti` è vuoto: le card non sono oggetti del catalogo, sono quelle che le tappe K2–K5 convertono
  { id: 'card-proposta-1', titolo: 'Card in chat — McpServerCard: il bot propone un server MCP', componenti: [] },
  { id: 'card-proposta-2', titolo: 'Card in chat — PluginInstallProposal e McpWindowCard', componenti: [] },
  { id: 'card-plugin', titolo: 'Card in chat — EnablePluginCard: accendere un plugin', componenti: [] },
  { id: 'card-connettore', titolo: 'Card in chat — ConnectorCard: collegare un’app', componenti: [] },
  { id: 'card-in-corso', titolo: 'Card in chat — gli stati che durano quanto un’attesa', componenti: [] },
  { id: 'card-approvazione-1', titolo: 'Card in chat — ApprovalCard: la richiesta in attesa', componenti: [] },
  { id: 'card-approvazione-2', titolo: 'Card in chat — ApprovalCard: dopo la decisione', componenti: [] },
  { id: 'card-regola', titolo: 'Card in chat — RuleProposalCard: la regola proposta', componenti: [] },
  { id: 'card-compositore', titolo: 'Card in chat — ComposerApproval e ApprovalsBanner', componenti: [] },
  { id: 'card-bozza-1', titolo: 'Card in chat — DraftCard: la bozza da inviare', componenti: [] },
  { id: 'card-bozza-2', titolo: 'Card in chat — DraftCard: le altre bozze e la decisione', componenti: [] },
  { id: 'card-widget', titolo: 'Card in chat — WidgetCard: la domanda con le scelte', componenti: [] },
  { id: 'card-aiutante', titolo: 'Card in chat — SubagentCard: l’aiutante al lavoro', componenti: [] },
  { id: 'card-aiutante-aspetta', titolo: 'Card in chat — SubagentCard: l’aiutante che aspetta te', componenti: [] },
  { id: 'card-compito', titolo: 'Card in chat — BriefCard: il compito affidato', componenti: [] },
  { id: 'card-attivita', titolo: 'Card in chat — TaskCard: il task', componenti: [] },
  { id: 'card-presa', titolo: 'Card in chat — ImageGalleryCard e TakeoverCard', componenti: [] },
  { id: 'card-routine', titolo: 'Card in chat — RoutineCreatedRow e RoutineTzAsk', componenti: [] },
  { id: 'card-missione', titolo: 'Card in chat — MissionCard: la missione di una squadra', componenti: ['step-line', 'chat-card', 'user-bubble'] },
  { id: 'missione', titolo: 'step-line e disclosure — la riga di un piano o di una consegna, la riga che apre', componenti: ['step-line', 'disclosure'] },
  { id: 'missione-modulo', titolo: 'Affida una missione — la scheda in fondo alla chat', componenti: ['chat-card', 'field', 'disclosure'] }
] as const

function ControlliLocali() {
  const colors = getComputedStyle(document.documentElement)
  const img = 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="136" height="56"><path stroke="${colors.getPropertyValue("--muted-foreground")}" stroke-width="3" d="M28 28H108"/><circle cx="28" cy="28" r="16" fill="${colors.getPropertyValue("--bot-dot-c1")}"/><circle cx="108" cy="28" r="16" fill="${colors.getPropertyValue("--primary")}"/></svg>`
  )
  return <>
    <SettingsBlock testId="galleria-impostazioni">
      <Text weight="medium">Contenuti da copiare</Text>
      <div className="flex flex-wrap gap-4">
        <label><Checkbox /> Note</label>
        <label><Checkbox defaultChecked /> Istruzioni</label>
        <label><Checkbox disabled /> Cronologia</label>
        <label><Checkbox defaultChecked disabled /> Nome</label>
      </div>
    </SettingsBlock>
    <Riga label="Immagine su sfondo trasparente e diagramma su sfondo bianco">
      <InlineImage src={img} width={136} height={56} alt="Due nodi collegati" />
      <InlineImage diagram src={img} width={136} height={56} alt="Schema di collegamento" />
    </Riga>
    {['', 'orario', 'riunione'].map((query, index) => (
      <div className="relative h-16" key={query} data-testid="galleria-row">
        <FloatingSearch className="top-0" aria-label={['Ricerca vuota', 'Nessun risultato', 'Risultati presenti'][index]}>
          <SearchField compact value={query} onChange={() => undefined} className="min-w-0 w-48"
            placeholder="Cerca nella chat" ariaLabel="Cerca nella chat" />
          <Text as="span" size="small" tone="muted" className="mx-1 tabular-nums">{['', '0/0', '1/3'][index]}</Text>
          <Button variant="ghost" size="sm" icon aria-label="Precedente" disabled={index !== 2}><ChevronUp className="size-4" /></Button>
          <Button variant="ghost" size="sm" icon aria-label="Successivo" disabled={index !== 2}><ChevronDown className="size-4" /></Button>
          <Button variant="ghost" size="sm" icon aria-label="Chiudi"><X className="size-4" /></Button>
        </FloatingSearch>
      </div>
    ))}
  </>
}

function Revisione({ file }: { file: boolean }) {
  return (
    <Dialog open onOpenChange={() => undefined}>
      <ReviewDialogContent wide={file} showCloseButton={!file}>
        <DialogHeader>
          <DialogTitle><ReviewHeading id="galleria-revisione">{file ? 'Importa skill' : 'Copia personale'}</ReviewHeading></DialogTitle>
          <DialogDescription>{file ? 'Controlla i file prima di copiarli.' : 'Scegli le note e le routine da includere.'}</DialogDescription>
        </DialogHeader>
        {file ? (
          <ReviewList>
            <ReviewDetails rows={[
              { label: 'Origine', value: 'Raccolta/riunioni' },
              { label: 'Destinazione', value: 'Libreria/riunioni' }
            ]} />
            <div ref={node => { node?.querySelector('details')?.setAttribute('open', '') }}>
              <ReviewFiles files={[
                { path: 'SKILL.md', text: '# Riunioni\nSintetizza gli appunti in tre punti.' },
                { path: 'modelli/verbale.md', text: 'Partecipanti e prossimi passi' }
              ]} />
            </div>
          </ReviewList>
        ) : (
          <Stack gap="tight">
            <label><Checkbox defaultChecked /> Nota sulle riunioni</label>
            <label><Checkbox /> Riepilogo del venerdì · in pausa</label>
          </Stack>
        )}
        <DialogFooter>
          <Button variant="ghost">Annulla</Button>
          <Button>{file ? 'Conferma importazione' : 'Esporta copia'}</Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  )
}

function Anteprime() {
  const draft = useDraftSheets(1, () => undefined)
  const [view, update] = useState(initialView)
  const [image] = useState(() => new File(['invalid'], 'Foto.png'))
  const [imageView] = useState(initialView)
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center">{draft.picker()}{draft.tray}</div>
        <Tools state={view} change={(patch) => update({...view, ...patch})} />
        <div className="font-mono text-small">
          <Source start={501} color block={{lines:['function scorte(n) {', '  return n > 0', '}'], more:true, partial:true}} />
        </div>
        <MediaPreview file={image} view={imageView} />
      </div>
      <div className="flex h-80 flex-col">
        <SheetGrid block={{names:[], rows:[{id:1,values:['Articolo','Scorte']},{id:2,values:['Matite','42']}], more:false,width:2,separator:',',partial:false}}
          initial={emptyGrid()} save={() => undefined} changeSeparator={() => undefined} />
      </div>
      <FileRows rows={[{key:'1:0',name:'Listino.xlsx',mine:true,author:'',createdAt:Date.UTC(2026,0,15,12),
        version:1,source:{root:1,index:0},message:1}]} act={()=>undefined} selected={['1:0']} />
      {draft.panel}
    </div>
  )
}

type IdSezione = (typeof SEZIONI)[number]['id']

/** La VERA pagina di una sezione, con tutti gli stati dei suoi componenti. */
const Sezione = ({ id }: { id: IdSezione }) => {
  const [tab, setTab] = useState('due')
  const [modello, setModello] = useState<string | null>('finto')
  const righeVuote: typeof righe = []
  const righe = [
    { id: 'r1', nome: 'Pastiera', data: '21/11', giudizio: 'ottima', lungo: 'un giudizio molto lungo che deve andare a capo troncato senza spingere la colonna di seguito oltre la sua larghezza' },
    { id: 'r2', nome: 'Risotto allo zafferano', data: '22/11', giudizio: 'buona', lungo: 'breve' }
  ]
  const colonne = [
    { id: 'nome', header: 'Ricetta', width: 200, cell: (r: typeof righe[0]) => <Cell>{r.nome}</Cell> },
    { id: 'data', header: 'Data', width: 90, cell: (r: typeof righe[0]) => <Cell secondary>{r.data}</Cell> },
    { id: 'giudizio', header: 'Giudizio', width: 110, cell: (r: typeof righe[0]) => <Cell>{r.giudizio}</Cell> },
    { id: 'lungo', header: 'Nota', width: 320, cell: (r: typeof righe[0]) => <Cell secondary>{r.lungo}</Cell> }
  ]
  const info = SEZIONI.find((s) => s.id === id)
  return (
    <div className={isSezioneCard(id) ? 'px-4 py-8' : 'p-8'} data-testid="galleria-componenti-contenuto" data-sezione={id}>
      <PageHeader title={info?.titolo ?? id} description="La pagina dei componenti è solo di sviluppo e di test: una sezione per volta, tutti gli stati, dal vivo." testId="galleria-page-header" />

      {/* K1: le sezioni «Card in chat» — due card da 612 per riga (per questo px-4) */}
      {isSezioneCard(id) && <CardInChat id={id} />}

      {id === 'anteprime' && <Anteprime />}
      {id === 'controlli-locali' && <ControlliLocali />}
      {(id === 'revisione' || id === 'revisione-file') && <Revisione file={id === 'revisione-file'} />}
      {id === 'modulo' && (
        <Section title="field, textarea, switch e segmented — il modulo" testId="galleria-section-modulo">
          <Riga label="field — etichetta · campo · aiuto · errore">
            <div className="flex items-start gap-4">
              <div className="flex w-60 flex-col gap-3">
                <Field label="Il nome" htmlFor="g-field-1"><Input id="g-field-1" placeholder="es. ricerche-estese" /></Field>
                <Field label="L'indirizzo" aiuto="Serve per le ricerche del bot." htmlFor="g-field-2"><Input id="g-field-2" placeholder="https://…" /></Field>
              </div>
              <div className="flex w-60 flex-col gap-3">
                <Field label="La chiave" errore="Troppo corta: ce ne vogliono 8." htmlFor="g-field-3"><Input id="g-field-3" aria-invalid="true" defaultValue="ak_" /></Field>
              </div>
            </div>
          </Riga>
          <Riga label="textarea — le tre altezze minime, poi cresce col testo">
            <div className="flex items-start gap-4">
              <Field label="La descrizione" htmlFor="g-ta-1"><Textarea id="g-ta-1" placeholder="cosa fa e quando usarla" /></Field>
              <Field label="Il messaggio" htmlFor="g-ta-2"><Textarea id="g-ta-2" min="md" defaultValue="La bozza del bot, che puoi ritoccare prima di inviarla." /></Field>
            </div>
          </Riga>
          <Riga label="switch — acceso/spento (le scelte sono Segmented)">
            <Switch checked onChange={() => undefined} label="Attivo" />
            <Switch checked={false} onChange={() => undefined} label="Attivo (spento)" />
            <Switch checked disabled onChange={() => undefined} label="Attivo (disattivato)" />
          </Riga>
          <Riga label="segmented — la scelta di un'impostazione, alta 36 (non un filtro); l'ultima è SPENTA">
            <Segmented options={[{ value: 'sistema', label: 'Sistema' }, { value: 'chiaro', label: 'Chiaro' }, { value: 'scuro', label: 'Scuro' }]} value="chiaro" onChange={() => undefined} label="Tema" />
            {/* fase linguaggio-ritocchi (R2): l'esempio spento usa UN ALTRO
                setting — due campioni nella stessa riga non ripetono i nomi
                delle voci (il controllo dei duplicati li prenderebbe) */}
            <Segmented options={[{ value: 'auto', label: 'Automatico' }, { value: 'manuale', label: 'Manuale' }]} value={null} onChange={() => undefined} label="Modalità" disabled />
          </Riga>
          <Riga label="choice cards — una scelta fra poche, ognuna con la sua frase">
            <div className="w-full">
              <ChoiceCards label="Quanto fa da sola" value="libera" onChange={() => undefined} options={[
                { value: 'tutto', label: 'Chiede tutto', description: 'Ogni azione con effetti passa da te.' },
                { value: 'libera', label: 'Libera nel computer', description: 'Fa da sola ciò che resta nel computer isolato.' }
              ]} />
            </div>
          </Riga>
          <Riga label="chi è, in testa alla pagina di un bot e di una squadra">
            <div className="flex w-full flex-col gap-group">
              <Identity mark={<Avatar family="h-creature" color="c1" size="xl" />} name="Ricerche" detail="Coordina Ufficio acquisti" action={<Button variant="secondary" size="sm">Cambia aspetto</Button>} />
              <Identity compact mark={<TeamMark icon="shopping-cart" color="blue" boxed large />} name="Ufficio acquisti" detail="Quattro bot, coordina Bot" />
            </div>
          </Riga>
        </Section>
      )}

      {id === 'bottoni' && (
        <Section title="button — tutte le varianti e taglie" testId="galleria-section-button">
          <Riga label="primary">
            <Button variant="primary">Aggiungi</Button>
            <Button variant="primary" size="sm">Piccolo</Button>
            <Button variant="primary">Controllo</Button>
            <Button variant="primary" disabled>Disattivato</Button>
            <Button variant="primary" disabled aria-busy="true"><Loader2 className="size-4" />In caricamento</Button>
          </Riga>
          <Riga label="secondary">
            <Button variant="secondary">Secondario</Button>
            <Button variant="secondary" size="sm">Controllo piccolo</Button>
            <Button variant="secondary" disabled>Disattivato</Button>
          </Riga>
          <Riga label="ghost">
            <Button variant="ghost">Fantasma</Button>
            <Button variant="ghost" size="sm">Piccolo</Button>
          </Riga>
          <Riga label="destructive">
            <Button variant="destructive">Elimina</Button>
            <Button variant="destructive" size="sm">Piccolo</Button>
          </Riga>
          <Riga label="solo icona (aria-label)">
            <Button variant="ghost" icon aria-label="Aggiungi qualcosa"><Plus className="size-4" /></Button>
            <Button variant="secondary" icon aria-label="Impostazioni"><Settings className="size-4" /></Button>
          </Riga>
        </Section>
      )}

      {id === 'campi' && (
        <Section title="input e select — vuoto, pieno, con errore" testId="galleria-section-input">
          <Riga label="input">
            <Input className="w-56" placeholder="Vuoto" />
            <Input className="w-56" defaultValue="Pieno" />
            <Input className="w-56" placeholder="Con errore" aria-invalid="true" />
            <Input className="w-56" disabled defaultValue="Disattivato" />
          </Riga>
          <Riga label="select">
            <Select className="w-56" defaultValue=""><option value="">Scegli…</option><option value="a">Scelta A</option></Select>
            <Select className="w-56" defaultValue="a"><option value="a">Scelta A</option></Select>
            <Select className="w-56" defaultValue="a" aria-invalid="true"><option value="a">Con errore</option></Select>
          </Riga>
          <Riga label="le classi del campo da sole (FIELD_CLASS)">
            <input className="h-control w-56 rounded-control border border-input px-3 text-body" placeholder="campo grezzo" />
          </Riga>
        </Section>
      )}

      {id === 'avvisi' && (
        <Section title="notice — ogni gravità, con e senza azione" testId="galleria-section-notice">
          <div className="flex flex-col gap-3">
            <Notice size="body" icon={<Icon icon={CheckCircle2} />}><Trans>Consegnato</Trans></Notice>
            <Notice fill tone="warning" description={<Trans>Controlla nell’app prima di riprovare.</Trans>}>
              <Trans>Invio non confermato.</Trans>
            </Notice>
            <Notice fill tone="destructive"><Trans>Messaggio non consegnato. Il bot non ha potuto iniziare a elaborarlo.</Trans></Notice>
            <Notice fill tone="destructive" repeat={4} action={<Button variant="secondary"><Trans>Riprova</Trans></Button>}>
              <Trans>Il modello non ha risposto in tempo e il bot si è fermato.</Trans>
            </Notice>
            <Notice fill tone="destructive" description={<Trans>Accedi di nuovo per controllare la posta.</Trans>} action={<Button variant="secondary"><Trans>Riconnetti</Trans></Button>}>
              <Trans>Il collegamento a Gmail è scaduto.</Trans>
            </Notice>
          </div>
        </Section>
      )}

      {id === 'tabella' && (
        <Section title="data-table — righe, vuota, testo lungo" testId="galleria-section-data-table">
          <DataTable columns={colonne} rows={righe} rowKey={(r: typeof righe[0]) => r.id} testId="galleria-tabella" />
          <div className="mt-6">
            <DataTable columns={colonne} rows={righeVuote} rowKey={(r: typeof righe[0]) => r.id} empty="Nessuna ricetta: la tabella vuota." testId="galleria-tabella-vuota" />
          </div>
        </Section>
      )}

      {id === 'passi' && (
        <Section title="step-row: il passo della guida e le righe con il segno" testId="galleria-section-step-row">
          <GuideStep testId="galleria-guide-step" titolo="Il computer del bot" frase="Un computer tutto suo, dentro il tuo Mac.">
            <ListRow segno={<ServiceMark lettera="A" />} titolo="Anthropic" sottotitolo="Claude." clickable />
            <div>
              <StepRow testId="galleria-step-done" stato="done" titolo="Fatto" />
              <StepRow testId="galleria-step-running" stato="running" titolo="In corso">Da 2 minuti, 1,1 GB di 3</StepRow>
              <StepRow testId="galleria-step-todo" stato="todo" titolo="Da fare" />
              <StepRow testId="galleria-step-skipped" stato="skipped" titolo="Saltato">Era già presente</StepRow>
              <StepRow testId="galleria-step-error" stato="error" titolo="Non riuscito" />
              <StepRow testId="galleria-step-missing" stato="missing" titolo="Manca">Da scegliere</StepRow>
            </div>
          </GuideStep>
        </Section>
      )}

      {id === 'missione' && (
        <Section title="step-line: la riga di un piano o di una consegna — disclosure: la riga piana che apre" testId="galleria-section-missione">
          <div className="flex flex-col gap-6">
            <Riga label="step-line · il passo numerato di un piano (il numero grigio nella casa da 20) — la voce verificata (spunta verde) — quella da guardare (ambra) — quella che nessuno ha guardato (senza segno)">
              <div className="w-96">
                <StepLine segno={1}>Confrontare i tre listini</StepLine>
                <StepLine segno={2}>Controllare i prezzi sui siti</StepLine>
                <StepLine segno={3}>Preparare i due ordini</StepLine>
              </div>
              <div className="w-96">
                <StepLine segno={<Text as="span" tone="primary" shrink={false}><Icon icon={Check} /></Text>} nota="Verificato">Ogni prezzo ha la sua fonte</StepLine>
                <StepLine segno={<Text as="span" tone="waiting" shrink={false}><Icon icon={Info} /></Text>} nota="Da guardare">Consegna entro il 7 gennaio</StepLine>
                <StepLine segno={null} nota="Da verificare">I due ordini sono pronti</StepLine>
              </div>
            </Riga>
            <Riga label="disclosure · la riga piana che apre: chiusa («Altre scelte») · aperta («Prove»)">
              <div className="w-96">
                <details>
                  <DisclosurePlain>Altre scelte</DisclosurePlain>
                  <div className="mt-2 text-small text-muted-foreground">Il piano di lavoro, le fonti da citare, i turni degli altri membri.</div>
                </details>
              </div>
              <div className="w-96">
                <details open>
                  <DisclosurePlain>Prove</DisclosurePlain>
                  <div className="mt-2 text-small">«Farina 00, sacco 25 kg: 18,40 €» [Listino Rossi, dicembre]</div>
                </details>
              </div>
            </Riga>
          </div>
        </Section>
      )}

      {id === 'missione-modulo' && (
        <Section title="Affida una missione alla squadra — la scheda in fondo alla chat" testId="galleria-section-missione-modulo">
          <div>
            <StartMission group={1} hasSpecialists open setOpen={() => undefined} objective="Scegli i fornitori di gennaio e prepara gli ordini." done={() => undefined} />
          </div>
        </Section>
      )}

      {id === 'elenchi' && (
        <Section title="flat-list e list-row — le righe di elenco" testId="galleria-section-flat-list">
          <div className="mb-8">
            <Etichetta>list-row — segno · titolo · sottotitolo · metadato · azione (l'oggetto unico degli elenchi)</Etichetta>
            <div className="divide-y divide-border/50">
              <ListRow segno={<Avatar family="h-creature" color="c1" />} titolo="Turismo" sottotitolo="Server MCP · sul Mac" metadato="2 min fa" azione={<Button variant="secondary" size="sm">Apri</Button>} clickable />
              <ListRow segno={<AppLogo logo="gmail.svg" name="Gmail" className="size-8 text-body" />} titolo="Gmail" sottotitolo="Connettore · tramite Composio" azione={<Button variant="secondary" size="sm">Ricollega</Button>} />
            </div>
          </div>
          <div>
            <Etichetta>list-group — il titolo di sezione e le righe a filo, NESSUN riquadro grigio</Etichetta>
            <ListGroup titolo="Server collegati" azione={<Button variant="ghost" size="sm">Mostra tutto</Button>}>
              <ListRow segno={<AppLogo logo="asana.svg" name="Asana" className="size-8 text-body" />} titolo="Asana" sottotitolo="24 strumenti · tutti i bot" metadato="oggi" clickable />
              <ListRow segno={<BotDot color="c2" />} titolo="ricerche-estese" sottotitolo="stdio · sul Mac" azione={<Button variant="secondary" size="sm">Test</Button>} />
            </ListGroup>
          </div>
          <div className="mb-2">
            <Etichetta>flat-list (il pezzo di prima, finché le pagine non convertono)</Etichetta>
          </div>
          <FlatList testId="galleria-flat-list">
            <FlatRow title="La prima riga" subtitle="con un sottotitolo" trailing={<Button variant="ghost" size="sm">Apri</Button>} />
            <FlatRow title="La seconda riga" subtitle="cliccabile" clickable onClick={() => undefined} />
          </FlatList>
        </Section>
      )}

      {id === 'testate' && (
        <Section title="section, page-header, column-head" testId="galleria-section-section">
          <div className="grid grid-cols-2 gap-8 items-start">
            <div>
              {/* C1: la «+» sembrava staccata dal suo blocco perché la demo metteva la fascia VUOTA col solo bottone — nel catalogo la riga si vede come la usa l'app: titolo a sinistra, azione a destra, il corpo sotto */}
              <div data-testid="galleria-column-head" className="overflow-hidden rounded-surface border border-border">
                <ColumnHead name="Le colonne di prova">
                  <PageColumn>
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="truncate text-title font-semibold">Una colonna</span>
                    </div>
                    <Button variant="ghost" icon aria-label="Aggiungi" className="no-drag"><Plus className="size-4" /></Button>
                  </PageColumn>
                </ColumnHead>
                <div className="flex h-24 items-center justify-center text-small text-muted-foreground">il corpo della colonna, sotto la fascia dei 52</div>
              </div>
              <div className="mt-4">
                <PageHeader title="Una testata di pagina" description="La descrizione sotto la testata." testId="galleria-page-header-2" />
              </div>
            </div>
            <div>
              <Section title="Una sezione con azione" action={<Button variant="ghost" size="sm">Mostra tutto</Button>}>
                <div className="text-body">Il contenuto della sezione.</div>
              </Section>
            </div>
          </div>
        </Section>
      )}

      {id === 'colonna-sinistra' && <div className="flex w-60 flex-col bg-sidebar p-2 text-body">
        <SideSection first><SideEdit title><Trans>Nome della sezione</Trans></SideEdit></SideSection>
        <SideSection><div className="flex h-control items-center"><span className="flex-1">Offerte clienti</span><SideAction shown><Trans>Ripristina</Trans></SideAction></div></SideSection>
        <SideSection><SideTitle open={false} onToggle={() => undefined}><Trans>Squadre</Trans></SideTitle></SideSection>
        <SideSection><SideUndo text="Eliminato: Conti" action="Annulla" onAction={() => undefined} /></SideSection>
      </div>}
      {id === 'colonna-destra' && <div className="grid grid-cols-2 items-start gap-4">
        <div className="relative flex h-150">
          <PanelColumn label="Pannello" overlay={false} width={380} head={<>
            <PanelTabs label="Schede" value="lavori" onChange={() => undefined} onClose={() => undefined} add={[{ id: 'x', label: 'Routine', icon: ListChecks, onSelect: () => undefined }]}
              tabs={[{ id: 'lavori', label: 'Lavori', icon: ListChecks, count: 1 }, { id: 'artefatti', label: 'Artefatti', icon: FileIcon, close: 'Chiudi la scheda Artefatti' }]} />
            <PanelTabsEnd wide={false} onWide={() => undefined} onClose={() => undefined} />
          </>}>
            <PanelSearch label="Cerca nei lavori" value="" onChange={() => undefined} />
            <PanelBody>
              <PanelGroup title="Artefatti" onClick={() => undefined}><PanelStrip all onAll={() => undefined}>
                {['Ordine Rossi', 'Confronto listini'].map((name, i) => <PanelSheet key={name} preview={<PanelThumb><Text as="span" size="small">Aa</Text></PanelThumb>} name={name} when="ieri" fresh={i === 0 && 'Nuovo'} onClick={() => undefined} />)}
              </PanelStrip></PanelGroup>
              <PanelGroup title="Aspetta te · 1" open onClick={() => undefined}><PanelList>
                <PanelRow mark={<JobSign sign="waiting" />} name="Ordine di farina" detail="Vuole salvare l'ordine sul tuo Mac" waiting when="3 min" onClick={() => undefined} />
              </PanelList></PanelGroup>
              <PanelGroup title="Finiti · 6" open onClick={() => undefined}><PanelList>
                {(['done', 'failed', 'cancelled', 'queued', 'alone', 'unsure'] as const).map((sign) => <PanelRow key={sign} mark={<JobSign sign={sign} />} name="Confronto listini" bad={sign === 'failed'} when={sign === 'failed' ? 'Non riuscito' : 'ieri'} onClick={() => undefined} />)}
              </PanelList></PanelGroup>
              <PanelAlert tone="bad" end={<PanelButton>Riprova</PanelButton>}>Non riesco a leggere i lavori</PanelAlert>
              <PanelAlert tone="care">La rete dei bot è caduta. La sto ripristinando.</PanelAlert>
            </PanelBody>
          </PanelColumn>
        </div>
        <div className="relative flex h-150">
          <PanelColumn label="Un bot" overlay={false} width={380} head={null}>
            <PanelBack name="Ricerche" mark={<Avatar family="h-creature" color="c1" />} onBack={() => undefined} />
            <PanelBody reading>
              <PanelAsk from="Da Bot, il coordinatore">Controlla il prezzo della farina.</PanelAsk>
              <PanelAsk own>Guarda anche l'olio.</PanelAsk>
              <PanelScreen live label="Apri" detachLabel="Stacca"><Text as="span" size="small">Schermo</Text></PanelScreen>
              <PanelSteps title="4 passi fatti, 1 non riuscito" open onToggle={() => undefined}>
                <PanelStep sign="done" said="Fatto">Ha letto una pagina web</PanelStep>
                <PanelStep sign="failed" note="Non riuscito" said="Non riuscito">Apre il listino</PanelStep>
                <PanelStep sign="stopped" note="Interrotto" said="Interrotto">Cerca sul web</PanelStep>
                <PanelStep sign="waiting" note="Aspetta te" said="Aspetta te">Salva un file</PanelStep>
                <PanelStep sign="running" said="In corso">Legge un file</PanelStep>
              </PanelSteps>
              <WorkChip mark={<Avatar family="h-creature" color="c1" />} busy onClick={() => undefined}>Ricerche legge una pagina web…</WorkChip>
            </PanelBody>
            <PanelStatus waiting end={<PanelButton primary>Rivedi</PanelButton>}>Inviare l'ordine?</PanelStatus>
            <PanelFoot>
              <PanelNote error>Messaggio non inviato. Riprova.</PanelNote>
              <ComposerLine aria-label="Scrivi a Ricerche" placeholder="Rispondi a Ricerche" value="" onChange={() => undefined} onSend={() => undefined} send={{ label: 'Invia', disabled: true }} />
              <PanelNote>Può leggerlo anche Bot, che coordina la squadra.</PanelNote>
            </PanelFoot>
          </PanelColumn>
        </div>
        <div className="relative col-span-2 h-14"><ChatHead title="Ufficio acquisti"><Button variant="ghost" size="sm" icon aria-label="Impostazioni"><Settings className="size-4" /></Button></ChatHead></div>
      </div>}
      {id === 'schermo' && <div className="grid grid-cols-2 items-start gap-4">
        <Stack>
          <ScreenBar state="live" label={<Trans>In diretta</Trans>}><Button variant="secondary"><Trans>Ferma e prendi il controllo</Trans></Button></ScreenBar>
          <ScreenBar state="control" label={<Trans>Lo stai usando tu</Trans>}><Button><Trans>Ho finito</Trans></Button></ScreenBar>
          <ScreenBar state="request" label={<Trans>Ricerche ti chiede di intervenire</Trans>}><Button><Trans>Prendi il controllo</Trans></Button></ScreenBar>
          <ScreenFrame className="max-w-80">
            <ScreenStill src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 36'%3E%3Cpath fill='currentColor' d='M0 0h48v4H0zM3 8h30v2H3zM3 13h38v1H3z'/%3E%3C/svg%3E" />
            <ScreenBar state="last" label={<Trans>Non è più in diretta</Trans>}><Button variant="secondary"><Trans>Apri</Trans></Button></ScreenBar>
          </ScreenFrame>
        </Stack>
        <Stack>
          <ScreenPlace title={<Trans>Mi collego allo schermo</Trans>} loading />
          <ScreenPlace title={<Trans>Lo schermo è in una finestra a parte</Trans>} description={<Trans>Resta sopra le altre app.</Trans>}>
            <Button variant="secondary"><Trans>Riporta qui</Trans></Button>
          </ScreenPlace>
        </Stack>
      </div>}
      {id === 'team-board' && <Section title="Team" testId="galleria-team-board">
        <div className="flex h-112 flex-col">
          <TeamBoard coordinatorId="0" mission="Controlla i listini" total={1} pending={1} draft=""
            members={['Coordina', 'Aspetta te', 'In corso', 'Completato', 'Fermo', 'Stato non disponibile'].map((status, i) => ({
              name: ['Nora', 'Prezzi', 'Disponibilità', 'Anomalie', 'Analisi', 'Report'][i]!, agentId: String(i),
              role: i ? 'Specialista' : 'Coordinatore', status, completed: i === 3, waiting: i === 1,
              task: 'Controllo dei listini', face: <FaceFrame>{i + 1}</FaceFrame>, instructions: 'Controlla le fonti',
              requests: i === 1 ? [<span key="1">Richiesta di prova</span>] : []
            }))} write={() => undefined} change={() => undefined} queue={() => undefined}
            openPreferences={() => undefined} send={async () => undefined} />
        </div>
      </Section>}
      {id === 'ricerca' && (
        <Section title="search-field — l'unica ricerca dell'app" testId="galleria-section-search">
          <Riga label="vuota, piena, e più larga (chi la usa lo decide)">
            <SearchField compact value="" onChange={() => undefined} placeholder="Cerca impostazioni" />
            <SearchField value="" onChange={() => undefined} placeholder="Cerca tra plugin e skill" ariaLabel="Cerca tra plugin e skill" testId="galleria-search" />
            <SearchField value="mater" onChange={() => undefined} placeholder="Cerca tra i documenti" ariaLabel="Cerca tra i documenti" />
            <SearchField value="" onChange={() => undefined} className="w-96" placeholder="Cerca in tutte le attività" ariaLabel="Cerca in tutte le attività" />
          </Riga>
          <Riga label="filter-chips — le tre varianti (scelta · menu · interruttore)">
            <div className="flex flex-wrap items-center gap-2">
              <FilterChipsScelta active count={12} onSelect={() => undefined}>Tutte</FilterChipsScelta>
              <FilterChipsScelta active={false} count={3} onSelect={() => undefined}>Dati tuoi</FilterChipsScelta>
              <FilterChipsScelta active={false} onSelect={() => undefined}>Pagamenti</FilterChipsScelta>
              <FilterChipsMenu label="Bot" value="tutti" options={[{ value: 'tutti', label: 'tutti' }, { value: 'competitoor', label: 'Competitoor' }, { value: 'ricerche', label: 'Ricerche' }]} onSelect={() => undefined} />
              <FilterChipsInterruttore active={false} onToggle={() => undefined}>Archiviati</FilterChipsInterruttore>
              <FilterChipsInterruttore active onToggle={() => undefined}>Archiviati (acceso)</FilterChipsInterruttore>
            </div>
          </Riga>
          <Riga label="page-toolbar — la barra della pagina: ricerca · pillole · vista">
            <div className="w-full rounded-surface border border-border p-3">
              <PageToolbar
                ricerca={<SearchField value="mater" onChange={() => undefined} placeholder="Cerca tra plugin e skill" ariaLabel="Cerca tra plugin e skill" />}
                pillole={<><FilterChipsScelta active count={12} onSelect={() => undefined}>Tutte</FilterChipsScelta><FilterChipsMenu label="Bot" value="tutti" options={[{ value: 'tutti', label: 'tutti' }]} onSelect={() => undefined} /></>}
                vista={<UnderlineTabs tabs={[['griglia', 'Griglia'], ['lista', 'Lista']] as never} value="griglia" onChange={() => undefined} testId="galleria-toolbar-tabs" />}
              />
            </div>
          </Riga>
        </Section>
      )}

      {id === 'superfici' && (
        <Section title="card — una forma sola per le card in chat e le schede della griglia" testId="galleria-section-card">
          <Riga label="col respiro di default (16) e senza">
            <Card>
              <Stack gap="tight">
                <Text weight="semibold">Una card in chat</Text>
                <Text size="small" tone="muted">Il contenuto decide il ritmo: il catalogo decide la forma.</Text>
              </Stack>
            </Card>
            <Card soft className="w-40"><Text size="small">soft</Text></Card>
            <Card padding="none" className="w-40">
              <div className="flex h-16 items-center justify-center text-small text-muted-foreground">senza respiro</div>
            </Card>
          </Riga>
          <Riga label="empty-state — lo stato vuoto dice cosa fare">
            <div className="w-80 rounded-surface border border-border">
              <EmptyState titolo="Nessuna skill" frase="Creane una, importala, o chiedi a un bot di salvarne una." azione={<Button size="sm">Creane una</Button>} />
            </div>
          </Riga>
        </Section>
      )}

      {id === 'schede' && (
        <Section title="underline-tabs — otto schede, la seconda attiva" testId="galleria-section-tabs">
          <UnderlineTabs
            tabs={[['una', 'Prima'], ['due', 'Seconda'], ['tre', 'Terza'], ['quattro', 'Quarta scheda'], ['cinque', 'Quinta scheda'], ['sei', 'Sesta scheda'], ['sette', 'Settima scheda'], ['otto', 'Ottava scheda']]}
            value={tab}
            onChange={setTab}
            label="Le schede di prova"
            testId="galleria-tabs"
          />
          <div className="mt-4 text-body">Il contenuto della scheda «{tab}»: il filetto resta sotto la scheda attiva.</div>
        </Section>
      )}

      {id === 'dialogo' && (
        <Section title="dialog — aperto (scena sua: l'overlay copre il resto)" testId="galleria-section-dialog">
          <div className="h-64 relative">
            <Dialog open onOpenChange={() => undefined}>
              <DialogContent data-testid="galleria-dialogo">
                <DialogHeader>
                  <DialogTitle>Il dialogo di prova</DialogTitle>
                  <DialogDescription>La descrizione che spiega cosa fa.</DialogDescription>
                </DialogHeader>
                <div className="text-body">Il corpo del dialogo.</div>
                <DialogFooter>
                  <DialogClose asChild><Button variant="ghost">Annulla</Button></DialogClose>
                  <DialogClose asChild><Button variant="primary">Conferma</Button></DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </Section>
      )}

      {id === 'finestra-ricerca' && (
        <Section title="search-window — aperta (scena sua: l'overlay copre il resto)" testId="galleria-section-search-window">
          <div className="h-64 relative">
            <SearchWindow title="Cerca" placeholder="Cerca bot, squadre e messaggi" value="listini" onChange={() => undefined} onClose={() => undefined}>
              <SearchGroup title="Bot e squadre">
                <ListRow naturalSign segno={<TeamMark icon="shopping-cart" color="blue" />} onClick={() => undefined} titolo="Ufficio acquisti" sottotitolo="Squadra, 3 agenti" />
              </SearchGroup>
              <SearchGroup title="Messaggi, 2">
                <ListRow naturalSign segno={<Bot family="h-robo" color="c5" still state="idle" size={22} />} onClick={() => undefined}
                  titolo="Confronto listini" sottotitolo="Per la farina conviene Rossi, 18,40 €" metadato="10:38" />
                <ListRow naturalSign segno={<Bot family="h-creature" color="c3" primary still state="idle" size={22} />} onClick={() => undefined}
                  titolo="Bot" sottotitolo="Ho salvato i listini di novembre in Libreria" metadato="28 nov" />
              </SearchGroup>
              <SearchNote>Alcune chat non sono disponibili. Riprova.</SearchNote>
            </SearchWindow>
          </div>
        </Section>
      )}

      {id === 'menu' && (
        <Section title="dropdown-menu — aperto (scena sua)" testId="galleria-section-menu">
          <div className="h-64 relative">
            <DropdownMenu open onOpenChange={() => undefined}>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm">Il menu aperto ▾</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent data-testid="galleria-menu">
                <DropdownMenuItem>Apri</DropdownMenuItem>
                <DropdownMenuItem>Rinomina</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem>Archivia</DropdownMenuItem>
                <DropdownMenuItem className="text-destructive">Elimina</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </Section>
      )}

      {id === 'modelli' && (
        <Section title="ModelPicker e ModelSelect" testId="galleria-section-model">
          <Riga label="ModelPicker">
            <ModelPicker models={MODELLI} value={modello} onChange={setModello} placeholder="predefinito…" />
            <ModelPicker models={MODELLI} value={null} onChange={() => undefined} placeholder="nessun modello" />
            <ModelPicker models={MODELLI} value={modello} onChange={() => undefined} disabled />
            <ModelPicker models={MODELLI} value={null} onChange={() => undefined} pillTrigger={{ label: 'Altri modelli…' }} />
          </Riga>
          <Riga label="ModelSelect">
            <ModelSelect value={null} onChange={() => undefined} allowNone allowFollowMain />
            {/* fase linguaggio-ritocchi (R2): il nome della seconda è suo — due
                combobox visibili con lo stesso nome li prende il controllo dei
                duplicati */}
            <ModelSelect value={{ providerId: 'finto', model: 'finto' }} onChange={() => undefined} ariaLabel="Provider e modello (scelto)" />
          </Riga>
        </Section>
      )}

      {id === 'modelli-aperto' && (
        <Section title="i selettori di modello APERTI (scena loro, come il dialogo e il menu)" testId="galleria-section-model-open">
          <div className="flex items-start gap-8">
            <div>
              <Etichetta>ModelPicker aperto</Etichetta>
              <div className="relative h-64 w-80">
                <ModelPicker models={MODELLI} value="finto" onChange={() => undefined} placeholder="predefinito…" defaultOpen />
              </div>
            </div>
            <div>
              <Etichetta>ModelSelect aperto (popover, i provider sotto)</Etichetta>
              <div className="relative h-64 w-80">
                <ModelSelect value={null} onChange={() => undefined} allowNone allowFollowMain defaultOpen />
              </div>
            </div>
          </div>
        </Section>
      )}

      {id === 'pillole' && (
        <Section title="pillole, badge e puntini di stato" testId="galleria-section-puntini">
          <Riga label="pillole e badge">
            <Button variant="primary" size="sm">Pillola</Button>
            <span className="inline-flex items-center rounded-full bg-muted px-2 h-control-sm text-caption">badge neutro</span>
            <span className="inline-flex items-center rounded-full bg-destructive text-destructive-foreground px-2 h-control-sm text-caption">badge rosso</span>
          </Riga>
          {/* C1: la demo di fondamenta-galleria disegnava un CERCHIO qualsiasi — le famiglie si vedevano tutte uguali e il difetto sembrava dell'Avatar: la demo sbagliava. Ora rende il pezzo VERO del catalogo */}
          <Riga label="avatar — le cinque famiglie del disegno vero, a 24">
            <div className="flex items-center gap-4">
              {BOT_FAMILIES.map((f) => (
                <div key={f} className="flex items-center gap-2 rounded-full bg-muted px-3 py-2">
                  <Avatar family={f} color="c1" />
                  <span className="text-caption">{f}</span>
                </div>
              ))}
            </div>
          </Riga>
          <Riga label="le misure (20 · 24 · 40 · 64) e i colori c1–c4 sulla creatura">
            <div className="flex items-end gap-4">
              <Avatar family="h-creature" color="c1" size="sm" />
              <Avatar family="h-robo" color="c2" />
              <Avatar family="h-device" color="c3" size="lg" />
              <Avatar family="jelly" color="c4" size="xl" />
            </div>
          </Riga>
        </Section>
      )}

      {id === 'pagina-larga' && (
        <div className="relative h-120 overflow-hidden rounded-surface border border-border">
          <WidePage title="Libreria" value="recent" onChange={() => undefined} testId="galleria-wide-page"
            search={<PageSearch label="Cerca nella Libreria" value="" onChange={() => undefined} />}
            tabs={[{ id: 'recent', label: 'Recenti' }, { id: 'jobs', label: 'Lavori', count: 2, countLabel: '2 lavori' }]}
            end={<>
              <PageFilter label="Bot" value="" onChange={() => undefined} options={[{ value: '', label: 'Tutti i bot' }, { value: 'a', label: 'Lia' }]} />
              <PageViews label="Vista" value="grid" onChange={() => undefined} options={[{ value: 'grid', label: 'Griglia', icon: LayoutGrid }, { value: 'list', label: 'Elenco', icon: List }]} />
            </>}>
            <RequestCard mark={<Avatar family="h-creature" color="c5" size="sm" />} title="Lia vuole inviare un’e-mail" place={<><RequestPlace>Ufficio acquisti</RequestPlace>, da 4 min</>}
              alert={<PanelAlert tone="care">Prima di chiedere, Lia ha letto una pagina esterna.</PanelAlert>}
              actions={<><RequestButton primary>Invia</RequestButton><RequestButton>Rifiuta</RequestButton><RequestLater>Rimanda di un’ora</RequestLater></>}>
              <RequestPaper pairs={[{ label: 'A', value: 'ordini@rossi.example' }, { label: 'Oggetto', value: 'Ordine di farina' }]}><Text shrink={false}>Dodici sacchi, entro il 10 gennaio.</Text></RequestPaper>
              <RequestCode>open -a Numbers fatture.numbers</RequestCode>
            </RequestCard>
            <PageGroup title="Oggi">
              <PageRow mark={<PageMark icon={RefreshCw} />} name="Prezzi delle farine" detail="Lia · Rossi è il più basso" when="09:12" onClick={() => undefined} />
              <PageRow mark={<PageMark icon={RefreshCw} />} name="Ordine al mulino" detail="Aspetta il tuo sì" tone="waiting" when="08:40" onClick={() => undefined} />
              <PageRow mark={<PageMark icon={RefreshCw} />} name="Riepilogo della posta" detail="Non riuscito" tone="destructive" when="08:00" onClick={() => undefined} />
            </PageGroup>
            <WeekBoard>
              <WeekDay name="mar 29" label="martedì 29" today><WeekStart when="08:00" hint="Apri" onClick={() => undefined}>Riepilogo della posta</WeekStart></WeekDay>
              <WeekDay name="mer 30" label="mercoledì 30">{null}</WeekDay>
            </WeekBoard>
            <PageIdeas><PageIdea icon={RefreshCw} name="Riepilogo della posta" detail="Ogni mattina, quello che aspetta te" onClick={() => undefined} /></PageIdeas>
            <PageEmpty title="Nessuna routine" end={<PanelButton primary>Nuova routine</PanelButton>}>Un lavoro che il bot fa da solo, agli orari che dici tu.</PageEmpty>
          </WidePage>
        </div>
      )}
      {id === 'gusci' && (
        <Section title="page-shell e list-page — i gusci e il modello di elenco" testId="galleria-section-shell">
          <div className="mb-2">
            <Etichetta>i tre modelli in fila — list-page, detail-page e document-page (nei loro riquadri, come i gusci)</Etichetta>
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-[1.5]">
                <Etichetta>list-page — l'elenco</Etichetta>
                <div className="relative h-56 overflow-hidden rounded-surface border border-border">
                  {/* fase linguaggio-ritocchi (R3): le schede della demo stanno
                      nel riquadro ANCHE a 900 (il riquadro è il più largo dei
                      tre: le sue schede sono le più lunghe) — niente tagliato */}
                  <ListPage
                    titolo="Plugin"
                    testId="galleria-list-page"
                    schede={{ tabs: [['tutto', 'Tutto'], ['collegati', 'Collegati']] as never, value: 'tutto', onChange: () => undefined }}
                    headName="componenti"
                    contentClassName="py-4"
                  >
                    <div className="text-body">Il corpo dell'elenco: ListGroup e righe, nel modello che non si ridisegna.</div>
                  </ListPage>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <Etichetta>detail-page — la scheda (indietro, stessa wide, sopra la pagina)</Etichetta>
                <div className="relative h-56 overflow-hidden rounded-surface border border-border">
                  <DetailPage
                    titolo="Mattermost" testId="galleria-detail-page" headName="componenti"
                    indietro={{ onClick: () => undefined, label: 'Torna ai plugin' }}
                    contentClassName="py-4"
                  >
                    <div className="text-body">Le sezioni della scheda: ListGroup, righe e azioni come le pagine.</div>
                  </DetailPage>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <Etichetta>document-page — il documento (reading 720: si legge)</Etichetta>
                <div className="relative h-56 overflow-hidden rounded-surface border border-border">
                  <DocumentPage
                    titolo="Il documento" testId="galleria-document-page" headName="componenti"
                    indietro={{ onClick: () => undefined, label: 'Torna alla Libreria' }}
                    contentClassName="py-4"
                  >
                    <div className="text-reading">Il corpo del documento, alla larghezza della lettura.</div>
                  </DocumentPage>
                </div>
              </div>
            </div>
          </div>
          {/* DetailColumn (approved mockups of 27 December 2026): the list page gives up its place on the right to the column of the chosen row */}
          <div className="mb-2">
            <Etichetta>list-page con la colonna a destra (detail-column): l'elenco prende il resto dell'area</Etichetta>
            <div className="relative h-56 overflow-hidden rounded-surface border border-border">
              <ListPage
                titolo="Registro" testId="galleria-list-page-column" headName="componenti"
                indietro={{ onClick: () => undefined, label: 'Torna alla chat' }}
                ricerca={<SearchField value="" onChange={() => undefined} placeholder="Cerca nei lavori" className="min-w-0 flex-1" />}
                vista={<Segmented options={[{ value: 'all', label: 'Tutti' }, { value: 'mine', label: 'Da te' }]} value="all" onChange={() => undefined} label="Filtro" />}
                panel={<DetailColumn titolo="Confronto dei tre listini" chiudi="Chiudi la colonna" onClose={() => undefined} testId="galleria-detail-column">
                  <div className="text-body">Chi, il riassunto, i fatti e l'azione della riga scelta: alle linee del pannello.</div>
                </DetailColumn>}
                contentClassName="py-4"
              >
                <ListGroup inset titolo="Oggi">
                  <ListRow segno={<Avatar family="h-creature" color="c1" />} titolo="Confronto dei tre listini" sottotitolo="Completato in 4 minuti" metadato="10:38" clickable />
                </ListGroup>
              </ListPage>
            </div>
          </div>
          {/* G2: ogni guscio sta in un riquadro relative ad altezza FISSA con
              overflow-hidden: PageShell è absolute inset-0, senza il riquadro
              l'ultimo guscio si stenderebbe su tutta la pagina (page-shell.tsx
              non si tocca) */}
          {(['reading', 'wide'] as PageWidth[]).map((w) => (
            <div key={w} className="relative mb-4 h-32 overflow-hidden rounded-surface border border-border">
              <PageShell width={w} testId={`galleria-shell-${w}`} headName="componenti"
                header={<PageHeader title={`Il guscio «${w}»`} testId={`galleria-shell-header-${w}`} />}
                contentClassName="py-4">
                <PageColumn width={w}>
                  <div className="text-body">Il contenuto del guscio «{w}»: la colonna centrata alla larghezza scelta.</div>
                </PageColumn>
              </PageShell>
            </div>
          ))}
        </Section>
      )}

      {id === 'proposta' && (
        <Section title="proposal-card — le quattro varianti della proposta in chat" testId="galleria-section-proposal">
          <div className="flex flex-col gap-6">
            <div>
              <Etichetta>server MCP (in attesa e collegata)</Etichetta>
              <div className="flex flex-col gap-4 lg:flex-row">
                <ProposalCard
                  testId="galleria-proposal-card-1"
                  logo={catalogLogoUrl('asana.svg')}
                  titolo="Aggiungi server MCP: Asana"
                  righe={<><Text size="small" tone="muted">Pubblicato da asana (dominio verificato) · remoto</Text><Text size="small" tone="muted">Accesso: con il tuo account (si apre il browser)</Text></>}
                  perché={<Text>Per cercare i task del tuo piano senza lasciare la chat.</Text>}
                  azioni={<><Button>Aggiungi</Button><Button variant="secondary">No</Button></>}
                />
                <ProposalCard
                  testId="galleria-proposal-card-2"
                  logo={catalogLogoUrl('asana.svg')}
                  titolo="Aggiungi server MCP: Asana"
                  stato={<Text size="small" tone="muted">✓ Asana collegato · 12 strumenti</Text>}
                />
              </div>
            </div>
            <div>
              <Etichetta>plugin da installare · plugin da accendere · app Composio</Etichetta>
              <div className="flex flex-col gap-4 lg:flex-row">
                <ProposalCard
                  testId="galleria-proposal-card-3"
                  nome="Ricette"
                  titolo="Installa plugin: ricette-claude"
                  righe={<Text size="small" tone="muted">fiducia: marketplace ufficiale · commit 9c31f0aa2b4c · skill: ricette, spesa</Text>}
                  perché={<Text>Mi serve per salvare le ricette che trovi nei documenti.</Text>}
                  azioni={<><Button>Installa</Button><Button variant="secondary">No</Button></>}
                />
                <ProposalCard
                  testId="galleria-proposal-card-4"
                  nome="Posta"
                  titolo="Accendi il plugin Posta"
                  righe={<Text size="small" tone="muted">Server MCP · sul Mac · spento</Text>}
                  perché={<Text>Per cercare la mail della prenotazione che ti ho chiesto.</Text>}
                  azioni={<><Button>Attiva</Button><Button variant="secondary">Non ora</Button></>}
                />
                <ProposalCard
                  testId="galleria-proposal-card-5"
                  avviso={<Notice tone="warning" fill description={<Trans>Controlla che sia quello che volevi.</Trans>}><Trans>Il bot ha letto contenuti esterni prima di fare questa proposta.</Trans></Notice>}
                  logo={catalogLogoUrl('gmail.svg')}
                  titolo="Collega Gmail"
                  righe={<Text size="small" tone="muted">App del catalogo · tramite Composio</Text>}
                  perché={<Text>Così posso cercare i messaggi quando me lo chiedi.</Text>}
                  azioni={<><Button>Connetti</Button><Button variant="secondary">No</Button></>}
                />
              </div>
            </div>
          </div>
        </Section>
      )}

      {/* K2 (fase conversione-chat): il guscio di ogni card in chat — la superficie, i toni, la testata nei suoi tre segni, l'avviso in cima, la riga delle azioni */}
      {id === 'card-in-chat' && (
        <Section title="chat-card — il guscio di ogni card in chat" testId="galleria-section-chat-card">
          <div className="flex flex-wrap gap-2">
            <ReplySurface>Ho aperto il file. Tre righe.</ReplySurface>
          </div>
          <div className="flex flex-col gap-6">
            <div>
              <Etichetta>la testata: il file del logo · l’iniziale · il segno di un collegamento</Etichetta>
              <div className="flex flex-col gap-4 lg:flex-row">
                <ChatCard
                  logo={catalogLogoUrl('asana.svg')}
                  titolo="Aggiungi server MCP: Asana"
                  nota={<Tag tone="error">token scaduto</Tag>}
                  azioni={<><Button variant="link">Apri la scheda</Button><Button variant="ghost">Non ora</Button></>}
                >
                  <Text size="small" tone="muted">Pubblicato da asana (dominio verificato) · remoto</Text>
                  <Text>Per cercare i task del tuo piano senza lasciare la chat.</Text>
                </ChatCard>
                <ChatCard nome="Posta" titolo="Accendi il plugin Posta" sottotitolo="Server MCP · sul Mac · spento" azioni={<Button>Attiva</Button>}>
                  <Text>Per cercare la mail della prenotazione che ti ho chiesto.</Text>
                </ChatCard>
                <ChatCard icona={Plug} titolo="Collega Notion" azioni={<Button>Collega</Button>}>
                  <Text size="small" tone="muted">MCP diretto · nessun intermediario</Text>
                  <Text size="small" tone="waiting">I segreti stanno cifrati sul tuo Mac</Text>
                </ChatCard>
              </div>
            </div>
            <div>
              <Etichetta>i toni e l’avviso in cima: attesa · errore — in fondo la riga delle azioni</Etichetta>
              <div className="flex flex-col gap-4 lg:flex-row">
                <ChatCard
                  tone="waiting"
                  titolo="Eseguire un comando"
                  avviso={<Notice tone="warning" fill>Il comando usa la rete: può raggiungere un indirizzo qualsiasi</Notice>}
                  azioni={<><Button>Consenti una volta</Button><Button variant="secondary">Rifiuta</Button></>}
                >
                  <Text tone="muted">curl -s https://api.treni.example/v1/partenze</Text>
                </ChatCard>
                <Notice fill tone="destructive" action={<Button variant="secondary"><Trans>Riprova</Trans></Button>}
                  description={<Trans>Controlla l’indirizzo e riprova.</Trans>}>
                  <Trans>Il comando non è riuscito.</Trans>
                </Notice>
              </div>
            </div>
            <div>
              <Etichetta>senza testata: la card chiusa in una riga, con l’esito</Etichetta>
              <div className="flex flex-col gap-4 lg:flex-row">
                <ChatCard testId="galleria-chat-card-chiusa">
                  <Text tone="ok">✓ Asana collegato · 12 strumenti</Text>
                </ChatCard>
              </div>
            </div>
          </div>
        </Section>
      )}

      {id === 'tag' && (
        <Section title="tag — le etichette di stato" testId="galleria-section-tag">
          <div className="flex flex-col gap-6">
            <Riga label="i quattro toni: neutro · attesa · errore · riuscito">
              <Tag>in pausa</Tag>
              <Tag tone="waiting">in attesa di conferma</Tag>
              <Tag tone="error">non parte</Tag>
              <Tag tone="ok">collegata</Tag>
            </Riga>
            <Riga label="accanto al titolo di una card, contro il bordo destro">
              <ChatCard logo={catalogLogoUrl('asana.svg')} titolo="Riconnetti Asana" nota={<Tag tone="error">sessione scaduta</Tag>} azioni={<Button>Riconnetti</Button>}>
                <Text size="small" tone="muted">Il bot ha provato a usare questa app ma la sessione è scaduta.</Text>
              </ChatCard>
            </Riga>
          </div>
        </Section>
      )}

      {id === 'card-corpo' && (
        <Section title="chat-card, disclosure, code, tech-details — il corpo di una card in chat" testId="galleria-section-card-corpo">
          <div className="flex flex-col gap-6">
            <Riga label="chat-card · il titolo grande, la riga grigia, il comando (Code), l’incavo (CardBlock), i dettagli tecnici chiusi (TechDetails)">
              <ChatCard
                tone="waiting"
                titoloGrande
                titolo="Nora vuole eseguire un comando"
                azioni={<><Button>Consenti</Button><Button variant="destructive">Rifiuta</Button><Button variant="ghost">Altre scelte ▾</Button></>}
              >
                <Text size="small" tone="muted">tramite un sottoagente</Text>
                <Code tone="card">git status --short</Code>
                <CardBlock className="flex flex-col gap-1">
                  <div className="flex gap-2"><Text size="small" tone="muted" className="shrink-0">Routine:</Text><Text size="small">Ordina i preventivi</Text></div>
                  <div className="flex gap-2"><Text size="small" tone="muted" className="shrink-0">Schedule:</Text><Text size="small">ogni lunedì alle 9 <Code inline>(0 9 * * 1)</Code></Text></div>
                </CardBlock>
                <TechDetails testo="run-command · nel computer del bot" />
              </ChatCard>
            </Riga>
            <Riga label="disclosure · la riga che si apre (chiusa · aperta · che non apre) — il summary di un details col codice — tech-details aperto, code in una frase">
              <div className="flex w-96 flex-col">
                <Disclosure tone="ok" segno={<Check className="size-4" />} testo="Consentito una volta · git status --short" metadato="10:44" aperto={false} apribile />
                <Disclosure tone="muted" segno={<X className="size-4" />} testo="Rifiutato · pulizia dei vecchi report" metadato="10:45" aperto apribile />
                <Disclosure tone="muted" segno={<ArrowDown className="size-4" aria-hidden="true" />} testo="In attesa della tua scelta · qui sotto" />
              </div>
              <details open className="w-96">
                <DisclosureSummary icon={ScrollText}>Riepilogo turni precedenti</DisclosureSummary>
                <Code aCapo className="mt-1">L'utente ha chiesto di ordinare i preventivi per cliente.</Code>
              </details>
              <div className="flex w-96 flex-col gap-2">
                <TechDetails aperto testo="not installable here: the entry exposes neither remotes nor npm packages" />
                <Text size="small">Il pezzo in una frase: <Code inline>(0 9 * * 1)</Code>.</Text>
              </div>
            </Riga>
          </div>
        </Section>
      )}

      {id === 'prima-chat' && (
        <Stack className="mx-auto max-w-chat gap-chat-gap">
          <Text size="chat">Ciao! Sono Bot. Dimmi da dove partiamo.</Text>
          <WidgetCard entry={{
            id: 9100, agentId: 'gall-nora', kind: 'send-message', role: 'assistant', content: '', createdAt: 1,
            meta: { onboardingFocus: true, message: {
              type: 'widget', prompt: 'Su cosa vuoi che ti aiuti per primo?', allowCustom: true,
              options: [
                { label: 'Lavoro di tutti i giorni', value: 'lavoro' },
                { label: 'Posta e calendario', value: 'posta' },
                { label: 'Ricerca e scrittura', value: 'ricerca' },
                { label: 'Un po’ di tutto', value: 'tutto' }
              ]
            } }
          }} />
        </Stack>
      )}

      {id === 'scelta' && (
        <Section title="choice-row — la riga-scelta di una domanda in chat" testId="galleria-section-choice-row">
          <div className="flex flex-col gap-6">
            <Riga label="domanda a risposta sola: la risposta normale · quella raccomandata dal bot (primaria) · una disattivata — un clic sulla risposta decide, niente azioni in fondo">
              <ChatCard className="w-96" titoloGrande titolo="Con chi preparo il preventivo?">
                <ChoiceRow lettera="A">Preparare le fatture</ChoiceRow>
                <ChoiceRow lettera="B" primaria>Sentire il commercialista</ChoiceRow>
                <ChoiceRow lettera="C" disabled>Ci penso io</ChoiceRow>
              </ChatCard>
            </Riga>
            <Riga label="domanda a più risposte: la scelta fatta (scelta) · da scegliere · la risposta libera (Input dashed, col secondario sulla card) · in fondo «Conferma» — accanto la fascia d’attesa (CardBlock tone «waiting») col tono primary, e la bozza in modifica (Textarea surface «card»)">
              <ChatCard className="w-96" titoloGrande titolo="Chi avviso del ritardo?" azioni={<Button>Conferma (1)</Button>}>
                <ChoiceRow lettera="A" scelta>Il cliente</ChoiceRow>
                <ChoiceRow lettera="B">Il commercialista</ChoiceRow>
                <div className="flex gap-2">
                  <Input dashed className="min-w-0 flex-1" placeholder="Scrivi tu…" />
                  <Button variant="secondary" surface="card">Invia</Button>
                </div>
              </ChatCard>
              <ChatCard
                className="w-96"
                titolo="Riepiloga i preventivi 2026"
                sottotitolo="Aiutante"
                nota={<Text size="caption" weight="medium" tone="primary">al lavoro</Text>}
                azioni={<><Button>Apri</Button><Button variant="ghost">Ferma</Button></>}
              >
                <CardBlock tone="waiting" className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Text weight="medium" tone="waiting">aspetta te</Text>
                    <Text size="small">Devo elencare i file della cartella Preventivi</Text>
                  </div>
                  <Button className="self-center">Decidi</Button>
                </CardBlock>
              </ChatCard>
              {/* K4a: la bozza in modifica dentro la card (DraftCard) — l'incavo del corpo, modificabile */}
              <ChatCard className="w-72" titolo="Email" nota={<Text size="small" tone="muted">in modifica</Text>}>
                <Textarea min="md" surface="card" defaultValue="La bozza del bot, in modifica dentro la card." />
              </ChatCard>
            </Riga>
          </div>
        </Section>
      )}

      {id === 'markdown-1' && (
        <Section title="DocumentBody — titoli, grassetti ed elenchi (1ª parte)" testId="galleria-section-markdown-1">
          <PageColumn width="reading">
            <DocumentBody markdown={MD_PRIMA_PARTE} />
          </PageColumn>
        </Section>
      )}

      {id === 'identita' && (
        <Section title="app-logo — il file del catalogo o l'iniziale" testId="galleria-section-app-logo">
          <Riga label="da 32 (le righe) e da 40 (le testate di scheda)">
            <AppLogo logo="gmail.svg" name="Gmail" className="size-8 text-body" />
            <AppLogo logo="slack.svg" name="Slack" className="size-8 text-body" />
            <AppLogo logo="asana.svg" name="Asana" className="size-10 text-reading" />
            <AppLogo logo={null} name="Sconosciuta" className="size-8 text-body" />
            <AppLogo logo={null} name="App Nuova" className="size-10 text-reading" />
          </Riga>
          <Riga label="bot-dot — il colore del bot: tutti i sette, 8 px">
            <div className="flex items-center gap-4">
              {PUNTINI.map((c) => (
                <div key={c} className="flex items-center gap-2 rounded-full bg-muted px-3 py-2">
                  <BotDot color={c} testId={`bot-dot-${c}`} />
                  <span className="text-caption">{c}</span>
                </div>
              ))}
            </div>
          </Riga>
        </Section>
      )}

      {id === 'campo-scrittura' && (
        <Section title="composer — a riposo, con testo e allegato, mentre il bot lavora" testId="galleria-section-composer">
          <div className="@container flex max-w-reading flex-col gap-4">
            <ComposerFrame onSend={() => undefined} request={<ComposerRequest portrait={<Avatar family="h-creature" color="c3" size="sm" />} title="Scrittura vuole salvare un file sul tuo Mac" actions={<><Button>Consenti</Button><Button variant="secondary">Rifiuta</Button></>} />}>
              <ComposerField aria-label="Messaggio a riposo" placeholder="Scrivi a Bot" />
              <ComposerBar end={<><Button variant="ghost" size="sm" icon aria-label="Spazio, 38% usato"><ContextRing percent={38} /></Button><ComposerSend aria-label="Invia, spento" disabled /></>}>
                <ComposerPill aria-label="Permesso">Chiede prima</ComposerPill>
              </ComposerBar>
            </ComposerFrame>
            <ComposerFrame onSend={() => undefined} top={<ComposerAttachment name="Listino Rossi.pdf" detail="PDF" onRemove={() => undefined} />}>
              <ComposerField aria-label="Messaggio con allegato" defaultValue="Quale conviene?" />
              <ComposerBar end={<><Button variant="ghost" size="sm" icon aria-label="Spazio, 88% usato"><ContextRing percent={88} /></Button><Button variant="ghost" size="sm" icon aria-label="Spazio, capienza non nota"><ContextRing /></Button><ComposerStop onClick={() => undefined} /><ComposerSend aria-label="Invia" /></>}>
                <ComposerPill aria-label="Destinatario">Ricerche</ComposerPill>
              </ComposerBar>
            </ComposerFrame>
          </div>
        </Section>
      )}

      {id === 'squadra' && (
        <Section title="team-look — il segno e il pannello aperto (scena sua)" testId="galleria-section-team-look">
          <Riga label="nella barra: chi non ha scelto, e tutti i colori">
            <TeamMark />
            {TEAM_COLORS.map((c, i) => <TeamMark key={c} icon={TEAM_ICONS[i + 1]} color={c} />)}
          </Riga>
          <Riga label="accanto al nome, col pannello aperto">
            <TeamLookPicker icon="shopping-cart" color="blue" onChange={() => undefined} defaultOpen><TeamLookButton icon="shopping-cart" color="blue" /></TeamLookPicker>
          </Riga>
        </Section>
      )}

      {id === 'testo' && (
        <Section title="text — le sei taglie dei token, i toni e i pesi" testId="galleria-section-text">
          <Riga label="le sei taglie (ognuna con la sua interlinea)">
            <div className="flex flex-col gap-2">
              <Text size="page" weight="semibold">Titolo di pagina · 28</Text>
              <Text size="title" weight="semibold">Titolo di scheda · 20</Text>
              <Text size="reading">Testo di lettura · 16, quello dei documenti e dei messaggi</Text>
              <Text>Corpo · 14, il default dell'interfaccia</Text>
              <Text size="small" tone="muted">Seconda riga · 13, grigia</Text>
              <Text size="caption" tone="muted">Metadato · 12, orari e contatori</Text>
            </div>
          </Riga>
          <Riga label="i toni: normale · grigio · errore · riuscito · attesa · l’inchiostro dell’app">
            <Text>normale</Text>
            <Text tone="muted">grigio</Text>
            <Text tone="destructive">errore</Text>
            <Text tone="ok">riuscito</Text>
            <Text tone="waiting">attesa</Text>
            <Text tone="primary">al lavoro</Text>
          </Riga>
          <Riga label="icon — le due misure dei token (16 nel testo, 20 nelle testate)">
            <div className="flex items-center gap-4 text-body">
              <Icon icon={Loader2} /> <Icon icon={TriangleAlert} size="lg" /> <Icon icon={CircleHelp} /> <Icon icon={CheckCircle2} size="lg" /> <Icon icon={Plus} /> <Icon icon={Settings} size="lg" />
            </div>
          </Riga>
          <Riga label="truncate: la riga che non ci sta si taglia col ellissi">
            <div className="w-56">
              <Text truncate size="small" tone="muted">una riga lunga che da sola non entrerebbe mai in questa larghezza</Text>
            </div>
          </Riga>
        </Section>
      )}

      {id === 'impaginazione' && (
        <Section title="stack — la colonna, con le distanze dei token" testId="galleria-section-stack">
          <Riga label="la colonna: gap block (16, il default) a confronto con tight (8) e section (32)">
            <div className="flex items-start gap-6">
              <div className="w-44 rounded-surface border border-border p-3">
                <Stack>
                  <div className="rounded-control bg-muted px-2 py-1 text-small">block · 16</div>
                  <div className="rounded-control bg-muted px-2 py-1 text-small">il default</div>
                </Stack>
              </div>
              <div className="w-44 rounded-surface border border-border p-3">
                <Stack gap="tight">
                  <div className="rounded-control bg-muted px-2 py-1 text-small">tight · 8</div>
                  <div className="rounded-control bg-muted px-2 py-1 text-small">il gruppo</div>
                </Stack>
              </div>
              <div className="w-44 rounded-surface border border-border p-3">
                <Stack gap="section">
                  <div className="rounded-control bg-muted px-2 py-1 text-small">section · 32</div>
                  <div className="rounded-control bg-muted px-2 py-1 text-small">le sezioni</div>
                </Stack>
              </div>
            </div>
          </Riga>
          <Riga label="row — la riga: allineamento e distanza una volta sola">
            <div className="flex flex-col gap-2">
              <Row>
                <Button variant="secondary" size="sm">un controllo</Button>
                <Button variant="ghost" size="sm">l'altro</Button>
                <span className="text-caption text-muted-foreground">e un metadato</span>
              </Row>
              <Row gap="block" align="baseline">
                <span className="text-title font-semibold">Un titolo</span>
                <span className="text-small text-muted-foreground">con la sua riga grigia, alla base</span>
              </Row>
            </div>
          </Riga>
          <Riga label="grid — le colonne uguali">
            <Grid cols={3} className="w-72">
              <div className="flex h-14 items-center justify-center rounded-surface border border-border text-small text-muted-foreground">una</div>
              <div className="flex h-14 items-center justify-center rounded-surface border border-border text-small text-muted-foreground">due</div>
              <div className="flex h-14 items-center justify-center rounded-surface border border-border text-small text-muted-foreground">tre</div>
            </Grid>
          </Riga>
        </Section>
      )}

      {id === 'markdown-2' && (
        <Section title="DocumentBody — tabella, citazione e codice (2ª parte)" testId="galleria-section-markdown-2">
          <PageColumn width="reading">
            <DocumentBody markdown={MD_SECONDA_PARTE} />
          </PageColumn>
        </Section>
      )}
    </div>
  )
}

/** L'host della pagina: un vaso fixed a tutta finestra, che la galleria apre e chiude tra le scene. */
let host: HTMLDivElement | null = null
let radice: ReturnType<typeof createRoot> | null = null

/**
 * K1: il foglio delle sezioni «Card in chat». Le card della chat sono larghe
 * al massimo l'85% della colonna; dentro un campione (data-card, largo 612
 * com'è una card nella chat a 1280) la regola non vale: la card occupa tutta
 * la larghezza del campione. È un foglio del MODULO, non una classe: l'app
 * non deve compilare classi che usa solo la galleria.
 */
let foglioCard: HTMLStyleElement | null = null
const montaFoglioCard = () => {
  if (foglioCard) return
  foglioCard = document.createElement('style')
  foglioCard.textContent = '[data-card] [class~="max-w-[85%]"] { max-width: none }'
  document.head.appendChild(foglioCard)
}

const monta = (id: IdSezione) => {
  if (!host) return
  radice?.unmount()
  // K1: le sezioni «Card in chat» leggono il negozio del modulo: si semina coi dati fissi PRIMA di montare
  if (isSezioneCard(id)) { seminaCard(id); montaFoglioCard() }
  radice = createRoot(host)
  radice.render(
    <I18nProvider i18n={i18n}>
      <Sezione id={id} />
    </I18nProvider>
  )
}

const apri = (id?: IdSezione) => {
  chiudi()
  host = document.createElement('div')
  host.dataset.testid = 'galleria-componenti'
  // K1: l'app STA SOTTO la pagina (il vaso è opaco): la si nasconde, alla vista e ai controlli della galleria. Il controllo dei doppioni (R2) guarda il DOM, non i pixel: contava anche i bottoni dell'app coperti — il «Invia» del campo di scrittura, sotto una bozza che ha il suo «Invia», faceva rossa la sezione senza che si vedessero due bottoni
  document.getElementById('root')?.style.setProperty('visibility', 'hidden')
  // la pagina di test sta sopra tutto; il tema (la classe dark) lo decide la galleria sull'<html>
  // z-index 40: SOPRA il contenuto normale dell'app (z-auto), SOTTO il livello
  // dei portali (z-50) — così i dialoghi e i menu APERTI delle sezioni loro si
  // vedono (montano a livello body e prima finivano sotto l'host). Gli overlay
  // dell'app sono chiusi da closeOverlays prima di ogni scena: nulla passa
  // sopra la pagina di test
  host.style.cssText = 'position:fixed;inset:0;z-index:40;background:var(--background);color:var(--foreground);overflow:auto'
  document.body.appendChild(host)
  monta(SEZIONI.find((s) => s.id === id) ? id! : SEZIONI[0]!.id)
}

const chiudi = () => {
  radice?.unmount()
  radice = null
  host?.remove()
  host = null
  foglioCard?.remove()
  foglioCard = null
  document.getElementById('root')?.style.removeProperty('visibility')
}

/** L'API che la galleria usa: apri(sezione)/chiudi() tra le scene, sezioni() per l'elenco. L'import del modulo NON apre nulla. */
;(window as unknown as Record<string, unknown>).__galleriaComponenti = { apri, chiudi, sezioni: () => SEZIONI.map((s) => s.id) }

// la lingua dell'interfaccia di prova (il sorgente è italiano: anche senza catalogo i testi sono giusti)
void activateUiLanguage('it')
