// W1 Windows — la prova del turno sull'app Electron VERA, guidata via CDP dal chiamante
// (che avvia l'app e il modello finto). verifyTurn(s, model, providerPort): s è la sonda con
// eval · rpc · attendi di scripts/lib/sonda.mjs, model il risultato di modelloFinto() già avviato,
// providerPort la sua porta. Su un profilo vuoto usa SOLO API reali del preload: chiude la guida
// del primo avvio, crea il bot, collega il provider finto di loopback, scrive un messaggio di
// prova e verifica transcript, richiesta al modello e renderer. Il contenuto del transcript non
// si stampa mai: i messaggi di assert sono fissi.
import assert from 'node:assert/strict'

const NOME = 'Prova turno'
const TESTO = 'Messaggio di prova del turno desktop.'
const RISPOSTA = 'Risposta di prova del modello finto: tutto regolare.'

export async function verifyTurn(s, model, providerPort) {
  assert.ok(Number.isInteger(providerPort) && providerPort > 0 && providerPort !== 11434 && providerPort !== 1234, 'porta del provider finto non valida')
  assert.equal(model.mode, 'md', 'il modello finto deve rispondere in modalità md')
  model.mdText = RISPOSTA
  await s.attendi(`typeof window.sandbot !== 'undefined' && !!window.sandbot.saveProvider`, { entro: 60_000, motivo: 'preload pronto' })

  // il bot PRIMA del modello: senza modello utilizzabile non parte il turno di presentazione
  const bot = await s.rpc(`createAgent(${JSON.stringify(NOME)}, 'bot di prova del turno desktop')`)
  assert.ok(bot?.id, 'createAgent non ha creato il bot')
  await s.rpc(`saveProvider(${JSON.stringify({ id: 'finto', name: 'Finto locale', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'fixture-only', enabled: true })})`)
  await s.rpc(`updateAgent(${JSON.stringify(bot.id)}, {providerId: 'finto', model: 'finto'})`)
  await s.rpc(`settingsSet('models.main', ${JSON.stringify({ providerId: 'finto', model: 'finto', thinking: null })})`)

  // la guida del primo avvio copre la chat: si chiude al passo corrente (già chiusa → niente)
  let guida = await s.rpc('onboardingState()')
  if (guida.needed && guida.state === null) guida = await s.attendi(`(async () => { const x = await window.sandbot.onboardingState(); return x.state !== null && x })()`, { entro: 30_000, motivo: 'lo stato del primo avvio è nato' })
  for (let i = 0; guida.guideOpen && i < 8; i++) guida = await s.rpc(`onboardingAdvance(${JSON.stringify(guida.state.step)}, 'skipped')`) || await s.rpc('onboardingState()')
  console.log('Onboarding', guida.state?.step, 'open', guida.guideOpen, 'model', guida.modelReady)
  await s.attendi(`!!document.querySelector('aside') && !!document.querySelector('form textarea')`, { entro: 20_000, motivo: 'la finestra mostra la chat (guida chiusa)' })

  // la chat del bot si apre dalla barra, come farebbe l'utente: così il renderer la mostra
  await openDesktopChat(s, bot.id, NOME)

  // il turno: una richiesta al modello finto, il messaggio e la risposta finale nel transcript
  const richieste = model.requests.length
  await s.rpc(`sendMessage(${JSON.stringify(bot.id)}, ${JSON.stringify(TESTO)})`)
  await s.attendi(`(async () => { const es = await window.sandbot.getEntries(${JSON.stringify(bot.id)}); const u = es.find((e) => e.kind === 'message' && e.role === 'user' && e.content.includes(${JSON.stringify(TESTO)})); return !!u && es.some((e) => e.id > u.id && e.kind === 'send-message' && e.role === 'assistant' && e.meta?.final === true && e.content.includes(${JSON.stringify(RISPOSTA)})) })()`, { entro: 60_000, passo: 250, motivo: 'la risposta finale del modello finto dopo il messaggio di prova' })
  assert.ok(model.requests.length > richieste, 'nessuna richiesta al modello finto')
  assert.ok(model.requests.slice(richieste).some((r) => r.lastUser.includes(TESTO)), 'il messaggio di prova non è arrivato al modello finto')

  // il renderer mostra il turno nella colonna della chat (<main>): messaggio e risposta, visibili
  const visibile = (t) => `[...document.querySelectorAll('main *')].some((x) => x.getClientRects().length > 0 && x.textContent.includes(${JSON.stringify(t)}))`
  await s.attendi(`${visibile(TESTO)} && ${visibile(RISPOSTA)}`, { entro: 20_000, motivo: 'il renderer mostra il messaggio e la risposta' })
  return { agentId: bot.id, richieste: model.requests.length - richieste }
}

// A compact and an expanded sidebar can coexist. Only activate a visible row.
export async function openDesktopChat(s, id, name) {
  const selector = JSON.stringify(`aside [data-agent="${id}"] button`)
  await s.attendi(`(() => {
    const button = [...document.querySelectorAll(${selector})].find(b =>
      b.getClientRects().length && b.innerText.includes(${JSON.stringify(name)}))
    if (!button) return false
    button.click()
    return true
  })()`, { entro: 15000, motivo: 'visible agent row' })
  await s.attendi(`(document.querySelector('form textarea')?.placeholder ?? '').includes(${JSON.stringify(name)})`,
    { entro: 10000, motivo: 'selected chat composer' })
}
