// Le RPC della guida di primo avvio: stato, avanzamento, riapertura, focus.
import type { OnboardingStepId } from '../../shared/types'
import type { ApiContext } from './context'

export function onboardingMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  const { opts } = ctx
  return {
    // OA1 (fase onboarding-a): lo stato del primo avvio — la finestra resta in
    // caricamento finché il daemon non risponde (niente chat vuota, niente
    // «Bot» che compare da sola prima del tempo).
    // OA2: lo stato della GUIDA (onboarding.state) con la sequenza dei passi,
    // e le mosse che la fanno avanzare o riaprire
    'onboarding:state': async () => {
      const base = opts.onboarding?.status() ?? { needed: false, state: null, sequence: ['welcome', 'model', 'approvals', 'chat'] as import('../../shared/types').OnboardingStepId[], modelReady: false, guideOpen: false }
      // OA3: le strade del passo modello richiedono la scoperta dei servizi
      // locali — solo qui, che è async
      if (!opts.onboarding) return base
      return { ...base, providerPaths: await opts.onboarding.providerPaths() }
    },
    'onboarding:advance': ([step, outcome]) => {
      if (!opts.onboarding) return false
      return opts.onboarding.advance(step as OnboardingStepId, outcome === 'skipped' ? 'skipped' : 'done')
    },
    'onboarding:reopen': ([target]) => {
      if (!opts.onboarding) return false
      return opts.onboarding.reopen(target as OnboardingStepId | 'restart')
    },
    // OA4: chiudere la card del focus senza scegliere (dismissFocus di Rakazo)
    'onboarding:focus-dismiss': ([entryId]) => {
      if (!opts.onboarding) return { ok: false }
      opts.onboarding.dismissFocus(entryId as number)
      return { ok: true }
    }
  }
}
