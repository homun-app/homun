/** When the messages of routines and triggers reach the person. `now` is immediate; the others hold what is not urgent. */
export interface DeliveryWindowConfig {
  mode: 'now' | 'morning' | 'working'
  morning: { start: string; end: string }
  working: { start: string; end: string }
}

export const DEFAULT_DELIVERY_WINDOW: DeliveryWindowConfig = {
  mode: 'now',
  morning: { start: '08:30', end: '09:30' },
  working: { start: '09:00', end: '19:00' }
}

/** The saved setting over the defaults: it can be partial. */
export const deliveryWindowOf = (saved: Partial<DeliveryWindowConfig> | null | undefined): DeliveryWindowConfig =>
  ({ ...DEFAULT_DELIVERY_WINDOW, ...saved })
