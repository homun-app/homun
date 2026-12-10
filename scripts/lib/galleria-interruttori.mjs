// fase prove-rilascio (PR1, tappa 1c): GLI INTERRUTTORI CHROMIUM del rendering
// DETERMINISTICO della galleria — gli stessi a ogni corsa, e INDIPENDENTI dallo
// schermo che è collegato.
//
// La causa delle 172/172 diverse del 4/12 (senza una riga del renderer
// cambiata): la SCALA DELLO SCHERMO. Le approvate del 3/12 erano state catturate
// con uno schermo a scala 1; il 4/12 era collegato il solo Retina (scala 2) e la
// cattura a scala 1 (Emulation.setDeviceMetricsOverride) seguiva lo stesso la
// scala dello schermo vero: il testo scendeva di 1 px, a glifi e riquadri fermi,
// e nelle liste lo scarto si accumulava scendendo (attivita-chiaro 2123 px
// veri, chat-chiaro 10929, chat-squadra-coda-chiaro 13157: rifatto il 4/12,
// tappa 1c, con quegli interruttori e senza quello della scala). Le metriche
// dei font sono ESCLUSE (tappa 1b: gli override CSS non cambiano un pixel).
// Con --force-device-scale-factor=1 le scene tornano uguali alle approvate:
// una galleria non dipende dal monitor.
//
// fase prove-rilascio (tappa 1e): anche il MOUSE collegato muoveva una
// scena. Il 4/12 componenti-modulo è uscita diversa (2 su 2) con lo stesso
// codice e la stessa build delle 12:10 — alle 13:11:27 bluetoothd ha perso il
// mouse («Device disconnected - Logi POP Mouse») e macOS, con «Mostra barre di
// scorrimento» non impostato (Automatico), è passato dalle barre CLASSICHE a
// quelle a SOVRAPPOSIZIONE. Una textarea senza larghezza la prende dai `cols`
// (20): ceil(cols × larghezza media del carattere) + LA BARRA + padding +
// bordo, e Blink riserva alla barra 15 px con le barre classiche e 16 con
// quelle a sovrapposizione (misurato il 4/12 nella pagina della galleria;
// 11 e 14 con scrollbar-width: thin, 0 con overflow: hidden). Il font non
// c'entra: Figtree Variable era caricata allo scatto (CDP: Figtree-Regular,
// font personalizzato) e la larghezza media era 7 px in entrambi gli stati —
// ceil(20 × 7) + 15 + 24 + 2 = 181 (le approvate) è diventato 182, e il
// riquadro dei pixel diversi era la sola riga delle textarea (x 203–412,
// y 392–505). --disable-features=OverlayScrollbar tiene le barre CLASSICHE
// qualunque dispositivo sia collegato; la galleria lo VERIFICA nella pagina
// prima della prima scena (controlloBarreClassiche), perché la lista può
// restare giusta mentre un Electron nuovo smette di onorarla.
//
// fase chat-leggera (RC3, 10/12): la barra la disegna l'app, per TUTTI i
// contenitori, con la regola globale ::-webkit-scrollbar di styles.css (6 px:
// lo spessore che le colonne ferme condividono col corpo che scorre). Prima
// era 15 — la barra classica di fabbrica — e 6 solo dove c'era .scroll-thin.
// La premessa verificata cambia numero, non senso: una barra vera deve
// occupare 6 px; 15 o 16 dicono che il foglio dell'app non è arrivato alla
// pagina (o che un elemento ha scrollbar-width/scrollbar-color, che in
// Chromium spengono le regole ::-webkit-scrollbar), 0 che è a sovrapposizione.
//
// Perché qui e non in galleria.mjs: la galleria è uno script che parte
// all'import (legge argv e avvia l'app: niente export); la regola sta in un
// modulo e si prova da sola, senza app né cattura
// (scripts/__tests__/galleria-interruttori.test.ts).

/** Gli interruttori che la galleria passa ad avviaSonda (interruttoriChromium), tutti. */
export const INTERRUTTORI_GALLERIA = Object.freeze([
  // rasterizzazione software, niente LCD/subpixel, profilo colore forzato:
  // il testo si rasterizza uguale a ogni corsa
  '--disable-gpu',
  '--disable-gpu-rasterization',
  '--disable-lcd-text',
  '--disable-font-subpixel-positioning',
  '--force-color-profile=srgb',
  '--disable-partial-raster',
  // la scala del dispositivo è 1 SEMPRE, qualunque schermo sia collegato
  '--force-device-scale-factor=1',
  // le barre di scorrimento CLASSICHE, SEMPRE, qualunque mouse o trackpad sia
  // collegato: le approvate hanno la riserva delle barre classiche e una
  // textarea senza larghezza riserva alla barra 1 px in più con quelle a
  // sovrapposizione — la causa qui sopra. La barra disegnata dall'app (fase
  // chat-leggera) non è a sovrapposizione per sua natura: l'interruttore resta
  // perché la premessa verificata lo nomina, e copre ciò che l'app non disegna
  '--disable-features=OverlayScrollbar'
])

/** Quanto una barra di scorrimento VERA occupa nel layout (px, alla scala 1): 6, la regola globale dell'app (fase chat-leggera; prima 15, la barra classica di fabbrica). Misurato su Electron 45. */
export const SPESSORE_BARRA_CLASSICA = 6

/**
 * La lettura, NELLA PAGINA della galleria: quanto occupa nel layout una barra
 * VERA (un elemento con overflow-y: scroll che trabocca). 6, la barra dell'app;
 * 0 con quelle a sovrapposizione. L'elemento si toglie subito.
 */
export const leggiSpessoreBarra = (s) => s.eval(`
  const d = document.createElement('div')
  d.style.cssText = 'position:absolute;top:-9999px;left:-9999px;width:100px;height:50px;overflow-y:scroll'
  const f = document.createElement('div')
  f.style.height = '500px'
  d.appendChild(f)
  document.body.appendChild(d)
  const spessore = d.offsetWidth - d.clientWidth
  d.remove()
  return spessore`)

/**
 * La premessa delle catture, verificata: null se una barra vera occupa i 6 px
 * della regola globale dell'app (le barre classiche, disegnate dall'app);
 * altrimenti il motivo, e la galleria si ferma PRIMA di catturare — con le
 * barre sbagliate ogni colonna e ogni textarea senza larghezza cambiano di
 * larghezza, e lo si scoprirebbe da N scene «diverse» senza il perché.
 */
export const controlloBarreClassiche = (spessore) => spessore === SPESSORE_BARRA_CLASSICA
  ? null
  : `le barre di scorrimento non sono quelle dell'app: una barra vera occupa ${spessore} px nel layout, attesi ${SPESSORE_BARRA_CLASSICA} px (la regola globale ::-webkit-scrollbar di styles.css) — 15 o 16: il foglio dell'app non è arrivato alla pagina, o un elemento ha scrollbar-width/scrollbar-color (in Chromium spengono le regole ::-webkit-scrollbar); 0: la barra è a sovrapposizione, e l'interruttore --disable-features=OverlayScrollbar di INTERRUTTORI_GALLERIA non ha fatto effetto in questo Electron, o un altro --disable-features/--enable-features lo scavalca (Chromium tiene l'ultimo)`
