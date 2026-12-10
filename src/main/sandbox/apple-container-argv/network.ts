// Sandbox — la rete dedicata del box: reti, creazione e inspect, gateway e sottorete, e i flag del browser col proxy al gateway.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { browserMcpFlags } from '../docker-argv'

/** BX2: la rete DEDICATA del box, --internal (host-only: solo il Mac). */
export const APPLE_BOX_NETWORK = 'homun-box'

/**
 * BR1 (fase box-rete): la rete DEDICATA della modalità none, --internal come
 * homun-box. La CLI di Apple NON ha una rete «none»: un run senza --network
 * va sulla rete PREDEFINITA, in NAT verso Internet — l'esatto opposto di
 * «senza rete». Con none il box gira su QUESTA rete isolata (e col proxy che
 * NON ascolta mai sul suo gateway: BR2).
 */
export const APPLE_BOX_ISOLATED_NETWORK = 'homun-box-isolated'

/** BR1: la rete di Homun che la modalità richiede (PURO). */
export function appleNetworkOf(network: 'bridge' | 'none'): string {
  return network === 'bridge' ? APPLE_BOX_NETWORK : APPLE_BOX_ISOLATED_NETWORK
}

/** BX2: la rete interna del box si crea se manca (l'inspect lo dice). */
export function appleNetworkCreateArgv(network: string = APPLE_BOX_NETWORK): string[] {
  return ['network', 'create', '--internal', network]
}

/** BX2: l'inspect della rete, da cui si legge il GATEWAY (il Mac per il box). */
export function appleNetworkInspectArgv(network: string = APPLE_BOX_NETWORK): string[] {
  return ['network', 'inspect', network]
}

/**
 * BRV3 (fase box-apple-rete-vera): il gateway della rete dal suo inspect
 * (PURO) — il JSON VERO della CLI 1.7.1, quello della fixture
 * network-inspect-homun-box: si fa JSON.parse, si prende il PRIMO elemento
 * dell'array e si legge `status.ipv4Gateway` (la CLI vera scrive `"gateway"`
 * attaccato a `ipv4`: NESSUNA regex sul testo lo vede — il difetto che dal
 * vivo lasciava il browser del box senza proxy). Validazione IPv4 come
 * sempre (dotted-quad). null = JSON illeggibile, array vuoto o campo
 * assente: MAI ripieghi su formati inventati né righe `gateway: <ip>`.
 */
export function parseNetworkGateway(stdout: string): string | null {
  let o: unknown
  try { o = JSON.parse(stdout) } catch { return null }
  if (!Array.isArray(o) || o.length === 0) return null
  const gw = (o[0] as { status?: { ipv4Gateway?: unknown } })?.status?.ipv4Gateway
  return typeof gw === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(gw) ? gw : null
}

/**
 * BR2 (fase box-rete): la SOTTORETE della rete (CIDR) dal suo inspect (PURO).
 * BRV3: come il gateway, dal `status.ipv4Subnet` del JSON VERO (fixture
 * network-inspect-homun-box) — niente regex sul testo, niente il vecchio
 * campo `subnets[].subnet` del formato inventato dalla finta di una volta.
 * È il confine del secondo ascolto del proxy (chi ci può parlare) e della
 * regola d'uscita (quali destinazioni sono vietate): 192.0.x.y NON è un
 * intervallo privato classico, la lista dei privati non lo conosce.
 */
export function parseNetworkSubnet(stdout: string): string | null {
  let o: unknown
  try { o = JSON.parse(stdout) } catch { return null }
  if (!Array.isArray(o) || o.length === 0) return null
  const cidr = (o[0] as { status?: { ipv4Subnet?: unknown } })?.status?.ipv4Subnet
  return typeof cidr === 'string' && /^\d+\.\d+\.\d+\.\d+\/\d{1,2}$/.test(cidr) ? cidr : null
}

/**
 * BX2: i flag del browser del bot col proxy al GATEWAY della rete interna
 * invece di host.docker.internal (PURO: la sostituzione tocca SOLO il valore
 * di --proxy-server, gli altri flag restano identici e nello stesso ordine).
 */
export function browserMcpFlagsWithGateway(agentId: string, proxyPort: number, gateway: string, opts: { child?: boolean; owner?: string } = {}): string[] {
  return browserMcpFlags(agentId, proxyPort, opts).map((f) =>
    f.startsWith('http://host.docker.internal:') ? `http://${gateway}:${proxyPort}` : f
  )
}
