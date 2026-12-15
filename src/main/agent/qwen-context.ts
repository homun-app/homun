import { LOCAL_MODEL_ID } from './local-catalog'

const QWEN_LOCAL_KIND = 'homun-local'

interface QwenContextScope {
  kind: string
  model: string
  chatOnly: boolean
  platform: NodeJS.Platform
  routes: number
}

// A fallback would inherit instructions written specifically for the local model.
export function qwenChatContextApplies(scope: QwenContextScope): boolean {
  return scope.platform === 'win32' && scope.routes === 1 && scope.chatOnly && scope.kind === QWEN_LOCAL_KIND &&
    scope.model === LOCAL_MODEL_ID
}
