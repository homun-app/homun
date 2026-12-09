// Tipi condivisi — onboarding. Riesportati da src/shared/types.ts.

// ---- Onboarding (fase onboarding-a) ----

/**
 * OA2: i passi della guida «Prepariamo Homun». «chat» è la coda: la guida è
 * chiusa e si entra nella chat del bot principale. computer e memory
 * arrivano con le fasi B e C: quando non disponibili, la sequenza li salta.
 */
export type OnboardingStepId = 'welcome' | 'model' | 'approvals' | 'computer' | 'memory' | 'chat'

/** OA2: lo stato persistito della guida (setting onboarding.state). */
export interface OnboardingState {
  step: OnboardingStepId
  done: OnboardingStepId[]
  skipped: OnboardingStepId[]
  startedAt: number
}

/** Le strade del passo modello (le stesse providerPathsOf del daemon). */
export type OnboardingProviderPath = 'cloud' | 'ollama' | 'local'

/** OA2: lo stato della guida per la finestra (RPC onboarding:state ed evento). */
export interface OnboardingStatus {
  needed: boolean
  /** null se la guida non è mai partita (per esempio chi usa già Homun) */
  state: OnboardingState | null
  /** i passi disponibili su questa macchina, in ordine (l'ultimo è «chat») */
  sequence: OnboardingStepId[]
  /** OA3: c'è già un provider attivo col modello principale? */
  modelReady: boolean
  /**
   * OB2 (fase onboarding-b): il computer del bot è pronto (motore Apple
   * pronto con immagine)? Chiude il passo computer da solo, come il modello.
   */
  computerReady?: boolean
  /**
   * OAC1 (fase guida): la guida è APERTA adesso? Lo dice lo STATO (esiste e
   * passo ≠ chat), non «needed»: chi ha già scritto può riaprire la guida da
   * Impostazioni e lo stato a metà si riprende al boot. La finestra la
   * mostra in base a questo campo, calcolato dal daemon (funzione pura).
   */
  guideOpen: boolean
  /**
   * OA3: le strade del passo modello per questa macchina (solo nella RPC
   * onboarding:state, che può attendere la scoperta dei servizi locali).
   */
  providerPaths?: OnboardingProviderPath[]
}
