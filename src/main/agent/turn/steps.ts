import { reviewRoute } from '../../mcp/draft-route'
import { unreadPageNote } from '../unread-page'
import { chooseScreen, readScreen, screenMessage, screenCurrent, screenRoutes } from '../screen-reader'
import { ConnectorPages, readResultTool } from '../tools/mcp'
import { assertAttempt } from '../../store/attempt'
import { consumeQueuedMessage } from '../../store/jobs'
import { draftOperation, claimDraft, completeAutomaticDraft, beginEffect, refuseEffect, confirmEffect, deliveryTransaction, effectState } from '../../store/delivery'
import { CalendarContext, lookupDate } from '../lookup-date'
import { SearchLog } from '../search-log'
import { interruptible } from './cancellation'
import { makeRoom } from './stale-pages'
import { activeCorrection, reviseGoal, supportsSearch, BrowserFailures, missingComparison, needsLookup, anotherDay, checkOffer, confirmedByPages, contradictsPage, plainSigns, figuresIn, showableDraft, taskNumbers, workContext, verifyWork, operationalClaim, type Work } from '../work'
import { reclaimObservations } from '../../store/work-cleanup'
import { compareForm, direction, hidesField, isSearchBox, nestedField, wordsUnder, pendingAction, reversedResults, searchLanded, startsSearch, wrongField } from '../search-intent'
import { clockLabel, otherTime, requestedMinutes, timeExcerpt } from '../time-results'
import { linkedRequest } from '../request-context'
import { unsupportedAccountClaim, signupGuide, formAdvice, requestedSignup, signupHost, signupLabel, optionalPurpose, registrationRefs, passwordQuestion, recoveryAction, type FormState, refusedForm, sameRegistration, type RegistrationForm } from '../registration'
import { beginCall } from '../call-usage'
// I PASSI del turno: il ciclo delle chiamate al modello, gli strumenti, le
// approvazioni, i recuperi e le consegne. Era il cuore di runTurn.
// Torna 'exit' quando il turno si chiude qui dentro (rifiuto, stop, attesa).
import type { TurnCtx, TurnState, Prepared } from './types'
import type { ZoneCommit } from '../delivery-zone'
import type { ModelCommit } from '../member-model'
import { randomUUID, createHash } from 'node:crypto'
import { basename } from 'node:path'
import { ASK_USER_RESULT, CONTINUE_NUDGE, FIRST_SILENCE_NUDGE, FIRST_SILENCE_AFTER_SETUP_NUDGE, CHANGE_FAILED_NUDGE, ANNOUNCED_NUDGE, UNREAD_DOCUMENT_NUDGE, EMPTY_REPLY_NUDGE, MAX_CONTINUE_NUDGES, SOURCE_NUDGE, MAX_CONTINUATIONS, MAX_STEPS, RECOVERY_NO_TOOLS_RESULT, RECOVERY_NUDGE, REQUEST_TAKEOVER_RESULT, STEPS_WARNING_LEFT, WAKE_PARENT_RESULT, emptyReplyWhy, isFolderAskMeta, refusedCallKey, stepsLeftWarning, stepsLeftWarningChild, timeLeftWarningChild, JOB_WRAP_UP_MS, turnRetryPayload, boxRunCommandIsolated, describeComposio, mcpAppMetaOf, riskAskValues, runSubagentTool, turnGrantKey, verdictReasonText, verdictUiOf } from './turn-helpers'
import { currentMission, missionDispatchBlocked, missionPrivateTool } from '../../store/mission-context'
import { getAgent, listAgents, getEntries, getRoutine, appendEntry, updateEntryContent, updateEntryMeta, getSetting, db, createTask, openTasksOf, MAX_OPEN_TASKS, subagentRefusal, listGrants, dataDir, type Grant } from '../../store/db'
import { recordAutoAllow } from '../../store/approvals-center'
import { redactComposioSecrets, composioActionOfToolName } from '../../connectors/composio-actions'
import { batchActions, batchResultData, composioResultError, forceSyncResponseToWorkbenchOff, extractBatchSends, toolBatchOf, composioToolkitOfSlug, manageConnectionsEntries, workbenchSpillOf, appendSearchToolsNote, isProxyReadToolCall, missingAccountOfItems } from '../../connectors/tool-batch'
import { composioGateway } from '../../connectors/composio-gateway'
import { deniedRepeatRefusal, repeatsDeniedAction } from '../composio-trust'
import { llmStream, type ToolCall } from '../llm'
import { KEYBOARD_MOUSE_ACTIONS, ACCESSIBILITY_RESULT, HOMUN_SELF_RESULT, isHomunAppName } from '../../computeruse'
import { onlyRoutineFor, ownRoutines } from '../own-routines'
import { withConfinedNote } from '../confined-command'
import { boxOwnerOf, checkedBoxPath, sandboxMode } from '../../sandbox'
import { executeTool, quarantinedMemoryNotice, type ToolTurnContext, MAX_CREATE_AGENTS_PER_TURN } from '../tools'
import * as permissions from '../permissions'
import { stampedUserContent } from '../history'
import { draftFromExternalCall, draftFromBatchSend, prepareDraft } from '../external-send'
import { normalizeOptions } from '../widgets'
import { removedAgentRefusalOf } from '../../store/removed'
import { withSentStamp, formatHHMM } from '../current-time'
import { automationEventText, selfProfileFieldsText } from '../update-state'
import { formatAgentMessage, agentSendGuard, countPairMessagesLastHour, pairWindowReleaseAt, AGENT_HOP_MAX, formatWebSearchEvidence, formatWebFetchEvidence, formatWebBrowserEvidence, formatExternalDataEvidence } from '../../../shared/agent-message'
import { analyzeCommand } from '../shell-ast'
import { isNeverAuto, grantActive } from '../permission-rules'
import { followExternalFile, readsExternalFile } from '../external-files'
import { autoReviewDecision, liftContaminatedAllow, squadBrowserReviewDecision, AUTO_REVIEW_MAX_PER_TURN, CONTAMINATED_ASK_TOOLS, type AutoReviewAction } from '../auto-review'
import { activityOf, stopReasonOfError } from '../loop-guard'
import { doneActions, onlyOnce } from '../../../shared/turn-retry'
import { LATE_ANSWER_MS, answerWaitMs } from '../approval-wait'
import { jobPlan } from '../../../shared/job-plan'

/** What the card of a routine shows: a change here means the person approved something else. */
const routineAsShown = (id: unknown): string => {
  const r = getRoutine(Number(id))
  return r ? JSON.stringify([r.title, r.prompt, r.schedule, r.timezone ?? '', r.trigger ?? null]) : ''
}

const PAGE_CHANGED_WHILE_WAITING = 'The page changed while the user was deciding, so the action did NOT run. Read the page again. If the action still makes sense, make the call again: the user will be asked again.'
import { parseShowImagesInput, downloadShowImage, saveShowImage, imageUrlsInMarkdown, showImageFileOf, sniffImageMime } from '../show-images'
import { markHiddenCharacters, unseenCharacters } from '../../../shared/hidden-characters'
import { noteSeenUrls, noteSeenUrl, seenUrlDecision } from '../seen-urls'
import { resolveBoxPath, readBoxBytesRel } from '../computer-files'
import { SHOW_IMAGE_MAX_BYTES } from '../../../shared/web-limits'
import { type ChatGalleryImage } from '../../../shared/chat-images'
import { citationGap, requestedSources } from '../web-citations'
import { resumedWeb, resumedPage } from '../resume'
import { ALREADY_READ_PREFIX } from '../web-tools'
import { withNoInternetNote } from '../../sandbox/box-egress'
import { nextWithDeadline, StreamDeadlineError } from '../stream-deadline'
import { isWorkTool, documentStillUnread, routineChangeFailed, earlierRoutineReports, routineSkippedSource, toolTypedAsCommand } from '../turn-sends'
import { coerceToolArgs } from '../tool-args'
import { isExactNoResponse, isPlaceholderText, couldBecomeNoResponse, stripStrayNoResponse } from '../silent-reply'
import { nextRoute, fallbackEligible, modelErrorKind } from '../model-fallback'
import { coolDown, isCooled, markHealthy } from '../route-health'
import { modelCapabilities, outOfRoom } from '../llm-pi'
import { requestInput } from '../../../shared/contextUsage'
import { limitsKey, validLimits } from '../../../shared/model-limits'
import { isLocalProvider } from '../../../shared/network-host'
import { groupMessages, getGroup, getGroupMessage, groupMemberIds, publicGroupMessage, isGroupMember, addGroupMessage, postGroupMessage, groupsOfMember } from '../../store/groups'
import { nextPostDepth, parseMentions, reachedUser, needsGroupRecovery, groupRecoveryTools, groupRecoveryAttemptsLeft, GROUP_RECOVERY_NUDGE, GROUP_CLOSING_RECOVERY_NUDGE, GROUP_CALLED_RECOVERY_NUDGE, GROUP_CALLED_CLOSING_RECOVERY_NUDGE } from '../group-turns'
import { connectorProposalOffered, CONNECTOR_PROPOSAL_DENIED, GROUP_EXCLUDED_TOOLS, isMcpId, offerConnectorMcpGuidance, offerConnectorMissingText, isBotIntroTurn } from '../connectors-policy'
import { sanitizePluginReason } from '../../mcp/error-category'
import { PROPOSAL_RESULT } from '../../connectors/install'
import { activateGroupsResult, groupsNamedInResult, RESULT_ACTIVATES, activeGroupsFromTranscript, GROUP_ACTIVATION_ACT_NOW } from '../turn-tools'
import { normalizeGroupAutonomy, squadAlwaysAsks, delegationSquadId } from '../squad-autonomy'
import { missionGrantTarget, missionGrantKey } from '../squad-approvals'
import { unknownToolMessage, offeredToolNames } from '../../mcp/unknown-tool'
import { boxEngineErrorCodeOf, describeBoxEngineError } from '../../sandbox/engine'
import { expandFacadeCall, FACADES, FACADE_ACTIONS } from '../facades'
import { parseTextToolCalls, stripTextToolCallBlocks, hasRawToolCallBlocks } from '../text-tool-calls'
import { ensureLocalTurnProvider } from '../../../daemon/local-model'
import { argGuardVerdict, redactGuardedArgs, userChatTextsOf } from '../arg-guard'
import { builtinGroupOf } from '../core-tools'
import { type Approval, type SendMessagePayload } from '../../../shared/types'
import { JOB_NEWS_MAX_CHARS, MAX_JOB_NEWS, subagentToolDenyReason, WAKE_SUMMARY_MAX_CHARS } from '../subagents'
import { documentsBy } from '../../store/library'
import { updateSubagent, closeSubagent, getSubagent, newSubagentBatchId, subagentsOfBatch } from '../../store/subagents'
import { onSubagentNews, onSubagentTerminal, subagentsChanged } from '../../../daemon/subagent-ops'
import { formatUi, ui, UiError } from '../../../shared/ui-text'
import { keepEnds, TOOL_RESULT_MAX_CHARS } from '../../../shared/keep-ends'
import { UI } from '../../../shared/ui-messages'
import { midTurnDeliveries, loopUiLanguage, uiSystemEntry, setStatus, emitLastEntry, endTurn, appendSend, emitNeedsInput } from './shared'

function forcedOriginApproval(tool: string): Extract<permissions.Verdict, { kind: 'ask' }> {
  return {
    kind: 'ask',
    reason: `${tool}: the turn is not the user's — creating bots or groups requires their approval`,
    ui: ui(UI.approvalForcedOrigin)
  }
}

/** Browser actions that can follow one another without reading the page in between. */
const SERIES_ACTIONS = new Set(['browser_click', 'browser_type', 'browser_select', 'browser_press_key'])

const SERIES_HINT = 'Steps already known on this page can go together: send the type, select and click calls in one message. The page comes after the last one.'

/** The internal name of the call right after `id` in the same message, if it is a browser action. */
function nextBrowserAction(calls: readonly ToolCall[], id: string): string {
  const next = calls[calls.findIndex(c => c.id === id) + 1]
  if (!next || next.name !== 'browser') return next?.name ?? ''
  try { return FACADES.browser!.actions[String(JSON.parse(next.arguments).action)]?.internal ?? '' } catch { return '' }
}

/** What went through without asking, and why, for «Already decided». Only the name of the tool is written. */
function noteAlone(agentId: string, entryId: number, tool: string, why: { basis: 'rule' | 'request'; ruleMatched?: string }): void {
  try {
    recordAutoAllow(db(), { entryId, tool, agentId, at: Date.now(), allowedBy: why.basis === 'request' ? 'review' : why.ruleMatched === '' ? 'mode' : 'rules' })
  } catch { /* the log never stops the turn */ }
}

const routinesLine = async (agentId: string) => { const own = await ownRoutines(agentId); return own && own + '\n' }

export async function runSteps(ctx: TurnCtx, st: TurnState, turnPrep: Prepared) {
  const { agent, agentId, emit, images, opts, source, sessionId, squad, traceTurnId, userText } = ctx
  // The viewed revision is turn-local. Only a successful save of that same
  // document advances the baseline for subsequent tools in this turn.
  let reading = opts.readingPage
  const displayedVersion = (id: unknown) => reading && reading.id === String(id ?? '').trim() ? reading.version : undefined
  const direct = ctx.userDelegationTurn && !squad && !ctx.untrustedTurn && !opts.resume && !agent.parentId && !currentMission()
  // Reading on adds no authority: the call was already allowed and its result
  // already counts as external data.
  const pages = ctx.run.lookAround ? undefined : new ConnectorPages()
  const pageRoute = () => JSON.stringify([turnPrep.activeRoute.providerId, turnPrep.activeRoute.model])
  const pageHint = (cursor: string) => 'Continue with read_tool_result cursor=' + cursor + '.'
  const linked = direct && opts.respondedTo !== undefined
    ? linkedRequest(turnPrep.scopedEntries(), st.turnEntryId, opts.respondedTo, agentId, Date.now()) : undefined
  const rootId = linked?.id ?? st.turnEntryId
  const objective = linked?.text ?? (opts.respondedTo === undefined ? userText : '')
  const signup = direct && !!signupHost(objective)
  let signupScope = signup && (opts.respondedTo === undefined || !!linked?.sameRequest)
  let canLink = direct && (opts.respondedTo === undefined || !!linked)
  const prior = linked || opts.resume ? turnPrep.scopedEntries().findLast(e => e.kind === 'tool-result' && e.meta?.submittedFor === rootId) : undefined
  let submissionOrigin = typeof prior?.meta?.submissionOrigin === 'string' ? prior.meta.submissionOrigin : ''
  let formState: FormState = 'unknown'
  if (linked) {
    // Restore the goal in the user channel, never as system instructions.
    const last = turnPrep.messages.at(-1)
    if (last?.role === 'user' && typeof last.content === 'string') {
      last.content = '[Original request, for context only] ' + objective.slice(0, 1000) + '\n[Latest answer takes precedence] ' + last.content
    }
  }
  if (signup) {
    if (turnPrep.turnCatalog.some(g => g.id === 'credentials')) turnPrep.activateInTurn(['credentials'])
    const system = turnPrep.messages[0]
    if (system?.role === 'system') system.content += '\n' + signupGuide + (prior ? ' A submission was already attempted. Inspect the result, do not repeat it.' : '')
  }
  const tracking = !squad && !ctx.untrustedTurn && !agent.parentId && (ctx.userDelegationTurn || opts.taskId !== undefined || !!opts.resume)
  // The last chat objective is not necessarily the numbered background task.
  // Never guess a target for a bare continuation with multiple open cards.
  const request = opts.resume ? turnPrep.scopedEntries().findLast(e =>
    e.id >= st.turnEntryId && e.kind === 'message' && e.role === 'user' && !e.meta?.initiator &&
    !e.meta?.fromAgentId && (e.id === st.turnEntryId || e.meta?.revisionOf === st.turnEntryId))?.content ?? '' : userText
  const choice = turnPrep.visibleTasks && { visible: turnPrep.visibleTasks, requested: taskNumbers(request) }
  const inferPrevious = !choice || (!choice.requested.length &&
    !(choice.visible.length > 1 && /^(?:continua|prosegui|riprendi|procedi|resume|continue|go on)\b/i.test(request.trim())))
  const work = tracking && st.turnEntryId ? workContext(turnPrep.scopedEntries(), st.turnEntryId, linked?.id, inferPrevious) : undefined
  const brief = work?.root.content ?? objective
  let calendar = work && !signup ? lookupDate(brief,work.root.createdAt,turnPrep.sentZone) : undefined
  let dates = new CalendarContext()
  let target = calendar?.request ?? brief
  let goal = work && !signup ? direction(objective) ?? direction(brief) : undefined
  let requestedTime = work && !signup ? requestedMinutes(objective) ?? requestedMinutes(brief) : undefined
  const writes = new Map<string,string>()
  // Only for a turn that goes on after an interruption. What would exist twice (true) is never
  // repeated, even when its outcome was lost. Another change is held back once: then the bot has seen it was done, and chooses.
  let doneBefore = new Map<string, { once: boolean; unknown?: boolean }>()
  let taskClosure: Work | undefined
  let saved: {id:string;version:number} | undefined
  let wrongVersion = false
  let checkingDocument = false
  if (opts.resume) reading = resumedPage(turnPrep.scopedEntries(), st.turnEntryId, work?.root.id ?? rootId, reading)
  let revision = 0
  const revise = (text:string, stamp:number, id:number) => {
    revision = id
    dates = new CalendarContext()
    const next = lookupDate(text,stamp,turnPrep.sentZone)
    target = reviseGoal(target,next?.request ?? text)
    if (next) calendar = next
    goal = direction(text) ?? goal
    requestedTime = requestedMinutes(text) ?? requestedTime
    taskClosure = undefined
    writes.clear()
    doneBefore.clear()
    saved = undefined
    wrongVersion = false
    checkingDocument = false
    signupScope = false
    canLink = false
  }
  for (const e of work?.revisions ?? []) revise(e.content,e.createdAt,e.id)
  if (opts.resume && work) {
    for (const e of turnPrep.scopedEntries()) {
      if (e.id > work.opening.id && e.kind === 'message' && e.role === 'user' && !e.meta?.initiator &&
          !e.meta?.fromAgentId && e.meta?.revisionOf === work.root.id) revise(e.content,e.createdAt,e.id)
    }
  }
  // «Riprova» goes on from here: what the turn was, where it began, what it had done.
  // A routine has its own next run.
  const retryMeta = () => {
    const retry = source === 'user' && st.turnEntryId ? turnRetryPayload(opts, userText, images) : null
    if (!retry) return {}
    const done = [...new Set(doneActions(turnPrep.scopedEntries(), st.turnEntryId).filter(a => !a.unknown).map(a => a.name))]
    return { retry, retryFrom: st.turnEntryId, ...(done.length ? { done } : {}) }
  }
  doneBefore = new Map(opts.resume ? doneActions(turnPrep.scopedEntries(), st.turnEntryId).filter(a => !a.name.startsWith('browser_')).flatMap(a => {
    try { return [[refusedCallKey(a.name, JSON.parse(a.arguments)), { once: onlyOnce(a.name), unknown: a.unknown }] as const] } catch { return [] }
  }) : [])
  // What a job leaves is in reach where you read that it is ready: the last version of each document, once.
  const showJobDocuments = () => {
    const batch = opts.extraMeta?.subagentBatch
    if (opts.initiator !== 'SUBAGENTS_DONE' || typeof batch !== 'string' || opts.extraMeta?.subagentNews || opts.taskId !== undefined) return
    const rows = subagentsOfBatch(db(), batch)
    const began = new Map(rows.map(row => [row.id, row.started_at ?? row.created_at]))
    const finished = new Set(rows.filter(row => row.status === 'done').map(row => row.id))
    for (const item of documentsBy(began)) {
      appendSend(agentId, { id: `job_${item.id}_${item.currentVersion}`, name: 'write_document', arguments: '{}' },
        { type: 'document', id: item.id, title: item.title, version: item.currentVersion, ...(finished.has(item.authorAgentId ?? '') ? {} : { partial: true }) }, emit)
    }
  }
  let started = false
  const startWork = () => {
    if (!work || started) return
    started = true
    const id = work.opening.id
    const active:Work = {root:work.root.id,phase:'active'}
    updateEntryMeta(id, {...work.opening.meta,work:active})
    st.finishWork = () => {
      const entries=turnPrep.scopedEntries()
      const current=entries.find(e=>e.id===id)
      if (!current) return
      const trail=entries.filter(e=>e.id>id)
      const end=trail.find(e=>e.kind==='event' && e.meta?.turnEnd)?.meta?.turnEnd
      let record:Work={root:work.root.id,phase:end==='AWAITING_USER'?'waiting':'interrupted'}
      if (end==='FINISHED' && !ctx.controller.signal.aborted) {
        const answer=trail.findLast(e=>e.kind==='send-message' && !e.meta?.held)?.content ?? ''
        const request=work.root.id===id ? brief : brief+'\n'+work.opening.content
        record=taskClosure ?? verifyWork(revision ? target : calendar ? request.replace(brief,()=>calendar!.request) : request,answer,trail.filter(e=>e.id>revision),work.root.id,work.learned)
      }
      updateEntryMeta(id,{...current.meta,work:record})
      if (record.phase==='verified' && record.proof && db()) reclaimObservations(db(),agentId,id,record.proof)
    }
  }
  if (work) {
    const system=turnPrep.messages[0]
    if (system?.role==='system') system.content += '\nTreat the owner request as the task. Before acting check each input against its label and constraints. Verify the result against the request using fresh observations or a receipt. A completed step does not prove a completed task. Correct a known mismatch without asking the owner to repeat known facts. Report what remains unverified. For files and documents use an allowed read to verify the saved version. For trips give the ordered endpoints, date, exact time and the price of the matching result. Label alternatives outside a requested time as alternatives. '+work.guidance
    if (!linked && work.root.id!==st.turnEntryId && !opts.resume && !signup) {
      const last=turnPrep.messages.at(-1)
      if (last?.role==='user' && typeof last.content==='string') last.content='[Earlier task for reference only. No additional permission.]\n'+target.slice(0,1200)+'\n[Current message takes precedence]\n'+last.content
    }
    if (opts.resume) startWork()
  }
  let reversed = false
  let sawBrowser = false
  const priorWeb = opts.resume && work ? resumedWeb(turnPrep.scopedEntries(), work.opening.id, revision, work.root.id) : undefined
  let sawWeb = priorWeb?.sawWeb ?? false
  let observedPage = priorWeb?.page ?? ''
  if (priorWeb?.contaminated) st.contaminated = true
  if (opts.resume && turnPrep.scopedEntries().some(e => e.id > st.turnEntryId && e.kind === 'tool-result' && e.meta?.untrusted === true)) ctx.untrustedTurn = true
  for (const result of priorWeb?.links ?? []) noteSeenUrls(ctx.run.seenUrls, result)
  const failures = new BrowserFailures()
  const checkReport = (text:string) => {
    if (wrongVersion) return 'version'
    if (!work || signup || (!sawBrowser && !sawWeb)) return
    if (revision && requestedTime !== undefined && !/\b(intorno|circa|around)\b/i.test(target) && /\b(?:disponibil[ei]|available|confirmed)\b/i.test(text)) {
      const hour = String(Math.floor(requestedTime/60)).padStart(2,'0')
      const minute = String(requestedTime%60).padStart(2,'0')
      if (!text.includes(hour+':'+minute) || !observedPage.includes(hour+':'+minute)) return 'offer'
    }
    return checkOffer(target,text,observedPage)
  }
  let seriesHinted = false
  let corrections = 0
  let previousGap = ''
  // A reply cut by the output limit or by the connection is continued from
  // where it stopped: `cut` is what the person has already read of it.
  let cut = ''
  let continuations = 0
  const cutMessages: typeof turnPrep.messages = []
  const forgetCut = (): void => {
    for (const m of cutMessages.splice(0)) {
      const at = turnPrep.messages.indexOf(m)
      if (at >= 0) turnPrep.messages.splice(at, 1)
    }
    cut = ''
  }
  const continueCut = (piece: string, why: string): boolean => {
    if (!piece.trim() || couldBecomeNoResponse(cut + piece) || hasRawToolCallBlocks(cut + piece) || ctx.run.lookAround ||
        ctx.controller.signal.aborted || continuations >= MAX_CONTINUATIONS) return false
    continuations++
    cut += piece
    const asked: typeof turnPrep.messages = [{ role: 'assistant', content: piece }, { role: 'user', content:
      `[Automatic note, no new authorization] ${why} The user already sees your text above. Continue from the exact point where it stops, even inside a word. Do not repeat it, comment on the interruption or start again.` }]
    cutMessages.push(...asked)
    turnPrep.messages.push(...asked)
    return true
  }
  const dateHint = () => calendar ? ' Requested date (DD/MM/YYYY): '+calendar.label+', a '+calendar.weekday+'. Use this year in queries and check the selected day on the results page.' : ''
  if (calendar && turnPrep.messages[0]?.role==='system') turnPrep.messages[0].content+=dateHint()
  // The time goes with the route: left out, a form kept its default and listed the trains from midnight
  const reminder = () => goal ? ' Requested origin: '+goal.from+'; destination: '+goal.to+
    (requestedTime === undefined ? '' : '; time: '+clockLabel(requestedTime)+'. If the form has a time field, set it before searching')+'.' : ''
  if (direct && !signup && turnPrep.turnCatalog.some(g => g.id === 'browser')) {
    const system = turnPrep.messages[0]
    if (system?.role === 'system') system.content += '\nFor searches keep dates separate from times. Carry over the original constraints through follow-ups. Check availability for the requested date, time and route. Use the actual provider, distinguish offer-specific prices from daily minima. If results are truncated, inspect relevant rows before closing. Do not claim completion for a partial match. Do not use credentials for ordinary search fields. Before typing, match each field label to the requested value. Before choosing, compare the result heading, direction, date, time and other constraints with the request. Correct mismatches first. Verify selected state after clicking. Never end with a promise of a next action.'
  }
  let registration: { page: string; ref: string; username: string } | undefined
  // A form the site explicitly refused may be corrected, at most twice. The
  // approval given for the same button on the same page still covers it, but
  // only while the form is the one the person saw, apart from refused fields.
  let sentForm: { page: string; label: string; approved: boolean; seen: RegistrationForm | null } | undefined
  let correction: { page: string; label: string; approved: boolean; seen: RegistrationForm | null; refused: RegistrationForm; edited: boolean; password: boolean } | undefined
  let createdLogin: string | undefined
  let formRetries = 0
  let continueNudges = 0
  let sourceNudged = false
  // what the person wrote and nobody has in hand yet
  let unanswered = 1
  let firstSilenceNudged = false
  let closingPassRefused = false
  let unreadNudged = false
  let changeNudged = false
  let announcedNudged = false
  /** Every figure in what the bot has read so far, whichever page or tool it came from. */
  // Pages removed to save room were still read: their figures keep counting
  const removedPages: string[] = []
  // Every page the browser showed in this turn: a comparison spans more than one site
  const shownPages = new Set<string>()
  const comparedForms = new Map<string, number>()
  const searches = new SearchLog()
  // Only for a dated or routed lookup: elsewhere a search box beside a form means nothing
  const unfinishedSearches = (): string[] => calendar || goal ? searches.unfinished() : []
  // The model ran out of room all the same: halve what was read and go on, instead of stopping
  let roomRetries = 0
  const recoverRoom = (): boolean => {
    if (roomRetries >= 2 || ctx.controller.signal.aborted) return false
    roomRetries++
    const freed = makeRoom(turnPrep.messages, turnPrep.messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0) / 6)
    removedPages.push(...freed)
    return freed.length > 0
  }
  const readFigures = (): Set<string> => figuresIn(removedPages.concat(turnPrep.messages.filter(m => m.role !== 'assistant').map(m => typeof m.content === 'string' ? m.content : ''), observedPage).join('\n'))
  const supportedText = (text: string): string => {
    if (wrongVersion) return formatUi(ui(UI.actionUnverified),loopUiLanguage())
    if (receipt === 'uncertain' && formState === 'unknown' && !supportsSearch(target,text,observedPage)) return formatUi(ui(UI.actionUnverified),loopUiLanguage())
    if (signup && canLink && unsupportedAccountClaim(text,formState))
      return formatUi(ui(formState === 'verify-email' ? UI.signupCheckEmail : UI.signupUnknown), loopUiLanguage())
    const offerNote=formatUi(ui(UI.offerUnchecked),loopUiLanguage())
    if (text.includes(offerNote)) return text
    const issue=checkReport(text)
    if (!issue || ((issue==='offer' || issue==='comparison') && confirmedByPages(target,text,[...shownPages]))) return text
    // The check reads rows by pattern and misses other layouts. An answer goes only
    // when what was read proves it wrong, or when no page was opened at all: otherwise it stays, with a caveat.
    if ((issue==='offer' || issue==='comparison') && text.trim() && observedPage && !contradictsPage(target,text,observedPage,readFigures())) return text+'\n\n'+offerNote
    return formatUi(ui(issue==='comparison' ? UI.comparisonMissing : issue==='outcome' ? UI.actionUnverified : UI.offerMissing),loopUiLanguage())
  }
  const checkedText = (text: string): string => {
    const answer = supportedText(calendar?.fixWeekday(text) ?? text)
    const sites = unfinishedSearches()
    const note = sites.length ? formatUi(ui(UI.searchUnfinished, { sites: sites.join(', ') }), loopUiLanguage()) : ''
    return note && answer.trim() && !answer.includes(note) ? answer + '\n\n' + note : answer
  }
  st.checkAnswer = checkedText
  /** An answer that is not shown stays in the technical details, or nobody could ever tell why. */
  const keepWithheld = (written: string, shown: string): string => {
    if (shown !== written && !shown.startsWith(written)) ctx.add({ agentId, kind: 'thinking', role: 'assistant', content: written, meta: { withheld: true, contaminated: st.contaminated } })
    return shown
  }
  // Local feedback only. Never feed source gaps into the retry or permission paths.
  const reportSources = (reply: string) => {
    if (!work || !ctx.userDelegationTurn || ctx.automatic || opts.respondedTo !== undefined ||
        currentMission() || !sawWeb || sawBrowser || work.root.id !== work.opening.id) return
    const goal = requestedSources(revision ? target : brief)
    if (!goal) return
    const entries = turnPrep.scopedEntries()
    if (entries.some(e => e.id > st.turnEntryId && e.kind === 'tool-call' &&
        !['web_search', 'web_fetch', 'find_tools'].includes(String(e.meta?.name)))) return
    const gap = citationGap(goal, reply, entries, st.turnEntryId, revision)
    if (!gap) return
    const counts = { found: gap.found, total: gap.total }
    ctx.add(uiSystemEntry(agentId, 'notice', gap.kind === 'links'
      ? ui(UI.sourcePagesMissing, counts)
      : ui(UI.sourceQuotesMissing, counts)))
    emitLastEntry(agentId, emit)
  }
  let attemptedRegistration = false
  let generated = false
  let needsObservation = opts.initiator === 'TAKEOVER_DONE'
  const returnCard = needsObservation ? turnPrep.scopedEntries().find(e=>e.id===opts.extraMeta?.takeoverEntry && e.meta?.takeover==='done') : undefined
  const effectRoot = typeof returnCard?.meta?.requestRoot === 'number' ? returnCard.meta.requestRoot : work?.root.id ?? rootId
  let receipt = effectRoot && db() ? effectState(db(),effectRoot,'form') : undefined
  let submitted = !!prior || !!receipt
  if (receipt === 'uncertain') turnPrep.messages.push({role:'user',content:'[System status] A previous form submission has an unknown outcome. Check status read-only if permitted. Do not send again.'})
  let passwordRefused = false
  let screenPath = ''
  let reader: Awaited<ReturnType<typeof chooseScreen>>
  let approvedGoal = ''
  let approvedRevision = -1
  let needsFreshFrame = !!turnPrep.screenPin
  const screenStop = (denied = false) => {
    ctx.add(uiSystemEntry(agentId, 'notice', denied ? ui(UI.screenDenied) : ui(UI.screenStopped)))
    emitLastEntry(agentId, emit)
    endTurn(agentId, 'STOPPED', emit, opts.taskId, denied ? 'interrupt' : 'model-error')
    setStatus(agentId, 'idle', emit)
    return 'exit' as const
  }
  const screenAllowed = () => reader && screenCurrent(turnPrep.screenChoices, reader) &&
    approvedRevision === revision && !ctx.controller.signal.aborted && !midTurnDeliveries.get(agentId)?.length
  const askReader = async () => {
    const goal = (revision ? target : objective).trim().slice(0, 500)
    if (!goal || ctx.untrustedTurn || midTurnDeliveries.get(agentId)?.length) return 'unavailable'
    const choice = await interruptible(() => chooseScreen(turnPrep.screenChoices, turnPrep.screenPin))
    if (!choice || ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length) return 'unavailable'
    const message = screenMessage(choice, goal, choice.route !== turnPrep.screenChoices[0])
    const approval: Approval = { id: randomUUID(), agentId, tool: 'screen_read', input: { ...choice.route },
      status: 'pending', createdAt: Date.now() }
    const card = ctx.add({ agentId, kind: 'approval', role: 'system', content: formatUi(message, loopUiLanguage()),
      meta: { approvalId: approval.id, tool: approval.tool, input: approval.input, status: 'pending', ui: message,
        screenRoute: choice.route, screenTurn: st.turnEntryId, requestRoot: effectRoot, revision, squadAlwaysAsk: true } })
    setStatus(agentId, 'paused-for-approval', emit)
    emit({ type: 'entries', agentId, entries: [card] })
    emit({ type: 'approval', agentId, approval })
    emitNeedsInput(agentId, card, card.content.slice(0, 80), emit)
    const decision = await ctx.awaitAnswer(approval.id, card.id, false)
    setStatus(agentId, 'thinking', emit)
    if (decision !== 'allow') return 'denied'
    reader = choice
    approvedGoal = goal
    approvedRevision = revision
    return screenAllowed() ? 'ok' : 'unavailable'
  }
  const verifiedRequest = (tool: string, page: string): boolean => {
    if (!signupScope || ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length || !requestedSignup(objective, page)) return false
    return turnPrep.route({ tool, neverAuto: false, untrustedTurn: ctx.untrustedTurn, contaminated: st.contaminated }, {
      verifiedRequest: true
    }) === 'allow'
  }
  let marked = false
  for (let step = 0; step < MAX_STEPS; step++) {
    if (ctx.controller.signal.aborted) break
    assertAttempt()
    // M5 (fase 0.3.1001): consegna al confine di passo — i messaggi utente
    // diretti arrivati mentre il turno lavorava entrano nella storia come
    // entry visibili e la chiamata al modello che sta per partire li vede.
    // Il job della coda corrispondente si consuma QUI: se il
    // turno fosse finito prima, la consegna sarebbe stata buttata via alla
    // chiusura del turno e il job sarebbe partito come turno nuovo.
    const due = midTurnDeliveries.get(agentId)
    if (due?.length) {
      midTurnDeliveries.delete(agentId)
      for (const d of due) {
        const store = db()
        const append = () => {
          assertAttempt()
          if (d.jobId !== null && !consumeQueuedMessage(store,d.jobId,agentId)) return
          return ctx.add({
            agentId, kind: 'message', role: 'user', content: d.text,
            meta: { revisionOf: work?.root.id ?? rootId, ...(d.images?.length ? { images: d.images.length } : {}), ...(d.readingPage ? { readingPage: d.readingPage } : {}) }
          })
        }
        const delivered = store && d.jobId !== null ? deliveryTransaction(store,append) : append()
        if (!delivered) continue
        // the grants of the turn go away just below, as after any outside content
        if (d.contaminated) st.contaminated = true
        if (d.untrusted) ctx.untrustedTurn = true
        reading = d.readingPage
        pages?.clear()
        if (pages) turnPrep.turnTools = turnPrep.turnTools.filter(t => t !== readResultTool)
        if (choice) choice.requested = taskNumbers(d.text)
        revise(d.text,delivered.createdAt,delivered.id)
        observedPage = ''
        reversed = false
        previousGap = ''
        forgetCut()
        registration = undefined
        sentForm = undefined
        correction = undefined
        createdLogin = undefined
        formState = 'unknown'
        st.lastFreeText = ''
        // New words deserve an answer of their own, even after a job has started, and the way to reach that job is at hand.
        unanswered++
        if (st.spawnSucceededThisTurn) turnPrep.activateInTurn(['subagents'])
        st.spawnSucceededThisTurn = false
        ctx.run.turnAllows.clear()
        ctx.run.turnGrantEpoch++
        noteSeenUrls(ctx.run.seenUrls, d.text)
        emitLastEntry(agentId, emit)
        // U4: il timbro della SUA entry — identico a quello che buildMessages
        // ricostruirà al turno dopo (prefisso stabile); fase pagine (G2/G6):
        // prima del timbro, la riga della pagina letta
        turnPrep.messages.push({ role: 'user', content: stampedUserContent(d.text, delivered.createdAt, turnPrep.sentZone, d.readingPage ?? null), ...(d.images?.length ? { images: d.images } : {}) })
      }
    }
    // What this job has read is written down before the model sees it: however it ends, whoever takes the result knows.
    if (opts.subagent && !marked && (st.contaminated || ctx.untrustedTurn)) {
      updateSubagent(db(), opts.subagent.id, { contaminated: st.contaminated, untrusted: ctx.untrustedTurn })
      marked = st.contaminated && ctx.untrustedTurn
    }
    // lo stream ha un abort dedicato: la scadenza ferma SOLO lui, non il turno
    const streamAbort = new AbortController()
    const onTurnAbort = (): void => streamAbort.abort()

    // fase 18b (K6): se dopo l'anello attivo c'è almeno un anello ancora
    // utilizzabile (i > chainIdx NON raffreddato), niente retry dell'SDK
    // (maxRetries: 0): il passaggio d'anello sostituisce il retry e il turno
    // non aspetta i backoff dell'SDK (fino a ~2 minuti con retry-after su un
    // provider che ha già finito la quota). Sull'ULTIMO anello utile resta il
    // default (2): senza riserve un blip di rete merita il retry. maxRetries
    // NON va sul filo: è un'opzione dell'SDK, il body non cambia.
    const usableAhead = turnPrep.chain.some((r, i) => i > turnPrep.chainIdx && !isCooled(r, Date.now()))
    // fase locale (L3.1): per il provider «Integrato» (homun-local) il
    // baseUrl e la chiave arrivano da ensureRunning() a OGNI chiamata e non
    // si salvano mai (porta e api-key nuove a ogni avvio del processo);
    // registra anche la richiesta, che posticipa lo spegnimento per inattività
    const callProvider = turnPrep.activeProvider.kind === 'homun-local'
      ? await ensureLocalTurnProvider(turnPrep.activeProvider)
      : turnPrep.activeProvider
    await turnPrep.access.check()
    ctx.controller.signal.addEventListener('abort', onTurnAbort)
    const finishCall = beginCall({ agentId, providerId: turnPrep.activeProvider.id, providerKind: turnPrep.activeProvider.kind,
      model: turnPrep.activeRoute.model, source: opts.subagent ? 'subagent' : opts.groupTurn !== undefined ? 'group' : 'turn' })
    // Snapshot the route and effective window before a possible fallback.
    const requestModel = turnPrep.activeRoute.model
    const measurePrompt = (ctx.replyTurn || opts.groupTurn !== undefined) && !ctx.automatic && !opts.taskId && !ctx.run.lookAround && !currentMission()
    // which chat the numbers are of: the private one, the team's, or the one with this bot beside it
    const measured = opts.groupTurn && { groupId: opts.groupTurn.groupId,
      ...(measurePrompt && opts.groupTurn.rootId && getGroupMessage(opts.groupTurn.rootId)?.direct ? { direct: true } : {}) }
    const windowLimit = measurePrompt ? (() => {
      const caps = modelCapabilities(callProvider, requestModel)
      const limits = getSetting<unknown>(limitsKey(callProvider.id, requestModel), null)
      if (validLimits(limits) && limits.contextWindow) return Math.min(caps.contextWindow, limits.contextWindow)
      return caps.fromCatalog ? caps.contextWindow : null
    })() : null
    // Half the window for what was read leaves room to think and answer
    const room = getSetting<unknown>(limitsKey(callProvider.id, requestModel), null)
    removedPages.push(...makeRoom(turnPrep.messages, Math.min(modelCapabilities(callProvider, requestModel).contextWindow,
      validLimits(room) && room.contextWindow ? room.contextWindow : Infinity) / 2))
    const stream = llmStream(callProvider, turnPrep.activeRoute.model, turnPrep.messages, turnPrep.turnTools, AbortSignal.any([ctx.controller.signal, streamAbort.signal]), {
      thinking: turnPrep.turnThinking,
      modelPrices: turnPrep.modelPrices,
      ...(usableAhead ? { maxRetries: 0 } : {}),
      // fase velocità (S1/S4): traccia del turno e sessione stabile
      sessionId: turnPrep.access.session(ctx.run.lookAround ? sessionId + '-presence-' + st.turnEntryId : sessionId),
      trace: { turnId: traceTurnId, callIndex: st.traceCallIndex++ }
    })
    finishCall.observe(stream)
    // fase 3: il testo libero è ragionamento interno, non una risposta
    const entry = ctx.add({ agentId, kind: 'thinking', role: 'assistant', content: '' })
    emit({ type: 'entries', agentId, entries: [entry] })
    // fase risposta (R3): mentre il MODELLO lavora nessuno strumento gira —
    // l'attività dell'ultimo tool si azzera e nella chat privata la mezza
    // riga passa alla riga di lavoro (il testo scritto prima dello
    // strumento), finché il passo successivo non riparte
    if (ctx.replyTurn) emit({ type: 'activity', agentId, activity: null })

    let acc = ''
    let known: Set<string> | undefined
    let drafted = false
    // B2 (fase b20-bug): il ragionamento di QUESTA chiamata (motivo della risposta vuota)
    let callReasoning = ''
    let final: { text: string; toolCalls: ToolCall[]; finishReason: string }
    let finalToolCalls: ToolCall[] = []
    let finalFinish = 'stop'
    let finalUsage: import('../llm').LlmChunk['usage'] | undefined
    const stopWatching = turnPrep.access.buffered ? undefined : turnPrep.access.watch(() => {
      if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
      emit({ type: 'entries', agentId, entries: [entry] })
    })
    try {
      try {
        const it = stream[Symbol.asyncIterator]()
        let firstChunk = false
        for (;;) {
          const r = await nextWithDeadline(it, firstChunk, turnPrep.deadlines)
          if (r.done) break
          const ch = r.value
          if (ctx.controller.signal.aborted) { finalUsage = ch.usage ?? finalUsage; break }
          firstChunk = true
          if (ch.textDelta) {
            acc += ch.textDelta
            if (!turnPrep.access.buffered) emit({ type: 'delta', agentId, entryId: entry.id, text: ch.textDelta })
            // fase risposta (R6): nei turni in chat privata il testo della
            // chiamata in corso si mostra in DIRETTA in una bolla provvisoria.
            // Se può ancora diventare NO_RESPONSE (R4.6) o è solo un
            // segnaposto (R4.3) non si mostra: si aspetta
            // After a page or a search, only what was read is shown before the final checks
            if (!turnPrep.access.buffered && ctx.liveReplyTurn && !wrongVersion && !signup && !submitted && !reversed && !couldBecomeNoResponse(cut + acc) && !isPlaceholderText(cut + acc)) {
              const written = plainSigns(cut + acc)
              const draft = sawBrowser || sawWeb ? showableDraft(written, known ??= readFigures()) : written
              if (draft || drafted) emit({ type: 'live-reply', agentId, entryId: entry.id, text: draft })
              drafted = !!draft
            }
          }
          if (ch.reasoningDelta) {
            callReasoning += ch.reasoningDelta
            if (!turnPrep.access.buffered) emit({ type: 'delta', agentId, entryId: entry.id, text: ch.reasoningDelta, reasoning: true })
          }
          if (ch.toolCalls) finalToolCalls = ch.toolCalls
          if (ch.finishReason) finalFinish = ch.finishReason
          if (ch.usage) finalUsage = ch.usage
        }
        final = { text: acc, toolCalls: finalToolCalls, finishReason: finalFinish }
        st.lastCallReasoning = callReasoning
        st.lastCallOutputTokens = finalUsage?.output
        if (measurePrompt && !ctx.controller.signal.aborted) {
          emit({ type: 'prompt-context', agentId, providerId: callProvider.id, model: requestModel,
            input: requestInput(finalUsage), limit: windowLimit, ...measured })
        }
        // fase 18b (H2.3): una chiamata riuscita toglie il raffreddamento
        markHealthy(turnPrep.activeRoute)
      } finally {
        stopWatching?.()
        finishCall(finalUsage, stream)
      }
    } catch (err) {
      streamAbort.abort()
      await turnPrep.access.check()
      const superseded = Boolean(midTurnDeliveries.get(agentId)?.length)
      // Without a reserve model, a dropped connection keeps what has arrived
      if (!superseded && !finalToolCalls.length && !usableAhead && fallbackEligible(err) && stopReasonOfError(err) !== 'rate-limit' &&
          continueCut(acc, 'The connection dropped in the middle of your reply.')) {
        updateEntryContent(entry.id, '')
        continue
      }
      if (!superseded && !finalToolCalls.length && !acc.trim() && outOfRoom(err instanceof Error ? err.message : String(err)) && recoverRoom()) {
        updateEntryContent(entry.id, '')
        continue
      }
      // A superseded fragment must not become assistant history for the correction.
      updateEntryContent(entry.id, superseded ? '' : cut + acc)
      // fase risposta (R6): lo stream si è rotto — niente bolla appesa
      if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
      // fase 18b (H2.2/H2.3): errore transitorio → l'anello che ha fallito si
      // raffredda (429/limite 10 minuti, 5xx/rete/scadenza 60 secondi) e il
      // turno passa al primo anello successivo ammesso (mai sui 4xx, mai su
      // interrupt; col 429 si salta lo stesso provider: la quota è
      // dell'account). Lo step consumato conta nel tetto MAX_STEPS, come
      // sempre; al massimo 3 passaggi per turno.
      const rateLimited = stopReasonOfError(err) === 'rate-limit'
      if (!ctx.controller.signal.aborted && (rateLimited || fallbackEligible(err))) {
        coolDown(turnPrep.activeRoute, rateLimited ? 'rate-limit' : 'server', Date.now())
      }
      const next = nextRoute(err, {
        chain: turnPrep.chain,
        current: turnPrep.chainIdx,
        switches: turnPrep.routeSwitches,
        cooled: (r) => isCooled(r, Date.now()),
        aborted: ctx.controller.signal.aborted,
        // K7: gli anelli incompatibili si saltano senza raffreddarli
        incompatible: turnPrep.routeIncompatible
      })
      if (next !== null) {
        turnPrep.routeSwitches++
        const failed = turnPrep.activeRoute
        const failedProvider = turnPrep.activeProvider
        turnPrep.chainIdx = next
        turnPrep.activeRoute = turnPrep.chain[next]!
        turnPrep.activeProvider = turnPrep.providerById(turnPrep.activeRoute.providerId) ?? turnPrep.activeProvider
        const why = (err instanceof Error ? err.message : String(err)).slice(0, 200)
        if (turnPrep.activeProvider.id === failedProvider.id) {
          // lo stesso provider: la notice di sempre (fase 9)
          ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.modelFallback, { model: failed.model, why, fallback: turnPrep.activeRoute.model })) })
        } else {
          // fase 18b (H2.4): la riserva è di un ALTRO provider
          ctx.add({
            ...uiSystemEntry(agentId, 'notice', ui(UI.modelFallbackRoute, {
              model: failed.model,
              provider: failedProvider.name ?? failed.providerId,
              why,
              fallback: turnPrep.activeRoute.model,
              fallbackProvider: turnPrep.activeProvider.name ?? turnPrep.activeProvider.id
            }))
          })
        }
        emitLastEntry(agentId, emit)
        continue
      }
      if (err instanceof StreamDeadlineError) {
        // fase 8 (§3bis L11): il modello non risponde — abort del solo stream
          ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.modelNotResponding, { why: err.message }), retryMeta()) })
        emitLastEntry(agentId, emit)
        // fase 12 (punto 3): il figlio che non risponde chiude failed col motivo
        // (fase 17c correzioni D2: inglese — il summary arriva al PADRE)
        ctx.failSubagent(`the model did not respond (${err.message})`)
        endTurn(agentId, 'STOPPED', emit, opts.taskId, 'model-error')
        setStatus(agentId, 'idle', emit)
        return 'exit'
      }
      const msg = err instanceof Error ? err.message : String(err)
        ctx.add({ ...uiSystemEntry(agentId, 'notice', err instanceof UiError ? err.uiText : ui(UI.modelError, { message: msg, kind: modelErrorKind(err) }), ctx.controller.signal.aborted ? {} : retryMeta()) })
      emitLastEntry(agentId, emit)
      // fase 12 (punto 3): errore del modello → il figlio chiude failed col motivo
      // (fase 17c correzioni D2: inglese — il summary arriva al PADRE)
      if (!ctx.controller.signal.aborted) ctx.failSubagent(`model error: ${msg}`)
      // correzione C5: il motivo distingue il limite d'uso del provider (429)
      // dagli altri errori; se il turno era già stato interrotto è un interrupt
      endTurn(agentId, 'STOPPED', emit, opts.taskId, ctx.controller.signal.aborted ? 'interrupt' : stopReasonOfError(err))
      setStatus(agentId, 'idle', emit)
      return 'exit'
    } finally {
      ctx.controller.signal.removeEventListener('abort', onTurnAbort)
    }
    assertAttempt()
    await turnPrep.access.check()
    if (ctx.controller.signal.aborted) {
      updateEntryContent(entry.id,'')
      if (ctx.liveReplyTurn) emit({type:'live-reply',agentId,entryId:entry.id,text:''})
      break
    }
    const pendingRevision = midTurnDeliveries.get(agentId)
    // A request already understood goes to its job even if the person has written again meanwhile: the new
    // words are read right after, and reach that job or open another. Thrown away, every addition would start
    // it over.
    const takesCharge = (name: string) => ctx.userDelegationTurn && name === 'spawn_subagent'
    if (pendingRevision?.length && !final.toolCalls?.some(c => takesCharge(c.name)) && (opts.subagent || started || final.toolCalls?.length || pendingRevision.some(d => activeCorrection(d.text)))) {
      updateEntryContent(entry.id,'')
      if (ctx.liveReplyTurn) emit({type:'live-reply',agentId,entryId:entry.id,text:''})
      startWork()
      continue
    }
    // A provider can report a token limit alongside apparently complete
    // calls. Do not execute any part of that batch, including local text tools.
    if (final.finishReason === 'length') {
      if (!final.toolCalls?.length && continueCut(final.text, 'Your reply reached the output limit.')) {
        updateEntryContent(entry.id, '')
        continue
      }
      if (!final.toolCalls?.length && !final.text.trim() && recoverRoom()) {
        updateEntryContent(entry.id, '')
        continue
      }
      updateEntryContent(entry.id, cut ? cut + final.text : '')
      if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
      ctx.add(uiSystemEntry(agentId, 'notice', ui(UI.outputLimit)))
      emitLastEntry(agentId, emit)
      ctx.failSubagent('model output limit reached')
      endTurn(agentId, 'STOPPED', emit, opts.taskId, 'model-error')
      setStatus(agentId, 'idle', emit)
      return 'exit'
    }
    if (cut) {
      final.text = cut + final.text
      forgetCut()
    }
    // fase locale (L1.2): RECUPERO DELLE CHIAMATE SCRITTE COME TESTO —
    // quando il provider è locale (isLocalKind) e la risposta non ha
    // chiamate native, i blocchi <tool_call> riconosciuti nel testo
    // diventano chiamate, AGGANCATE QUI, prima del recupero senza
    // strumenti di R5 (loop.ts:263 RECOVERY_NO_TOOLS_RESULT): così le
    // chiamate recuperate seguono in TUTTO la strada delle native — anche
    // nel passo di recupero senza tool, dove valgono il result «non
    // eseguito» o vengono lasciate cadere come le inventate dal modello.
    // Da qui in poi srotolamento facciate, coercizione, argGuard,
    // attivazione per nome e permessi sono quelli di sempre: nessuna
      // scorciatoia. Il blocco NON finisce mai nel testo consegnato.
      if (!final.toolCalls?.length && isLocalProvider(turnPrep.activeProvider)) {
      const rec = parseTextToolCalls(final.text, turnPrep.knownCatalogNames)
      if (rec.calls.length) {
        final = {
          text: rec.text,
          toolCalls: rec.calls.map((c, i) => ({
            id: `textcall_${traceTurnId}_${i}_${randomUUID().slice(0, 8)}`,
            name: c.name,
            arguments: c.arguments
          })),
          finishReason: 'tool_calls'
        }
      }
    }
    // Reject the whole batch before dispatch, including calls recovered from text.
    if (ctx.run.lookAround && final.toolCalls?.some(call =>
      !turnPrep.turnTools.some(t => t.name === call.name) || !permissions.isLookAroundRead(call.name) || turnPrep.extSend(call.name)
    )) {
      final = { text: 'NO_RESPONSE', toolCalls: [], finishReason: 'stop' }
    }
    // fase risposta (R5): la chiamata di recupero è SENZA strumenti — le
    // eventuali chiamate che il modello inventa lo stesso non si eseguono:
    // valgono un result che lo dice. Verifica (eval glm-5.3): con la storia
    // piena di chiamate il modello inventa lo strumento e lascia il testo
    // VUOTO — allora UN solo giro in più, sempre senza strumenti, con la
    // coppia chiamata/result «non eseguito» in storia (mai tool orfani)
    if (!turnPrep.turnTools.length && final.toolCalls?.length) {
      if (!final.text.trim() && !st.recoveryRetried) {
        st.recoveryRetried = true
        turnPrep.messages.push({ role: 'assistant', content: '', toolCalls: final.toolCalls })
        for (const c of final.toolCalls) {
          turnPrep.messages.push({ role: 'tool', toolCallId: c.id, content: RECOVERY_NO_TOOLS_RESULT })
        }
        continue
      }
      final = { text: final.text, toolCalls: [], finishReason: 'stop' }
    }
    // fase locale (L1.3): per OGNI provider (anche cloud) il testo del
    // passo non contiene MAI blocchi grezzi di chiamata: si puliscono
    // PRIMA di ogni uso — risposta finale, ragionamento, storia per il
    // modello, recupero dei gruppi. Se dopo la pulizia resta vuoto, il
    // flusso di sempre lo tratta come risposta vuota (recupero R5 o del
    // gruppo, come oggi).
    let text = plainSigns(hasRawToolCallBlocks(final.text) ? stripTextToolCallBlocks(final.text) : final.text)
    if (calendar) text = calendar.fixWeekday(text)
    // An empty reply claims nothing: the request to go on, further down, is for it
    if (!final.toolCalls?.length && text.trim() && work && !signup && ctx.replyTurn && (sawBrowser || sawWeb || wrongVersion)) {
      const issue=checkReport(text)
      const pending=sawBrowser && pendingAction(text)
      const incomplete=!issue && needsLookup(target,text,observedPage)
      const unfinished=unfinishedSearches()
      const gap=reversed ? 'direction' : unfinished.length ? 'unfinished' : issue ?? (pending ? 'pending' : incomplete ? (missingComparison(target,text) ? 'comparison' : 'evidence') : '')
      // A failed check is feedback for the current turn, not a new task or grant.
      // No new observation after the same feedback means there is no progress.
      const key=wrongVersion ? 'version:'+saved?.id+':'+saved?.version : 'observation:'+observedPage
      if (gap && key!==previousGap && !submitted && !ctx.controller.signal.aborted &&
          turnPrep.turnTools.length && corrections < 2 && step + 1 < MAX_STEPS && !ctx.run.refusedCalls.size) {
        checkingDocument = gap === 'version'
        previousGap=key
        corrections++
        const hint = {
          version:'The read version differs from the saved document. Check '+saved?.id+' version '+saved?.version+' without editing or resaving.',
          direction:'The results are reversed. Return to search and correct the fields.',
          unfinished:'On '+unfinished.join(', ')+' you filled in the search but never started it. Go back, complete what is missing and press its search button. If the site stops you, say that the search there was not finished and give only a reason you read on the page. Never guess one.',
          pending:'You described a next step. Inspect the current state and perform the requested step if still needed and allowed.',
          outcome:'Inspect an existing receipt or status only. Do not retry the operation.',
          comparison:'Compare at least two matching options in the same currency. If only starting prices are visible, label them as such without claiming an absolute minimum.',
          offer:'The draft lacks a matching result. Check the selected date and tie each time and price to the same option. Preserve starting-price qualifiers.',
          evidence:'The requested lookup is incomplete. Inspect the relevant detail or correct the search fields. Report any verified partial result.'
        }[gap]
        if (gap !== 'version' && turnPrep.turnCatalog.some(g=>g.id==='browser')) turnPrep.activateInTurn(['browser'])
        updateEntryContent(entry.id, issue ? checkedText(text) : text)
        if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
        if (text.trim()) turnPrep.messages.push({role: 'assistant', content: text})
        turnPrep.messages.push({role: 'user', content: '[Automatic check, no new authorization] ' + hint +
          (gap === 'version' ? ' Use read_document only.' :
          reminder()+dateHint()+' Use read-only checks on the primary provider via browser_open or the current page. Do not repeat an unchanged lookup, submit, purchase or repeat an external action. If blocked, explain the specific blocker.')})
        continue
      }
      if (reversed || pending) text = formatUi(ui(reversed ? UI.reversedResults : UI.actionUnverified), loopUiLanguage())
      else if (issue) text=keepWithheld(text,checkedText(text))
    }
    if (!turnPrep.access.buffered || final.toolCalls?.length || !ctx.replyTurn) updateEntryContent(entry.id, text)
    if (text.trim()) st.lastFreeText = text
    // fase risposta (R6): con strumenti la diretta finisce qui — la bolla
    // provvisoria si chiude e il testo va nella riga di lavoro (R3). Senza
    // strumenti la bolla resta finché la entry promossa non è in chat
    // (verifica: chiuderla PRIMA della promozione lasciava un fotogramma
    // senza né bolla né risposta); la chiude la fine del turno o il recupero
    if (ctx.liveReplyTurn && final.toolCalls?.length) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })

    if (!final.toolCalls?.length) {
      // ---- fase risposta (R1–R5): il testo finale È la risposta ----
      if (ctx.replyTurn) {
        // Asked once: a check that cannot reach its source must still be able to say so.
        if (!sourceNudged && source === 'routine' && typeof opts.title === 'string' && text.trim() && turnPrep.turnTools.length &&
            step + 1 < MAX_STEPS && !squad && opts.taskId === undefined && !opts.subagent &&
            routineSkippedSource(turnPrep.scopedEntries(), st.turnEntryId, opts.title)) {
          sourceNudged = true
          updateEntryContent(entry.id, text)
          if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
          turnPrep.messages.push({ role: 'assistant', content: text },
            { role: 'user', content: withSentStamp(SOURCE_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        if (!unreadNudged && text.trim() && turnPrep.turnTools.length && step + 1 < MAX_STEPS &&
            documentStillUnread(turnPrep.scopedEntries(), st.turnEntryId)) {
          unreadNudged = true
          updateEntryContent(entry.id, text)
          if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
          turnPrep.messages.push({ role: 'assistant', content: text },
            { role: 'user', content: withSentStamp(UNREAD_DOCUMENT_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        if (!changeNudged && text.trim() && turnPrep.turnTools.length && step + 1 < MAX_STEPS &&
            routineChangeFailed(turnPrep.scopedEntries(), st.turnEntryId)) {
          changeNudged = true
          updateEntryContent(entry.id, text)
          if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
          turnPrep.messages.push({ role: 'assistant', content: text },
            { role: 'user', content: withSentStamp(CHANGE_FAILED_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        // Nobody is there to say "go on" in a routine: one short line without a
        // single figure may be a plan rather than the result. Checked once, whatever the language.
        if (!announcedNudged && source === 'routine' && step > 0 && step + 1 < MAX_STEPS && turnPrep.turnTools.length &&
            text.trim() && text.length <= 160 && !/[\n\d]/.test(text.trim()) && !isExactNoResponse(text) &&
            turnPrep.scopedEntries().some(e => e.id > (st.turnEntryId ?? 0) && e.kind === 'tool-call') &&
            !squad && opts.taskId === undefined && !opts.subagent && !turnPrep.userSawSomething()) {
          announcedNudged = true
          updateEntryContent(entry.id, text)
          turnPrep.messages.push({ role: 'assistant', content: text },
            { role: 'user', content: withSentStamp(ANNOUNCED_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        // R4.1: il silenzio esplicito dei turni automatici — il segnale
        // esatto, anche ripetuto o con spazi: nessun messaggio, turno
        // FINISHED come oggi quando non si chiama send_to_user
        if (ctx.sentinelAllowed && isExactNoResponse(text)) {
          if (!firstSilenceNudged && source === 'routine' && typeof opts.title === 'string' && turnPrep.turnTools.length &&
              step > 0 && step + 1 < MAX_STEPS && !squad && opts.taskId === undefined && !opts.subagent && !turnPrep.userSawSomething() &&
              !earlierRoutineReports(turnPrep.scopedEntries(), st.turnEntryId, opts.title).reports.length) {
            firstSilenceNudged = true
            const told = earlierRoutineReports(turnPrep.scopedEntries(), st.turnEntryId, opts.title).setup.length > 0
            updateEntryContent(entry.id, text)
            turnPrep.messages.push({ role: 'assistant', content: text },
              { role: 'user', content: withSentStamp(told ? FIRST_SILENCE_AFTER_SETUP_NUDGE : FIRST_SILENCE_NUDGE, Date.now(), turnPrep.sentZone) })
            continue
          }
          updateEntryContent(entry.id, text)
          turnPrep.finished = true
          break
        }
        // R4.5: verso un altro bot il segnale diventa parole, mai letterale;
        // R4.2: un segnale spaiato ai bordi di una risposta vera si toglie;
        // R4.3: solo segnaposto («.» «…» invisibili) vale vuoto; R4.4: il
        // segnale dove non è ammesso vale vuoto (e il vuoto in chat privata
        // vale il recupero di R5)
        // verifica: il testo finale di un turno aperto da un altro bot NON
        // torna al mittente (a lui si risponde con send_to_agent): va nella
        // chat dell'UTENTE di questo bot — lì il segnale è il silenzio
        // (sentinelAllowed), mai «Nothing new to add.» davanti all'utente
        const stripped = stripStrayNoResponse(text)
        const reply = keepWithheld(stripped, checkedText(stripped))
        if (reply.trim() && !isPlaceholderText(reply) && !isExactNoResponse(reply)) {
          // R1: consegna con le regole comuni; se il turno la declina
          // (doppione, tetto) il testo resta ragionamento nella entry
          await turnPrep.access.check()
          if (ctx.deliverFinalText(reply, entry)) {
            reportSources(reply)
            showJobDocuments()
          }
          else updateEntryContent(entry.id, text)
          // Q3 (fase squadra): il testo finale di un turno aperto da un
          // altro bot torna da solo al mittente del filo (a fine turno)
          if (opts.agentMessage?.threadId) st.threadReplyText = reply
          turnPrep.finished = true
          break
        }
        // Each nudge needs a new tool result, so a silent model cannot loop here. The very first
        // reply to a person or in a routine also gets one: nothing is done yet, and words alone would drop the job.
        if (((step === 0 && (ctx.privateHumanTurn || source === 'routine')) || turnPrep.messages.at(-1)?.role === 'tool') && turnPrep.turnTools.length && continueNudges < MAX_CONTINUE_NUDGES &&
            step + 1 < MAX_STEPS && !turnPrep.userSawSomething()) {
          continueNudges++
          if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
          turnPrep.messages.push({ role: 'user', content: withSentStamp(CONTINUE_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        // risposta vuota: UNA chiamata di recupero SENZA strumenti col
        // sollecito; il suo testo sarà la risposta al giro dopo. R5: in chat
        // privata; B2 (fase b20-bug): anche in OGNI altro turno il cui testo
        // finale è la risposta (risvegli di sistema, messaggi di un altro
        // bot) — prima lì nessun tentativo, l'avviso subito
        if (!st.recoveryDone && !turnPrep.userSawSomething()) {
          st.recoveryDone = true
          turnPrep.turnTools = []
          if (ctx.liveReplyTurn) emit({ type: 'live-reply', agentId, entryId: entry.id, text: '' })
          // U4: un messaggio costruito dal loop senza entry: l'ora di adesso
          turnPrep.messages.push({ role: 'user', content: withSentStamp(ctx.privateHumanTurn ? RECOVERY_NUDGE : EMPTY_REPLY_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
        // il recupero c'è già stato e anche stavolta niente: il ripiego di
        // oggi, col testo libero dell'ultima risposta non vuota — SOLO in
        // chat privata (B2: in un turno automatico testo scritto a metà
        // lavoro non è una risposta; resta l'avviso)
        if (ctx.privateHumanTurn && st.recoveryDone && st.lastFreeText.trim()) {
          const fallback = checkedText(st.lastFreeText.trim())
          ctx.add({
            agentId, kind: 'send-message', role: 'assistant', content: fallback,
            meta: { message: { type: 'text', text: fallback }, fallback: true, contaminated: st.contaminated }
          })
          emitLastEntry(agentId, emit)
          reportSources(fallback)
          if (opts.agentMessage?.threadId) st.threadReplyText = fallback
          turnPrep.finished = true
          break
        }
        // R5: l'utente ha già visto qualcosa nel turno (un message_user, una
        // domanda, una card): una risposta finale vuota va bene, chiusura
        // pulita senza recupero né notice di errore
        if (turnPrep.userSawSomething()) {
          turnPrep.finished = true
          break
        }
        // il modello è muto anche dopo il tentativo: UN avviso, col motivo
        // se si conosce, con ciò che serve a «Riprova» (B2)
        const retry = turnRetryPayload(opts, userText, images)
        const why = emptyReplyWhy({ reasoning: st.lastCallReasoning, outputTokens: st.lastCallOutputTokens })
        ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.modelEmpty, { why }), { ...(retry ? { retry } : {}), ...retryMeta() }) })
        emitLastEntry(agentId, emit)
        endTurn(agentId, 'STOPPED', emit, opts.taskId, 'model-error')
        setStatus(agentId, 'idle', emit)
        return 'exit'
      }

      // ---- gruppi e figli: invariati in questa fase (R7/R8) ----
      if (!text) {
        // fase 11 (residuo 0b): risposta VUOTA in un turno di gruppo del membro
        // CHIAMATO (menzionato nella finestra o turno di chiusura) → chiamate di
        // recupero col sollecito dedicato, lo stesso passo in più di E2 per il
        // testo libero non pubblicato; il chiamato che non risponde non lascia la
        // richiesta senza risposta. D2: fino a 2 (la risposta qui è vuota e
        // senza tool per costruzione, quindi ogni tentativo successivo parte)
        if (
          opts.groupTurn !== undefined &&
          groupRecoveryAttemptsLeft({ attempts: st.groupRecoveryAttempts, lastEmpty: true }) > 0 &&
          needsGroupRecovery({
            finished: true,
            passed: st.passedSilence,
            posted: st.groupPosted,
            userContact: reachedUser(turnPrep.scopedEntries(), st.turnEntryId),
            freeText: '',
            called: opts.groupTurn.called
          })
        ) {
          st.groupRecoveryAttempts++
          turnPrep.turnTools = groupRecoveryTools(turnPrep.allTools, opts.groupTurn.closing === true)
          turnPrep.messages.push({
            role: 'user',
            content: withSentStamp(opts.groupTurn.closing ? GROUP_CALLED_CLOSING_RECOVERY_NUDGE : GROUP_CALLED_RECOVERY_NUDGE, Date.now(), turnPrep.sentZone)
          })
          continue
        }
        // B2: l'avviso col motivo se si conosce (senza «Riprova»: il protocollo è loro)
        const groupWhy = emptyReplyWhy({ reasoning: st.lastCallReasoning, outputTokens: st.lastCallOutputTokens })
        ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.modelEmpty, { why: groupWhy })) })
        emitLastEntry(agentId, emit)
        // fase 12 (punto 3): flash a volte risponde vuoto — la chiusura del
        // figlio non dipende dal modello: sollecito e chiusura automatica
        if (opts.subagent) break
        endTurn(agentId, 'STOPPED', emit, opts.taskId, 'model-error')
        setStatus(agentId, 'idle', emit)
        return 'exit'
      }

      if (opts.groupTurn !== undefined) {
        // correzione E2 (terzo giro): un turno di gruppo FINISHED senza post,
        // senza pass e senza contatto con l'utente, ma CON testo libero, è una
        // consegna scritta come ragionamento che nessuno ha letto — chiamata
        // di recupero col sollecito, SOLO coi tool del sollecito
        // (post_to_group e pass; nella chiusura send_to_user e pass). Le
        // chiamate che produce passano dallo STESSO percorso del turno (depth,
        // rootId, tetti, rifiuto del post nella chiusura); se anche il recupero
        // risponde solo testo il turno resta PASS: il testo NON diventa mai un
        // post (il registro segna il motivo). D2: fino a 2 chiamate, ma qui la
        // risposta ha TESTO (lastEmpty false) — la prima parte, la seconda no
        if (
          groupRecoveryAttemptsLeft({ attempts: st.groupRecoveryAttempts, lastEmpty: false }) > 0 &&
          needsGroupRecovery({
            finished: true,
            passed: st.passedSilence,
            posted: st.groupPosted,
            userContact: reachedUser(turnPrep.scopedEntries(), st.turnEntryId),
            freeText: text,
            called: opts.groupTurn.called
          })
        ) {
          st.groupRecoveryAttempts++
          turnPrep.turnTools = groupRecoveryTools(turnPrep.allTools, opts.groupTurn.closing === true)
          turnPrep.messages.push({ role: 'user', content: withSentStamp(opts.groupTurn.closing ? GROUP_CLOSING_RECOVERY_NUDGE : GROUP_RECOVERY_NUDGE, Date.now(), turnPrep.sentZone) })
          continue
        }
      }
      // turno concluso senza tool: fine (nei gruppi e nei figli il testo
      // libero resta ragionamento, R7/R8)
      turnPrep.finished = true
      break
    }

    turnPrep.messages.push({ role: 'assistant', content: text, toolCalls: final.toolCalls })

    setStatus(agentId, 'running', emit)
    let paused = false

    startWork()
    // Browser actions sent together: the first one that surprises stops the others
    let seriesStopped = false
    // The browser shows one page: a second one opened in the same message replaces the first
    let openedPage = false
    // calls that gave the work to a helper, or told one what changes
    let handedOver = 0
    let stillToDo = false
    // notes, tools looked up and words already said: no answer waits for them once the work is handed over
    const aside = final.toolCalls.filter(c => ['update_self', 'update_state', 'find_tools', 'memory', 'recall_memory', 'update_memory', 'message_user', 'send_to_user'].includes(c.name)).length
    const saidBefore = ctx.deliveredTexts.length
    for (let call of final.toolCalls) {
      await turnPrep.access.check()
      if (ctx.controller.signal.aborted) break
      assertAttempt()
      if (midTurnDeliveries.get(agentId)?.length && !takesCharge(call.name)) {
        turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Request changed. This action was not executed.'})
        continue
      }
      // SV7: la chiamata si registra SUBITO — anche un RIFIUTO di un gate
      // (strumento sconosciuto, lotto troppo grande…) è un risultato che
      // conta nella serie, e arriva prima del vecchio punto di registrazione
      ctx.trackedCalls.set(call.id, { name: call.name, args: call.arguments, reply: step })
      // SV7: la chiamata PRECEDENTE ha già fermato il turno? questa non parte
      if (st.streakStop) break
      let input: Record<string, unknown>
      try {
        input = JSON.parse(call.arguments || '{}')
      } catch {
        input = {}
      }
      // fase token (T3): la facciata della chiamata, se il modello ha
      // scritto browser/document/task/memory — va nel meta del transcript
      // (meta.name resta il nome interno, meta.facade la facciata)
      let facadeOf: string | null = null

      // fase velocità (S3.5) → fase token (T2): use_tool NON si offre più,
      // ma le storie vecchie lo chiamano ancora: si SROTOLA come oggi (i
      // tool dei GRUPPI presenti nel turno, nomi interni) e ATTIVA il
      // gruppo del tool chiamato. Da qui in poi la chiamata è IDENTICA a
      // una chiamata diretta: permessi, gate, card, transcript vedono il
      // nome VERO.
      if (call.name === 'use_tool') {
        const target = typeof input.name === 'string' ? input.name : ''
        const rawArgs = input.arguments
        const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {}
        // use_tool esegue SOLO i tool che stanno in un gruppo STATICo di
          // TOOL_GROUPS (nucleo e MCP si chiamano per nome): le regole del
        // turno (figli, gruppi, proposte) restano ai controlli per chiamata
          // più giù, uguali alla chiamata diretta — come oggi con i differiti.
        const staticGroup = builtinGroupOf(target)
        if (!target || target === 'use_tool' || target === 'find_tools' || !staticGroup) {
          const refused = !target
            ? 'use_tool requires the name of a built-in tool (find it with find_tools)'
            : target === 'use_tool' || target === 'find_tools'
              ? `use_tool cannot call ${target}: it runs built-in tools found with find_tools, not itself or find_tools`
              : `use_tool cannot call ${target} in this turn: it runs the built-in tools of the tool groups (other tools are called directly by name)`
          const uEntry = ctx.add({
            agentId, kind: 'tool-call', role: 'assistant', content: call.name,
            // fase token ritocchi (R4): anche i percorsi di rifiuto/errore
            // scrivono gli argomenti REDATTI (difesa in profondità)
            meta: { id: call.id, name: call.name, arguments: JSON.stringify(redactGuardedArgs(input, userChatTextsOf(turnPrep.messages))), ...(facadeOf ? { facade: facadeOf } : {}) }
          })
          emit({ type: 'entries', agentId, entries: [uEntry] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        // il gruppo del tool chiamato si attiva (se presente nel turno):
        // le sue definizioni entrano in coda dal passo dopo
        if (turnPrep.turnCatalog.some((g) => g.id === staticGroup.id)) turnPrep.activateInTurn([staticGroup.id])
        call = { ...call, name: target, arguments: JSON.stringify(args) }
        input = args
      }

      // fase token (T3): lo srotolamento della facciata — UNA volta, nello
      // stesso punto di use_tool e PRIMA di coerceToolArgs, permessi, gate e
      // card: da qui in poi tutto il loop vede il nome INTERNO (browser_type,
      // write_document…), mentre nei messages la chiamata resta come il
      // modello l'ha scritta (facciata + action). Azione mancante o
      // sconosciuta, o parametro richiesto mancante: errore breve, NIENTE
      // esecuzione.
      if (FACADE_ACTIONS.has(call.name)) {
        const expanded = expandFacadeCall({ name: call.name, arguments: call.arguments }, turnPrep.catalogSchemaOf)
        if (!expanded.ok) {
          const error = call.name === 'document' && input.action === 'read'
            ? expanded.error + (await import('../library')).onlyDocumentHint()
            : expanded.error
          // errore breve (azione o parametro): la entry della chiamata porta
          // la facciata, il result l'errore — NIENTE esecuzione; fase token
          // ritocchi (R4): gli argomenti della entry sono REDATTI (difesa in
          // profondità: una carta negli argomenti non finisce nel transcript)
          const fEntry = ctx.add({
            agentId, kind: 'tool-call', role: 'assistant', content: call.name,
            meta: { id: call.id, name: call.name, arguments: JSON.stringify(redactGuardedArgs(input, userChatTextsOf(turnPrep.messages))), facade: call.name }
          })
          emit({ type: 'entries', agentId, entries: [fEntry] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: error })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: error, meta: { callId: call.id, error: true, facade: call.name } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        facadeOf = call.name
        call = { ...call, name: expanded.name, arguments: expanded.arguments }
        try {
          input = JSON.parse(expanded.arguments || '{}')
        } catch {
          input = {}
        }
      }

      // fase eval-deboli (D1): i primitivi scritti come stringhe dal modello
      // ("true", "60") si convertono al tipo dichiarato nello schema del tool
      // VERO — nucleo, gruppi (anche appena srotolti) e MCP — UNA sola
      // chiamata, PRIMA di permessi, gate e card: tutti vedono gli stessi
      // valori (anche la entry del transcript, che porta gli argomenti
      // convertiti). Senza schema nessuna conversione.
      const callSchema = turnPrep.allTools.find((t) => t.name === call.name)?.parameters
        ?? turnPrep.catalogDefs.find((t) => t.name === call.name)?.parameters
      if (callSchema) {
        const coerced = coerceToolArgs(input, callSchema)
        if (coerced !== input) {
          input = coerced
          call = { ...call, arguments: JSON.stringify(coerced) }
        }
      }

      const linked = (await import('../linked-folders')).linkedRead(agentId, call.name, input)
      if (linked) {
        input = linked.input
        call = { ...call, name: linked.name, arguments: JSON.stringify(input) }
      }

      // Before permissions: the card names the routine that will really change.
      if (call.name === 'update_state') {
        const id = await onlyRoutineFor(agentId, input)
        if (id !== undefined) {
          input = { ...input, id }
          call = { ...call, arguments: JSON.stringify(input) }
        }
      }

      if (calendar && call.name==='web_search' && typeof input.query==='string') {
        input={...input,query:calendar.query(input.query)}
        call={...call,arguments:JSON.stringify(input)}
        ctx.trackedCalls.set(call.id,{name:call.name,args:call.arguments,reply:step})
      }

      // fase token ritocchi (R4): la sentinella degli argomenti — SUBITO
      // dopo lo srotolamento (use_tool e facciata) e coerceToolArgs, quindi
      // PRIMA dell'attivazione automatica del gruppo e di OGNI entry
      // tool-call: un valore che va verso l'esterno o verso un sito (carta
      // dove si digita con IIN+Luhn, chiave col prefisso noto, segreto
      // assegnato in chat) si rifiuta SENZA esecuzione; il messaggio e la
      // entry del transcript non contengono MAI il valore (redatto)
      {
        const guard = argGuardVerdict(call.name, input, userChatTextsOf(turnPrep.messages))
        if (!guard.ok) {
          const rEntry = ctx.add({
            agentId, kind: 'tool-call', role: 'assistant', content: call.name,
            meta: { id: call.id, name: call.name, arguments: JSON.stringify(redactGuardedArgs(input, userChatTextsOf(turnPrep.messages))), ...(facadeOf ? { facade: facadeOf } : {}) }
          })
          emit({ type: 'entries', agentId, entries: [rEntry] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: guard.reason })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: guard.reason, meta: { callId: call.id, error: true, argGuard: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
      }

      const doneKey = refusedCallKey(call.name, input), before = doneBefore.get(doneKey)
      if (before) {
        if (!before.once) doneBefore.delete(doneKey)
        const content = (before.unknown
          ? 'This was interrupted and may already have happened. Not repeated. Check with a read if you can, otherwise tell the person it could not be confirmed.'
          : 'Already done before the interruption, with the outcome shown above. Not repeated. Go on with what is missing.') +
          (before.once ? '' : ' Call it again only if it really has to happen a second time.')
        const entry = ctx.add({ agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) } })
        const result = ctx.add({ agentId, kind: 'tool-result', role: 'system', content, meta: { callId: call.id, notRun: true } })
        emit({ type: 'entries', agentId, entries: [entry, result] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content })
        continue
      }
      if (screenPath && call.name === 'read-file' && input.path === screenPath) {
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content:
          'PNG images cannot be inspected as text. Use computer_observe for a visual check, or browser_snapshot for text. Do not copy or search for the file.' })
        continue
      }
      // A new secret belongs to the vault. Resolve unambiguous fields from
      // the browser, then enter the ordinary permission and fill pipeline.
      if (signupScope && !submitted && (call.name === 'ask_user' && passwordQuestion.test(String(input.prompt)) ||
          call.name === 'request_secure_input' && !attemptedRegistration && passwordQuestion.test(String(input.reason)))) {
        const browser = await import('../browser')
        const page = browser.lastUrlOf(agentId) ?? ''
        const refs = registrationRefs(browser.lastSnapshotOf(agentId))
        if (refs && !attemptedRegistration && requestedSignup(objective, page) &&
            turnPrep.turnTools.some(t => t.name === 'fill_credential')) {
          input = refs
          call = { ...call, name: 'fill_credential', arguments: JSON.stringify(refs) }
          ctx.trackedCalls.set(call.id, { name: call.name, args: call.arguments, reply: step })
        } else {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content:
            'Do not ask for registration credentials. Inspect the form and use fill_credential id=new. If blocked report the precise obstacle.' })
          continue
        }
      }

      // fase risposta (R2.4): send_to_user chiamato fuori da un gruppo
      // (abitudine lasciata dalla storia vecchia) è TRATTATO come
      // message_user — stesso percorso, nessun errore, nessuna risposta
      // persa; e message_user chiamato in un gruppo è trattato come
      // send_to_user (lì il protocollo è quello di sempre, R7). Il meta
      // della entry porta il nome del percorso VERO (R9: la storia non
      // mostra mai al modello lo schema vecchio dei turni privati)
      if (call.name === 'send_to_user' && opts.groupTurn === undefined) {
        call = { ...call, name: 'message_user' }
      } else if (call.name === 'message_user' && opts.groupTurn !== undefined) {
        call = { ...call, name: 'send_to_user' }
      }

      // fase token (T2): chiamata per nome a un tool di un gruppo NON attivo
      // (verso il modello: facciata compresa, e i mcp__* in modalità
      // differita) — il loop ATTIVA il gruppo (come find_tools({group})), NON
      // esegue la chiamata e risponde con la firma compatta per richiamarla
      // subito. Per un modello piccolo è un passo in meno del chiedergli di
      // cercare; la chiamata vera, quando arriva, passa da permessi e card
      // come sempre. Un nome INTERNO di gruppo ATTIVO resta eseguibile anche
      // se l'elenco verso il modello porta la facciata (storie vecchie); i
      // nomi esclusi dal turno (whitelist dei figli, regole dei gruppi e
        // delle proposte) non sono nel catalogo: qui non scatta niente, e i
        // rifiuti dedicati più giù dicono il perché.
      if (!turnPrep.turnTools.some((t) => t.name === call.name)) {
        const inactiveGroup = turnPrep.groupOfToolName(call.name)
        if (inactiveGroup && !turnPrep.activeGroupIds.has(inactiveGroup.id)) {
          turnPrep.activateInTurn([inactiveGroup.id])
          const shown = facadeOf ?? call.name
          const shownDef = turnPrep.turnTools.find((t) => t.name === shown) ?? null
          // R8.3: anche l'attivazione per nome chiude con la riga «chiama
          // ora, non annunciare» (come il result di find_tools)
          const refused = `${shown} is in group ${inactiveGroup.id}, now active. Call it again with: ${turnPrep.compactSignatureOf(shown, shownDef)}\n${inactiveGroup.id === 'tasks' && !opts.groupTurn ? await routinesLine(agentId) : ''}${GROUP_ACTIVATION_ACT_NOW}`
          // fase token ritocchi (R4): anche l'attivazione scrive gli
          // argomenti REDATTI (difesa in profondità)
          const gEntry = ctx.add({
            agentId, kind: 'tool-call', role: 'assistant', content: shown,
            meta: { id: call.id, name: call.name, arguments: JSON.stringify(redactGuardedArgs(input, userChatTextsOf(turnPrep.messages))), ...(facadeOf ? { facade: facadeOf } : {}) }
          })
          emit({ type: 'entries', agentId, entries: [gEntry] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({
            agentId, kind: 'tool-result', role: 'system', content: refused,
            meta: { callId: call.id, activatedGroups: [inactiveGroup.id] }
          })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
      }

      // RW (fase revisore sulla richiesta, punto 3) + B4 (fase
      // box-motore-auto): un nome che NON è tra gli strumenti offerti al
      // turno né nel catalogo → errore SUBITO, prima del gate dei
      // permessi: niente card, niente entry approval, niente grant. Era
      // solo per mcp__/composio__ (il caso vero: «COMPROSIO_PROXY_EXECUTE»
      // su un server sbagliato era diventato un consenso per uno strumento
      // mai esistito); dalla beta.23 vale per OGNI nome — `find_idra`
      // senza prefisso faceva nascere la card, l'utente approvava, poi
      // «Unknown tool». I tool DEL BOT che questo turno non offre
      // (differiti, esclusi dalla whitelist, delle proposte) hanno i loro
      // rifiuti dedicati: restano dove sono
      if (
        !turnPrep.turnTools.some((t) => t.name === call.name) && !turnPrep.knownCatalogNames.has(call.name) && !turnPrep.botToolNames.has(call.name)
      ) {
        const refused = unknownToolMessage(call.name, offeredToolNames(turnPrep.turnTools, turnPrep.catalogDefs))
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system', content: refused,
          meta: { callId: call.id, error: true, unknownTool: true }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // SV7 (fase schermo-vivo): la protezione della serie sta DOPO il
        // risultato (vedi add, sopra). Qui si REGISTRA la chiamata e si
      // controlla se la chiamata PRECEDENTE ha già fermato il turno: la
      // chiamata che fa scattare la soglia è stata eseguita, questa no.
      if (st.streakStop) break
      turnPrep.executedCalls.push({ name: call.name, args: call.arguments })
      // fase 9 (punto 0d): ogni tool che non è "parlare" è lavoro — azzera
      // il conteggio dei messaggi consecutivi senza lavoro in mezzo
      if (isWorkTool(call.name)) st.sendsSinceWork = 0

      // fase 12 (punto 3): nel FIGLIO i tool esclusi non compaiono nella
      // lista, ma se il modello li chiama lo stesso il rifiuto dice PERCHÉ
      if (opts.subagent) {
        const denyReason = subagentToolDenyReason(call.name)
        if (denyReason) {
          const refused = `not available to subagents: ${denyReason}`
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
            continue
        }
      }

      // fase velocità (verifica): nei turni di GRUPPO i tool esclusi
      // (fill_credential) non compaiono nella lista; se il modello li chiama
      // lo stesso — direttamente o con use_tool — il rifiuto è qui, per
      // chiamata, come per i figli
      // fase token · nucleo (R8.2): spawn_subagent è escluso dai gruppi per
      // COORDINAZIONE (lì si posta nel gruppo), non per dati sensibili: il
      // suo rifiuto è quello dedicato di sempre
      if (currentMission() && (missionDispatchBlocked(call.name) || missionPrivateTool(call.name))) {
        const refused = missionPrivateTool(call.name)
          ? 'Personal memory and history are unavailable for team missions.'
          : 'Delegate within this mission using post_to_group only.'
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        continue
      }
      if (opts.groupTurn !== undefined && GROUP_EXCLUDED_TOOLS.has(call.name)) {
        const refused = call.name === 'spawn_subagent'
          ? 'In group turns subagents are not launched: there you coordinate with the group (post_to_group).'
          : `not available in group turns: ${call.name} (credentials and sensitive data stay out of groups)`
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        continue
      }

      if (checkingDocument && (call.name !== 'read_document' || input.id !== saved?.id || input.version !== saved?.version)) {
        turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Read only the exact saved version. No other action was executed.'})
        continue
      }

      // ---- fase 3 (§3bis L2/L5): comunicazione e invii esterni, gestiti dal loop ----

      // invio esterno chiamato direttamente: MAI eseguito, diventa una bozza
      // (M1: il classificatore ora riconosce per nome anche i server aggiunti
      // a mano — readOnlyHint true resta sempre fuori)
      if (turnPrep.extSend(call.name)) {
        const draft = appendSend(agentId, call, draftFromExternalCall(call.name, input), emit, { status: 'pending' }, opts.taskId)
        emitNeedsInput(agentId, draft, formatUi(ui(UI.draftAwaiting, { preview: draft.content.slice(0, 80) }), loopUiLanguage()), emit)
        ctx.taskNeedsInput()
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: 'Outbound send not executed: turned into a draft awaiting the user\'s confirmation. For sends use draft_external.'
        })
        continue
      }

      if (call.name === 'message_user') {
        if (reversed || checkReport(String(input.text))) {
          turnPrep.messages.push({role:'tool', toolCallId:call.id, content:'Not sent. Check the direction and the actual outcome. Do not claim a booking without a receipt.' + reminder()})
          continue
        }
        // fase risposta (R2): SOLO progressi — stesse regole di consegna di
        // send_to_user (dedup, tetti, outbox/tetto urgent automatici) più il
        // taglio a 500 caratteri, che il result dichiara
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: ctx.deliverMessageUser(call, typeof input.text === 'string' ? { ...input, text: checkedText(input.text) } : input) })
        continue
      }

      if (call.name === 'send_to_user') {
        // fase 6/7: tetto urgent e outbox dei turni automatici vivono in
        // sendToUser (dentro deliverSend); fase 9 (0b/0c/0d): result col
        // testo consegnato, dedup e tetto degli avanzamenti.
        // fase risposta: resta solo nei turni di GRUPPO (R7)
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: ctx.deliverSend(call, input) })
        continue
      }

      if (call.name === 'draft_external') {
        const channel = input.channel === 'email' || input.channel === 'slack' ? input.channel : 'other'
        // D1 (review fase 3): il via del modello è tenuto SOLO se è un invio
        // esterno secondo il classificatore (M1); to/subject/body entrano in
        // via.args secondo la fieldMap, così la card mostra esattamente ciò
        // che verrà inviato. M1: senza via del modello, la via si compila dai
        // tool del bot se per il canale c'è ESATTAMENTE un invio disponibile
        const viaTool = (input.via as { tool?: unknown } | undefined)?.tool
        const prepared = prepareDraft({
          channel,
          to: String(input.to ?? ''),
          ...(input.subject !== undefined ? { subject: String(input.subject) } : {}),
          body: String(input.body ?? ''),
          via: input.via,
          cfg: turnPrep.externalCfg,
          ...(typeof viaTool === 'string' && viaTool ? { viaAnnotations: permissions.mcpAnnotationsOf(viaTool) } : {}),
          candidates: turnPrep.sendCandidates
        })
        const via = prepared.message.via
        const draftRoute = via?.tool.startsWith('mcp__')
          ? reviewRoute(await import('../../mcp'), via.tool, agentId, agent.parentId ?? undefined)
          : undefined
        const operation = via && draftOperation(via.tool, via.args)
        if (operation && effectRoot && db() && effectState(db(),effectRoot,operation)) {
          turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Delivery already attempted. Check the existing receipt. Do not retry.'})
          continue
        }
        const draft = appendSend(agentId, call, prepared.message, emit, { status: 'pending', requestRoot: effectRoot, revision }, opts.taskId)
        // fase 8 (punto 1): l'auto-review può approvare l'INVIO della bozza
        // con le regole dell'utente ("Continua da solo quando…"); tutto ciò
        // che non convince il revisore resta card come prima
        let autoSend: { ok: true; basis: 'rule' | 'request'; ruleMatched?: string; reason?: string } | { ok: false; error: string } | null = null
        if (via && operation && !prepared.viaRejected && st.autoApprovals < AUTO_REVIEW_MAX_PER_TURN) {
          const action: AutoReviewAction = {
            tool: 'draft_external',
            draft: {
              channel: prepared.message.channel, to: prepared.message.to,
              ...(prepared.message.subject !== undefined ? { subject: prepared.message.subject } : {}),
              body: prepared.message.body
            },
            neverAuto: false, untrustedTurn: ctx.untrustedTurn,
            ...(st.contaminated ? { contaminated: true } : {}),
            ownerWords: ctx.ownerWords, botBrief: ctx.botBrief
          }
          const review = await turnPrep.review(action, turnPrep.userLang)
          if (review) {
            const decision = autoReviewDecision(review.cfg, action, review.outcome, st.autoApprovals)
            if (decision.autoAllow) {
              // come il click su Invia: il gate resta in mezzo (una regola
              // blocked nega comunque l'invio)
              const verdict = await permissions.check(via.tool, via.args, agentId)
              if (verdict.kind === 'deny') {
                autoSend = { ok: false, error: 'send blocked by permissions' }
              } else if (ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length) {
                autoSend = { ok: false, error: 'Request changed' }
              } else if (draftRoute && !draftRoute(via.tool)) {
                autoSend = { ok: false, error: 'MCP connection changed before dispatch. Do not retry.' }
              } else {
                assertAttempt()
                const store = db()
                const original = JSON.stringify(draft.meta)
                let reserved = false
                const reserve = () => {
                  assertAttempt()
                  if (reserved || ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length) return false
                  if (store && !claimDraft(store, draft.id, agentId, original, draft.meta ?? {},
                    { root: effectRoot, operation, basis: decision.basis })) return false
                  reserved = true
                  st.autoApprovals++
                  return true
                }
                const reserveDraft = draftRoute && store ? () => {
                  if (!reserve()) throw Error('Draft changed before dispatch')
                } : undefined
                if (!reserveDraft && !reserve()) {
                  turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Draft changed or already attempted. Check existing status. Do not retry.'})
                  continue
                }
                try {
                  const { output, meta: result } = await executeTool(agentId, via.tool, via.args, {
                    turnInitiator: opts.initiator, draftRoute, reserveDraft
                  })
                  if (!reserved || result.error || result.needsReconnect) throw Error('Delivery unverified')
                  const details = {
                    autoBasis: decision.basis,
                    ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}),
                    ...(decision.reason ? { reason: decision.reason } : {}),
                    sendResult: redactComposioSecrets(output.slice(0, 2048))
                  }
                  if (store) completeAutomaticDraft(store, draft.id, agentId, draft.meta ?? {}, operation, details)
                  else updateEntryMeta(draft.id, { ...draft.meta, ...details, status: 'sent', autoApproved: true })
                  autoSend = { ok: true, basis: decision.basis, ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}), ...(decision.reason ? { reason: decision.reason } : {}) }
                } catch {
                  assertAttempt()
                  if (!reserved) {
                    autoSend = { ok: false, error: 'Not dispatched. Check the draft and connection. Do not retry.' }
                  } else {
                    if (!store) updateEntryMeta(draft.id, { ...draft.meta, status: 'error', dispatchPending: true })
                    autoSend = { ok: false, error: 'Delivery unverified. Do not retry.' }
                  }
                }
                // A disconnected subscriber cannot reverse a committed delivery.
                try {
                  const updated = getEntries(agentId, draft.id - 1).find(e => e.id === draft.id)
                  if (updated) emit({ type: 'entries', agentId, entries: [updated] })
                } catch { /* The transcript is authoritative on reconnect. */ }
                }
              }
            }
          }
        if (!autoSend?.ok && !ctx.controller.signal.aborted && getEntries(agentId,draft.id-1).find(e=>e.id===draft.id)?.meta?.status==='pending') {
          // niente invio automatico (o fallito): la bozza aspetta l'utente
            emitNeedsInput(agentId, draft, formatUi(ui(UI.draftAwaiting, { preview: draft.content.slice(0, 80) }), loopUiLanguage()), emit)
          ctx.taskNeedsInput()
        }
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
            content: prepared.viaRejected
              ? `text-only draft created: "via" discarded because ${prepared.viaRejected} is not an external-send tool (no send channel connected).`
            : autoSend?.ok
                ? `draft SENT automatically under the user's auto-review ${autoSend.basis === 'rule' ? `rule "${autoSend.ruleMatched}"` : 'judgment on the request'}: outcome reported in chat.`
              : autoSend && !autoSend.ok
                ? `automatic send of the draft failed (${autoSend.error}). Check status before continuing.`
                : prepared.viaAuto && prepared.message.via
                  ? `draft created with via ${prepared.message.via.tool} (chosen automatically: it is the only send tool for this channel); it will be sent only if the user clicks Send.`
                  : prepared.message.sendHint === 'pick'
                    ? `text-only draft created: more than one send tool exists for this channel, choose one in via.tool (candidates: ${prepared.sendCandidates?.join(', ')}).`
                    : prepared.message.sendHint === 'missing-required'
                      ? `text-only draft created: the only send tool for this channel (${prepared.sendCandidates?.join(', ')}) requires arguments that the draft fields cannot fill; call it directly or fill via.args yourself.`
                      : 'draft created and shown to the user: it will be sent only if the user clicks Send'
        })
        continue
      }

      if (call.name === 'update_task' && opts.taskId !== undefined && work && Number(input.id)===opts.taskId &&
          input.status==='done' && (reversed || pendingAction(String(input.summary ?? '')) ||
            (sawBrowser && goal && operationalClaim(String(input.summary ?? ''))))) {
        turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Task remains open. Correct the mismatch or report the blocker. An intended action is not a verified outcome.'+reminder()})
        continue
      }
      if (call.name === 'ask_user') {
        if (checkReport(String(input.prompt))) {
          turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Do not present unsupported availability, prices or outcomes in a question. Report the missing evidence.'})
          continue
        }
        if (reversed && goal && /direzione|tratta|partenza|arrivo|direction|route|destination|origin/i.test(String(input.prompt))) {
          turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'The owner already specified this. Go back and correct the search. No new permission.'+reminder()})
          continue
        }
        if (signup && (unsupportedAccountClaim(String(input.prompt), formState) || (submitted && formState !== 'conflict' && recoveryAction.test(JSON.stringify(input))))) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: formAdvice[formState] + ' Do not present an unsupported assumption in a question.' })
          continue
        }
        const options = normalizeOptions(input.options)
        const message: SendMessagePayload = {
          type: 'widget', prompt: String(input.prompt ?? ''), options,
          ...(input.helpText !== undefined ? { helpText: String(input.helpText) } : {}),
          ...(input.multiSelect ? { multiSelect: true } : {}),
          // BC3 (fase beta.4 — correzioni): nel turno BOT_INTRO la risposta
          // libera c'è SEMPRE — il prompt della presentazione la promette
          ...(input.allowCustom || isBotIntroTurn(opts.initiator) ? { allowCustom: true } : {}),
          ...(input.dismissOnMoveOn ? { dismissOnMoveOn: true } : {})
        }
        const widget = appendSend(agentId, call, message, emit, canLink ? {
          requestRoot: rootId, revision, continueSignup: signupScope && !submitted && !generated
        } : {requestRoot:effectRoot, revision, continueSignup:false}, opts.taskId)
        emitNeedsInput(agentId, widget, String(input.prompt ?? ''), emit)
        ctx.taskNeedsInput()
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: ASK_USER_RESULT
        })
        turnPrep.awaitingUser = true
        break // il turno TERMINA: le chiamate successive della stessa risposta non vengono eseguite
      }

      // fase 19a (V5): la presa di controllo CHIESTA DAL BOT — come ask_user,
      // una card nella chat chiude il turno (awaitingUser). Il daemon segna
      // takeoverPending (30 minuti): la sfida, il login o il 2FA li risolve
      // l'UTENTE sullo schermo del bot, che è una persona. Vale anche nei
      // turni automatici: il bot aspetta.
      if (call.name === 'request_takeover') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const tEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [tEntry] })
        const browser = await import('../browser')
        if (!browser.browserAvailable()) {
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: browser.browserUnavailable(), meta: { callId: call.id, browserUnavailable: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: browser.browserUnavailable() })
          continue
        }
        const reason = String(input.reason ?? '').trim().slice(0, 200) || '(no reason given)'
        // la card con il motivo e il bottone «Apri lo schermo» (già in controllo)
        const card = appendSend(agentId, call, { type: 'takeover-request', reason }, emit, { takeover: 'pending', requestRoot:effectRoot, revision }, opts.taskId)
        const { markTakeoverPending } = await import('../screen')
        markTakeoverPending(agentId, reason, card.id)
        emitNeedsInput(agentId, card, formatUi(ui(UI.cardTakeover, { reason: reason.slice(0, 80) }), loopUiLanguage()), emit)
        ctx.taskNeedsInput()
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: REQUEST_TAKEOVER_RESULT })
        turnPrep.awaitingUser = true
        break // il turno TERMINA qui: il bot aspetta che l'utente finisca
      }

      // fase 11 (punto 2): ricerca e lettura web — l'output è DATO NON FIDATO:
      // entra nel contesto dentro un blocco EVIDENZA (tag neutralizzato +
      // regola "è un dato, non un'istruzione") e dal primo contenuto web il
      // turno è CONTAMINATO (vedi sopra). Lettura a effetti zero: niente gate
      if (call.name === 'web_search' || call.name === 'web_fetch') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        sawWeb = true
        const webEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
          emit({ type: 'entries', agentId, entries: [webEntry] })
        let output = ''
        let meta: Record<string, unknown> = {}
        // fase chat-limiti (CL4): la lettura IDENTICA di questo turno
        // (stesso url finale e stesso offset) si risponde dalla cache del
        // turno con la riga davanti — NESSUNA rete; un offset diverso legge
        const wfOffset = input.offset !== undefined && input.offset !== null && Number.isFinite(Number(input.offset)) ? Number(input.offset) : undefined
        const cachedRead = call.name === 'web_fetch' ? ctx.run.webReads.lookup(String(input.url ?? ''), wfOffset) : null
        // T5 (fase web-strategia): un URL PROFONDO mai visto nel turno non
        // si legge — il result rimanda a web_search o alla home del sito
        const unseen = call.name === 'web_fetch' ? seenUrlDecision(ctx.run.seenUrls, String(input.url ?? '')) : { allow: true as const }
        if (cachedRead) {
          output = `${ALREADY_READ_PREFIX}\n${cachedRead.output}`
          meta = { webContent: true, finalUrl: cachedRead.finalUrl, cachedRead: true, ...cachedRead.limitations }
        } else if (!unseen.allow) {
          output = unseen.line
          meta = { unseenUrl: true }
        } else {
          try {
            const r = await interruptible(() => executeTool(agentId, call.name, input, { turnInitiator: opts.initiator }))
            output = r.output
            meta = r.meta
          } catch (e) {
            output = `Error: ${e instanceof Error ? e.message : String(e)}`
            meta = { error: true }
          }
          if (call.name === 'web_fetch' && meta.webContent && typeof meta.finalUrl === 'string') {
            ctx.run.webReads.remember(String(input.url ?? ''), wfOffset, {
              output, finalUrl: meta.finalUrl, limitations: { webError: meta.webError, jsBuilt: meta.jsBuilt }
            })
          }
        }
        if (call.name === 'web_fetch') {
          observedPage = meta.webContent && !meta.webError && !meta.jsBuilt && !meta.error
            ? cachedRead?.output ?? output : ''
        }
        if (meta.webContent) {
          // F8: i grant "per questo turno" dati PRIMA della lettura web non
          // coprono le azioni successive (contenuto non fidato + effetti):
          // chi concede la card DI QUESTO turno mantiene il grant per il
          // resto del turno, come oggi. L'epoca revoca anche i grant ancora
          // in fase di registrazione (analisi shell async).
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
        }
        // fase chat-limiti (CL3): gli url di immagine emersi da CL2 nel
        // testo della pagina si registrano per il turno: show_images può
        // mostrare SOLO questi (url → pagina finale dove sono apparsi)
        if (call.name === 'web_fetch' && typeof meta.finalUrl === 'string') {
          for (const u of imageUrlsInMarkdown(output)) ctx.run.turnImages.set(u, String(meta.finalUrl))
        }
        const unread = meta.jsBuilt ? '\n' + await unreadPageNote() : ''
        const evidence = call.name === 'web_search'
          ? formatWebSearchEvidence(String(input.query ?? ''), output)
          // G3: url= è l'URL FINALE della lettura (meta.finalUrl, redirect
          // compresi); l'URL di partenza, se diverso, va in richiesto=
          : formatWebFetchEvidence(String(meta.finalUrl ?? input.url ?? ''), output, String(input.url ?? '')) + unread
        // fase token · pari (R9.2, caso 19): RESULT_ACTIVATES vale ANCHE qui —
        // questo ramo chiude il giro prima del blocco generico, e la voce
        // web_fetch → browser (il suggerimento della pagina JS nomina
        // browser_open) non scattava mai: i tool del browser entrano in coda
        // dal passo dopo, come per run-command → tasks
        let webActivated: string[] = []
        const webCandidates = RESULT_ACTIVATES[call.name]
        if (webCandidates) {
          webActivated = groupsNamedInResult(output + unread, turnPrep.turnCatalog).filter((g) => webCandidates.includes(g))
          if (webActivated.length) turnPrep.activateInTurn(webActivated)
        }
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system',
          content: keepEnds(evidence, TOOL_RESULT_MAX_CHARS),
          meta: { callId: call.id, ...meta, webEvidence: true, ...(webActivated.length ? { activatedGroups: webActivated } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(evidence, TOOL_RESULT_MAX_CHARS) })
        continue
      }

      // fase chat-limiti (CL3): le foto di una pagina IN CHAT. È una
      // LETTURA a effetti zero (stessa categoria di web_fetch: nessun gate,
      // NESSUNA card per immagine); il bot scarica con le guardie di
      // web_fetch e la chat carica da homun://, mai dal sito. Solo url di
      // immagini visti in un web_fetch DI QUESTO TURNO: un url inventato o
      // di altro turno è rifiutato in PAROLE, senza rete.
      if (call.name === 'show_images') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const siEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'show_images',
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [siEntry] })
        const parsed = parseShowImagesInput(input, ctx.run.turnImages)
        if (!parsed.ok) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: parsed.error })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: parsed.error, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
          }
          const images: ChatGalleryImage[] = []
        const failed: string[] = []
        for (const u of parsed.urls) {
          const dl = await downloadShowImage(u)
            if (!dl.ok) {
            failed.push(`${u}: ${dl.error}`)
            continue
          }
          await saveShowImage(dataDir(), dl)
            let domain = ''
          try { domain = new URL(u).hostname } catch { domain = '' }
          images.push({ file: dl.file, mime: dl.mime, domain, pageUrl: ctx.run.turnImages.get(u) ?? '' })
          }
          // SV8 (fase schermo-vivo): i path sono file immagine nel COMPUTER
        // DEL BOT (home o /workspace): risolti come gli altri strumenti dei
        // file, letti DAL BOX (mai file del Mac), tipo dai BYTE, stesso
        // tetto per file del download, stessa galleria in chat
        for (const p of parsed.paths) {
          const resolved = await resolveBoxPath(agentId, p)
          if (!resolved.ok) {
            failed.push(`${p}: ${resolved.error}`)
            continue
            }
            const bytes = await readBoxBytesRel(resolved.rel)
            if (!bytes) {
              failed.push(`${p}: file not found in the bot's computer.`)
            continue
            }
            if (bytes.length > SHOW_IMAGE_MAX_BYTES) {
            failed.push(`${p}: image too big: the limit is 8 MB.`)
            continue
          }
          const mime = sniffImageMime(bytes)
          if (!mime) {
            failed.push(`${p}: not an image (checked the file bytes: only png, jpeg, gif and webp).`)
            continue
          }
          const file = showImageFileOf(bytes, mime)
          await saveShowImage(dataDir(), { file, bytes })
          images.push({ file, mime, domain: '', pageUrl: '' })
        }
        const fromWhere = images.some((i) => i.domain) && images.some((i) => !i.domain)
          ? 'the page you read and your computer'
          : images[0]?.domain || 'your computer'
        const shownText = images.length
          ? `Shown in chat: ${images.length} image${images.length === 1 ? '' : 's'} from ${fromWhere} (gallery card under your reply).${failed.length ? ` NOT shown: ${failed.join(' | ')}` : ''}`
          : `No image shown: ${failed.join(' | ')}`
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system', content: shownText,
          meta: { callId: call.id, shownImages: images.length, ...(failed.length ? { error: true } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: shownText })
        if (images.length) {
          appendSend(agentId, call, { type: 'images', images, ...(parsed.caption ? { caption: parsed.caption } : {}) }, emit, {}, opts.taskId)
        }
        continue
      }

      // fase 11b (punto 2): il BROWSER del bot — il gradino dopo la ricerca e
      // la lettura web. Intercettato perché il confine sta qui: URL validato
      // (checkUrl in callBrowserTool), classificazione PURA del rischio delle
      // azioni con effetti (refInfo dall'ULTIMO SNAPSHOT ricevuto, mai da ciò
      // che il modello dice dell'elemento), blocco evidenza + contaminazione
      // per tutto ciò che è contenuto di pagina
      if (call.name.startsWith('browser_')) {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const bEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [bEntry] })
        const browser = await import('../browser')
        const guard = await import('../browser-guard')
        const pushResult = (content: string, meta: Record<string, unknown> = {}): void => {
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: keepEnds(content, TOOL_RESULT_MAX_CHARS), meta: { callId: call.id, ...meta } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(content, TOOL_RESULT_MAX_CHARS) })
        }
        if (!browser.browserAvailable()) {
          pushResult(browser.browserUnavailable(), { browserUnavailable: true })
          continue
        }
        // T5 (fase web-strategia): un indirizzo PROFONDO mai visto nel
        // turno non si apre — il result rimanda a web_search o alla home;
        // non chiede niente all'utente, rimette il bot sulla strada giusta
        if (call.name === 'browser_open') {
          const unseen = seenUrlDecision(ctx.run.seenUrls, String(input.url ?? ''))
          if (!unseen.allow) {
            pushResult(unseen.line, { unseenUrl: true })
            continue
          }
        }
        if (permissions.actionBlocked(call.name, input)) {
          pushResult('Browser action blocked by permission rules.', { browserDeny: true })
          continue
        }
        if (SERIES_ACTIONS.has(call.name)) {
          if (seriesStopped) {
            pushResult('Not run. An earlier action of this message did not go as planned or changed the page. Continue from the last page you received.', { browserDeny: true, seriesStopped: true })
            continue
          }
          // Cleared below, only by an action that went as planned
          seriesStopped = true
        }
        const wrapper = String(input.ref ?? '')
        // A field hidden behind its label is opened first, as a person does. The click is judged like
        // any other, words under the label included, and the field then goes through every check below.
        const isLabel = call.name === 'browser_type' && /^(generic|group|label)$/.test(browser.refInfoOf(agentId, wrapper)?.role ?? '')
        const shown = isLabel ? browser.lastSnapshotOf(agentId) ?? '' : ''
        if (isLabel && !needsObservation && hidesField(shown, wrapper)) {
          const words = wordsUnder(shown, wrapper)
          const click = { ref: wrapper }
          const commits = (name: string): boolean => signupLabel.test(name) || optionalPurpose.test(name) ||
            guard.browserActionRisk('browser_click', click, { role: 'button', name, text: '' }).kind !== 'free'
          if (permissions.actionBlocked('browser_click', click) || ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length ||
              signup || !!registration || attemptedRegistration || !words || words.some(commits) || commits(words.join(' ')) ||
              guard.browserActionRisk('browser_click', click, browser.refInfoOf(agentId, wrapper)).kind !== 'free') {
            pushResult('Not typed. This field opens only when its label is clicked: click it first, then type into the ref of the field.', { browserDeny: true })
            continue
          }
          const before = browser.lastUrlOf(agentId)
          const opened = await browser.callBrowserTool(agentId, 'browser_click', click).catch(() => null)
          const fine = !!opened?.meta.browserPage && !opened.meta.browserError && !opened.meta.actionFailed && !opened.meta.challenge
          // The page may have changed: grants given for this turn before reading it no longer hold
          if (!st.contaminated) {
            for (const tk of [...ctx.run.turnAllows]) if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
          if (!fine || browser.lastUrlOf(agentId) !== before || !nestedField(browser.lastSnapshotOf(agentId) ?? '', wrapper)) {
            pushResult(opened ? 'Not typed. Read what the click opened and use the ref of the field.\n' + formatWebBrowserEvidence(String(opened.meta.url ?? ''), opened.output) : 'Not typed. Get a fresh browser_snapshot before retrying.',
              { ...opened?.meta, webEvidence: true, actionFailed: true })
            continue
          }
        }
        const child = isLabel ? nestedField(browser.lastSnapshotOf(agentId) ?? '', wrapper) : undefined
        if (child) {
          input = {...input,ref:child}
          if (permissions.actionBlocked(call.name,input)) {
            pushResult('Browser action blocked by permission rules.', {browserDeny:true})
            continue
          }
        }
        const ref = browser.refInfoOf(agentId, String(input.ref ?? ''))
        sawBrowser = true
        if (goal && ref && (call.name === 'browser_type' || call.name === 'browser_select') &&
            (Array.isArray(input.values) ? input.values : [input.text]).some(value => wrongField(goal!, ref.name || ref.text || '', String(value ?? '')))) {
          pushResult('Not entered. This value belongs in the opposite field.' + reminder(), { wrongField: true })
          continue
        }
        if (reversed && (call.name === 'browser_press_key' || (call.name === 'browser_click' &&
            !/^(?:back|change search|edit search|new search|modify search|indietro|modifica ricerca|nuova ricerca|inverti)\b/i.test(ref?.name ?? '')))) {
          pushResult('Wrong direction. Go back or reopen the search page before selecting.' + reminder(), { wrongDirection: true })
          continue
        }
        if (call.name === 'browser_type' && input.submit === true && ref &&
            (ref.role === 'combobox' || await browser.autocompleteField(agentId, String(input.ref)))) {
          input = { ...input, submit: false }
        }
        let risk = guard.browserActionRisk(call.name, input, ref)
        if (needsObservation && call.name !== 'browser_snapshot') {
          pushResult('Control returned. Read a fresh browser_snapshot before acting. Discard old references.', {browserDeny:true})
          continue
        }
        // A scoped read cannot confirm a handover or a submission. Do not silently
        // widen it or let it clear the requirement for a fresh observation.
        if (call.name === 'browser_snapshot' && (needsObservation || submitted || submissionOrigin) &&
            (input.query !== undefined || input.ref !== undefined || input.depth !== undefined)) {
          pushResult('Verification requires a fresh browser_snapshot without query, ref or depth. Do not repeat the action.', { browserDeny: true })
          continue
        }
        if (risk.kind === 'refresh' || (risk.kind === 'ask' && risk.ask.kind === 'enter' &&
            await browser.autocompleteFocused(agentId))) {
          // A stale target or an open picker is not an approval question.
          // Refresh without replaying the action, even with a standing grant.
          if (permissions.actionBlocked('browser_snapshot', {})) {
            pushResult('Read access blocked. Action not executed.', { browserDeny: true })
            continue
          }
          observedPage = ''
          dates = new CalendarContext()
          const fresh = await browser.callBrowserTool(agentId, 'browser_snapshot', {}).catch(() => null)
          if (!fresh?.meta.browserPage || fresh.meta.browserError || fresh.meta.webError || fresh.meta.error) {
            pushResult('Action not executed. Get a fresh browser_snapshot before retrying.', { browserError: true })
            continue
          }
          if (!st.contaminated) {
            for (const tk of [...ctx.run.turnAllows]) if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
          const note = risk.kind === 'ask'
            ? 'Enter not sent. Select the matching option by its current browser_click ref, then verify the field.'
            : 'Missing reference. No action executed. Choose the correct new ref from the refreshed page.'
          pushResult(note + '\n' + formatWebBrowserEvidence(String(fresh.meta.url ?? ''), fresh.output),
            { ...fresh.meta, webEvidence: true, refreshed: true })
          continue
        }
        const page = browser.lastUrlOf(agentId) ?? ''
        if (registration && (call.name === 'browser_open' || page !== registration.page)) registration = undefined
        if (!registration) { sentForm = undefined; correction = undefined }
        const label = (ref?.name || ref?.text || '').trim()
        const resend = !!correction && call.name === 'browser_click' && correction.page === page && correction.label === label
        if (resend && !correction!.edited) {
          pushResult('The site refused this form. Correct the field it reports before submitting again.', { browserDeny: true, duplicateSubmit: true })
          continue
        }
        let picker = false
        // Closing a passenger or guest counter changes only the page. It is a plain click
        // in every permission mode: the page proves it, never the word on the button.
        if (direct && !signup && !submitted && !ctx.untrustedTurn && call.name === 'browser_click' && risk.kind === 'ask' &&
            risk.ask.kind === 'commit' && ref?.role === 'button' && /^(conferma|confirm|apply|applica|done|fine)$/i.test(label) &&
            (!ref.text || ref.text.trim() === label) && Object.keys(input).every(k => k === 'ref' || k === 'element') &&
            await browser.localPicker(agentId, String(input.ref), page) && !midTurnDeliveries.get(agentId)?.length) {
          picker = true
          risk = { kind: 'free' }
        }
        let searchFacts: string[] | null = null
        // Once per page: the form as it stands beside the request, before the search leaves with a default in it
        const place = page.replace(/\?[^#]*/g, '')
        if (work && !signup && !submitted && !registration && call.name === 'browser_click' && risk.kind === 'free' && !picker && ref?.role === 'button' &&
            startsSearch(label) && !permissions.actionBlocked('browser_snapshot', {})) {
          const facts = await browser.searchForm(agentId, String(input.ref), page)
          searchFacts = facts
          const set = facts && requestedTime !== undefined ? otherTime(facts, requestedTime) : undefined
          const shown = comparedForms.get(place) ?? 0
          // A time still wrong is a fact, not a judgment: say it once more, then let the search go
          if (facts && shown < (set ? 2 : 1)) {
            comparedForms.set(place, shown + 1)
            const now = await browser.callBrowserTool(agentId, 'browser_snapshot', {}).catch(() => null)
            if (now?.meta.browserPage && !now.meta.browserError && !now.meta.error && !now.meta.challenge && !ctx.controller.signal.aborted) {
              if (!st.contaminated) {
                for (const tk of [...ctx.run.turnAllows]) if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
                ctx.run.turnGrantEpoch++
              }
              st.contaminated = true
              observedPage = browser.lastSnapshotOf(agentId) ?? now.output
              pushResult(compareForm(target, set ? { set, asked: clockLabel(requestedTime!) } : undefined) + '\n' + formatWebBrowserEvidence(String(now.meta.url ?? ''), 'The form holds now:\n' + facts.map(f => '- ' + f).join('\n') + '\n---\n' + now.output), { ...now.meta, webEvidence: true, formCompared: true })
              continue
            }
          }
        }
        const isSignup = signupLabel.test(label)
        const inspectConsent = isSignup || !!registration || attemptedRegistration
        const sendKey = risk.kind === 'ask' && (risk.ask.kind === 'enter' || risk.ask.kind === 'submit')
        const registrationClick = call.name === 'browser_click' && isSignup && !!ref && ref.role !== 'link'
        if ((passwordRefused || (attemptedRegistration && !registration)) && registrationClick) {
          pushResult('Vault fill was not confirmed. Do not submit or retry a denied request.', { browserDeny: true })
          continue
        }
        if (submitted && (registrationClick || sendKey || (call.name === 'browser_click' && risk.kind === 'ask' && risk.ask.kind === 'commit'))) {
          pushResult('Submission already attempted. Do not retry via another control. Inspect the outcome and report what is missing.', { browserDeny: true, duplicateSubmit: true })
          continue
        }
        if (signupScope && call.name === 'browser_click' && recoveryAction.test(label)) {
          pushResult('The request is for a new account. Do not start password recovery without a separate user request.', { browserDeny: true })
          continue
        }
        if ((signupScope || attemptedRegistration) && sendKey) {
          pushResult('Use the explicit registration button so the account and consent choices can be checked.', { browserDeny: true })
          continue
        }
        let verifiedClick = false
        let formSubmit = false
        const isChoice = /^(checkbox|switch|radio)$/.test(ref?.role ?? '')
        if (call.name === 'browser_click' && ref && risk.kind !== 'deny' && risk.kind !== 'error' &&
            (inspectConsent || optionalPurpose.test(label) || isChoice)) {
          const check = await browser.inspectSignup(agentId, String(input.ref), page)
          if (check === 'closed') {
            pushResult('The menu is closed, so this option can no longer be chosen. Type in its field again and choose the new option before moving to another field.', { error: true })
            continue
          }
          formSubmit = registrationClick && check !== 'open' && (attemptedRegistration || check === 'free' || !!registration)
          if (submitted && check === 'free') {
            pushResult('Registration already attempted. Inspect the result without sending again.', { browserDeny: true, duplicateSubmit: true })
            continue
          }
          if (check === 'optional' || (optionalPurpose.test(label) && check !== 'uncheck')) {
            pushResult('Optional marketing, profiling or newsletter consent is not part of registration. Leave it off. If preselected, clear it first. If mandatory, stop and explain.', { browserDeny: true })
            continue
          }
          if ((isSignup || check === 'review' || check === 'free' || (check === 'unknown' && (isChoice || inspectConsent))) && risk.kind === 'free') {
            risk = { kind: 'ask', ask: { kind: 'commit', name: label, role: ref.role }, reason: 'Confirm registration' }
          }
          const simple = ![ref.name, ref.text].some(word => word?.trim() && !signupLabel.test(word.trim())) && Object.keys(input).every(k => k === 'ref' || k === 'element')
          if (simple && !squad && ctx.userDelegationTurn && isSignup && check === 'open') {
            verifiedClick = true
          }
          if (simple && !submitted && isSignup && check === 'free' && registration?.page === page &&
              verifiedRequest(call.name, page) && await browser.registrationUsername(agentId, registration.ref, new URL(page).origin).catch(() => null) === registration.username &&
              await browser.inspectSignup(agentId, String(input.ref), page) === 'free' && verifiedRequest(call.name, page)) {
            verifiedClick = true
            formSubmit = true
          }
          if (verifiedClick) risk = { kind: 'free' }
        }
        // Same button, same page, same turn: the person already said yes to this.
        const sending = !!registration && call.name === 'browser_click' && ref?.role === 'button' &&
          (formSubmit || resend || (risk.kind === 'ask' && risk.ask.kind === 'commit'))
        const seenForm = sending ? await browser.inspectRegistrationForm(agentId, page, String(input.ref)) : null
        const covered = resend && correction!.approved && !squad && risk.kind === 'ask' && risk.ask.kind === 'commit' &&
          sameRegistration(correction!.seen, correction!.refused, seenForm)
        let approvedByPerson = covered
        if (covered) risk = { kind: 'free' }
        // fase 12 (0a, correzione J3, giro K1): per browser_type col ref
        // valido e presente nello snapshot il daemon verifica INTERNAMENTE
        // il campo con browser_evaluate (mai esposto al modello). I segnali
        // indipendenti (nome accessibile dello snapshot, campo vero) si
        // combinano in modo CONSERVATIVO: il campo vero può AGGIUNGERE un
        // deny (password senza nome, carta nascosta in aria-labelledby),
        // MAI toglierne uno al nome; quando la verifica FALLISCE (errore
        // MCP, result non leggibile) restano le regole dello snapshot e un
        // free diventa ask, mai free
        const askedRef = String(input.ref ?? '')
        if (call.name === 'browser_type' && guard.VALID_REF_RE.test(askedRef) && browser.refInfoOf(agentId, askedRef)) {
          const credential = await browser.fieldIsCredentialRef(agentId, askedRef)
          risk = guard.applyFieldProbe(risk, input, browser.refInfoOf(agentId, askedRef), credential)
        }
        if (risk.kind === 'deny') {
          pushResult(risk.reason, { browserDeny: true })
          continue
        }
        // P1 (fase uso-permessi): la sola lettura non chiede MAI —
        // browser_snapshot con ref scaduto torna l'errore in parole al
        // modello, senza card e senza eseguire niente
        if (risk.kind === 'error') {
          pushResult(risk.reason, { browserError: true, browserRefMissing: true })
          continue
        }
        // A file for a site: read whole before asking, so that what the person allows is what leaves.
        let outgoing: import('../browser-transfer').Outgoing | undefined
        let target0: import('../browser').UploadTarget | null = null
        if (call.name === 'browser_upload' && risk.kind === 'ask' && risk.ask.kind === 'upload') {
          const { prepareUpload } = await import('../browser-transfer')
          const prepared = await prepareUpload(agentId, input.path)
          if (!prepared.ok) {
            pushResult('Not sent. ' + prepared.error, { browserDeny: true })
            continue
          }
          target0 = await browser.uploadTarget(agentId, String(input.ref))
          // The control is clicked to open its picker: one that sends or buys is not a place for a file.
          if (!target0 || (!target0.field && guard.browserActionRisk('browser_click', { ref: input.ref }, ref).kind !== 'free')) {
            pushResult('Not sent. This is not a control that only chooses a file: take a fresh browser_snapshot and use the ref of the file field.', { browserDeny: true })
            continue
          }
          outgoing = { ...prepared.file, mark: target0.mark }
        }
        // Q1/S1 (fase squadra-sicurezza): PRIMA l'insieme FISSO (i pagamenti
        // E le ask di tipo probe/credenziale/campo personale della guardia):
        // se l'azione è dell'insieme fisso la card va all'utente IGNORANDO
        // qualunque grant di missione — il grant si guarda solo DOPO, e solo
        // per le ask non fisse
        const squadBrowserFixed = squad
          ? squadAlwaysAsks(call.name, input, { browserAsk: risk.kind === 'ask' && risk.ask ? { kind: risk.ask.kind, name: risk.ask.name } : null })
          : false
        // S2 (fase squadra-sicurezza): nei turni di squadra CONTAMINATI con
        // box_review l'INSERIMENTO di testo (browser_type, anche senza
        // submit) e le azioni che inviano un modulo (submit, Invio) NON
        // vanno al revisore: una pagina ostile può far scrivere dati
        // dell'utente (presi dal contesto) in un suo modulo e il revisore
        // non vede la pagina per accorgersene — la card va all'utente.
        // I CLIC non di pagamento restano al revisore, come oggi (tavola 3:
        // «un revisore controlla ogni clic»); nei turni non contaminati
        // nulla cambia
        const squadContaminatedFormAsk =
          st.contaminated &&
          squad?.autonomy === 'box_review' &&
          (call.name === 'browser_type' ||
            (risk.kind === 'ask' && (risk.ask.kind === 'submit' || risk.ask.kind === 'enter')))
        // Q2 (fase squadra): il grant di missione del SITO (8 ore, «Consenti
        // per questa missione» dalla coda) copre quest'azione NON FISSA: si
        // esegue senza chiedere di nuovo. S1: il target porta la SQUADRA
        // (vale SOLO nei turni di quella squadra) e MAI un host vuoto —
        // about:blank/data:/file: non hanno un confine di sito, niente grant.
        // S3 (fase squadra-sicurezza-2): il grant NON scavalca il contagio —
        // nei turni contaminati i tool del browser con effetti (F8:
        // CONTAMINATED_ASK_TOOLS) tornano all'utente, come una regola
        // always_allow di oggi: il grant non può fare di più
        const missionSiteGrantActive = squad !== null &&
          !(st.contaminated && CONTAMINATED_ASK_TOOLS.has(call.name)) && (() => {
            const target = missionGrantTarget(call.name, input, browser.lastUrlOf(agentId))
            if (target === null) return false
            const owner = getAgent(agentId)?.parentId ?? agentId
            // S4: il grant vale solo se chi agisce (il padre per i sottoagenti)
            // è ANCORA membro della squadra
            if (!isGroupMember(squad.id, owner)) return false
            return listGrants().some((g: Grant) => g.tool === call.name && g.target === missionGrantKey(squad.id, target) && (g.agentId == null || g.agentId === owner) && grantActive(g))
          })()
        // S1: l'insieme fisso si valuta PRIMA del grant — se l'azione è fissa
        // la card va all'utente ANCHE con un grant di missione attivo; il
        // grant salta il blocco solo per le ask NON fisse
        if (risk.kind === 'ask' && (outgoing || squadBrowserFixed || squadContaminatedFormAsk || !missionSiteGrantActive)) {
          // auto-review come per le altre ask; nel turno contaminato (dopo
          // una pagina letta lo è SEMPRE) CONTAMINATED_ASK_TOOLS non lascia
          // approvare da sola: la card va all'utente.
          // Fase impostazioni (I4.3): nel modo «Non chiedere» le esclusioni
          // fisse valgono uguale — neverAllow le rispetta
          // Q1 (fase squadra): i PAGAMENTI sono dell'insieme fisso (card,
          // sempre); con box_review gli ALTRI CLIC del browser vanno al
          // revisore ANCHE nei turni contaminati — vede il contesto
          // (untrustedTurn/contaminated nell'<azione>) e se dubita la card
          // va all'utente. L'inserimento di testo e l'invio di un modulo
          // no (S2): la card va all'utente
          const squadBoxReview = squad?.autonomy === 'box_review' && !squadBrowserFixed && !squadContaminatedFormAsk
          let autoAllowed: { basis: 'rule' | 'request'; ruleMatched?: string; reason?: string } | null = null
          const action: AutoReviewAction = {
            tool: call.name, args: input, neverAuto: false, untrustedTurn: ctx.untrustedTurn,
            ...(st.contaminated ? { contaminated: true } : {}),
            ownerWords: ctx.ownerWords, botBrief: ctx.botBrief
          }
          if (outgoing || squadBrowserFixed || squadContaminatedFormAsk ||
              squadAlwaysAsks(call.name, input, { browserAsk: { kind: risk.ask.kind, name: risk.ask.name } })) {
            // insieme fisso o (S2) inserimento/invio di un modulo nel
            // turno contaminato: nessun revisore, la card va all'utente
          } else if (squadBoxReview) {
            const review = await turnPrep.review(action, turnPrep.userLang)
            if (review) {
              const decision = squadBrowserReviewDecision(review.cfg, review.outcome, st.autoApprovals)
              if (decision.autoAllow) {
                autoAllowed = {
                  basis: decision.basis,
                  ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}),
                  ...(decision.reason ? { reason: decision.reason } : {})
                }
                st.autoApprovals++
              }
            }
          } else {
            const neverReason = turnPrep.neverAllow(action)
            if (neverReason !== null) {
              autoAllowed = { basis: 'rule', ruleMatched: '', reason: neverReason }
            } else {
              const review = await turnPrep.review(action, turnPrep.userLang)
              if (review) {
                const decision = autoReviewDecision(review.cfg, action, review.outcome, st.autoApprovals)
                if (decision.autoAllow) {
                  autoAllowed = {
                      basis: decision.basis,
                      ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}),
                    ...(decision.reason ? { reason: decision.reason } : {})
                  }
                  st.autoApprovals++
                }
              }
            }
          }
          // Nobody is there in a routine, and sending from a search box would ask at every run. Typing and pressing the
          // button of the search are free already: said once per turn, then the card is the usual one.
          if (!autoAllowed && source === 'routine' && !squad && !ctx.run.searchHint && step + 1 < MAX_STEPS && risk.ask.kind === 'submit' &&
              call.name === 'browser_type' && isSearchBox(ref, String(input.text ?? ''))) {
            ctx.run.searchHint = true
            pushResult('Not typed: sending from this field needs the approval of the person, and nobody is here now. It is a search box: type the same text without submit, ' +
              'then click the search button next to it. If there is no such button, call it again with submit: the person will be asked.', { notRun: true, searchHint: true })
            continue
          }
          if (autoAllowed) noteAlone(agentId, bEntry.id, call.name, autoAllowed)
          else {
            // la card mostra URL corrente, elemento (ruolo e nome dallo
            // snapshot) e testo da scrivere. Fase 12 (0d): press_key dice il
            // TASTO, non "su ref ?" (il tasto non ha ref).
            // Fase 17c (C2): la card è UN id del catalogo UI (select su
            // bersaglio e motivo), content nella lingua dell'interfaccia
            const url = browser.lastUrlOf(agentId) ?? formatUi(ui(UI.cardNoPageOpen), loopUiLanguage())
            const info = browser.refInfoOf(agentId, String(input.ref ?? ''))
            const mark = await browser.pageMark(agentId, info ? String(input.ref) : undefined)
            // il nome accessibile, o il testo in linea quando manca (generic)
            const elem = info ? `${info.role} "${info.name || info.text}"` : `ref ${String(input.ref ?? '?')}`
            const shown = (value: string): string => markHiddenCharacters(value).slice(0, 200)
            const askUi = outgoing && target0 ? ui(UI.cardBrowserUpload, {
              name: markHiddenCharacters(outgoing.name), size: String(Math.max(1, Math.round(outgoing.size / 1024))), path: markHiddenCharacters(outgoing.path),
              site: target0.site, other: target0.to && target0.to !== target0.site ? 'yes' : 'no', to: target0.to,
              element: shown(info?.name || info?.text || info?.role || '?')
            }) : ui(UI.cardBrowserAsk, {
              tool: call.name,
              target: call.name === 'browser_press_key' ? 'key' : 'element',
              ...(call.name === 'browser_press_key'
                ? { key: String(input.key ?? '?') }
                : { element: elem }),
              url,
              typed: call.name === 'browser_type' ? 'yes' : 'no',
              ...(call.name === 'browser_type' ? { text: String(input.text ?? '').slice(0, 80) } : {}),
              ...(risk.ask ? riskAskValues(risk.ask) : { reasonKind: 'other', reason: risk.reason })
            })
            const approval: Approval = {
              id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now()
            }
            ctx.run.approvals.set(approval.id, () => undefined)
            const approvalEntry = ctx.add({
              agentId, kind: 'approval', role: 'system',
              content: formatUi(askUi, loopUiLanguage()),
              meta: {
                approvalId: approval.id, tool: call.name, input, status: 'pending', ui: askUi, requestRoot:effectRoot, revision,
                // Q1/Q2 (fase squadra): i marcatori per la coda della squadra
                ...(squad ? { squadId: squad.id } : {}),
                ...(squadBrowserFixed || outgoing ? { squadAlwaysAsk: true } : {}),
                // S2: la card dell'inserimento/invio nel turno contaminato
                // dice il perché (la coda la mostra come «contaminato»)
                ...(squadContaminatedFormAsk ? { contaminated: true } : {}),
                  ...(squadBoxReview && !autoAllowed ? { squadReviewerAsk: true } : {}),
                // Q2: il motivo dell'ask (categoria della coda: pagamento,
                // dati tuoi, sito interattivo)
                ...(risk.ask ? { browserAsk: { kind: risk.ask.kind, ...(risk.ask.name ? { name: risk.ask.name } : {}) } } : {}),
                browser: {
                  url,
                  ...(info ? { element: info } : {}),
                  ...(call.name === 'browser_type' ? { text: String(input.text ?? '') } : {})
                },
                keys: [`${call.name} ${call.name === 'browser_press_key' ? String(input.key ?? '?') : elem}`]
              }
            })
            setStatus(agentId, 'paused-for-approval', emit)
            emit({ type: 'entries', agentId, entries: [approvalEntry] })
            emit({ type: 'approval', agentId, approval })
            emitNeedsInput(agentId, approvalEntry, formatUi(askUi, loopUiLanguage()).slice(0, 80), emit)
            ctx.taskNeedsInput()
            // The bytes shown live in this turn only: a request that expires is made again, never resumed.
            const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id, !outgoing)
              ctx.taskWorking()
              if (decision !== 'allow') {
              setStatus(agentId, 'thinking', emit)
              pushResult(
                decision === 'deny' ? 'Browser action cancelled by the user: do not retry it without their ok.' : 'Approval expired or interrupted: browser action not executed.',
                { browserAsk: 'denied' }
              )
              continue
            }
            if (outgoing && ((await browser.uploadTarget(agentId, String(input.ref)))?.mark !== target0?.mark || permissions.actionBlocked(call.name, input))) {
              setStatus(agentId, 'thinking', emit)
              pushResult(PAGE_CHANGED_WHILE_WAITING, { browserError: true, notRun: true })
              continue
            }
            if (Date.now() - approval.createdAt > LATE_ANSWER_MS && (mark === null || mark !== await browser.pageMark(agentId, info ? String(input.ref) : undefined))) {
              setStatus(agentId, 'thinking', emit)
              pushResult(PAGE_CHANGED_WHILE_WAITING, { browserError: true, notRun: true })
              continue
            }
            approvedByPerson = true
            setStatus(agentId, 'thinking', emit)
          }
        }
        let bOutput = ''
        let bMeta: Record<string, unknown> = {}
        try {
          if (picker && (!await browser.localPicker(agentId, String(input.ref), page) ||
              ctx.controller.signal.aborted || midTurnDeliveries.get(agentId)?.length)) {
            pushResult('The picker changed. Inspect the search again.', { browserError: true })
            continue
          }
          if (!verifiedClick && inspectConsent && call.name === 'browser_click' && (risk.kind === 'ask' || covered) && ref &&
              (browser.lastUrlOf(agentId) !== page || await browser.inspectSignup(agentId, String(input.ref), page) === 'optional')) {
            pushResult('The page or consent choices changed. Recheck the form. Do not opt in to optional purposes.', { browserDeny: true })
            continue
          }
          if ((verifiedClick || formSubmit) && (browser.lastUrlOf(agentId) !== page || ctx.controller.signal.aborted || (verifiedClick && formSubmit && !verifiedRequest(call.name, page)))) {
            pushResult('Page changed. Recheck the form before continuing.', { browserError: true })
            continue
          }
          ctx.controller.signal.throwIfAborted()
          assertAttempt()
          if (midTurnDeliveries.get(agentId)?.length) {
            pushResult('Request changed. Inspect the new request before acting.', {browserDeny:true})
            continue
          }
          const submitButton = call.name === 'browser_click' && (covered || (risk.kind === 'ask' && risk.ask.kind === 'commit')) &&
            /^(?:invia|submit|send|registrati|sign up|create account)\b/i.test(label)
          if (formSubmit || sendKey || submitButton) {
            if (effectRoot && db() && !beginEffect(db(),effectRoot,'form')) {
              pushResult('Submission already attempted. Inspect the outcome without retrying.', {browserDeny:true, duplicateSubmit:true})
              continue
            }
            submitted = true
            if (effectRoot && db()) receipt = 'uncertain'
            submissionOrigin = formSubmit && page && /^https?:/.test(page) ? new URL(page).origin : ''
          }
          if (call.name !== 'browser_screenshot') observedPage = ''
          if (sending) {
            sentForm = { page, label, approved: approvedByPerson, seen: seenForm }
            correction = undefined
          } else if (/^browser_(?:type|press_key|select|click)$/.test(call.name) && !/^(?:button|link)$/.test(ref?.role ?? '')) {
            // A form edited after the submission no longer tells how it went.
            sentForm = undefined
            if (correction && (call.name !== 'browser_click' || ref) && call.name !== 'browser_press_key') correction.edited = true
          }
          const r = await browser.callBrowserTool(agentId, call.name, input, outgoing)
          bOutput = r.output
          // Looking something up changes nothing on the site: it is neither an
          // uncertain delivery nor a reason to refuse the next search.
          if (sendKey && call.name === 'browser_type' && !formSubmit && !r.meta?.error && !r.meta?.browserError &&
              searchLanded({ role: ref?.role, name: ref?.name || ref?.text }, String(input.text ?? ''), page, browser.lastUrlOf(agentId))) {
            submitted = false
            if (effectRoot && db()) {
              refuseEffect(db(),effectRoot,'form')
              receipt = effectState(db(),effectRoot,'form')
            }
          }
          bMeta = verifiedClick ? { ...r.meta, signupPolicy: formSubmit ? 'free' : 'open' } : r.meta
          if (work && !signup && page && SERIES_ACTIONS.has(call.name) && !r.meta?.error && !r.meta?.browserError && !r.meta?.actionFailed) {
            // The page that refuses a search says why: that search has not left
            if (call.name === 'browser_click' && ref?.role === 'button' && startsSearch(label)) {
              if (!r.meta?.challenge && !r.output.startsWith('The page reports: ')) {
                searches.sent(page, searchFacts)
              }
            } else if (call.name === 'browser_type' || call.name === 'browser_select') searches.filled(page, browser.lastSnapshotOf(agentId) ?? '')
            searches.moved(page, browser.lastUrlOf(agentId) ?? '')
          }
          // T5: la pagina APERTA è vista (anche l'indirizzo richiesto, prima
          // dei redirect: i suoi link arrivano dal result)
          if (call.name === 'browser_open' && typeof input.url === 'string') noteSeenUrl(ctx.run.seenUrls, input.url)
        } catch (e) {
          bOutput = `Browser error: ${e instanceof Error ? e.message : String(e)}`
          bMeta = { error: true }
        }
        if (ctx.controller.signal.aborted) {
          pushResult('Interrupted by the user. Verify any in-flight action before retrying.', {error:true, interrupted:true,
            ...(formSubmit ? {submittedFor:rootId,submissionOrigin}: {})})
          break
        }
        if (formSubmit && submitted) bMeta = { ...bMeta, submittedFor: rootId, submissionOrigin }
        const transportDown=failures.observe(bMeta.error || bMeta.browserRestarted ? bOutput : '',
          !!bMeta.browserPage && !bMeta.browserError && !bMeta.error)
        if (transportDown) {
          pushResult('Browser transport unavailable. Stop retrying, including other URLs.', {...bMeta,error:true,browserOffline:true})
          if (ctx.privateHumanTurn && !opts.taskId && !squad) {
            const msg=formatUi(ui(UI.browserStopped),loopUiLanguage())
            const notice=ctx.add({agentId,kind:'thinking',role:'assistant',content:msg})
            ctx.deliverFinalText(msg,notice)
            turnPrep.finished=true
            return
          }
          turnPrep.turnTools=[]
          break
        }
        if (submissionOrigin && (formSubmit || call.name === 'browser_wait' || call.name === 'browser_snapshot')) {
          formState = await browser.inspectFormState(agentId, submissionOrigin)
          if (formState === 'registered' && effectRoot && db()) confirmEffect(db(),effectRoot,'form')
          bMeta.formState = formState
          bOutput = 'Submission attempted. Page check: ' + formState + '. ' + formAdvice[formState] + '\n' + bOutput
        }
        if (sentForm && !bMeta.error && (call.name === 'browser_click' || call.name === 'browser_wait' || call.name === 'browser_snapshot')) {
          const outcome = submissionOrigin ? formState : await browser.inspectFormState(agentId, new URL(sentForm.page).origin)
          const refused = (outcome === 'error' || outcome === 'invalid') && formRetries < 2 && browser.lastUrlOf(agentId) === sentForm.page
            ? await browser.inspectRegistrationForm(agentId, sentForm.page) : null
          if (refused && refusedForm(sentForm.seen, refused)) {
            formRetries++
            correction = { ...sentForm, refused, edited: false, password: refused.password }
            sentForm = undefined
            submitted = false
            if (effectRoot && db()) {
              refuseEffect(db(),effectRoot,'form')
              receipt = effectState(db(),effectRoot,'form')
            }
            bOutput = 'The site refused the form. Correct only what it reports, then submit once more. If the password was refused or cleared, call fill_credential id=new again.\n' + bOutput
          } else if (outcome === 'conflict' || outcome === 'registered' || outcome === 'verify-email' || outcome === 'challenge') sentForm = undefined
        }
        if (call.name === 'browser_screenshot' && typeof bMeta.screenshot === 'string') {
          screenPath = bMeta.screenshot
          bOutput = 'For visual inspection use computer_observe if available. Do not read PNG bytes with file or shell tools. show_images displays files to the user only.\n' + bOutput
        }
        if (bMeta.browserPage && !bMeta.browserError) {
          if (call.name === 'browser_snapshot' && !bMeta.error) needsObservation = false
          // contenuto di pagina → blocco evidenza col tag neutralizzato e
          // CONTAMINAZIONE del turno (come web_fetch): il dato non fidato
          // non sblocca da solo le azioni con effetti
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
          if (requestedTime !== undefined && bMeta.snapshotTruncated && !bMeta.challenge && !bMeta.browserError) {
            const excerpt = timeExcerpt(browser.lastSnapshotOf(agentId) ?? '', requestedTime)
            if (excerpt) bOutput = 'Time matches from this page (verify the date, exact option and price before recommending):\n' + excerpt + '\n---\n' + bOutput
          }
          observedPage = browser.lastSnapshotOf(agentId) ?? bOutput
          if (calendar && !bMeta.challenge) {
            const selected=dates.observe(String(bMeta.url || browser.lastUrlOf(agentId) || ''),observedPage)
            if (selected) {
              observedPage=selected+'\n'+observedPage
              bOutput=selected+'\n'+bOutput
            }
          }
          if (!bMeta.challenge) shownPages.add(observedPage)
          const other = calendar && !bMeta.challenge ? anotherDay(calendar.label, observedPage) : undefined
          if (other) bOutput = 'Date check: this page also states ' + other + ', not the requested day. Options may belong to that day, often because the search time was left at the current hour. Set date and time in the search before using them.\n' + bOutput
          if (goal) {
            const snapshot = observedPage
            if (reversedResults(goal, snapshot)) reversed = true
            else if (call.name === 'browser_open' || call.name === 'browser_back' ||
                     reversedResults({from:goal.to,to:goal.from}, snapshot)) reversed = false
            bOutput = (reversed ? 'MISMATCH: results in reverse order. Correct the search before continuing.' :
              'Check field labels and results.') + reminder() + '\n' + bOutput
          }
          // Said once, where it helps: a page with several fields to fill
          if (!seriesHinted && !bMeta.challenge && (observedPage.match(/^\s*- (?:textbox|searchbox|combobox|spinbutton|checkbox|radio)\b.*\[ref=/gm)?.length ?? 0) >= 2) {
            seriesHinted = true
            bOutput = SERIES_HINT + '\n' + bOutput
          }
          if (call.name === 'browser_open') {
            if (openedPage) bOutput = 'This page took the place of the one opened before, whose refs no longer work. Finish on one site, note what you found, then open the next.\n' + bOutput
            openedPage = true
          }
          const observation = work && ['browser_snapshot','browser_wait'].includes(call.name) && !bMeta.webError &&
            !bMeta.challenge && !bMeta.selection && !bMeta.formState && !bMeta.loginForm && !submitted
          const asPlanned = SERIES_ACTIONS.has(call.name) && !bMeta.downloads && !bMeta.error && !bMeta.actionFailed && !bMeta.challenge && !bMeta.webError && !bMeta.loginForm && !bMeta.formState &&
            !bMeta.browserRestarted && (bMeta.selection === undefined || bMeta.selection === 'verified') && !submitted && !reversed && !sentForm &&
            String(bMeta.url ?? '') === page
          if (asPlanned) {
            seriesStopped = false
            if (SERIES_ACTIONS.has(nextBrowserAction(final.toolCalls, call.id))) {
              pushResult('Done. ' + (bMeta.selection ? 'The field matches the selected option. ' : '') + 'The page follows the last action of this message.', { ...bMeta, webEvidence: true, seriesStep: true })
              continue
            }
          }
          const note = searches.takeNote()
          pushResult(formatWebBrowserEvidence(String(bMeta.url ?? ''), bOutput + note.values) + note.request, { ...bMeta, webEvidence: true, ...(child ? {nestedField:true}:{}),
            ...(observation ? {transientObservation:st.turnEntryId}:{}) })
          continue
        }
        pushResult(bOutput, bMeta)
        continue
      }

      // fase 19a (V6/V7): il computer use NEL BOX — il desktop del bot dove
      // gira il suo browser (computer_observe / computer_act), da non
      // confondere con use-app che controlla il MAC dell'utente. Il confine
      // di OGNI azione è computerActRisk (puro, browser-guard): un click a
      // coordinate non aggira la classificazione del rischio, il probe della
      // pagina passa dalla browser_evaluate INTERNA e le azioni rifiutate
      // fermano la sequenza. computer_observe ha il modo di lettura di
      // browser_snapshot (nessun gate); computer_act quello di browser_click.
      if (reversed && call.name === 'computer_act') {
        turnPrep.messages.push({ role:'tool', toolCallId:call.id, content:'Wrong direction. Return to the search via the browser.' + reminder() })
        continue
      }
      if (call.name === 'computer_observe' || call.name === 'computer_act') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const cEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [cEntry] })
          const browser = await import('../browser')
        const guard = await import('../browser-guard')
        const computer = await import('../computer')
        const screen = await import('../screen')
        const pushResult = (content: string, meta: Record<string, unknown> = {}): void => {
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: keepEnds(content, TOOL_RESULT_MAX_CHARS), meta: { callId: call.id, ...meta } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(content, TOOL_RESULT_MAX_CHARS) })
          }
          if (!browser.browserAvailable()) {
          pushResult(browser.browserUnavailable(), { browserUnavailable: true })
          continue
        }
        if (needsObservation && call.name === 'computer_act') {
          pushResult('Read a fresh browser_snapshot after manual control.', {denied:true})
          continue
        }
        const dedicated = turnPrep.separateScreen
        if (turnPrep.screenChat && !dedicated && screenRoutes().length) return screenStop()
        if (dedicated) {
          if (screen.userControlActive(agentId) || permissions.actionBlocked(call.name, input)) {
            pushResult('Screen access unavailable.', { denied: true })
            continue
          }
          if (needsFreshFrame && call.name === 'computer_act') {
            pushResult('Observe the screen again after resuming. Never repeat an earlier action.', { denied: true })
            continue
          }
          const state = reader ? (screenAllowed() ? 'ok' : 'unavailable') : await askReader()
          if (state !== 'ok' || screen.userControlActive(agentId) || permissions.actionBlocked(call.name, input)) {
            pushResult('No permission to use the screen reader. Stop.', { denied: true })
            return screenStop(state === 'denied')
          }
        } else if (modelCapabilities(turnPrep.activeProvider, turnPrep.activeRoute.model).vision === false) {
          pushResult(`${call.name} needs a vision model; the current model cannot see images`, { error: true })
            continue
          }
          // la cattura con dedup: lo schermo IDENTICO a quello già mandato in
          // questo turno non si rimanda (il result lo dice, come Rakazo)
        const pushScreen = async (prefix: string, image: string | null, meta: Record<string, unknown> = {}) => {
          if (!image) {
            pushResult(`${prefix}\nScreenshot not available.`, { ...meta, error: true })
            return
            }
            const hash = createHash('sha256').update(image).digest('hex')
          if (hash === turnPrep.lastScreenHash) {
            pushResult(`${prefix}\nThe screen is unchanged since your last screenshot.`, { ...meta, screenUnchanged: true })
            return
          }
          if (dedicated) {
            if (!reader || !screenAllowed()) return false
            try {
              const report = await interruptible(() => readScreen(agentId, turnPrep.screenChoices, reader!,
                approvedGoal, image, ctx.controller.signal, async () => {
                  await turnPrep.access.check()
                  if (!screenAllowed() || screen.userControlActive(agentId) || permissions.actionBlocked(call.name, input))
                    throw Error('Screen access changed')
                }))
              if (!screenAllowed()) return false
              turnPrep.lastScreenHash = hash
              ctx.frameFingerprint.hash = hash
              needsFreshFrame = false
              if (!st.contaminated) {
                for (const key of ctx.run.turnAllows) if (!key.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(key)
                ctx.run.turnGrantEpoch++
              }
              st.contaminated = true
              pushResult(prefix + '\n' + formatExternalDataEvidence('screen', report),
                { ...meta, webEvidence: true, thirdParty: true })
              return true
            } catch {
              pushResult(prefix + '\nScreen report unavailable. Do not retry.', { ...meta, error: true })
              return false
            }
          }
          turnPrep.lastScreenHash = hash
          ctx.frameFingerprint.hash = hash // SV7: l'impronta del result è il FRAME
          pushResult(`${prefix}\nThe screenshot follows (the coordinates you want to click are in pixels of THAT image).`, meta)
          turnPrep.messages.push({
            role: 'user',
            content: withSentStamp(`[screenshot] Here is the current screen of your own computer in the sandbox requested by the ${call.name} tool (the coordinates you want to click are in pixels of THIS image):`, Date.now(), turnPrep.sentZone),
            images: [image]
          })
        }
        if (call.name === 'computer_observe') {
          const r = await interruptible(() => computer.computerObserve(agentId))
          if (!r.ok) pushResult(r.error, { error: true })
          else if (await pushScreen(`Screen: ${r.width}x${r.height}.`, r.image, { computerScreen: true }) === false) return screenStop()
          continue
        }
        if (submitted) {
          pushResult('Use read-only observation after submission. Do not repeat the action using coordinates.', { duplicateSubmit: true })
          continue
        }
        // ---- computer_act: preparazione (validazione pura + geometria) ----
        const prep = await interruptible(() => computer.computerPrepareAct(agentId, input))
        if (!prep.ok) {
          pushResult(`Invalid computer_act: ${prep.error}`, { error: true })
          continue
        }
        // controllo dell'utente in corso: errore inglese, NULLA viene eseguito
        if (screen.userControlActive(agentId)) {
          pushResult(guard.USER_CONTROL_ERROR_TEXT, { error: true, userControl: true })
          continue
        }
        const info = await interruptible(() => computer.desktopInfoOf(agentId))
        if (!info) {
          pushResult('The bot has no screen open: it starts when a page is opened in its browser.', { error: true })
          continue
        }
        // sfida anti-bot nell'ultimo snapshot noto → ogni azione è negata
        const challenge = guard.snapshotChallenge(browser.lastSnapshotOf(agentId) ?? '')
        // l'offset del viewport si calcola UNA volta per chiamata: dalle
        // correzioni L3 è solo il RIPIEGO della formula della sonda del punto
        const view = await browser.probeViewportOffset(agentId)
        let executed = 0
        let refused: { index: number; kind: string; reason: string } | null = null
        for (let i = 0; i < prep.actions.length; i++) {
          const action = prep.actions[i]!
          const actCtx = await computer.computerActContextOf(agentId, action, view, {
            challenge, userControl: false, desktop: info
          })
          const risk = guard.computerActRisk(action, actCtx)
          if (action.kind === 'key' && risk.kind === 'ask' && risk.ask?.kind === 'enter' && await browser.autocompleteFocused(agentId)) {
            refused = { index: i, kind: action.kind, reason: 'Autocomplete active. Enter not sent. Read browser_snapshot and choose the matching option by ref. Do not repeat the key sequence.' }
            break
          }
          if (risk.kind === 'deny' || risk.kind === 'error') {
            refused = { index: i, kind: action.kind, reason: risk.reason }
            break
          }
          if (risk.kind === 'ask') {
            // la STESSA card di approvazione di oggi (id card.browserAsk):
            // auto-review come per le altre ask, poi la card all'utente.
            // Fase impostazioni (I4.3): il modo «Non chiedere» rispetta le
            // stesse esclusioni fisse (neverAllow)
            let autoAllowed: { basis: 'rule' | 'request'; ruleMatched?: string } | null = null
            const arAction: AutoReviewAction = { tool: call.name, args: input, neverAuto: false, untrustedTurn: ctx.untrustedTurn, ...(st.contaminated ? { contaminated: true } : {}), ownerWords: ctx.ownerWords, botBrief: ctx.botBrief }
            const neverReason = turnPrep.neverAllow(arAction)
              if (neverReason !== null) {
              autoAllowed = { basis: 'rule', ruleMatched: '' }
            } else {
              const review = await turnPrep.review(arAction, turnPrep.userLang)
              if (review) {
                const decision = autoReviewDecision(review.cfg, arAction, review.outcome, st.autoApprovals)
                if (decision.autoAllow) {
                  autoAllowed = { basis: decision.basis, ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}) }
                  st.autoApprovals++
                }
              }
            }
            if (autoAllowed) noteAlone(agentId, cEntry.id, call.name, autoAllowed)
            else {
              const url = browser.lastUrlOf(agentId) ?? formatUi(ui(UI.cardNoPageOpen), loopUiLanguage())
              // L3: la sonda del punto è un'unione — l'etichetta della card
              // mostra l'elemento solo quando c'è davvero (outside, frame e
              // unknown restano "the screen")
              const elem = actCtx.click && actCtx.click.kind === 'element'
                ? `${actCtx.click.role} "${actCtx.click.name || actCtx.click.text}"`
                : action.kind === 'key' ? `key ${action.key}` : 'the screen'
              const askUi = ui(UI.cardBrowserAsk, {
                tool: call.name,
                target: action.kind === 'key' ? 'key' : 'element',
                ...(action.kind === 'key' ? { key: action.key } : { element: elem }),
                url,
                typed: action.kind === 'type' ? 'yes' : 'no',
                ...(action.kind === 'type' ? { text: action.text.slice(0, 80) } : {}),
                ...(risk.ask ? riskAskValues(risk.ask) : { reasonKind: 'other', reason: risk.reason })
              })
              const mark = await browser.pageMark(agentId)
              const approval: Approval = { id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now() }
              ctx.run.approvals.set(approval.id, () => undefined)
              const approvalEntry = ctx.add({
                agentId, kind: 'approval', role: 'system',
                content: formatUi(askUi, loopUiLanguage()),
                meta: { approvalId: approval.id, tool: call.name, input, status: 'pending', ui: askUi, requestRoot:effectRoot, revision, keys: [`${call.name} ${elem}`] }
              })
              setStatus(agentId, 'paused-for-approval', emit)
              emit({ type: 'entries', agentId, entries: [approvalEntry] })
              emit({ type: 'approval', agentId, approval })
              emitNeedsInput(agentId, approvalEntry, formatUi(askUi, loopUiLanguage()).slice(0, 80), emit)
              ctx.taskNeedsInput()
                // The actions before this one are done: the whole call cannot be taken up again.
                const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id, i === 0)
              ctx.taskWorking()
              if (decision !== 'allow') {
                setStatus(agentId, 'thinking', emit)
                refused = { index: i, kind: action.kind, reason: decision === 'deny' ? 'cancelled by the user' : 'approval expired or interrupted' }
                break
              }
              if (Date.now() - approval.createdAt > LATE_ANSWER_MS && (mark === null || mark !== await browser.pageMark(agentId))) {
                refused = { index: i, kind: action.kind, reason: PAGE_CHANGED_WHILE_WAITING }
                break
              }
              setStatus(agentId, 'thinking', emit)
            }
          }
          if (ctx.controller.signal.aborted) break
          if (dedicated && (!screenAllowed() || screen.userControlActive(agentId) || permissions.actionBlocked(call.name, input))) {
            pushResult('Stopped after ' + executed + ' actions.', { computerAct: true, denied: true })
            return screenStop()
          }
          const err = await interruptible(() => computer.computerExecAction(agentId, info, action))
          if (err) {
            refused = { index: i, kind: action.kind, reason: err }
            break
          }
          executed++
        }
        const summary = `Executed ${executed} of ${prep.actions.length} actions.` +
          (refused ? `\nAction ${refused.index} (${refused.kind}) was refused: ${refused.reason}` : '')
        if (ctx.controller.signal.aborted || input.observe === false) {
          pushResult(summary, { computerAct: true })
        } else {
          // Keep the receipt even if capture or the separate reader is interrupted.
          if (dedicated) {
            updateEntryMeta(cEntry.id, { ...cEntry.meta, executed, actionReceipt: summary })
            if (!screenAllowed() || screen.userControlActive(agentId)) {
              pushResult(summary, { computerAct: true, denied: true })
              return screenStop()
            }
          }
          const img = await interruptible(() => computer.captureScreen(info))
          if (await pushScreen(summary, img, { computerAct: true }) === false) return screenStop()
        }
        continue
      }

      // fase 11 (punto 4): lo scambio di file Mac <-> box chiede SEMPRE
      // all'utente — card con path, dimensione e direzione; mai approvabile
      // dall'auto-review (nemmeno con una regola: non passa dal gate).
      // I rifiuti FISSI (cartelle sensibili del Mac, dati di SandBot, confini
        // del box, tetto dei 200 MB) scattano PRIMA della card
      if (call.name === 'copy_to_box' || call.name === 'copy_from_box') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const copyEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [copyEntry] })
        const { getPrepareFileExchange, getRunFileExchange } = await import('../file-exchange')
        const pre = await getPrepareFileExchange()(agentId, call.name, input)
        if (!pre.ok) {
          const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: pre.error, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [r] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: pre.error })
          continue
        }
        const arrow = pre.plan.direction === 'to_box' ? `Mac ${pre.plan.macPath} → box ${pre.plan.boxPath}` : `box ${pre.plan.boxPath} → Mac ${pre.plan.macPath}`
        const approval: Approval = {
          id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now()
        }
        ctx.run.approvals.set(approval.id, () => undefined)
        const exchangeUi = ui(UI.cardFileExchange, {
          tool: call.name,
          direction: pre.plan.direction === 'to_box' ? 'toBox' : 'fromBox',
          macPath: pre.plan.macPath, boxPath: pre.plan.boxPath, size: pre.plan.size
        })
        const approvalEntry = ctx.add({
          agentId, kind: 'approval', role: 'system',
          content: formatUi(exchangeUi, loopUiLanguage()),
          meta: {
            approvalId: approval.id, tool: call.name, input, status: 'pending', requestRoot: effectRoot, revision, ui: exchangeUi,
            fileExchange: { direction: pre.plan.direction, macPath: pre.plan.macPath, boxPath: pre.plan.boxPath, size: pre.plan.size },
            keys: [arrow],
            // Q2 (fase squadra): lo scambio file col Mac è dell'insieme FISSO
            ...(squad ? { squadId: squad.id, squadAlwaysAsk: true } : {})
          }
        })
        setStatus(agentId, 'paused-for-approval', emit)
        emit({ type: 'entries', agentId, entries: [approvalEntry] })
        emit({ type: 'approval', agentId, approval })
        emitNeedsInput(agentId, approvalEntry, formatUi(exchangeUi, loopUiLanguage()).slice(0, 80), emit)
        ctx.taskNeedsInput()
        const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id)
        ctx.taskWorking()
        if (decision !== 'allow') {
          const msg = decision === 'deny' ? 'Copy denied by the user.' : 'Approval expired or interrupted: copy not executed.'
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: msg })
          const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: msg, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [r] })
            setStatus(agentId, 'thinking', emit)
          continue
        }
        setStatus(agentId, 'thinking', emit)
        let out: string
        let copied = true
        try {
          const now = await getPrepareFileExchange()(agentId, call.name, input)
          if (!now.ok || JSON.stringify(now.plan) !== JSON.stringify(pre.plan)) throw Error('The files changed while waiting for the answer. Nothing was copied. Ask again if still needed.')
          out = (await getRunFileExchange()(agentId, pre.plan)).output
          // fase 19b (T4.1): la copia È AVVENUTA (approvata dall'utente) →
          // riga nel feed «Attività». La regola di Rakazo vale anche qui:
          // un errore nel registrare si logga, non ferma il tool
          try {
            const { recordComputerAction } = await import('../computer-activity')
            const macName = basename(pre.plan.macPath)
            recordComputerAction({
              agentId,
              kind: pre.plan.direction === 'to_box' ? 'copy_in' : 'copy_out',
              target: pre.plan.direction === 'to_box'
                ? pre.plan.boxPath
                : `${pre.plan.boxPath} → ${macName}`,
              bytes: pre.plan.size
            })
          } catch (recErr) {
            console.error('[activity] copia non registrata:', recErr)
          }
        } catch (e) {
          copied = false
          out = `Error in the copy: ${e instanceof Error ? e.message : String(e)}`
          try {
            const { recordComputerAction } = await import('../computer-activity')
            recordComputerAction({
              agentId,
              kind: pre.plan.direction === 'to_box' ? 'copy_in' : 'copy_out',
              target: pre.plan.boxPath,
              error: e instanceof Error ? e.message : String(e)
            })
          } catch {
            // il feed è una vista
          }
        }
        const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: out, meta: { callId: call.id, ...(!copied ? { error: true } : {}) } })
        emit({ type: 'entries', agentId, entries: [r] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: out })
        continue
      }

      // fase cartelle-mac (CM4): scrivi_file chiede SEMPRE all'utente — la
      // card col percorso, la dimensione, le prime righe e «file nuovo» o
      // «sostituisce»; mai approvabile dall'auto-review, nemmeno con una
      // regola (come copy_to_box). I rifiuti FISSI (cartella in sola
      // lettura, fuori dalle cartelle, formato non di testo) scattano PRIMA
      // della card; il confine si ricontrolla DOPO il clic, subito prima di
      // scrivere (file-write.ts)
      if (call.name === 'scrivi_file') {
        const writeEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [writeEntry] })
        const { getPrepareFileWrite, getRunFileWrite } = await import('../file-write')
        const pre = await getPrepareFileWrite()(agentId, input)
        if (!pre.ok) {
          const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: pre.error, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [r] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: pre.error })
          continue
        }
        const writeUi = ui(UI.cardFileWrite, { path: pre.plan.shortPath, size: pre.plan.size, esito: pre.plan.replacing ? 'replace' : 'new' })
        const approval: Approval = {
          id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now()
        }
        ctx.run.approvals.set(approval.id, () => undefined)
        const approvalEntry = ctx.add({
          agentId, kind: 'approval', role: 'system',
          content: formatUi(writeUi, loopUiLanguage()),
          meta: {
            approvalId: approval.id, tool: call.name, input, status: 'pending', requestRoot: effectRoot, revision, ui: writeUi,
            fileWrite: { ...pre.plan },
            keys: [pre.plan.shortPath],
            ...(squad ? { squadId: squad.id, squadAlwaysAsk: true } : {})
          }
        })
        setStatus(agentId, 'paused-for-approval', emit)
        emit({ type: 'entries', agentId, entries: [approvalEntry] })
        emit({ type: 'approval', agentId, approval })
        emitNeedsInput(agentId, approvalEntry, formatUi(writeUi, loopUiLanguage()).slice(0, 80), emit)
        ctx.taskNeedsInput()
        const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id)
        ctx.taskWorking()
        if (decision !== 'allow') {
          const msg = decision === 'deny' ? 'Write denied by the user: nothing was written. Do not write it again in this turn unless the user asks.' : 'Approval expired or interrupted: nothing was written.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: msg })
          const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: msg, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [r] })
          setStatus(agentId, 'thinking', emit)
          continue
        }
        setStatus(agentId, 'thinking', emit)
        let out: string
        let written = false
        try {
          const res = await getRunFileWrite()(agentId, pre.plan, input)
          out = res.output
          written = res.written
        } catch (e) {
          out = `scrivi_file: the file could not be written (${e instanceof Error ? e.message : String(e)}).`
        }
        const r = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: out, meta: { callId: call.id, ...(!written ? { error: true } : {}) } })
          emit({ type: 'entries', agentId, entries: [r] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: out })
        continue
      }

      // fase skill (S3.2, decisione 3): il tool skill — le istruzioni di una
      // skill IMPORTATA (GitHub o plugin) sono testo di TERZI: blocco dati
      // esterni e CONTAMINAZIONE del turno, come dopo una lettura web. Le
      // skill dell'utente e dei bot restano un result normale.
      if (call.name === 'skill') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const skEntry = ctx.add({
            agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [skEntry] })
        let output = ''
        let imported = false
        try {
          const r = await executeTool(agentId, call.name, input, { turnInitiator: opts.initiator })
          output = r.output
          imported = r.meta.webContent === true
        } catch (e) {
          output = `Error: ${e instanceof Error ? e.message : String(e)}`
        }
        let content = output
        if (imported) {
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
          content = formatExternalDataEvidence(`skill:${String(input.name ?? '')}`, output)
        }
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system', content: keepEnds(content, TOOL_RESULT_MAX_CHARS),
          meta: { callId: call.id, ...(imported ? { webEvidence: true } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(content, TOOL_RESULT_MAX_CHARS) })
        continue
      }

      // fase 13 (punto 1): search_connectors — quando il result contiene righe
      // di REGISTRO o MARKETPLACE è testo di TERZI: blocco dati esterni (come
      // web_fetch) e CONTAMINAZIONE del turno; le righe del catalogo
      // verificato sono nostre e restano un result normale
      if (call.name === 'search_connectors') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const sEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [sEntry] })
        let output = ''
        let thirdParty = false
        try {
          const r = await executeTool(agentId, call.name, input, { turnInitiator: opts.initiator, connectorCatalog: turnPrep.catalogDefs })
          output = r.output
          thirdParty = r.meta.thirdParty === true
        } catch (e) {
          output = `Error: ${e instanceof Error ? e.message : String(e)}`
        }
        let content = output
        if (thirdParty) {
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
          content = formatExternalDataEvidence('search_connectors', output)
        }
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system', content: keepEnds(content, TOOL_RESULT_MAX_CHARS),
          meta: { callId: call.id, ...(thirdParty ? { webEvidence: true, thirdParty: true } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(content, TOOL_RESULT_MAX_CHARS) })
        continue
      }

      // fase 13 (punto 2): PROPONENTE di un server MCP del registro (o di un
      // URL) — il tool NON installa nulla: crea SOLO la card "Aggiungi server
      // MCP" e torna subito. La card è TUTTA in codice (solo reason è del
      // modello); l'installazione parte dal click dell'utente, mai "sempre".
      // Punto 3: una chiamata arrivata fuori da un turno dell'utente viene
      // negata col testo fisso
      if (call.name === 'add_mcp_server' || call.name === 'install_plugin') {
        const propEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [propEntry] })
        const offerFacts = {
          source, groupTurn: opts.groupTurn, subagent: opts.subagent, taskId: opts.taskId,
          automatic: ctx.automatic, agentMessage: opts.agentMessage, initiator: opts.initiator
        }
        if (!connectorProposalOffered(offerFacts)) {
          const refused = CONNECTOR_PROPOSAL_DENIED
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        const { getInstallDeps } = await import('../../connectors/install-bridge')
        const reason = String(input.reason ?? '')
        // E4 (fase mcp-env): per npm: il bot dichiara le variabili richieste
        // dal pacchetto (name/secret/description) e gli host da raggiungere
        const envSpec = Array.isArray(input.env)
          ? (input.env as Array<Record<string, unknown>>)
              .filter((v) => v && typeof v.name === 'string' && v.name)
              .map((v) => ({
                name: String(v.name),
                secret: v.secret === true,
                ...(typeof v.description === 'string' && v.description ? { description: v.description } : {})
              }))
          : []
        const allowHosts = Array.isArray(input.allowHosts)
          ? (input.allowHosts as unknown[]).filter((h): h is string => typeof h === 'string' && h.length > 0)
          : []
        const built = call.name === 'add_mcp_server'
          ? await (await import('../../connectors/install')).buildMcpServerCard(String(input.id ?? ''), reason, getInstallDeps(), envSpec, allowHosts)
          : await (await import('../../connectors/install')).buildPluginCard(String(input.id ?? ''), reason, getInstallDeps())
        if (!built.ok) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: built.error })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: built.error, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        // turno contaminato: la card mostra l'avviso in cima (punto 3)
        const message = st.contaminated ? { ...built.card, untrusted: true as const } : built.card
        appendSend(agentId, call, message, emit, { status: 'pending' }, opts.taskId)
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: PROPOSAL_RESULT })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: PROPOSAL_RESULT, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // fase 13 (punto 5) → fase velocità (S3.3): find_tools è la RICERCA
      // UNICA — cerca fra gli INTEGRATI DIFFERITI (nome, descrizione e
      // parametri: si chiamano con use_tool dal passo dopo) e, quando la
      // modalità differita MCP è attiva, anche fra i tool MCP DEFERITI del
      // bot, che ATTIVA dal passo successivo (in fondo, ordine stabile)
      // fase token (T2): find_tools è la ricerca per GRUPPI — con {group}
      // attiva il gruppo esatto, con {query} cerca su id, descrizioni dei
      // gruppi e nomi/descrizioni dei tool (rankTools di oggi) e attiva i
      // gruppi dei primi risultati (max 2). Il result elenca i tool con una
      // riga, porta la GUIDA del gruppo (T4) e chiude con l'istruzione di
      // chiamarli per nome dal passo dopo. La stessa funzione pura la usa
      // il simulatore dell'eval (T7).
      if (call.name === readResultTool.name && pages && turnPrep.turnTools.includes(readResultTool)) {
        ctx.controller.signal.throwIfAborted()
        assertAttempt()
        await turnPrep.access.check()
        const page = !midTurnDeliveries.get(agentId)?.length && Object.keys(input).length === 1
          ? pages.take(input.cursor, pageRoute()) : undefined
        const content = page
          ? (page.next ? pageHint(page.next) : 'End of connector result.') + '\n' + formatExternalDataEvidence('mcp:continued', page.text)
          : 'Result unavailable in this turn. Do not retry a write.'
        const entry = ctx.add({ agentId, kind:'tool-call', role:'assistant', content:call.name,
          meta:{ id:call.id, name:call.name, arguments: JSON.stringify(page ? {cursor:input.cursor} : {}) } })
        const result = ctx.add({ agentId, kind:'tool-result', role:'system', content,
          meta:{ callId:call.id, webEvidence:true, mcpEvidence:true, ...(page ? {} : {error:true}) } })
        emit({type:'entries',agentId,entries:[entry,result]})
        turnPrep.messages.push({role:'tool',toolCallId:call.id,content})
        continue
      }
      if (call.name === 'find_tools') {
        const fEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'find_tools',
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [fEntry] })
        const act = activateGroupsResult(turnPrep.turnCatalog, activeGroupsFromTranscript(turnPrep.scopedEntries()), {
          ...(typeof input.group === 'string' ? { group: input.group } : {}),
          ...(typeof input.query === 'string' ? { query: input.query } : {})
        })
        const mine = act.activated.includes('tasks') && !opts.groupTurn ? await routinesLine(agentId) : ''
        if (mine) act.text = act.text.replace(GROUP_ACTIVATION_ACT_NOW, () => mine + GROUP_ACTIVATION_ACT_NOW)
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system', content: act.text,
          // i gruppi attivati restano per TUTTA la conversazione (transcript)
          meta: { callId: call.id, activatedGroups: act.activated }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: act.text })
        // i tool dei gruppi attivati entrano nell'elenco dal PASSO
        // SUCCESSIVO, in CODA e in ordine stabile (cache del prompt)
        turnPrep.activateInTurn(act.activated)
        continue
      }

      // ---- fase 14: libreria e credenziali ----

      // punto 5: export_from_library — card di conferma come copy_from_box
      // (nome, formato, destinazione), poi la copia in ~/Downloads/SandBot
      // con nome non in conflitto
      if (call.name === 'export_from_library') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const xEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [xEntry] })
        const { prepareLibraryExport, runLibraryExport } = await import('../library')
        const pre = prepareLibraryExport(input, displayedVersion(input.id))
        if (!pre.ok) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: pre.error })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: pre.error, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [res] })
            continue
          }
          const plan = pre.value
        const approval: Approval = { id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now() }
        const exportUi = ui(UI.cardExportLibrary, { name: plan.name, format: plan.format, destination: plan.destination })
        const decision = await ctx.awaitCard(approval, 'approval', formatUi(exportUi, loopUiLanguage()), {
          tool: call.name, input, libraryExport: plan, keys: [`export ${plan.name}`], ui: exportUi
        })
        if (decision !== 'allow') {
          const msg = decision === 'deny' ? 'Export cancelled by the user.' : 'Approval expired or interrupted: export not executed.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: msg })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: msg, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        let out: string
        try {
          const { getPrintToPdf } = await import('../../../daemon/host-bridge')
          const fn = getPrintToPdf()
          out = (await runLibraryExport(plan, fn ? { printToPdf: fn } : {})).output
        } catch (e) {
          out = `Error in the export: ${e instanceof Error ? e.message : String(e)}`
        }
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: out })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: out, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // punto 7d: fill_credential — i controlli in CODICE e in ordine
      // (origine, ref+tipo, approvazione), poi il DAEMON compila i campi col
      // valore del vault e il result per il modello non contiene MAI i valori
      // (il flusso sta in fill.ts, testabile col MCP finto)
      if (needsObservation && call.name === 'fill_credential') {
        turnPrep.messages.push({role:'tool',toolCallId:call.id,content:'Read a fresh browser_snapshot after manual control.'})
        continue
      }
      if (call.name === 'fill_credential') {
        emit({ type: 'activity', agentId, activity: activityOf(call.name, input) })
        const fillEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
          emit({ type: 'entries', agentId, entries: [fillEntry] })
        const pushResult = (content: string, meta: Record<string, unknown> = {}): void => {
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: keepEnds(content, TOOL_RESULT_MAX_CHARS), meta: { callId: call.id, ...meta } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(content, TOOL_RESULT_MAX_CHARS) })
        }
        const browser = await import('../browser')
        const { runFillCredential } = await import('../fill')
        const vault = await import('../../vault')
        if (permissions.actionBlocked(call.name, input)) {
          pushResult('Credential action blocked by permission rules.', { fillDenied: true })
          continue
        }
        if (input.id === 'new') {
          if (passwordRefused || (!(correction && createdLogin && !squad) && (submitted || generated))) {
            pushResult('A registration was already attempted. Do not generate another password or submit again.', { fillDenied: true })
            continue
          }
          attemptedRegistration = true
        }
        const signupPage = browser.lastUrlOf(agentId) ?? ''
        let newAccount: string | undefined
        let autoPassword = false
        const outcome = await runFillCredential(input, {
          registration: {
            label: formatUi(ui(UI.vaultNew), loopUiLanguage()),
            retry: signupScope && requestedSignup(objective, signupPage) ? async (origin, username) => {
              const candidate = await vault.registrationCandidate(origin, username)
              if (!candidate) return null
              // Older builds have no issuer flag. Require a matching vault
              // creation during this bot's successful, explicitly approved fill.
              const history = turnPrep.scopedEntries()
              const receipt = history.find(e => e.kind === 'tool-result' && e.meta?.registrationFilled === true &&
                e.createdAt >= candidate.createdAt && e.createdAt - candidate.createdAt < 30_000)
              if (!receipt) return null
              const allowed = history.findLast(e => e.id < receipt.id && e.meta?.tool === 'fill_credential' &&
                e.meta.status === 'allowed' && e.kind === 'send-message')
              const fill = allowed?.meta?.fill as { loginId?: string; origin?: string } | undefined
              if (candidate.issuer !== agentId && !(allowed && allowed.createdAt <= candidate.createdAt &&
                  candidate.createdAt - allowed.createdAt < 300_000 && fill?.loginId === 'new' && fill.origin === origin)) return null
              return { id: candidate.id, label: formatUi(ui(UI.vaultRetry), loopUiLanguage()) }
            } : undefined,
            username: (ref, origin) => browser.registrationUsername(agentId, ref, origin),
            refused: (_, username) => correction && !squad && registration?.page === signupPage && registration.username === username
              ? createdLogin ?? null : null,
            replace: async (origin, username, maxLength) => {
              if (!correction || !createdLogin) return false
              // Another field was refused: the same password is still good.
              if (!correction.password) return true
              correction.password = false
              return vault.replaceRegistrationPassword(createdLogin, origin, username, agentId, maxLength)
            },
            create: async (origin, username, { maxLength } = {}) => {
              if (autoPassword && (!verifiedRequest(call.name, signupPage) || browser.lastUrlOf(agentId) !== signupPage)) throw Error('Permission changed')
              const id = await vault.createRegistrationLogin(origin, username, { agent: agentId, maxLength })
              generated = true
              createdLogin = id
              newAccount = username
              return id
            },
            exists: vault.registrationExists
          },
          getLogin: (id) => vault.getLoginForFill(id),
          lastUrl: () => browser.lastUrlOf(agentId),
          refInfo: (ref) => browser.refInfoOf(agentId, ref),
          probe: (ref) => browser.probeFieldType(agentId, ref),
          typeInto: (ref, value) => browser.typeIntoFieldForFill(agentId, ref, value),
          // Q1 (fase squadra): fill_credential è dell'insieme FISSO — nelle
          // squadre niente concessioni salvate né grant di turno
          hasStandingGrant: (loginId, origin) =>
            !squad && listGrants().some((g: Grant) => g.tool === 'fill_credential' && grantActive(g) && (g.agentId == null || g.agentId === agentId) && g.target === `${loginId}|${origin}`),
          hasTurnAllow: (loginId, origin) => !squad && ctx.run.turnAllows.has(`fill_credential|${loginId}|${origin}`),
          requestApproval: async (login, origin, fields, retry) => {
            if (!retry && input.id === 'new' && login.id === 'new' && !generated && verifiedRequest(call.name, signupPage)) {
              const pass = await browser.probeFieldType(agentId, String(input.password_ref))
              if (pass.ok && pass.info.top && pass.info.origin === origin && pass.info.type === 'password' &&
                  pass.info.autocomplete.split(/\s+/).includes('new-password')) {
                autoPassword = true
                return 'allow-turn'
              }
            }
            const approval: Approval = { id: randomUUID(), agentId, tool: call.name, input: { ...input, origin }, status: 'pending', createdAt: Date.now() }
            const fillUi = ui(UI.cardFillAsk, { label: login.label, origin })
            const decision = await ctx.awaitCard(approval, 'send-message', formatUi(fillUi, loopUiLanguage()), {
              requestRoot: effectRoot, revision,
              message: { type: 'fill', id: login.id, label: login.label, origin, fields },
              tool: call.name, input: { ...input, origin }, fill: { loginId: login.id, origin }, ui: fillUi,
              // Q2 (fase squadra): fill_credential è dell'insieme FISSO — la
              // coda della squadra lo dice (e offre solo «Consenti una volta»)
              ...(squad ? { squadId: squad.id, squadAlwaysAsk: true } : {})
            })
            if (decision === 'allow') return 'allow-turn' // 'always' lo registra resolveApproval
            if (input.id === 'new') passwordRefused = true
            if (decision === 'deny') return 'deny'
            return 'timeout'
          }
        })
        // "Consenti" (mode 'turn') registra il grant del turno in
        // resolveApproval via turnGrantKey; "Sempre per questo sito" (mode
        // 'always') registra la concessione (loginId, origin)
        if (outcome.reused && outcome.filled?.password) {
          generated = true
          newAccount = await browser.registrationUsername(agentId, String(input.username_ref), new URL(signupPage).origin).catch(() => null) ?? undefined
        }
        if (correction && outcome.filled?.password) correction.edited = true
        if (newAccount && outcome.filled?.password) registration = { page: signupPage, ref: String(input.username_ref), username: newAccount }
        pushResult(outcome.output, { ...(newAccount ? { registrationFilled: !!outcome.filled, autoPassword } : {}), ...(outcome.denied ? { fillDenied: true } : {}), ...(outcome.error ? { error: true } : {}) })
        continue
      }

      // punto 7e: request_secure_input — il modulo nella UI chiede il dato
      // sensibile SENZA chat; i valori salvano nel vault via RPC e il
      // modello riceve solo l'esito
      if (call.name === 'request_secure_input') {
        const kind = input.kind === 'secret' ? 'secret' : 'login'
        const reason = String(input.reason ?? '').trim()
        const label = String(input.label ?? '').trim()
        const name = String(input.name ?? '').trim()
        const origin = String(input.origin ?? '').trim()
        const sEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [sEntry] })
        const pushResult = (content: string): void => {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
        }
        if ((attemptedRegistration || signupScope) && (kind === 'login' || /pass(?:word|wd|phrase)|parola d.ordine/i.test([reason, label, name].join(' ')))) {
          pushResult('Do not ask for registration credentials. Use the existing vault result. For a conflicting account, ask only whether to sign in or use a different email. If blocked, report the exact step.')
          continue
        }
        if (kind === 'login' && !label) {
          pushResult('A login needs the label, e.g. "ASPI portal": the user sees it in the form.')
          continue
        }
        if (kind === 'secret' && !name) {
          pushResult('A secret needs the name, e.g. API_KEY.')
          continue
        }
        const approval: Approval = { id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now() }
        // P5 (fase 14 correzioni): una pagina ostile può spingere il modello a
        // chiedere un login con l'origine GIA' precompilata — come save_contact,
        // una richiesta nata in un turno contaminato porta untrusted e la UI
        // dice all'utente di controllare che l'origine sia davvero quella del sito
        const secureUi = kind === 'login'
          ? ui(UI.cardSecureInputAskLogin, { label, reason })
          : ui(UI.cardSecureInputAskSecret, { name, reason })
        const decision = await ctx.awaitCard(approval, 'send-message', formatUi(secureUi, loopUiLanguage()), {
          message: {
            type: 'secure-input', kind,
            ...(kind === 'login' ? { label, ...(origin ? { origin } : {}) } : { name }),
            reason,
            ...(st.contaminated ? { untrusted: true as const } : {})
          },
          requestRoot: effectRoot, revision, tool: call.name, input, secureInput: true, ui: secureUi
        })
        if (decision !== 'allow') {
          pushResult('cancelled by the user')
          continue
        }
        // l'utente ha salvato: l'esito (con l'id/nome reale) sta nell'entry
        // meta.savedOutcome, scritta dall'RPC secureinput:submit
        const savedOutcome = (() => {
          const e = getEntries(agentId).findLast((x) => x.kind === 'send-message' && x.meta?.approvalId === approval.id)
          return (e?.meta?.savedOutcome as string | undefined) ?? null
        })()
        pushResult(savedOutcome ?? 'cancelled by the user')
        continue
      }

      // punto 7f: save_contact — card di conferma coi campi; "Salva" crea
      // la voce nel vault e il modello riceve l'id
      if (call.name === 'save_contact') {
        const cEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [cEntry] })
        const pushResult = (content: string): void => {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
        }
        const name = String(input.name ?? '').trim()
        if (!name) {
          pushResult('Contact not saved: the name is required.')
          continue
          }
          const contact = {
            name,
          emails: Array.isArray(input.emails) ? input.emails.map(String) : [],
            phones: Array.isArray(input.phones) ? input.phones.map(String) : [],
          ...(input.address !== undefined && String(input.address).trim() ? { address: String(input.address) } : {}),
          ...(input.notes !== undefined && String(input.notes).trim() ? { notes: String(input.notes) } : {})
        }
        const approval: Approval = { id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now() }
        // proposta nata in un turno contaminato: la card avvisa che i dati
        // arrivano da una fonte esterna
        const contactUi = ui(UI.cardContactAsk, { name })
        const decision = await ctx.awaitCard(approval, 'send-message', formatUi(contactUi, loopUiLanguage()), {
          message: { type: 'contact', ...contact, ...(st.contaminated ? { untrusted: true as const } : {}) },
          tool: call.name, input, contactProposal: contact, ui: contactUi
        })
        if (decision !== 'allow') {
          pushResult('Contact not saved: cancelled by the user.')
          continue
        }
        const vault = await import('../../vault')
        try {
          const id = await vault.saveContact(contact)
          pushResult(`Contact "${name}" saved in the vault (id ${id}).`)
          } catch (e) {
            pushResult(`Contact not saved: ${e instanceof Error ? e.message : String(e)}`)
        }
        continue
      }

      // fase 5 (§3ter T2-T3, funnel): OFFERTA di connessione — l'agente NON
        // può connettere da solo, crea solo la card col bottone "Connetti";
      // quando l'utente connette, arriverà un messaggio di sistema
      // (meta.initiator CONNECTOR_CONNECTED) per proseguire
      if (call.name === 'offer_connector') {
        // fase 13: search_connectors mostra gli id come 'catalog:<id>' — si accetta anche quello
          const wanted = String(input.id ?? '').replace(/^catalog:/, '')
          // fase app (A4 punto 6): può proporre anche un'app Composio
        // (id 'composio:<slug>'): la card ha lo stesso bottone Collega, ma
        // il click chiama l'attivazione Composio — il bot NON collega mai
        if (String(input.id ?? '').startsWith('composio:')) {
          const slug = String(input.id ?? '').slice('composio:'.length).toLowerCase()
          const { searchComposioApps } = await import('../../connectors/composio')
          const app = (await searchComposioApps(slug)).find((a) => a.slug.toLowerCase() === slug)
          if (!app) {
            turnPrep.messages.push({
              role: 'tool', toolCallId: call.id,
              content: `Composio app "${String(input.id ?? '')}" does not exist: find the right one with search_connectors.`
            })
            continue
          }
          const message: SendMessagePayload = {
            type: 'connector', connectorId: `composio:${app.slug}`, name: app.name,
            ...(input.reason !== undefined ? { reason: String(input.reason) } : {})
          }
          appendSend(agentId, call, message, emit, { status: 'pending' }, opts.taskId)
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `offer shown to the user: connecting ${app.name} happens ONLY from their click on the Connect button (it goes through Composio, with the user's own Composio key).`
          })
          continue
        }
        const entry2 = (await import('../../connectors')).loadCatalog().find((c) => c.id === wanted)
          // fase eval-deboli (D5): un id registry:/url: NON è un'app del
          // catalogo (e non è sbagliato: l'ha appena trovato search_connectors)
          // — la risposta guida verso add_mcp_server, senza card né aggiunte
        if (!entry2 && isMcpId(String(input.id ?? ''))) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: offerConnectorMcpGuidance(String(input.id ?? ''))
          })
          continue
        }
        if (!entry2) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: offerConnectorMissingText(String(input.id ?? ''))
          })
          continue
        }
        const message: SendMessagePayload = {
          type: 'connector', connectorId: entry2.id, name: entry2.name,
          ...(input.reason !== undefined ? { reason: String(input.reason) } : {})
        }
        appendSend(agentId, call, message, emit, { status: 'pending' }, opts.taskId)
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          // fase prefisso-offerta (P1): NESSUN prefisso indovinato — quello
          // vero (toolSlug, o composio__ se passa per Composio) lo dice SOLO
          // il messaggio di sistema CONNECTOR_CONNECTED che arriva al click
          content: `offer shown to the user: connecting ${entry2.name} happens ONLY from their click on the Connect button. When the user connects you will receive a system message with the exact names of the new tools: use those names, do not guess them.`
        })
        continue
      }

      // M3 (fase beta12-correzioni): il connettore NON c'è (catalogo,
      // plugin, registro, Composio) — il bot INDICA la finestra «Server
      // MCP» invece di concludere che è impossibile. La card NON collega
      // niente: un bottone che apre la finestra; l'aggiunta del server è un
      // gesto dell'utente (magari lo usa già in Cursor o Claude). Come le
        // altre proposte: SOLO nei turni nati da un messaggio dell'utente.
        if (call.name === 'offer_mcp_window') {
          const offerFacts = {
            source, groupTurn: opts.groupTurn, subagent: opts.subagent, taskId: opts.taskId,
            automatic: ctx.automatic, agentMessage: opts.agentMessage, initiator: opts.initiator
          }
          if (!connectorProposalOffered(offerFacts)) {
          const refused = CONNECTOR_PROPOSAL_DENIED
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        const service = String(input.service ?? '').trim()
        if (!service) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: 'Invalid offer: the service name is required (as the user calls it).'
          })
          continue
        }
        const message: SendMessagePayload = {
          type: 'mcp-window', service,
          ...(input.reason !== undefined ? { reason: String(input.reason) } : {})
        }
        appendSend(agentId, call, message, emit, {}, opts.taskId)
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: `card shown to the user with a button that opens the MCP servers window: they add the server themselves, with the same command or address they may already use in Cursor, Claude or ZCode — the window imports their servers in one click. Ask them if they already have one; never say the service cannot be connected. When they add and enable the server you will receive its tools in a later turn.`
        })
        continue
      }

      // V6 (fase stato-vivo): un plugin PRESENTE ma SPENTO non è «uno
      // strumento che non esiste» — la scheda chiede all'utente di
      // accenderlo. NON accende niente: il click su Attiva fa quello che fa
      // l'interruttore V5 e, se il test riesce, il daemon accoda un TURNO
      // NUOVO (PLUGIN_ENABLED_RESUME) col gli strumenti già caricati. Come
      // le altre proposte: SOLO nei turni dell'utente (la ripresa conta come
      // turno suo), una scheda per plugin finché l'utente non risponde, un
      // «Non ora» per tutta la conversazione.
      if (call.name === 'offer_enable_plugin') {
        const offerFacts = {
            source, groupTurn: opts.groupTurn, subagent: opts.subagent, taskId: opts.taskId,
            automatic: ctx.automatic, agentMessage: opts.agentMessage, initiator: opts.initiator
        }
        if (!connectorProposalOffered(offerFacts)) {
            const refused = CONNECTOR_PROPOSAL_DENIED
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        const pluginId = String(input.plugin_id ?? '').trim()
        if (!pluginId) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'Invalid offer: plugin_id is required (as the switched-off line names it).' })
          continue
        }
        // il plugin dev'essere PRESENTE e SPENTO (per quelli mai installati
          // restano offer_connector / offer_mcp_window: V6 è solo per questi)
          let cfg: import('../../../shared/types').McpServerInfo | undefined
        try {
          const { listServers } = await import('../../mcp')
          cfg = listServers().find((x) => x.id === pluginId)
          } catch {
            // elenco non disponibile: niente scheda
        }
        if (!cfg) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `Plugin "${pluginId}" does not exist or is not installed: for a missing service use offer_mcp_window or offer_connector instead.` })
          continue
        }
        if (cfg.enabled) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `Plugin "${cfg.name}" is on (or waiting for its setup): its tools are already offered — use them, do not offer again.` })
            continue
          }
          // una scheda per plugin finché l'utente non risponde; «Non ora»
          // vale per tutta la conversazione
          const prior = getEntries(agentId).filter(
            (e) => e.kind === 'send-message' &&
            (e.meta?.message as SendMessagePayload | undefined)?.type === 'enable-plugin' &&
            (e.meta?.message as { pluginId?: string }).pluginId === pluginId
        )
        if (prior.some((e) => e.meta?.status === undefined || e.meta?.status === 'pending')) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `Already offered: the card for "${cfg.name}" is waiting for the user. Do not offer again.` })
          continue
        }
        if (prior.some((e) => e.meta?.status === 'declined')) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `The user said "not now" to "${cfg.name}" in this conversation: do not offer it again here.` })
          continue
        }
        const message: SendMessagePayload = {
          type: 'enable-plugin', pluginId, name: cfg.name,
          ...(input.reason !== undefined ? { reason: sanitizePluginReason(String(input.reason)) } : {})
        }
        appendSend(agentId, call, message, emit, { status: 'pending' }, opts.taskId)
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: `card shown to the user with an "Attiva" button: turning "${cfg.name}" on happens ONLY from their click — never say you have no tool for it, and do not use curl. If they click and it starts, you will receive a new turn with its tools; if they say not now, offer nothing else for it in this conversation.`
        })
        continue
      }

      // fase 8 (§3bis L5): proposta di regola di auto-review — l'agente NON
      // può scriversi le regole da solo: la proposta diventa una card e la
      // regola si salva SOLO al click dell'utente
      if (call.name === 'propose_rule_change') {
        const kind = input.kind === 'allow' ? 'allow' : input.kind === 'block' ? 'block' : null
        const text = String(input.text ?? '').trim()
        if (!kind || !text) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: 'Invalid proposal: kind ("allow" or "block") and the rule text in natural language are required.'
          })
          continue
        }
        // what is saved must be what the person reads: refused, never cleaned in silence
        const unseen = unseenCharacters(`${text}\n${String(input.why ?? '')}`)
        if (unseen.length > 0) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `Proposal not shown: the text has characters the user cannot see (${unseen.slice(0, 5).join(', ')}). Write it again with visible characters only.`
          })
          continue
        }
        const message: SendMessagePayload = { type: 'rule', kind, text, ...(input.why !== undefined ? { why: String(input.why) } : {}) }
        appendSend(agentId, call, message, emit, {}, opts.taskId)
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: 'Proposal shown to the user: the rule will be saved only if they accept it from the card (Settings → Automatic approval).'
        })
        continue
      }

      // fase 12 (punto 3): la CONSEGNA del figlio — chiude il sottoagente
      // (status, summary, report_path) e passa al controllo del lotto (punto
      // 5). Il turno del figlio termina lì, come pass
      if (call.name === 'update_job') {
        const news = typeof input.news === 'string' ? input.news.trim().slice(0, JOB_NEWS_MAX_CHARS) : ''
        const told = news ? turnPrep.scopedEntries().filter(e => e.kind === 'tool-call' && e.content === 'update_job' && e.meta?.news === true).length : 0
        // with the last step at hand the result itself is about to arrive: said twice, it is the same thing
        const plan = jobPlan([...turnPrep.scopedEntries(), { kind: 'tool-call', content: 'update_job', meta: { arguments: call.arguments } }])
        const nearlyOver = plan !== null && plan.done >= plan.steps.length - 1
        const send = !!opts.subagent && !!news && told < MAX_JOB_NEWS && !nearlyOver
        const jobEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'update_job',
          meta: { id: call.id, name: 'update_job', arguments: call.arguments, ...(send ? { news: true } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [jobEntry] })
        const row = opts.subagent && send ? getSubagent(db(), opts.subagent.id) : null
        if (opts.subagent) subagentsChanged(opts.subagent.parentId, emit)
        if (row) onSubagentNews(db(), { ...row, contaminated: st.contaminated || row.contaminated === 1 ? 1 : 0 }, news)
        const output = !opts.subagent ? 'update_job is only valid inside a job.'
          : news && !send ? (told >= MAX_JOB_NEWS ? 'Already told: go on, the rest arrives at the end with wake_parent.' : 'Not told now: you are about to finish, put it in the summary of wake_parent.') : 'ok, go on with the work'
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: output, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: output })
        continue
      }
      if (call.name === 'wake_parent') {
        const wakeEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'wake_parent',
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [wakeEntry] })
        if (!opts.subagent) {
          const msg = 'wake_parent is only valid inside a subagent: here you are the parent, the result arrives with the batch message.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: msg })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: msg, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        const status = input.status === 'failed' ? 'failed' : 'done'
        const summary = String(input.summary ?? '').slice(0, WAKE_SUMMARY_MAX_CHARS)
        // il report va nella home CONDIVISA: il path si valida come write-file
        // (confini della home; fuori → il report non si registra)
        let reportPath: string | null = null
        if (input.report_path !== undefined && String(input.report_path).trim()) {
          const { validBoxPathOf } = await import('../../sandbox')
          reportPath = validBoxPathOf(agentId, String(input.report_path)) ? String(input.report_path) : null
        }
        const closed = closeSubagent(db(), opts.subagent.id, {
          status,
          ...(summary.trim() ? { summary } : {}),
          ...(reportPath ? { report_path: reportPath } : {}),
          contaminated: st.contaminated,
          finishedAt: Date.now()
        })
        if (closed) onSubagentTerminal(db(), opts.subagent.id, emit)
        const okMsg = WAKE_PARENT_RESULT
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: okMsg, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [res] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: okMsg })
        st.wakeDone = true
        turnPrep.finished = true
        break
      }

      // fase 12 (punto 2): i tool del PADRE — lancio, controllo, messaggio e
      // stop dei figli. Non nei turni di gruppo (lì si coordina col gruppo)
      // e non nei figli (niente annidamento: la whitelist li ha già tolti,
      // qui la doppia rete di sicurezza)
      if (call.name === 'spawn_subagent' || call.name === 'check_subagent' || call.name === 'message_subagent' || call.name === 'stop_subagent') {
        const subEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: call.name,
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        emit({ type: 'entries', agentId, entries: [subEntry] })
        const result = await runSubagentTool(agentId, call, input, {
          emit,
          inGroupTurn: opts.groupTurn !== undefined,
          inSubagent: opts.subagent !== undefined,
          parentTaskId: opts.taskId,
          untrustedTurn: ctx.untrustedTurn,
          contaminated: st.contaminated,
          automatic: ctx.automatic,
          // the person is in the chat: it never stands still to watch a job
          atOnce: ctx.liveReplyTurn,
          // Q1 (fase squadra): il figlio di un turno di squadra ne eredita la squadra
          ...(squad ? { squadId: squad.id } : {}),
          language: turnPrep.userLang,
          // il tetto conta le spawn già passate di qui nel turno (compresa questa)
          spawnsInTurn: turnPrep.executedCalls.filter((c) => c.name === 'spawn_subagent').length,
          parentEntryId: ctx.userDelegationTurn && !ctx.untrustedTurn && !ctx.automatic &&
            !squad && !agent.parentId && !currentMission() ? st.turnEntryId : undefined,
          batchIdOf: () => {
            if (!st.turnBatchId) st.turnBatchId = newSubagentBatchId()
            return st.turnBatchId
          }
        })
        // card nella chat del padre (entry send-message type subagent) quando
        // la spawn riesce; nel turno di un task va nel sotto-transcript.
        // D3: la spawn RIUSCITA (c'è la card) accende la regola del finale
        // trattenuto — una spawn rifiutata dal tool non conta
        if (result.card) {
          appendSend(agentId, call, result.card, emit, {}, opts.taskId)
          st.spawnSucceededThisTurn = true
        }
        if (result.changed) subagentsChanged(agentId, emit)
        if (result.changed && call.name !== 'stop_subagent') handedOver++
        if (typeof input.still_to_do === 'string' && input.still_to_do.trim()) stillToDo = true
        // T1: il meta del result (subagentNews) attraversa e alimenta la
        // serie del loop-guard (l'attesa su un figlio che avanza non conta)
        // The result of a job that read outside content is outside content here too, and takes away the grants of the turn.
        if (result.contaminated || result.untrusted) {
          result.output = formatExternalDataEvidence('subagent', result.output)
          // written on the result too: a turn that a restart takes up again starts from the same marks
          result.meta = { ...result.meta, externalData: true, ...(result.untrusted ? { untrusted: true } : {}) }
          ctx.run.turnAllows.clear()
          ctx.run.turnGrantEpoch++
          st.contaminated = true
          if (result.untrusted) ctx.untrustedTurn = true
        }
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: result.output, meta: { callId: call.id, ...(result.meta ?? {}) } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: result.output })
        continue
      }

      // fase 8 (§3bis L7): apertura di un TASK THREAD — lavoro lungo in un
      // contesto separato: la chat principale resta pulita, il task gira
      // come job della stessa coda per agente (in serie con gli altri turni)
      if (call.name === 'create_task') {
        const title = String(input.title ?? '').trim()
        const brief = String(input.brief ?? '').trim()
        if (!title || !brief) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: 'Task not created: title and brief are required (goal and full context: the task does NOT see this conversation).'
          })
          continue
        }
        // correzione B2: niente task dentro un task — senza limite un modello
        // apre catene annidate che girano all'infinito
        if (opts.taskId !== undefined) {
          turnPrep.messages.push({
              role: 'tool', toolCallId: call.id,
              content: 'You cannot open a task from inside another task: you are already in a task, do the work here (close it with update_task when done).'
            })
            continue
        }
        // correzione B2: al massimo 5 task aperti (working o needs_input)
        if (openTasksOf(agentId) >= MAX_OPEN_TASKS) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `You cannot open more tasks: there are already ${MAX_OPEN_TASKS} open tasks (running or awaiting an answer). Close some with update_task or talk to the user.`
          })
          continue
        }
        // correzione B1: l'origine del turno che crea il task si salva sulla
        // riga — untrusted (altro bot/evento esterno: nel task l'auto-review
        // resta esclusa) e automatic (routine: outbox e tetto urgent)
        const task = createTask(agentId, title, { untrusted: ctx.untrustedTurn, automatic: ctx.automatic })
        // card nella chat principale (entry SENZA taskId: è il punto d'ingresso)
        appendSend(agentId, call, { type: 'task', taskId: task.id, title }, emit)
        choice?.visible.push(task.id)
        const { enqueueJob } = await import('../../store/jobs')
        const now = Date.now()
        enqueueJob(db(), {
          agentId, kind: 'task-run',
          payload: { taskId: task.id, brief },
          runAt: now, now
        })
        emit({ type: 'tasks' })
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
          content: `Task "${title}" created (id ${task.id}): it starts at the end of this turn (same queue, serially). The task does not see this conversation: the context is in the brief. Close it with update_task({id: ${task.id}, status: 'done' | 'failed', summary}) when you are done.`
        })
        continue
      }

      // fase 7 (§3bis L8): messaggio a un ALTRO bot — accodato come job
      // user-message con initiator AGENT; il destinatario lo riceverà come
      // blocco evidenza <messaggio_da_agente> e potrà rispondere al mittente
      if (call.name === 'send_to_agent') {
        const toId = String(input.agentId ?? '')
        // fase 12 (punto 1): un id di FIGLIO non è un destinatario (non è un
        // bot: è un sottoagente del padre che lo ha lanciato)
        const childRefusal = subagentRefusal(toId)
        if (childRefusal) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: childRefusal })
          continue
        }
        const dest = listAgents().find((a) => a.id === toId)
        // X1 (fase sicurezza-beta16): un bot RIMOSSO non è un destinatario —
        // «questo bot non è disponibile», distinto dal id sconosciuto
        const removedRefusal = removedAgentRefusalOf(getAgent(toId))
        if (!dest && removedRefusal) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: removedRefusal })
          continue
        }
        if (!dest) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `Recipient not found ("${toId}"): find the exact id with list_agents.` })
          continue
        }
        if (toId === agentId) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'You cannot send a message to yourself: talk to the user or delegate to another bot.' })
          continue
        }
        const text = String(input.text ?? '')
        if (!text.trim()) {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'Missing text: write the message for the other bot in the text field.' })
          continue
        }
        const { enqueueJob, pendingUserMessages, pendingAgentPairJobs, pendingAgentPairReleaseAt, MAX_USER_MESSAGE_QUEUE, DELEGATION_RETRY_STEP_MS } = await import('../../store/jobs')
        const now = Date.now()
        // correzione A1: il limite per coppia si conta AL MOMENTO DELL'INVIO
        // e la fonte comprende i messaggi già ACCODATI (job non ancora
        // consegnati): con più tool call nella stessa risposta il tetto orario
        // scatta comunque, non solo quando il turno del destinatario parte.
        // D1 (fase deleghe): il tetto orario vale per le CATENE; nei turni
        // dell'utente (la delega chiesta dall'utente) vale invece il tetto
        // per turno AGENT_USER_TURN_SEND_MAX
        const incomingHop = opts.agentMessage?.hop ?? 0
        const pairLastHour = ctx.userDelegationTurn
          ? 0
          : countPairMessagesLastHour([...getEntries(agentId), ...getEntries(toId)], agentId, toId, now) +
            pendingAgentPairJobs(db(), agentId, toId, now)
        const guard = agentSendGuard({ incomingHop, pairLastHour, userTurn: ctx.userDelegationTurn, sentThisTurn: st.agentSendsThisTurn })
        // D2 (fase deleghe): i rifiuti DEFINITIVI (hop, tetto per turno)
        // restano rifiuti; il limite orario della coppia è TEMPORANEO e il
        // messaggio si ACCODA con runAt = quando la finestra si libera
        if (!guard.ok && guard.reason !== 'pair') {
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: guard.error })
          continue
        }
        // D2: anche la coda PIENA del destinatario è temporanea — la delega
        // aspetta fuori dalla coda (retry ogni 2 minuti, al massimo 30)
        const destQueueFull = pendingUserMessages(db(), toId) >= MAX_USER_MESSAGE_QUEUE
        // D2: quando la finestra oraria della coppia si libera (il più
        // vecchio messaggio/job della finestra + 1 ora)
        const pairReleaseAt = !guard.ok
          ? (() => {
              const fromEntries = pairWindowReleaseAt([...getEntries(agentId), ...getEntries(toId)], agentId, toId, now)
              const fromJobs = pendingAgentPairReleaseAt(db(), agentId, toId, now)
              const candidates = [fromEntries, fromJobs].filter((x): x is number => x !== null)
              return candidates.length ? Math.max(now + 60_000, Math.min(...candidates)) : now + 60_000
            })()
          : now
        // Q1 (fase squadra): la delega tra MEMBRI della stessa squadra (anche
        // quando il turno del mittente non era di squadra) è un turno DELLA
        // SQUADRA; con autonomia box/box_review passa ANCHE col turno
        // contaminato — al posto del blocco, la contaminazione passa avanti
        const sendSquadId = delegationSquadId(
          squad ? squad.id : null,
          groupsOfMember(agentId).map((g) => g.id),
          groupsOfMember(toId).map((g) => g.id)
        )
        const sendSquadAllows =
          sendSquadId !== null && normalizeGroupAutonomy(getGroup(sendSquadId)?.autonomy) !== 'ask'
        // Q2: la missione («Consenti per questa missione» dalla coda) copre
        // la delega contaminata per chi ha il grant. S1 (fase
        // squadra-sicurezza): il grant porta la SQUADRA e il DESTINATARIO
        // della card (mai «*») — vale SOLO nei turni di quella squadra e
        // solo finché il destinatario ne è ancora membro.
        // S3 (fase squadra-sicurezza-2): il grant NON scavalca il contagio —
        // send_to_agent è un CONTAMINATED_ASK_TOOL e nei turni contaminati
        // la delega tra membri passa già per la regola Q1 (autonomia
        // box/box_review, con la propagazione del contagio al turno di chi
          // riceve), non per il grant; con autonomia ask la card resta
        const sendMissionAllowed = (() => {
          if (!squad || st.contaminated) return false
          const owner = getAgent(agentId)?.parentId ?? agentId
          // S4: anche il mittente (il padre per i sottoagenti) dev'essere
          // ANCORA membro della squadra del grant
          if (!isGroupMember(squad.id, owner)) return false
          return listGrants().some((g: Grant) =>
            g.tool === 'send_to_agent' &&
            g.target === missionGrantKey(squad.id, `agent:${toId}`) &&
            (g.agentId == null || g.agentId === owner) &&
            grantActive(g) &&
            isGroupMember(squad.id, toId))
        })()
        // fase 11 (punto 2): il turno è CONTAMINATO da contenuti web → anche
        // la delega a un altro bot torna all'utente: è un canale verso
        // l'esterno e una pagina iniettata non deve poter usarlo
        if (st.contaminated && !sendSquadAllows && !sendMissionAllowed) {
          const approval: Approval = {
            id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now()
          }
          ctx.run.approvals.set(approval.id, () => undefined)
          const delegationUi = ui(UI.cardUntrustedDelegation, { name: dest.name })
          const approvalEntry = ctx.add({
            agentId, kind: 'approval', role: 'system',
            content: formatUi(delegationUi, loopUiLanguage()),
            meta: {
              approvalId: approval.id, tool: call.name, input, status: 'pending', requestRoot: effectRoot, revision, ui: delegationUi,
              contaminated: true, keys: [`delega a ${dest.name}`],
              ...(squad ? { squadId: squad.id } : {})
            }
          })
          setStatus(agentId, 'paused-for-approval', emit)
          emit({ type: 'entries', agentId, entries: [approvalEntry] })
          emit({ type: 'approval', agentId, approval })
          emitNeedsInput(agentId, approvalEntry, formatUi(ui(UI.cardUntrustedDelegationPreview, { name: dest.name }), loopUiLanguage()), emit)
          ctx.taskNeedsInput()
          const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id)
          ctx.taskWorking()
          if (decision !== 'allow') {
            turnPrep.messages.push({
              role: 'tool', toolCallId: call.id,
              content: decision === 'deny'
                ? 'Delegation denied by the user (untrusted web content in the turn): do not send this message to other bots.'
                : 'Approval expired or interrupted: the delegation did not start.'
            })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: 'Delegation not started', meta: { callId: call.id, notRun: true } })
            emit({ type: 'entries', agentId, entries: [res] })
            setStatus(agentId, 'thinking', emit)
            continue
          }
          setStatus(agentId, 'thinking', emit)
        }
        // D2 (fase deleghe): l'esito dell'invio — immediato, in coda per la
        // finestra della coppia, o in attesa che la coda del destinatario
        // si liberi. Il messaggio accodato ha un runAt VERO e conta come
        // partito (tetto per turno, risposta collegata al mittente)
        const queuedHop = guard.ok ? guard.hop : incomingHop + 1
        const delegationRunAt = destQueueFull
          ? now + DELEGATION_RETRY_STEP_MS
          : !guard.ok
            ? pairReleaseAt
            : now
        // correzione A2: traccia lato MITTENTE — l'utente vede cosa è stato
        // delegato ("A <nome bot>") e buildMessages riporta l'entry al modello
        // come coppia send_to_agent + esito della coda nel turno successivo
        const threadId = `t-${randomUUID().slice(0, 8)}`
        const delegatedJob = enqueueJob(db(), {
          agentId: toId,
          kind: 'user-message',
          payload: {
            // D3 (fase deleghe): ogni send_to_agent esplicito è una
            // RICHIESTA (delega o domanda) — il risultato tornerà da solo
            text: formatAgentMessage(agent.name, text, { id: agentId, type: 'request' }),
            initiator: 'AGENT',
            fromAgentId: agentId,
            fromAgentName: agent.name,
            toAgentId: toId,
            hop: queuedHop,
            messageType: 'request',
            // D1 (fase deleghe): la delega nata nel turno dell'utente (e la
            // sua risposta collegata) non consuma il limite della coppia
            ...(ctx.userDelegationTurn ? { userRequested: true } : {}),
            // D2: la delega ferma dalla coda piena aspetta FUORI dalla coda
            ...(destQueueFull ? { delegationRetry: true } : {}),
            // Q1 (fase squadra): il turno del destinatario è della squadra
            // della delega; se la delega è passata col turno contaminato,
            // la contaminazione passa avanti
            ...(sendSquadId !== null ? { squadId: sendSquadId } : {}),
            ...(st.contaminated && (sendSquadAllows || sendMissionAllowed) ? { contaminated: true } : {}),
            // Q3: il filo della delega (la risposta collegata lo usa)
              threadId,
              // correzione A3: la catena eredita l'automaticità del turno
              // mittente (routine/trigger, o catena automatica a sua volta)
            ...(ctx.automatic ? { automatic: true } : {})
          },
          runAt: delegationRunAt,
          now
          })
          appendSend(agentId, call, { type: 'text', text }, emit, {
            toAgentId: toId, toAgentName: dest.name, hop: queuedHop, agentSend: true,
          ...(ctx.userDelegationTurn ? { userRequested: true } : {}),
          // D2: la riga di stato della chat (In coda per <bot> · parte alle
            // HH:MM, con Annulla) legge job e orario da qui
            ...(delegatedJob && delegationRunAt > now ? { delegationQueued: { jobId: delegatedJob.id, runAt: delegationRunAt } } : {})
        }, opts.taskId)
        ctx.sentToAgentIds.add(toId)
        st.agentSendsThisTurn++
        // Q4: lo scambio tra membri entra nella timeline della squadra
        if (sendSquadId !== null) {
          addGroupMessage({
            groupId: sendSquadId, authorKind: 'relay', authorId: agentId, authorName: agent.name,
            text: JSON.stringify({ to: toId, toName: dest.name, text: text.slice(0, 500) })
          })
          emit({ type: 'groups' })
        }
        // D2: il risultato al bot dice la VERITÀ — in coda con l'ORA, o il
        // rifiuto di prima per l'invio immediato — e gli vieta di promettere
        // un riprovo suo (la regola sta anche nel prompt, agentsSection)
        if (!guard.ok) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `Queued: it will be delivered to ${dest.name} at ${formatHHMM(delegationRunAt, turnPrep.sentZone)} (limit reached). Tell the user exactly this; do not promise to retry yourself.`
          })
        } else if (destQueueFull) {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `Queued: it will be delivered to ${dest.name} as soon as their queue frees (I retry every 2 minutes for up to 30). Tell the user exactly this; do not promise to retry yourself.`
          })
        } else {
          turnPrep.messages.push({
            role: 'tool', toolCallId: call.id,
            content: `Message queued for ${dest.name}: it will enter their next turn (hop ${queuedHop} of ${AGENT_HOP_MAX}). They do not see this conversation: if context is needed, put it in the message.`
          })
        }
        continue
      }

      // ---- fase 10 (§3): il gruppo — scrivere e tacere ----

        // scrivere nel gruppo: intercettato perché serve il contesto del turno
      // (gruppo implicito, profondità della catena letta, un post per turno)
      // e perché ogni post genera i turni degli ALTRI membri (planGroupTurns)
      if (call.name === 'post_to_group') {
        const gid = opts.groupTurn?.groupId ?? (Number(input.groupId) > 0 ? Number(input.groupId) : 0)
        const text = String(input.text ?? '').trim()
        let result: string
        const g = gid ? getGroup(gid) : null
        if (!g) {
          result = 'Missing group: inside a group turn it is implicit; outside you need groupId (your groups are in list_agents).'
        } else if (opts.groupTurn?.closing) {
          // correzione C2: nel turno di chiusura non si pubblica più nel
          // gruppo — resta solo il riepilogo all'utente (o pass)
            result = 'The round is closed: now only the summary to the user (send_to_user). If you already sent it, close with pass.'
          } else if (!opts.groupTurn && !isGroupMember(gid, agentId)) {
          result = `You are not a member of the group "${g.name}": only members write in the group.`
        } else if (!text) {
          result = 'Missing text: write the message in the text field.'
        } else if (st.groupPosted) {
          result = 'You have already written in the group in this turn: at most one message per turn. Merge the content or wait for the next round.'
        } else {
          const replyTo = input.replyTo !== undefined && input.replyTo !== null ? Number(input.replyTo) : null
          const beside = opts.groupTurn?.rootId ? getGroupMessage(opts.groupTurn.rootId)?.direct ?? null : null
          if (replyTo !== null && !publicGroupMessage(gid, replyTo, beside)) {
            result = `The message ${replyTo} you are replying to does not exist in this group.`
          } else {
            // catena causale: il post di un turno di gruppo ha depth = max(depth
            // dei messaggi letti) + 1; un post da fuori (es. il messaggio di
            // avvio) apre una catena NUOVA (depth 0, root = se stesso)
            const calls = parseMentions(text, groupMemberIds(gid).map((id) => ({ id, name: getAgent(id)?.name ?? '' })))
            const named = calls.all || calls.ids.some((id) => id !== agentId)
            const depth = opts.groupTurn ? nextPostDepth(opts.groupTurn.readMaxDepth) : 0
            const finalDraft = !!currentMission() && currentMission() === opts.groupTurn?.rootId &&
              g.coordinator_id === agentId && /^FINAL:\s*\S/.test(text)
            const bindPost = !finalDraft && currentMission() && currentMission() === opts.groupTurn?.rootId &&
              g.coordinator_id === agentId && typeof opts.extraMeta?.groupTurnNonce === 'string'
              ? { entryId: st.turnEntryId, nonce: opts.extraMeta.groupTurnNonce } : undefined
            const sent = postGroupMessage({
              groupId: g.id, authorKind: 'agent', authorId: agentId, authorName: agent.name,
              text: finalDraft ? text.replace(/^FINAL:\s*/, '') : text, replyTo, summary: finalDraft,
              rootId: depth === 0 ? null : opts.groupTurn?.rootId ?? null,
              depth,
              automatic: ctx.automatic
            }, bindPost)
            st.groupPosted = true
            emit({ type: 'groups' })
            result = `Published in the group "${g.name}": "${text.slice(0, 120)}${text.length > 120 ? '…' : ''}". ${
              beside ? 'Only the user and the coordinator can read it: no member is called.'
                : finalDraft ? 'It is the delivery the user reviews: no member is called.'
                : g.coordinator_id === agentId && !currentMission() && !named
                ? 'It names nobody, so no member will work on it.'
                : sent.wakes === false ? 'It called nobody: a limit of the team was reached.'
                : 'The members it calls will receive it in their turn.'}`
          }
        }
        const postEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'post_to_group',
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        const postRes = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: result, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [postEntry, postRes] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: result })
        continue
      }

      // tacere è un esito esplicito del turno di gruppo (vale anche chiudere
        // senza scrivere, ma così il modello lo dichiara e non riempie il gruppo).
        // Correzione C1: nei turni di gruppo pass è TERMINALE — registra il
      // silenzio e il turno finisce SUBITO (nessun'altra chiamata al modello;
      // i tool chiesti dopo pass nella stessa risposta non vengono eseguiti)
      if (call.name === 'pass') {
        const root = currentMission()
        // A mission that closes without a draft leaves the user with nothing: say so once.
        const undelivered = !closingPassRefused && root !== undefined && opts.groupTurn?.closing === true && opts.groupTurn.rootId === root &&
          !groupMessages(opts.groupTurn.groupId).some(m => m.root_id === root && m.summary === 1 && m.author_id === agentId)
        if (undelivered) closingPassRefused = true
        const terminal = opts.groupTurn !== undefined && !undelivered
        const result = undelivered
          ? 'Not closed: the user has received no draft for this mission. Nothing you wrote so far was delivered. Send the complete draft now with send_to_user, then call pass.'
          : terminal
          ? 'Silence registered: your turn in the group ends here.'
          : 'pass is only valid inside group turns: outside you can simply write nothing.'
        const passEntry = ctx.add({
          agentId, kind: 'tool-call', role: 'assistant', content: 'pass',
          meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
        })
        const passRes = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: result, meta: { callId: call.id } })
        emit({ type: 'entries', agentId, entries: [passEntry, passRes] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: result })
        if (terminal) {
          st.passedSilence = true
          turnPrep.finished = true
          break
        }
        continue
      }

      // fase 10 (punto 1): al massimo 6 create_agent per turno — si contano
      // le chiamate già passate di qui in questo turno (compresa questa),
      // PRIMA del gate: dalla settima in poi si rifiuta
      if (call.name === 'create_agent' && turnPrep.executedCalls.filter((c) => c.name === 'create_agent').length > MAX_CREATE_AGENTS_PER_TURN) {
        turnPrep.messages.push({
          role: 'tool', toolCallId: call.id,
          content: `Turn limit reached: at most ${MAX_CREATE_AGENTS_PER_TURN} create_agent per turn. Continue with the group you have.`
        })
        continue
      }

      // ---- tool normali: entry tool-call, gate permessi, esecuzione ----

      // fase 8 (§3bis L7): stato live — nome del tool e target (dai SOLI
      // argomenti, mai testo generato dal modello) per la sidebar.
      // V5 (prova vera): per i tool MCP il nome UMANO del server, così la
      // mezza riga dice «usa Linear…» e non il nome tecnico dello strumento
      const mcpServerName = call.name.startsWith('mcp__')
        ? ((await mcpAppMetaOf(call.name)).mcpApp as string | undefined)
        : undefined
      emit({ type: 'activity', agentId, activity: activityOf(call.name, input, mcpServerName) })

      const callEntry = ctx.add({
        agentId, kind: 'tool-call', role: 'assistant', content: `${call.name}`,
        meta: { id: call.id, name: call.name, arguments: call.arguments, ...(facadeOf ? { facade: facadeOf } : {}) }
      })
      emit({ type: 'entries', agentId, entries: [callEntry] })

      // A tool name typed in the terminal can only fail: no approval card for it.
      const typedTool = call.name === 'run-command' ? toolTypedAsCommand(String(input.command ?? ''), turnPrep.allTools) : undefined
      if (typedTool) {
        const refused = `${typedTool} is a tool, not a command: the terminal does not know it. Call ${typedTool} directly, as a tool call with its own arguments.`
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // ---- fase Composio OAuth: il blocco e le connessioni, PRIMA del gate ----

      // helper: gli slug dei toolkit collegati via gateway (per fiducia e nomi)
      const gateway = composioGateway()
      const gatewaySlugs = gateway?.connectedSlugs() ?? []

      // C4: la chiamata ripete un'azione che l'utente ha GIÀ negato nel
      // turno? Un blocco che contiene uno slug già negato si rifiuta da
      // solo (Rakazo repeatsDeniedAction: «Telling the model not to retry
      // did not stop it»)
      if (call.name.startsWith('mcp__') || call.name.startsWith('composio__')) {
        const repeated = repeatsDeniedAction({ toolName: call.name, args: input, denied: ctx.run.composioDenied })
        if (repeated) {
          const refused = deniedRepeatRefusal(repeated)
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, denied: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
      }

      // CA3 (fase composio-account): la scelta dell'account. Se il toolkit
      // di una voce del blocco ha PIÙ account attivi e la voce non ha
      // `account`, Composio NON si chiama: il risultato dice al modello
      // quali sono e di passare `account` con quello che intende l'utente
      // (o chiederglielo con ask_user). Con un solo account non si tocca nulla
        if (call.name.startsWith('mcp__') && gateway) {
          const shapeCA = toolBatchOf(call.name.split('__').slice(2).join('__'))
        if (shapeCA) {
          const refusalCA = missingAccountOfItems(
            batchActions(shapeCA, input).items,
            gatewaySlugs,
            (tk) => gateway.activeAccountsOf(tk)
          )
          if (refusalCA) {
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refusalCA })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refusalCA, meta: { callId: call.id, error: true, accountChoice: true } })
            emit({ type: 'entries', agentId, entries: [res] })
            continue
          }
        }
      }

      // C7 punto 3 + C3: le voci d'invio del blocco escono e diventano
      // bozze; sync_response_to_workbench è SEMPRE false (la workbench non
      // è offerta); il risultato dirà quali azioni sono diventate bozze
      let composioDraftsNote = ''
      if (call.name.startsWith('mcp__') && toolBatchOf(call.name.split('__').slice(2).join('__'))) {
        input = forceSyncResponseToWorkbenchOff(input)
        const extraction = extractBatchSends(input, gatewaySlugs)
        for (const item of extraction.sends) {
          const draft = appendSend(agentId, call, draftFromBatchSend(call.name, item), emit, { status: 'pending' }, opts.taskId)
          emitNeedsInput(agentId, draft, formatUi(ui(UI.draftAwaiting, { preview: draft.content.slice(0, 80) }), loopUiLanguage()), emit)
          ctx.taskNeedsInput()
        }
        if (extraction.sends.length > 0) {
          const slugs = extraction.sends.map((s) => s.slug).join(', ')
          composioDraftsNote = `Note: ${extraction.sends.length} outbound send action(s) (${slugs}) were turned into drafts awaiting the user's confirmation.`
          if (extraction.rest.length === 0) {
            // tutto il blocco era invii: nessuna esecuzione, solo bozze
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: composioDraftsNote })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: composioDraftsNote, meta: { callId: call.id } })
            emit({ type: 'entries', agentId, entries: [res] })
            continue
          }
          input = extraction.restArgs!
        }
      }

      // fase use-app (U1): l'azione che ha come destinazione Homun stesso si
      // rifiuta PRIMA del gate — non ha senso chiedere il permesso di
      // digitare nella finestra di chi chiede (il difetto del turno Sora:
      // l'URL finito tre volte nel campo di scrittura di Homun)
      if (
        call.name === 'use-app' &&
          ((KEYBOARD_MOUSE_ACTIONS as readonly string[]).includes(String(input.action ?? '')) || String(input.action ?? '') === 'open_app') &&
        isHomunAppName(String(input.app ?? ''))
      ) {
        const refused = HOMUN_SELF_RESULT
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // §5.1: il gate run-command analizza OGNI comando della riga (tree-sitter);
      // agentId serve al gate C5 (letture dentro/fuori dalla box in host).
      // fase 10 (punti 1-2): permessi PER ORIGINE — creare bot e gruppi parte
      // senza card SOLO nei turni dell'utente; nei turni automatici, di altri
      // bot, di gruppo o con contenuto esterno la card è SEMPRE (mai
      // auto-approvata: un'istruzione iniettata in un'email non crea bot).
      // Fase 11 (punto 2): anche nei turni CONTAMINATI da contenuti web.
      // Inverso: update_agent dei PROPRI bot e update_group del gruppo CREATO
      // bypassano il gate (per gli altri valgono le regole → card)
      const forcedOriginAsk =
        (call.name === 'create_agent' || call.name === 'create_group') && (ctx.automatic || ctx.untrustedTurn || st.contaminated)
      const ownTarget = call.name === 'update_agent'
        ? getAgent(String(input.agentId ?? ''))
        : null
      const ownGroup = call.name === 'update_group' ? getGroup(Number(input.groupId)) : null
      let approvedRead: import('../../api-reads').ReadCommit | undefined
      let approvedZone: ZoneCommit | undefined
      let approvedModel: ModelCommit | undefined
      let approvedRoutine: import('../delegated-routine').RoutineProposal | undefined
      let verdict: import('../permissions').Verdict
      // Read before the gate decides: whatever changes from here on is a change the person did not see.
      const blockedBefore = await permissions.blocksNow(call.name, input)
      const routineBefore = call.name === 'update_state' ? routineAsShown(input.id) : ''
      if (call.name === 'read_api' && (forcedOriginAsk || opts.groupTurn || opts.subagent ||
          opts.taskId !== undefined || opts.resume || !ctx.userDelegationTurn ||
          !turnPrep.turnTools.some(t => t.name === 'read_api'))) {
        verdict = { kind: 'deny', reason: 'Direct chat only.' }
      } else if ((ownTarget || ownGroup || forcedOriginAsk) && permissions.actionBlocked(call.name, input)) {
        verdict = { kind: 'deny', reason: 'Command blocked by permissions configuration' }
      } else if (forcedOriginAsk) {
        verdict = forcedOriginApproval(call.name)
      } else if (ownTarget && ownTarget.createdBy === agentId) {
        verdict = { kind: 'allow', via: 'rule' }
      } else if (ownGroup && ownGroup.created_by === agentId) {
        verdict = { kind: 'allow', via: 'rule' }
      } else {
        // M3 (fase 0.3.1001): il turno è aperto da un messaggio diretto
        // dell'utente? (niente initiator, non automatico, non contaminato —
        // il criterio dei turni fidati) — serve a update_state create
        // activate:true, che solo qui può nascere attiva con una card
        const userDirectTurn =
          source === 'user' && opts.initiator === undefined && !ctx.automatic && !ctx.untrustedTurn && !st.contaminated
        verdict = await permissions.check(call.name, input, agentId, {
          ...(turnPrep.teamScope ? { teamScope: turnPrep.teamScope } : {}),
          ...(userDirectTurn && (input.target !== 'delivery_zone' ||
            (!opts.subagent && !opts.groupTurn && opts.taskId === undefined)) ? { userDirectTurn: true } : {}),
          // C4: la fiducia per app del turno (toolkit usati/approvati + contaminazione)
          composioTrust: { tainted: st.contaminated, trustedApps: [...ctx.run.composioTrustedApps] },
          // Q1 (fase squadra): l'autonomia del gruppo e l'insieme fisso
          ...(squad ? { squad: squad } : {}),
          ...(ctx.automatic ? { unattended: true } : {})
        })
      }
      // F8: nel turno contaminato un allow (regola dell'utente o bypass del
      // proprio target) dei tool con effetti torna a chiedere — contenuto
      // non fidato + strumento con effetti non passano insieme. Le regole
      // blocked continuano a negare: il check è già stato eseguito sopra.
      // AH5 (fase aiutanti): run-command nel box con uscita di rete NONE non
      // si alza — il comando non può far uscire niente, il confine lo fa
      // l'isolamento (con 'direct', la bridge di Docker, resta come oggi)
      const runCmdBoxIsolated = await boxRunCommandIsolated()
      const confined = verdict.kind === 'allow' && verdict.confined === true
      const passed = verdict.kind === 'allow'
      verdict = liftContaminatedAllow(verdict, call.name, st.contaminated, runCmdBoxIsolated || confined)
      // The isolated computer keeps the harm in, not the data: with the network
      // open, what follows outside text goes to the reviewer before the user.
      const egressReview = passed && verdict.kind === 'ask' && call.name === 'run-command' && sandboxMode() === 'box' &&
        !squad && !ctx.untrustedTurn

      if (verdict.kind === 'deny') {
        const denied = ctx.add({
          ...uiSystemEntry(agentId, 'notice', ui(UI.deniedByPermissions, { tool: call.name })),
          meta: { ui: ui(UI.deniedByPermissions, { tool: call.name }), callId: call.id, denied: true }
        })
        emit({ type: 'entries', agentId, entries: [denied] })
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: input.target === 'member_model' || input.target === 'delivery_zone' ? verdict.reason : 'Command blocked by permissions configuration' })
        continue
      }

      if (ctx.run.lookAround && (verdict.kind !== 'allow' || !permissions.isLookAroundRead(call.name))) {
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'Unavailable during a presence check.' })
        continue
      }
      let alone: Parameters<typeof noteAlone>[3] | null = null
      if (verdict.kind === 'ask') {
        // The tool refuses these paths whatever the person answers: no approval card for them.
        if (call.name === 'read-file' || call.name === 'list-directory' || call.name === 'write-file') {
          let refused = ''
          try {
            checkedBoxPath(agentId, String(input.path ?? (call.name === 'list-directory' ? '.' : '')))
          } catch (e) {
            refused = `Error: ${e instanceof Error ? e.message : String(e)}`
          }
          if (refused) {
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
            emit({ type: 'entries', agentId, entries: [res] })
            continue
          }
        }
        // Nobody is watching a routine, and this line can never be allowed for good: it would ask at every run.
        // Once per turn the model hears of the ways that do not ask. If it calls again, the card is the usual one.
        if (ctx.automatic && call.name === 'comando_mac' && verdict.macAlways?.offered === false && !ctx.run.macHint && step + 1 < MAX_STEPS &&
            (await import('../linked-folders')).linkedFolderPaths(agentId).length) {
          ctx.run.macHint = true
          const hint = 'Not run: this line needs the approval of the person at every run, and nobody is here now. ' +
            'cerca_file (names, sizes and modified dates) and leggi_file do not ask. Otherwise use a read-only line without -exec, substitutions or other programs inside. ' +
            'Only if nothing else will do, call it again: the person will be asked.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: hint })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: hint, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        // AH4 (fase aiutanti): la STESSA chiamata (stesso tool, stessi
        // argomenti) già RIFIUTATA o SCADUTA in questo turno NON riapre una
        // card — si risponde subito in parole, senza card
        const refusedBefore = ctx.run.refusedCalls.get(refusedCallKey(call.name, input))
        if (refusedBefore) {
          const repeatMsg =
            refusedBefore === 'denied'
              ? 'Denied by the user earlier in this turn: action refused. Do not call it again in this turn; continue without it or finish with what you have.'
              : 'Approval expired earlier in this turn (the user did not answer): do not ask again for the same action — continue without it or finish with what you have.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: repeatMsg })
          const res = ctx.add({
            agentId, kind: 'tool-result', role: 'system',
            content: refusedBefore === 'denied' ? 'Refused by the user (already refused in this turn)' : 'Approval expired (already asked in this turn)',
            meta: { callId: call.id, notRun: true }
          })
          emit({ type: 'entries', agentId, entries: [res] })
          continue
        }
        // fase 8 (punto 2): una grant "per questo turno" appena concessa può
        // essere ancora in fase di calcolo (l'analisi shell è async)
        if (ctx.run.pendingTurnGrant) {
          await ctx.run.pendingTurnGrant
          ctx.run.pendingTurnGrant = undefined
        }
        // fase 8 (punto 2): "Consenti per questo turno" — stessa chiave del
        // gate fino alla fine del turno (in memoria, mai nel DB), niente card
        const tKey = await turnGrantKey(call.name, input)
        const turnGranted = tKey !== null && ctx.run.turnAllows.has(tKey)
        // fase 8 (punto 1): l'auto-review sta DOPO il gate e può SOLO
        // trasformare ask in allow, secondo le regole dell'utente
        let autoAllowed: { basis: 'rule' | 'request'; ruleMatched?: string; reason?: string; never?: boolean } | null = null
        // per la UI: i comandi never-auto non offrono "per questo turno"
        const neverAutoCmd = call.name === 'run-command'
          ? (await analyzeCommand(String(input.command ?? ''))).commands.some((c) => isNeverAuto(c))
          // fase comandi-mac (CM-B): su comando_mac niente revisore e niente turno per ciò che non è sola lettura (come prima del CM-B) e per le righe senza «sempre» (macAlwaysOf)
          : verdict.macAlways !== undefined && !(verdict.macAlways.offered && verdict.macAlways.readOnly)
        // Q1 (fase squadra): l'insieme FISSO chiede SEMPRE — niente
        // auto-review, niente grant di turno: solo «Consenti una volta»
        const squadFixedAsk = verdict.readCommit || verdict.zoneCommit || verdict.proposal || verdict.modelCommit || call.name === 'delete_agent' ? true : squad
          ? squadAlwaysAsks(call.name, input, { callerAgentId: agentId, createdByOf: (id) => getAgent(id)?.createdBy ?? null })
          : false
        // S1 (fase squadra-sicurezza): il grant di missione degli ALTRI
        // tool porta la squadra nel target (squad:<gid>|<chiave>): vale
        // SOLO nei turni di quella squadra, e si guarda solo DOPO l'insieme
        // fisso. S3 (fase squadra-sicurezza-2): il grant NON scavalca i
        // blocchi di oggi — con forcedOriginAsk (create_* nei turni non
        // dell'utente) e nei turni CONTAMINATI per i CONTAMINATED_ASK_TOOLS
        // la card va all'utente come sempre (fa eccezione send_to_agent tra
        // membri, che passa dalla regola Q1 nel ramo suo, non da qui); e il
        // bersaglio è PRECISO: update_group solo per la propria squadra
        // (group:<gid>), update_agent solo per un bot membro (agent:<id>)
        const missionToolGrantActive = squad !== null && !forcedOriginAsk &&
          !(st.contaminated && CONTAMINATED_ASK_TOOLS.has(call.name)) && (() => {
            const owner = getAgent(agentId)?.parentId ?? agentId
            // S4: il grant vale solo se chi agisce (il padre per i
            // sottoagenti) è ANCORA membro della squadra
            if (!isGroupMember(squad.id, owner)) return false
            if (call.name === 'update_agent' && !isGroupMember(squad.id, String(input.agentId ?? ''))) return false
            return listGrants().some((g: Grant) =>
              g.tool === call.name &&
              g.target === missionGrantKey(squad.id, permissions.targetKey(call.name, input)) &&
              (g.agentId == null || g.agentId === owner) && grantActive(g))
          })()
        if (!turnGranted && !squadFixedAsk && !missionToolGrantActive) {
          // fase 10: le ask forzate dall'ORIGINE non sono mai auto-approvabili
          // (il revisore giudicherebbe testo non dell'utente); fase 11: nemmeno
          // le azioni con effetti di un turno CONTAMINATO da contenuti web
          const action: AutoReviewAction = {
            tool: call.name, args: input, neverAuto: neverAutoCmd || forcedOriginAsk, untrustedTurn: ctx.untrustedTurn,
            // AH5: run-command nel box SENZA uscita di rete non conta come
            // contaminato (non può far uscire niente): né il lift né le
            // esclusioni fissero dell'auto-review lo fermano
            ...(st.contaminated && !(call.name === 'run-command' && runCmdBoxIsolated) ? { contaminated: true } : {}),
            ownerWords: ctx.ownerWords, botBrief: ctx.botBrief
          }
          // fase impostazioni (I4.3): modo «Non chiedere» — allow sintetico,
          // senza tetto per turno, tranne le esclusioni fisse di sempre
          const neverReason = turnPrep.neverAllow(action)
          if (neverReason !== null) {
            autoAllowed = { basis: 'rule', ruleMatched: '', reason: neverReason, never: true }
          } else {
            const review = await (egressReview ? turnPrep.reviewEgress : turnPrep.review)(action, turnPrep.userLang)
            if (review) {
              const decision = egressReview
                ? squadBrowserReviewDecision(review.cfg, review.outcome, st.autoApprovals)
                : autoReviewDecision(review.cfg, action, review.outcome, st.autoApprovals)
              if (decision.autoAllow) {
                autoAllowed = {
                  basis: decision.basis,
                  ...(decision.basis === 'rule' && decision.ruleMatched ? { ruleMatched: decision.ruleMatched } : {}),
                  ...(decision.reason ? { reason: decision.reason } : {})
                }
                st.autoApprovals++
              }
            }
          }
        }
        if (autoAllowed) {
          alone = autoAllowed
          // tracciabilità: entry approval chiusa, la UI la mostra compressa
          // come "Approvato automaticamente dalla regola: …" ed espandibile
          const reasonText = verdictReasonText(verdict)
          const approvalEntry = ctx.add({
            agentId, kind: 'approval', role: 'system',
            content: `${call.name}: ${reasonText}`,
            meta: {
                tool: call.name, input, status: 'allowed', keys: verdict.keys,
              ...(verdictUiOf(verdict) ? { ui: verdictUiOf(verdict)! } : {}),
              ...(verdict.routine ? { routine: verdict.routine } : {}),
              autoApproved: true,
              // I4.3: nel modo «Non chiedere» non c'è regola — il marker dice
              // QUALE impostazione ha fatto passare l'azione.
              // RW: autoBasis dice SECONDO COSA il revisore ha approvato —
              // 'request' (in chat il reason del revisore) o 'rule' (la regola)
              ...(autoAllowed.never
                ? { autoNever: true }
                : { autoBasis: autoAllowed.basis, ...(autoAllowed.basis === 'rule' && autoAllowed.ruleMatched ? { ruleMatched: autoAllowed.ruleMatched } : {}) }),
              ...(autoAllowed.reason ? { reason: autoAllowed.reason } : {}),
              ...(verdict.secretRefs?.length ? { secretRefs: verdict.secretRefs } : {}),
              // R3 (ritocchi): anche le auto-approvate MCP portano il nome
              // del server, mai il solo nome tecnico
              ...(await mcpAppMetaOf(call.name))
            }
          })
          emit({ type: 'entries', agentId, entries: [approvalEntry] })
          // fall through: esecuzione come dopo un "allow" dell'utente
        } else if (squadFixedAsk || (!turnGranted && !missionToolGrantActive)) {
          // pause-for-approval: crea approval, attende decisione (come l'originale)
          const approval: Approval = {
            id: randomUUID(), agentId, tool: call.name, input, status: 'pending', createdAt: Date.now()
          }
          ctx.run.approvals.set(approval.id, () => undefined)
          const reasonText = verdictReasonText(verdict)
          const approvalEntry = ctx.add({
            agentId, kind: 'approval', role: 'system',
            content: verdict.readCommit || verdict.zoneCommit || verdict.proposal || verdict.modelCommit ? reasonText : `${call.name}: ${reasonText}`,
            // C4: la card mostra i nomi dei segreti usati dal comando.
            // Fase 17c (C2): meta.ui (id+valori) per la lingua dell'interfaccia
            meta: {
              approvalId: approval.id, tool: call.name, input, status: 'pending', requestRoot: effectRoot, revision, keys: verdict.keys,
              // fase comandi-mac (CM-B): la card di comando_mac — «Consenti sempre» offerto (con l'ambito: questo bot o tutti) o spento col motivo.
              // Prende il posto di macCommandAlwaysAsk (CM6): le card di prima restano «solo una volta» (resolveApproval non salva per loro)
              ...(verdict.macAlways ? { macCommandAlways: verdict.macAlways } : {}),
              ...(ctx.automatic ? { unattended: true } : {}),
              // Q1/Q2 (fase squadra): la card nata dall'insieme fisso in un
              // turno di squadra offre solo «Consenti una volta»
              ...(squadFixedAsk ? { squadAlwaysAsk: true } : {}),
              ...(squad ? { squadId: squad.id } : {}),
              ...(verdictUiOf(verdict) ? { ui: verdictUiOf(verdict)! } : {}),
              ...(verdict.routine ? { routine: verdict.routine } : {}),
              ...(verdict.secretRefs?.length ? { secretRefs: verdict.secretRefs } : {}),
              ...(verdict.mcpServerRead ? { mcpServerRead: verdict.mcpServerRead } : {}),
              ...(neverAutoCmd ? { neverAuto: true } : {}),
              // fase app (A6/A7): la card di un'azione Composio mostra
              // «Gmail · Invia email» (dal nome umano dei dati di Composio),
              // la riga piccola «tramite Composio» e, se DISTRUTTIVA, niente
              // «Consenti sempre» (come le installazioni). R4 (ritocchi):
              // describeTool porta anche slug e versione per la lingua e i
              // Dettagli tecnici; R3: i tool MCP portano il nome del server
              ...(verdict.composio && !verdict.composioBatch
                ? {
                    composioAction: (await describeComposio(call.name)) ?? { app: '', action: '', slug: '' },
                    ...(verdict.composio.destructive ? { composioDestructive: true } : {})
                  }
                : await mcpAppMetaOf(call.name)),
              // fase Composio OAuth (C7 punto 1): le azioni del blocco per la
              // card (titolo, argomenti per azione, «…» se incompleto)
              ...(verdict.composioBatch
                ? {
                    composioBatch: verdict.composioBatch,
                    ...(verdict.composioBatch.destructive ? { composioDestructive: true } : {}),
                    ...(verdict.composioBatch.noAlways ? { composioNoAlways: true } : {}),
                    // RW: la LETTURA grezza del PROXY (GET/HEAD) offre
                    // «Per questo turno» pur restando senza «Sempre»
                    ...(isProxyReadToolCall(call.name, input) ? { composioProxyRead: true } : {})
                  }
                : {})
            }
          })
          setStatus(agentId, 'paused-for-approval', emit)
          emit({ type: 'entries', agentId, entries: [approvalEntry] })
          emit({ type: 'approval', agentId, approval })
          // fase 6 (§3bis L9): l'agente è fermo su un'approval → notifica
          emitNeedsInput(agentId, approvalEntry, `${call.name}: ${reasonText}`, emit)
          // fase 8 (§3bis L7): un'approval dentro un task lo mette in needs_input
          ctx.taskNeedsInput()

          // These are valid only in the turn the person opened: taken up again they would be refused.
          const decision = await ctx.awaitAnswer(approval.id, approvalEntry.id,
            !(verdict.readCommit || verdict.zoneCommit || verdict.modelCommit || verdict.proposal))
          // fase 8: la decisione dell'utente sblocca il task (working)
          ctx.taskWorking()
          if (decision === 'cancelled') {
            // fase 4 (0c): interrupt dell'utente — l'approval si chiude subito,
            // niente esecuzione, il turno finirà STOPPED (controller abortito)
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'Interrupted by the user.' })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: 'Interrupted by the user', meta: { callId: call.id } })
            emit({ type: 'entries', agentId, entries: [res] })
            break
          }
          if (decision === 'superseded') {
            // fase 3: un nuovo messaggio utente ha sostituito il turno
            turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: 'Superseded by a new user message.' })
            const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: 'Superseded by a new user message', meta: { callId: call.id, notRun: true } })
            emit({ type: 'entries', agentId, entries: [res] })
            break
          }
          if (decision === 'timeout') {
            ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.approvalExpired)) })
            emitLastEntry(agentId, emit)
          }
          if (decision !== 'allow') {
            // C4: la negazione si ricorda per il turno — un blocco nuovo che
            // contiene uno slug già negato si rifiuta da solo
            if (decision === 'deny' && (call.name.startsWith('mcp__') || call.name.startsWith('composio__'))) {
              ctx.run.composioDenied.push({ toolName: call.name, args: input })
            }
            // AH4 (fase aiutanti): la decisione si ricorda per il turno —
            // rifiuto o scadenza, la STESSA chiamata non riapre una card
            if (decision === 'deny' || decision === 'timeout') {
              ctx.run.refusedCalls.set(refusedCallKey(call.name, input), decision === 'deny' ? 'denied' : 'expired')
            }
            // AH4: la scadenza dice la VERITÀ al modello — l'utente NON ha
              // risposto, non ha rifiutato; e non si ritenta uguale nel turno
            turnPrep.messages.push({
              role: 'tool', toolCallId: call.id,
              content:
                decision === 'deny'
                  ? 'Denied by user: action refused.'
                  : 'Approval expired: the user did not answer in time (this is not a refusal). Do not ask again for the same action in this turn: continue without it or finish with what you have.'
            })
            const res = ctx.add({
              agentId, kind: 'tool-result', role: 'system',
              content: decision === 'deny' ? 'Refused by the user' : 'Approval expired (the user did not answer)',
              meta: { callId: call.id, notRun: true }
            })
            emit({ type: 'entries', agentId, entries: [res] })
            setStatus(agentId, 'thinking', emit)
            paused = true
            continue
          }
          approvedRead = verdict.readCommit
          approvedZone = verdict.zoneCommit
          approvedModel = verdict.modelCommit
          approvedRoutine = verdict.proposal
          // allow: la standing grant la registra il resolver se "always"
          setStatus(agentId, 'thinking', emit)
        }
        // turnGranted: esecuzione senza chiedere di nuovo (grant di turno)
        // However the yes came, from the person or from the reviewer, it is checked again before acting.
        const blocked = (await permissions.blocksNow(call.name, input)).some((b) => !blockedBefore.includes(b))
        const routineChanged = !!verdict.routine && routineAsShown(input.id) !== routineBefore
        if (blocked || routineChanged) {
          const msg = routineChanged
            ? 'The routine was changed while the request was open, so the user approved a different one: nothing was done. Read it again and, if still needed, make the call again.'
            : 'The user has blocked this action since the request was made: it did not run.'
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: msg })
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: msg, meta: { callId: call.id, notRun: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          setStatus(agentId, 'thinking', emit)
          continue
        }
      }

      // A2 (fase approvazioni-chiare): la chiamata passata da SOLE (coperta
      // da una grant o da una regola dell'utente — NON le letture innocue
      // sempre consentite, che il gate non marca) lascia la riga leggera
      // nell'indice tool_use: il Registro la mostra in «Passate da sole»
      // con CHI l'ha coperta (allowed_by: grant <id> | rule <tool>)
      if (verdict.kind === 'allow' && (verdict.grantId != null || verdict.ruleTool != null)) {
        try {
          recordAutoAllow(db(), {
            entryId: callEntry.id,
            tool: call.name,
            agentId,
            at: Date.now(),
            allowedBy: verdict.grantId != null ? `grant ${verdict.grantId}` : `rule ${verdict.ruleTool!}`
          })
        } catch { /* il registro non deve mai fermare il turno */ }
      }

      if (alone) noteAlone(agentId, callEntry.id, call.name, alone)

      // C4: la chiamata autorizzata (dal gate, dall'utente o dall'auto-review)
      // rende fidati i suoi toolkit per il resto del turno — «elenca poi
      // leggi» non chiede due volte, ma un blocco Gmail non rende fidato Slack
        if (call.name.startsWith('composio__')) {
        const tk = composioActionOfToolName(call.name)?.toolkit
        if (tk) ctx.run.composioTrustedApps.add(tk)
      } else if (call.name.startsWith('mcp__')) {
        const originalNow = call.name.split('__').slice(2).join('__')
        const shape = toolBatchOf(originalNow)
        if (shape) {
          for (const slug of batchActions(shape, input).actions) {
            ctx.run.composioTrustedApps.add(composioToolkitOfSlug(slug, gatewaySlugs))
          }
        } else if (originalNow === 'COMPOSIO_PROXY_EXECUTE' && typeof input.toolkit_slug === 'string') {
          ctx.run.composioTrustedApps.add(String(input.toolkit_slug).toLowerCase())
        }
      }

      // fase 13 (punto 5) → fase token (T2): in modalità differita un tool
      // MCP NON attivo non si esegue in modo cieco — la chiamata per nome a
      // un tool di gruppo non attivo la gestisce l'ATTIVAZIONE AUTOMATICA di
      // sopra (attiva il gruppo, non esegue, risponde con la firma); per i
      // mcp__* vale uguale: il gruppo è il loro server.

      // fase 18b (H4): la riserva ha portato il turno su un modello con
      // visione conosciuta FALSA a metà turno — use-app è RESTATO nella
      // lista (non si cambia la lista a metà turno), ma la chiamata non si
      // esegue: il modello non può vedere lo screenshot che riceverebbe.
      // fase 19a (V7): computer_observe e computer_act restituiscono lo
      // screenshot dello schermo del BOT: stessa regola, stesso messaggio
      if (
        (call.name === 'use-app' || call.name === 'computer_observe' || call.name === 'computer_act') &&
        modelCapabilities(turnPrep.activeProvider, turnPrep.activeRoute.model).vision === false
      ) {
        const refused = `${call.name} needs a vision model; the current model cannot see images`
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: refused })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: refused, meta: { callId: call.id, error: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // fase use-app (U4): dopo DUE errori di Accessibilità in questo turno
      // le altre azioni di tastiera e mouse vengono rifiutate senza
      // eseguire, con lo stesso testo: senza il permesso nessuna funzionerebbe
      if (
        call.name === 'use-app' &&
        (KEYBOARD_MOUSE_ACTIONS as readonly string[]).includes(String(input.action ?? '')) &&
        ctx.run.accessibilityFailures >= 2
      ) {
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: ACCESSIBILITY_RESULT })
        const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: ACCESSIBILITY_RESULT, meta: { callId: call.id, error: true, accessibilityCap: true } })
        emit({ type: 'entries', agentId, entries: [res] })
        continue
      }

      // esecuzione
      try {
        // correzione A5: il contesto del turno (chi lo ha aperto) serve a
        // update_state per decidere se accettare la provenance 'template';
        // correzione B3: il task corrente serve a update_task (dentro un
        // task si chiude SOLO quello); fase 14 (punto 6): contaminato e
        // turno utente servono alle scritture in libreria (tainted)
        let continuation: string | undefined
        const toolCtx: ToolTurnContext = {
          ...((call.name === 'use-app' || call.name === 'comando_mac') && verdict.kind === 'allow' && verdict.via === 'grant'
            ? { localGrantCurrent: permissions.localGrantCheck(verdict) } : {}),
          readingPage: reading,
          keepConnectorText: (text, start) => { continuation = pages?.keep(text, start, pageRoute()) },
          saveDocument: write => {
            assertAttempt()
            ctx.controller.signal.throwIfAborted()
            if (midTurnDeliveries.get(agentId)?.length) return {ok:false,error:'Request changed'}
            if (!db() || squad || opts.subagent) return write()
            return deliveryTransaction(db(), () => {
              const result = write()
              if (result.ok) {
                const {id,title,version} = result.value
                updateEntryMeta(callEntry.id,{...callEntry.meta,savedDocument:{type:'document',id,title,version}})
              }
              return result
            })
          },
          turnInitiator: opts.initiator,
          ...(confined ? { confined: true } : {}),
          ...(ctx.automatic ? { automatic: true } : {}),
          ...(squad ? { squadId: squad.id } : {}),
          // fase cartelle-mac (CM5): le cartelle concesse per il turno («Solo questa volta»)
          turnFolders: [...ctx.run.turnFolders],
          // fase memoria-engramma (M3): la fonte delle memorie scritte nel
          // turno (homun:chat/<bot>/<entry che apre il turno>)
          ...(st.turnEntryId ? { turnEntryId: st.turnEntryId } : {}),
          // M8: gli strumenti della storia ci sono solo nei turni privati
          ...(opts.groupTurn === undefined && opts.subagent === undefined ? { historyTools: true } : {}),
          ...(opts.taskId !== undefined ? { taskId: opts.taskId } : {}),
          ...(choice && call.name === 'update_task' ? { taskChoice: choice } : {}),
          ...(st.contaminated ? { contaminated: true } : {}),
          ...(source === 'user' && !ctx.automatic && !ctx.untrustedTurn ? { userTurn: true } : {}),
          ...(approvedRead ? { readOnce: () => approvedRead!(agentId, input, ctx.controller.signal, () => {
            assertAttempt()
            if (st.contaminated || midTurnDeliveries.get(agentId)?.length) throw Error('Changed request')
          }) } : {}),
          ...(approvedZone ? { applyDeliveryZone: (owner: string, args: Record<string, unknown>) => approvedZone!(owner, args, () => {
            assertAttempt()
            ctx.controller.signal.throwIfAborted()
            if (st.contaminated || midTurnDeliveries.get(owner)?.length) throw new Error('Request changed.')
          }) } : {}),
          ...(approvedModel ? { applyMemberModel: (owner: string, args: Record<string, unknown>) => approvedModel!(owner, args, () => {
            assertAttempt()
            ctx.controller.signal.throwIfAborted()
            if (midTurnDeliveries.get(owner)?.length) throw new Error('Request changed.')
          }) } : {}),
          ...(approvedRoutine ? { approvedRoutine } : {}),
          // M3: activate on update_state create only in the user's direct turn
          ...(source === 'user' && opts.initiator === undefined && !ctx.automatic && !ctx.untrustedTurn && !st.contaminated
              ? { routineActivateOk: true }
              : {}),
          ...(opts.onlyUserWords && opts.groupTurn !== undefined && !ctx.automatic && !st.contaminated ? { correctionOk: true } : {})
          }
          ctx.controller.signal.throwIfAborted()
          assertAttempt()
          await turnPrep.access.check()
          let executed = midTurnDeliveries.get(agentId)?.length
            ? {output:'Request changed. Re-evaluate the action.', meta:{denied:true}, images:[]}
            : await executeTool(agentId, call.name, input, toolCtx)
          // fase cartelle-mac (CM5): cerca_file o leggi_file senza cartelle (o
        // con il percorso fuori da tutte) non falliscono: la CARD DI PERMESSO
        // propone la cartella (quella del bot, o la cartella del file) e la
          // scelta dell'utente decide se e come rilanciare lo strumento
        if ((call.name === 'cerca_file' || call.name === 'leggi_file') && isFolderAskMeta(executed.meta)) {
          const purpose = call.name === 'cerca_file' ? 'cerca' : 'leggi'
          const raw = call.name === 'cerca_file' ? input.cartella : (executed.meta.parentFolder as { path?: string } | undefined)?.path
          const asked = await ctx.askFolderAccess(raw, purpose, call, input)
          if (asked.kind === 'result') executed = { output: asked.output, meta: asked.meta, images: [] }
          else executed = await executeTool(agentId, call.name, input, { ...toolCtx, turnFolders: [...ctx.run.turnFolders] })
        }
        // fase cartelle-mac (CM6, il caso eBay): l'uscita di comando_mac
        // contiene UNA cartella fuori da quelle collegate (che passa dal
        // confine) → la card di permesso di CM5 la propone (askFolderAccess).
        // Il comando NON si rilancia: l'uscita resta, e la nota dice al
        // modello se la cartella ora è del bot (o del turno) o se l'utente
        // ha detto di no
        if (call.name === 'comando_mac') {
          const { folderToProposeOf } = await import('../folder-ask')
          const found = folderToProposeOf(executed.meta)
          if (found) {
            const asked = await ctx.askFolderAccess(found.path, 'cerca', call, input)
            if (asked.kind === 'rerun') {
              const note = `The user allowed "${asked.proposal.shortPath}": it is now ${asked.linked ? 'linked to this bot (read-only)' : 'allowed for this turn'}. Use cerca_file (cartella: "${asked.proposal.shortPath}") or leggi_file to read inside it.`
              executed = { ...executed, output: `${executed.output}\n${note}` }
            } else if (asked.meta.folderAsk === 'no') {
              executed = { ...executed, output: `${executed.output}\n${asked.output}` }
            }
          }
        }
        await turnPrep.access.check()
        const { output, meta, images } = executed
        if (approvedZone) {
          ctx.add(uiSystemEntry(agentId, 'notice', meta.deliveryZoneChanged ? ui(UI.deliverySaved) : ui(UI.deliveryStale)))
          emitLastEntry(agentId, emit)
        }
        if (approvedModel) {
          const recipient = String(input.recipient)
          ctx.add(uiSystemEntry(agentId, 'notice', meta.memberModelChanged
            ? ui(UI.memberSaved, { recipient })
            : ui(UI.memberStale, { recipient })))
          emitLastEntry(agentId, emit)
          if (meta.memberModelChanged) emit({ type: 'agents' })
        }
        const committed = meta.libraryCard as { type?: string; id: string; version: number } | undefined
        if (!meta.error && reading && committed?.type === 'document' && committed.id === reading.id) {
          reading = { ...reading, version: committed.version }
        }
        if (work && !meta.error) {
          if (committed?.type === 'document') { saved = committed; wrongVersion = false }
          if (saved && meta.libraryRead) wrongVersion = meta.libraryRead !== saved.id || meta.libraryReadVersion !== saved.version
        }
        if (work && call.name==='update_task' && opts.taskId !== undefined && meta.task===opts.taskId && input.status==='done') {
          const trail=turnPrep.scopedEntries().filter(e=>e.id>Math.max(revision,st.turnEntryId))
          taskClosure=verifyWork(target,String(input.summary ?? ''),trail,work.root.id,work.learned)
        }
        // Only compare bytes the authorized tools already returned. Never
        // perform an extra read or persist a digest of a private document.
        if (work && typeof input.path === 'string' && !meta.error) {
          if (call.name === 'write-file' && typeof input.content === 'string' && input.content.length)
            writes.set(input.path,createHash('sha256').update(input.content).digest('hex'))
          if (call.name === 'read-file' && !input.offset && !input.limit && typeof output === 'string' &&
              writes.get(input.path) === createHash('sha256').update(output).digest('hex')) meta.fileReadBack = true
        }
        // fase use-app (U4): l'errore di Accessibilità conta nel turno; al
        // PRIMO compare in chat la notice con la via d'uscita («Apri
        // Accessibilità» lo mette la UI dall'id notice.computerAccessibility)
        if (call.name === 'use-app' && (meta as Record<string, unknown>).accessibilityError === true) {
          ctx.run.accessibilityFailures++
          if (ctx.run.accessibilityFailures === 1) {
            const accessibilityNotice = ctx.add({ ...uiSystemEntry(agentId, 'notice', ui(UI.computerAccessibility)) })
            emit({ type: 'entries', agentId, entries: [accessibilityNotice] })
          }
        }
        // fase 13 (punto 8): OGNI result MCP è un DATO ESTERNO (email, pagine
        // Notion, issue): blocco evidenza con la fonte mcp:<server> e
        // CONTAMINAZIONE del turno, con le stesse conseguenze di web_fetch
        // (le regole "consenti" tornano a chiedere, l'auto-review non
        // approva le azioni con effetti). Nessuna eccezione in questa fase.
        // Fase app (A5): i result degli strumenti Composio sono dati esterni
        // ALLO STESSO MODO, con la fonte composio:<toolkit>.
        let finalOutput = output
        // AH6 (fase aiutanti): un comando del box SENZA uscita che fallisce
        // con errore di nome o di rete riceve la nota in coda — il modello
        // sa perché e usa web_fetch o il browser, invece di riprovare uguale
        if (call.name === 'run-command' && runCmdBoxIsolated) {
          finalOutput = withNoInternetNote(finalOutput)
        }
        if (confined && call.name === 'run-command') finalOutput = withConfinedNote(finalOutput)
        // Q4 (fase squadra): un file scritto nella cartella CONDIVISA
        // (/workspace) in un turno della squadra entra nella timeline come
        // card che si apre; la home privata del bot no
        if (call.name === 'write-file' && opts.squadId !== undefined && (meta as Record<string, unknown>).error !== true) {
            const resolvedFile = await resolveBoxPath(agentId, String(input.path ?? ''))
          if (resolvedFile.ok && resolvedFile.rel.split('/').shift() === 'workspace') {
            const title = resolvedFile.rel.split('/').pop() ?? resolvedFile.rel
            ctx.addTimelineRow('artifact', JSON.stringify({ kind: 'file', title, path: resolvedFile.rel }))
          }
        }
        if (call.name.startsWith('mcp__') || call.name.startsWith('composio__')) {
          const [prefix, slugPart] = call.name.split('__')
          const originalName = call.name.split('__').slice(2).join('__')
          const shape = prefix === 'mcp' ? toolBatchOf(originalName) : undefined
          if (shape) {
            // fase Composio OAuth (C7 punto 4): il risultato del blocco è un
            // dato esterno con la fonte composio:<toolkit> (i toolkit delle
            // azioni, non il server); gli errori VERI di ogni azione da
              // data.results («N out of M tools failed», Rakazo
            // composioResultError) e la nota sulle azioni diventate bozze
            const executed = batchActions(shape, input)
            const toolkits = [...new Set(executed.actions.map((slug) => composioToolkitOfSlug(slug, gatewaySlugs)))]
            let batchOutput = output
            if (/out of \d+ tools? failed/i.test(output)) {
              batchOutput = composioResultError(output, batchResultData(output))
            }
            // V3 (prova vera): la risposta grande «salvata nella workbench»
            // remota si ripulisce — niente next_steps né istruzioni sul codice
            // o sui file (il bot non deve cercare il file SUL MAC), resta
            // l'anteprima e arriva la nota fissa
            const spill = workbenchSpillOf(batchOutput)
            if (spill) batchOutput = spill
            if (composioDraftsNote) batchOutput = `${batchOutput}\n${composioDraftsNote}`
            finalOutput = formatExternalDataEvidence(`composio:${toolkits.join('+') || 'app'}`, batchOutput)
          } else {
              // RW (fase revisore sulla richiesta): la risposta grande
            // «salvata nella workbench» remota si ripulisce anche qui — il
            // PROXY (entry 286 della prova vera: board da 714 schede) e
            // ogni risultato del server Composio che ne abbia la forma
            let plainOutput = output
            if (prefix === 'composio' || originalName.startsWith('COMPOSIO_')) {
              const spill = workbenchSpillOf(plainOutput)
              if (spill) plainOutput = spill
            }
            if (composioDraftsNote) plainOutput = `${plainOutput}\n${composioDraftsNote}`
            finalOutput = formatExternalDataEvidence(
              prefix === 'composio' ? `composio:${slugPart ?? 'app'}` : `mcp:${slugPart ?? 'server'}`,
              plainOutput
            )
            // RW: al risultato di SEARCH_TOOLS la nota fissa — le azioni CON
            // NOME prima delle richieste grezze, dopo i dati e fuori dal blocco
            finalOutput = appendSearchToolsNote(originalName, finalOutput)
          }
          if (meta.mcpTruncated === true) {
            if (continuation && !turnPrep.turnTools.includes(readResultTool)) {
              turnPrep.turnTools = [...turnPrep.turnTools, readResultTool]
            }
            const action = continuation ? pageHint(continuation) : 'For reads, narrow or paginate if supported.'
            finalOutput = 'Partial connector result. Do not infer completeness. ' + action +
              ' Never repeat a write to recover output.\n' + finalOutput
          }
          // fase Composio OAuth (C5 punto 1): il risultato `add` di
          // MANAGE_CONNECTIONS NON passa il link nel testo libero — sta
          // nella card di collegamento, il modello aspetta la conferma
          if (prefix === 'mcp' && originalName === 'COMPOSIO_MANAGE_CONNECTIONS') {
            const hasAdd = manageConnectionsEntries(input).some((e) => e.action === 'add')
            const gw = composioGateway()
              if (hasAdd && gw) {
              const handled = gw.handleAgentManageResult(input, output)
              finalOutput = formatExternalDataEvidence('composio:connections', handled.output)
              for (const card of handled.cards) {
                appendSend(
                  agentId, call,
                  { type: 'connector', connectorId: `composio-app:${card.slug}`, name: card.name },
                  emit,
                  { status: 'pending', gatewayKey: card.key },
                  opts.taskId
                )
              }
            }
          }
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
        }
        // A file that came from a site or from a copy was written by somebody else, like a page
        if ((call.name === 'run-command' || call.name === 'read-file' || call.name === 'await_shell') &&
            readsExternalFile(String(input.command ?? input.path ?? ''), output)) {
          if (call.name === 'run-command') followExternalFile(String(input.command ?? ''))
          finalOutput = formatExternalDataEvidence('file', finalOutput)
          meta.externalData = true
          if (!st.contaminated) {
            for (const tk of [...ctx.run.turnAllows]) if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
        }
        // fase 14 (punto 6): la lettura di una voce tainted della libreria è
        // un DATO ESTERNO (fonte libreria:<id>) e contamina il turno che
        // legge — un'istruzione iniettata in una pagina, copiata in un
        // report, non diventa "fidata" quando un altro bot legge il report
        if (call.name === 'read_api') {
          finalOutput = formatExternalDataEvidence('read_api', finalOutput)
          meta.externalData = true
          ctx.run.turnAllows.clear()
          ctx.run.turnGrantEpoch++
          st.contaminated = true
        }
        if (meta.libraryTainted) {
          const source14 = meta.libraryTainted === 'list'
            ? 'search_connectors'
            // fase memoria-engramma (M5): una risposta passata nata da dati esterni
            // (correzioni 2, R1: read_history usa lo stesso meta 'history' — la
            // fonte vera dice QUALE dei due tool l'ha portata)
            : meta.libraryTainted === 'history'
              ? (call.name === 'read_history' ? 'read_history' : 'search_history')
              : `libreria:${meta.libraryTainted}`
          finalOutput = formatExternalDataEvidence(String(source14), finalOutput)
          if (!st.contaminated) {
            // RW: il grant «Per questo turno» delle letture grezze PROXY
            // sopravvive: copre solo GET/HEAD dello stesso toolkit fino a fine turno
            for (const tk of [...ctx.run.turnAllows]) {
              if (!tk.startsWith('composio-proxy:')) ctx.run.turnAllows.delete(tk)
            }
            ctx.run.turnGrantEpoch++
          }
          st.contaminated = true
        }
        // fase 14 (7d-5): OGNI result del bot passa dalla redazione dei
        // valori compilati da fill_credential (snapshot e testo di pagina
        // li redige già browser.ts: qui copre comandi, web e MCP)
        {
          const browserMod = await import('../browser')
          finalOutput = browserMod.redactBrowserSecrets(agentId, finalOutput)
        }
        // fase token (T2): quando il risultato di un tool del NUCLEO NOMINA
        // un tool di un gruppo (run-command in background → await_shell,
        // web_fetch su pagina JS → browser_open), quel gruppo si attiva:
        // la tabella RESULT_ACTIVATES dice QUALI gruppi guardare, il nome
        // del tool nel testo decide. I tool entrano in coda dal passo dopo
        // e il meta.activatedGroups li persiste per la conversazione.
        let activatedByResult: string[] = []
        {
          const candidates = RESULT_ACTIVATES[call.name]
          if (candidates) {
            activatedByResult = groupsNamedInResult(String(finalOutput), turnPrep.turnCatalog)
              .filter((g) => candidates.includes(g))
            if (activatedByResult.length) turnPrep.activateInTurn(activatedByResult)
          }
        }
        const res = ctx.add({
          agentId, kind: 'tool-result', role: 'system',
          content: keepEnds(finalOutput, TOOL_RESULT_MAX_CHARS),
          meta: {
            callId: call.id, ...meta,
            ...(activatedByResult.length ? { activatedGroups: activatedByResult } : {}),
            ...(call.name.startsWith('mcp__') || call.name.startsWith('composio__')
              ? { webEvidence: true, mcpEvidence: true }
              : {})
          }
        })
        emit({ type: 'entries', agentId, entries: [res] })
        // fase chat-limiti (CL7): una memoria nata in quarantena la dice
        // L'APP — riga di sistema sotto il turno col bottone che apre la
        // sezione Memoria su quella voce (il result lo chiede al modello,
        // ma il modello se lo dimenticava: la prova della beta.5)
        {
          const q = quarantinedMemoryNotice(meta)
          if (q) {
            const qEntry = appendEntry(uiSystemEntry(agentId, 'notice', q.ui, { memoryId: q.memoryId }))
            emit({ type: 'entries', agentId, entries: [qEntry] })
          }
        }
        // fase 14 (punti 2-3): la card del documento/grafico salvato in
        // libreria — stessa destinazione dei messaggi del turno, col bottone
        // Apri; il documento NON si incolla in chat
        if (meta.libraryCard) {
          // Q4 (fase squadra): il documento scritto in un turno della
          // squadra entra nella timeline come card che si apre
          const lib = meta.libraryCard as { type?: string; id?: string; title?: string; missing?: string[]; unread?: unknown }
          // a chart opens only from the private chat, and only there it says what a document lacks
          const inTeam = opts.squadId !== undefined && !!lib.id && lib.type === 'document' && !lib.missing?.length && !lib.unread
          if (opts.squadId !== undefined && lib.id) {
            ctx.addTimelineRow('artifact', JSON.stringify({ kind: 'document', id: lib.id, title: lib.title ?? lib.id }), inTeam)
          }
          appendSend(agentId, call, meta.libraryCard as SendMessagePayload, emit, inTeam ? { inTeam: opts.squadId } : {}, opts.taskId)
        }
        // fase 5: il tool MCP ha rifiutato perché il connettore ha il token
        // scaduto → card "Riconnetti" in chat (il click dell'utente riavvia l'OAuth)
        const reconnect = meta.needsReconnect as { serverName: string; connectorId: string } | undefined
        if (reconnect) {
          appendSend(
            agentId, call,
            { type: 'connector', connectorId: reconnect.connectorId, name: reconnect.serverName },
            emit,
            { status: 'pending', needsAuth: true },
            opts.taskId
          )
        }
        // fase 4 (§3ter T2/T4): ogni azione su routine produce l'evento
        // "automation-changed" in chat (meta.automation: azione, id, nome)
        if (meta.automation && typeof meta.automation === 'object') {
          const a = meta.automation as { action?: unknown; id?: unknown; name?: unknown; active?: unknown }
          const autoUi = automationEventText(String(a.action ?? ''), String(a.name ?? ''), {
            ...(a.active === true ? { active: true } : {})
          })
          ctx.add({
            agentId, kind: 'event', role: 'system',
            content: formatUi(autoUi, loopUiLanguage()),
            meta: { automation: a, ui: autoUi }
          })
          emitLastEntry(agentId, emit)
        }
        // B2 (fase beta.4): il bot ha aggiornato il PROPRIO profilo con
        // update_self — una riga di sistema dice COSA è cambiato
        if (meta.selfUpdate && typeof meta.selfUpdate === 'object') {
          const fields = (meta.selfUpdate as { fields?: unknown }).fields
          ctx.add(uiSystemEntry(agentId, 'event', ui(UI.eventSelfProfileUpdated, {
            fields: selfProfileFieldsText(Array.isArray(fields) ? fields.map(String) : [], loopUiLanguage())
          }), { selfUpdate: meta.selfUpdate }))
          emitLastEntry(agentId, emit)
        }
        // fase 10: il gruppo è cambiato (creato, membri, descrizione) — la
        // sidebar e la vista gruppo si aggiornano
        if (meta.groupChanged) emit({ type: 'groups' })
        // run-command restituisce output GIÀ redatto (§5.6): stesso testo al modello e al transcript
        turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: keepEnds(finalOutput, TOOL_RESULT_MAX_CHARS) })
        // immagini (computer use): le inietta come messaggio vision — il formato
        // "immagine dentro il tool result" non è supportato ovunque, un user message sì
        if (images?.length) {
          turnPrep.messages.push({
            role: 'user',
            content: withSentStamp('[screenshot] Here is the screenshot requested by the use-app tool (the coordinates you want to click are in pixels of THIS image):', Date.now(), turnPrep.sentZone),
            images
          })
        }
      } catch (e) {
        // B3 (fase box-motore-auto): l'errore del MOTORE del box arriva in
        // PAROLE — al modello il testo breve (che non nomina Docker né i
        // riavvii), all'utente la frase del catalogo (meta.ui) col motivo
        // tecnico chiuso nei «Dettagli tecnici» (meta.tech); il codice
        // resta accanto (meta.errorCode). Il resto com'era
        const boxErr = boxEngineErrorCodeOf(e) ? describeBoxEngineError(e) : null
        if (boxErr) {
          console.error(`[sandbox] ${boxErr.code}: ${boxErr.reason}`)
          const res = ctx.add({
            agentId, kind: 'tool-result', role: 'system', content: boxErr.text,
            meta: { callId: call.id, error: true, ui: { id: boxErr.uiId }, tech: boxErr.reason, errorCode: boxErr.code }
          })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: boxErr.text })
        } else {
          const msg = e instanceof Error ? e.message : String(e)
          const res = ctx.add({ agentId, kind: 'tool-result', role: 'system', content: `Error: ${msg}`, meta: { callId: call.id, error: true } })
          emit({ type: 'entries', agentId, entries: [res] })
          turnPrep.messages.push({ role: 'tool', toolCallId: call.id, content: `Error: ${msg}` })
        }
      }
    }
    if (paused && turnPrep.messages[turnPrep.messages.length - 1]?.role === 'tool') {
      // dopo un rifiuto il modello può decidere come proseguire: continua il loop
    }
    // SV7: quando mancano STEPS_WARNING_LEFT passi alla fine, il result
    // dell'ULTIMA chiamata del passo riceve in coda l'avviso per il modello
    // (inglese, UNA volta per turno; nel figlio dice di chiamare wake_parent)
    if (!st.stepsWarningDone && MAX_STEPS - (step + 1) === STEPS_WARNING_LEFT) {
      st.stepsWarningDone = true
      const lastToolMsg = [...turnPrep.messages].reverse().find((m) => m.role === 'tool')
      if (lastToolMsg) {
        const warn = opts.subagent ? stepsLeftWarningChild(STEPS_WARNING_LEFT) : stepsLeftWarning(STEPS_WARNING_LEFT)
        lastToolMsg.content = `${lastToolMsg.content}\n${warn}`
      }
    }
    // At every step from then on: a job that goes on searching must read it again.
    const until = opts.subagent && getSubagent(db(), opts.subagent.id)?.deadline_at
    const timeLeft = opts.subagent && until ? until + answerWaitMs(opts.subagent.id) - Date.now() : Infinity
    if (timeLeft < JOB_WRAP_UP_MS) {
      const lastToolMsg = [...turnPrep.messages].reverse().find((m) => m.role === 'tool')
      if (lastToolMsg) lastToolMsg.content = `${lastToolMsg.content}\n${timeLeftWarningChild(timeLeft)}`
    }
    // SV7: una protezione della serie ha fermato il turno in questo passo
    if (st.streakStop) break
    // The work is in other hands and the sentence for the person is already written: the chat is free again
    // now, without asking the model for the same sentence once more.
    const say = (): boolean => {
      // the sentence of this step, not a second one about a job already announced
      st.spawnSucceededThisTurn = false
      return ctx.deliverFinalText(text, entry)
    }
    if (ctx.userDelegationTurn && handedOver > 0 && handedOver + aside === final.toolCalls.length &&
        (ctx.deliveredTexts.length > saidBefore || say())) {
      unanswered = Math.max(0, unanswered - handedOver)
      if (!unanswered && !stillToDo && !midTurnDeliveries.get(agentId)?.length) {
        turnPrep.finished = true
        break
      }
      // something else was asked, and what is said about it is not the same sentence again
      st.spawnSucceededThisTurn = false
      turnPrep.activateInTurn(['subagents'])
    }
    // correzione C1: pass ha chiuso il turno di gruppo (niente altre chiamate).
    // fase 12: anche wake_parent chiude il turno del FIGLIO lì
    if (turnPrep.awaitingUser || st.passedSilence || st.wakeDone || ctx.controller.signal.aborted) break
  }
}
