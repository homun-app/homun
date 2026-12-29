// Tipi condivisi tra main, preload e renderer (rispecchiano il modello del Grok Bot originale)
// Questo file è il barrel: ogni dominio vive in src/shared/types/<dominio>.ts.

export type { ChatGalleryImage } from './chat-images'
// OBD2 (fase onboarding-b-dettagli): le righe del piano della preparazione
export type { BoxSetupRowId } from './box-setup-plan'
// OBD3 (fase onboarding-b-dettagli): il progresso strutturato del build
export type { BuildProgress } from '../main/sandbox/build-progress'
// B3 (fase b20-bug): il contratto del «Connetti» in un passo (tempi e esiti)
export type { AppConnectFailReason, AppConnectFailureInfo, AppConnectPhase } from './app-connect'
export type { SkillCatalogEntry } from './skill-catalog'

export type { AgentStatus, BotFamily, BotColor, AgentAvatar, AgentFolderMode, AgentFolderInfo, Agent } from './types/agent'
export type { EntryKind, TurnEnd, WidgetOption, DraftVia, DraftFieldMap, DraftExtraArg, DraftSendHint, SendMessagePayload, SendMessageMeta, TranscriptEntry, TurnRetry, TurnRetryResult, UiText, Localized } from './types/messages'
export type { ProviderKind, ProviderConfig, SealedKey, ProviderPublic, ProviderSaveInput, ProviderProbeResult, LocalModelStatusRpc, MainModel, ThinkingSetting, ModelInfo, ModelPrice, ModelPriceMap, ModelCapabilities, FallbackRoute, ModelUsageRow, UsageWorkCount } from './types/models'
export type { GrantScope, RoutineConsent, PermissionMode, PermissionRule, PermissionsConfig } from './types/permissions'
export { grantScopeOf } from './types/permissions'
export type { OnboardingStepId, OnboardingState, OnboardingProviderPath, OnboardingStatus } from './types/onboarding'
export type { ApprovalsMode, Approval, AutoReviewSettings } from './types/approvals'
export { DEFAULT_AUTO_REVIEW, approvalsModeOf } from './types/approvals'
export type { SandbotEvent } from './types/events'
export type { ScreenStatus, BoxRuntime, BoxNetworkIssue, FileEntry, FilesListResult, FilesReadResult, FilesImportResult, ActivityItem, ReadingPageMeta, ReadingPageRef, DiskSpaceRow, EngineStatusInfo, BoxSetupPhase, BoxSetupError, BoxSetupState, DiskSpaceInfo } from './types/box'
export type { SandbotApi } from './types/api'
export type { RoutineInfo, RoutineCard, RoutineModelPatch, EveryScheduleSpec, ScheduleTrigger, FolderWatchTrigger, ConnectorPollTrigger, WebhookTrigger, PresenceReturnTrigger, RoutineTrigger, TriggerEventPayload, RoutineSuggestion } from './types/routines'
export type { MemoryNoteInfo, MemoryVersionInfo, MemoryNoteDetail, MemoryHitExplain, MemorySearchHitInfo, MemoryOverview, MemoryPurgeResult } from './types/memory'
export type { SkillSourceKind, SkillOrigin, SkillLibraryEntry, SkillLibrarySettings, SkillLibraryItem, SkillTransferPreview, SkillImportRowRpc, SkillGithubPreviewItem, SkillGithubPreview, SkillGithubUpdatePreview, SkillVersion, SkillCatalogPreview, PluginSkillGroup } from './types/skills'
export type { TaskInfo, SubagentInfo, JobPlan } from './types/tasks'
export type { GroupAuthorKind, GroupAutonomy, GroupInfo, SquadPendingApprovalInfo, ApprovalsCenterRow, ApprovalLogRow, ApprovalCardInfo, GroupMessageInfo, MemberWork, MemberWorkStep } from './types/groups'
export type { LibraryItemInfo, LibraryContentInfo, VaultItemInfoUi, FillGrantInfo } from './types/library'
export type { BotTemplate, TemplateInfo } from './types/templates'
export type { SecretKind } from './types/secrets'
export { SECRET_KIND } from './types/secrets'
export type { McpServerInfo, McpServerSetupField, McpServerSetupTokenHeader, McpServerSetupSpec, McpServerConnectResult, McpServerSecret } from './types/mcp'
export type { ConnectorStatusInfo, ConnectorToolInfoShared, ConnectorInfo, ToolDefLike, ComposioConnectedApp, ComposioStatusInfo, ComposioGatewayAccountInfo, ComposioGatewayAppInfo, ComposioGatewayStatusInfo, AppsConnectResult, WebSearchProviderStatusRpc, WebSearchStatusRpc, ActivityFailReason, GlobalActivityData, AppsRegistryResult, ConnectorCategory } from './types/connectors'
export type { CopyMade, CopyOpened, CopySeen } from './types/copy'
export { CURATED_COMPOSIO_SLUGS } from './types/connectors'
