// Fase 17a (L5): i testi del processo main (tray, notifiche native, dialoghi).
// Qui non c'è React né macro: un piccolo dizionario tipato per lingua. La
// lingua iniziale viene da resolveUiLanguage con le lingue preferite di
// sistema e, appena il client del daemon è pronto, dal setting 'ui.language'
// (K1: il tray esiste anche con la finestra chiusa, quindi non può essere il
// renderer a dirlo all'avvio); quando l'utente cambia il setting il renderer
// lo comunica con l'IPC 'ui:language-changed'. Le notifiche che portano
// titolo e testo dal daemon restano invariate (17b).
import { app } from 'electron'
import { resolveUiLanguage, startupMainLanguage, type UiLanguage } from '../shared/ui-language'

/** I testi del main, per lingua. Homun è un nome proprio e non si traduce. */
export interface MainStrings {
  tray: { open: string; quit: string }
  tooltip: string
  /** quitting while a bot is working */
  quit: {
    working: { one: string; other: string; many: string }
    maybeWorking: string
    detail: string
    detailPowerOff: string
    background: string
    quit: string
    cancel: string
  }
  notifyTest: { title: string; body: string }
  dialogs: {
    images: string
    imageTooLarge: string
    /** fase 19b (T3.2): le finestre Salva/Apri della vista File e il «Sostituire?» */
    saveFile: string
    openFiles: string
    replaceTitle: string
    replaceMessage: string
    replaceYes: string
    replaceNo: string
  }
  /** fase rilascio (A8): i dialoghi nativi dell'aggiornamento */
  updater: {
    availableTitle: string
    availableBody: string
    download: string
    openNotes: string
    notesMore: string
    later: string
    downloadingTitle: string
    downloadFailed: string
    downloadHelp: string
    installHelp: string
    installFailed: string
    daemonStillRunning: string
    readyTitle: string
    readyBody: string
    restartNow: string
    onQuit: string
    progressTitle: string
    progressBody: string
    upToDate: string
    checkFailed: string
  }
  /** fase rilascio (A8): la riga del rinnovo da Homun 2 */
  legacy: { renewed: string }
}

const STRINGS: Record<UiLanguage, MainStrings> = {
  it: {
    tray: {
      open: 'Apri Homun',
      quit: 'Esci'
    },
    quit: {
      working: { one: '{names} sta lavorando', other: '{names} stanno lavorando', many: '{count} bot stanno lavorando' },
      maybeWorking: 'Un bot potrebbe essere ancora al lavoro',
      detail: 'Se esci, si spengono i bot, le routine e il computer dei bot. Il lavoro riprende quando riapri Homun.',
      detailPowerOff: 'Il Mac si sta spegnendo. Senza una risposta, fra 30 secondi Homun salva e si chiude. Il lavoro riprende quando lo riapri.',
      background: 'Continua in secondo piano',
      quit: 'Esci e riprendi dopo',
      cancel: 'Annulla'
    },
    tooltip: 'Homun',
    notifyTest: {
      title: 'Homun',
      body: 'Test notifica — se la vedi, i permessi sono ok.'
    },
    dialogs: {
      images: 'Immagini',
      imageTooLarge: 'Immagine troppo grande (max 5MB)',
      saveFile: 'Salva nel box come',
      openFiles: 'Carica nel computer del bot',
      replaceTitle: 'Sostituire il file?',
      replaceMessage: 'Nel computer del bot esiste già «{name}». Sostituirlo?',
      replaceYes: 'Sostituisci',
      replaceNo: 'Salta'
    },
    updater: {
      availableTitle: 'È disponibile Homun {version}',
      availableBody: 'Puoi scaricarla adesso: vedrai l\'avanzamento e al termine decidi se riavviare subito. Le note complete sono nella pagina delle release.',
      download: 'Scarica e installa',
      openNotes: 'Apri le note',
      notesMore: 'Apri le note per il resto.',
      later: 'Più tardi',
      downloadingTitle: 'Download della versione {version}',
      downloadFailed: 'Download non riuscito',
      readyTitle: 'Aggiornamento pronto',
      readyBody: 'Riavvia Homun per installare la nuova versione. Se scegli «Più tardi», chiudere Homun non basta. Quando vuoi installarla, vai in Impostazioni › Generali › Controlla aggiornamenti.',
      downloadHelp: 'Controlla la connessione e lo spazio libero sul Mac. Per riprovare, vai in Impostazioni › Generali › Controlla aggiornamenti.',
      installHelp: 'Puoi continuare a usare questa versione. Per riprovare, vai in Impostazioni › Generali › Controlla aggiornamenti.',
      installFailed: 'Aggiornamento non installato',
      daemonStillRunning: 'Homun non è riuscito a chiudersi. Tra poco riprova da Impostazioni › Generali › Controlla aggiornamenti.',
      restartNow: 'Riavvia ora',
      onQuit: 'Alla chiusura',
      progressTitle: 'Aggiornamento Homun',
      progressBody: 'Homun continua a funzionare: l\'aggiornamento si installa solo con il tuo consenso.',
      upToDate: 'Homun è aggiornato ({version})',
      checkFailed: 'Controllo non riuscito'
    },
    legacy: { renewed: 'Homun è stato rinnovato' }
  },
  en: {
    tray: {
      open: 'Open Homun',
      quit: 'Quit'
    },
    quit: {
      working: { one: '{names} is working', other: '{names} are working', many: '{count} bots are working' },
      maybeWorking: 'A bot may still be working',
      detail: 'If you quit, the bots, the routines and the bots’ computer turn off. The work resumes when you open Homun again.',
      detailPowerOff: 'The Mac is turning off. Without an answer, in 30 seconds Homun saves and closes. The work resumes when you open it again.',
      background: 'Continue in the background',
      quit: 'Quit and resume later',
      cancel: 'Cancel'
    },
    tooltip: 'Homun',
    notifyTest: {
      title: 'Homun',
      body: 'Notification test — if you can see this, permissions are ok.'
    },
    dialogs: {
      images: 'Images',
      imageTooLarge: 'Image too large (max 5MB)',
      saveFile: 'Save in the bot\'s computer as',
      openFiles: 'Upload to the bot\'s computer',
      replaceTitle: 'Replace the file?',
      replaceMessage: '"{name}" already exists in the bot\'s computer. Replace it?',
      replaceYes: 'Replace',
      replaceNo: 'Skip'
    },
    updater: {
      availableTitle: 'Homun {version} is available',
      availableBody: 'You can download it now: you will see the progress and then choose whether to restart right away. The full notes are on the releases page.',
      download: 'Download and install',
      openNotes: 'Open the notes',
      notesMore: 'Open the notes for the rest.',
      later: 'Later',
      downloadingTitle: 'Downloading version {version}',
      downloadFailed: 'Download failed',
      readyTitle: 'Update ready',
      readyBody: 'Restart Homun to install the new version. If you choose “Later”, quitting Homun won’t install it. When you’re ready, go to Settings › General › Check for updates.',
      downloadHelp: 'Check your internet connection and the free space on your Mac. To try again, go to Settings › General › Check for updates.',
      installHelp: 'You can keep using this version. To try again, go to Settings › General › Check for updates.',
      installFailed: 'Update not installed',
      daemonStillRunning: 'Homun couldn’t close. In a moment, try again from Settings › General › Check for updates.',
      restartNow: 'Restart now',
      onQuit: 'On quit',
      progressTitle: 'Homun update',
      progressBody: 'Homun keeps working: the update installs only with your consent.',
      upToDate: 'Homun is up to date ({version})',
      checkFailed: 'Check failed'
    },
    legacy: { renewed: 'Homun has been renewed' }
  }
}

/** La lingua attiva del main; parte dalle lingue preferite di sistema. */
let language: UiLanguage = 'it'

export function initMainLanguage(): void {
  language = resolveUiLanguage(null, app.getPreferredSystemLanguages())
}

/**
 * Fase 17a (K1): applica all'avvio il setting 'ui.language' salvato. Il
 * setting si legge per la stessa strada dell'handler IPC settings:get (il
 * daemon tramite il client), appena il client è pronto; se il daemon non
 * risponde si resta sulla lingua di sistema, senza errori visibili. Il
 * chiamante ricostruisce poi il tray.
 * Fase 17b (A2): dopo la risoluzione pubblica la lingua come setting
 * 'ui.activeLanguage' (settings:set), perché il daemon sappia la lingua
 * risolta dell'app anche prima del primo messaggio umano. Se il daemon non
 * risponde, nessun errore visibile.
 */
export async function applyStartupLanguage(
  getSetting: () => Promise<unknown>,
  setSetting?: (key: string, value: unknown) => Promise<unknown>
): Promise<UiLanguage> {
  let setting: unknown = null
  try {
    setting = await getSetting()
  } catch {
    // daemon non raggiungibile: vale la lingua di sistema
  }
  language = startupMainLanguage(typeof setting === 'string' ? setting : null, app.getPreferredSystemLanguages())
  if (setSetting) {
    try {
      await setSetting('ui.activeLanguage', language)
    } catch {
      // daemon non raggiungibile: la pubblicazione si ripete al prossimo cambio
    }
  }
  return language
}

/**
 * Fase 17b (A2): il payload della chiamata che pubblica la lingua attiva
 * (settings:set). Pura, per il test del main.
 */
export function activeLanguageCall(lang: UiLanguage): { method: string; params: [string, UiLanguage] } {
  return { method: 'settings:set', params: ['ui.activeLanguage', lang] }
}

/**
 * Fase 17b (A2): pubblica 'ui.activeLanguage' a ogni cambio di lingua
 * dell'interfaccia (IPC 'ui:language-changed'). Se il daemon non risponde,
 * nessun errore visibile.
 */
export async function publishActiveLanguage(
  lang: UiLanguage,
  call: (method: string, params: unknown[]) => Promise<unknown>
): Promise<void> {
  const { method, params } = activeLanguageCall(lang)
  try {
    await call(method, params)
  } catch {
    // daemon non raggiungibile: si riproverà al prossimo cambio
  }
}

/** Il renderer avvisa quando l'utente cambia il setting 'ui.language'. */
export function setMainLanguage(lang: UiLanguage): void {
  language = lang
}

/** RV1 (fase beta.2): la lingua attiva del main (per i dialoghi fuori dal renderer). */
export function mainLanguage(): UiLanguage {
  return language
}

/** I testi del main nella lingua attiva. */
export function mainStrings(): MainStrings {
  return STRINGS[language]
}
