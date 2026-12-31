<div align="center">

<img src="build/icon.png" alt="Homun" width="112" />

# Homun

**Una squadra di agenti AI che vive sul tuo Mac.**<br/>
Ogni bot usa il modello che scegli tu — locale o cloud —<br/>
e niente di importante succede senza il tuo OK.

[![Release](https://img.shields.io/github/v/release/homun-app/homun-releases?label=release&color=157A6E)](https://github.com/homun-app/homun-releases/releases)
[![Piattaforma](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](https://github.com/homun-app/homun-releases/releases)
[![Licenza](https://img.shields.io/badge/licenza-AGPL--3.0--or--later-blue)](LICENSE)

[**Scarica**](https://github.com/homun-app/homun-releases/releases) · [Cosa fa](#cosa-puoi-fare) · [Come funziona](#come-funziona) · [Roadmap](#roadmap) · [English](README.md)

</div>

## Perché Homun

Quasi tutti gli assistenti AI sono una chat sola, con un modello solo, sul server di qualcun altro. Homun è diverso:

- **I tuoi modelli, i tuoi dati, la tua spesa.** Tutto in locale con Ollama o LM Studio, oppure qualsiasi API compatibile OpenAI o Anthropic. Li mescoli per bot: un modello piccolo e locale per il lavoro privato o semplice, uno grande nel cloud solo dove conviene.
- **Una squadra, non un chatbot.** Crei bot con il loro ruolo, li metti in una squadra con un coordinatore e li guardi dividersi il lavoro, chiedersi aiuto e consegnarti documenti finiti.
- **Un computer condiviso dai bot.** In modalità isolata i bot lavorano nello stesso container Linux con file, terminale, browser e accesso alla rete sotto controllo.
- **Decidi tu.** Di partenza ogni azione che conta chiede prima. La consenti una volta, per un turno, per un sito, per una missione o sempre. Una richiesta senza risposta per 30 minuti vale come un no. Ogni decisione finisce in un registro, e i consensi salvati si possono revocare.

## Cosa puoi fare

**Bot e squadre**
- Ogni bot ha un nome, un aspetto, un compito e un modello.
- **La chat resta libera mentre un lavoro va avanti.** Le richieste più lunghe diventano un lavoro a parte, che puoi seguire a destra con i suoi passi e il suo documento. Intanto in chat puoi aggiungere un dettaglio, chiedere altro o chiedere che cosa c’è finora.
- Puoi scrivere a un solo lavoro dal suo pannello. Fermi solo quello da lì, o scrivendolo in chat, per esempio «ferma il viaggio». Con un modello sul tuo Mac o sulla tua rete il bot lavora nella chat, una cosa alla volta.
- Se il modello o la connessione non rispondono, il bot dice che cosa aveva già fatto e **Riprova** continua da lì.
- Raggruppi i bot in una **squadra**: il coordinatore pianifica, i membri eseguono e la chat di squadra racconta il lavoro.
- Puoi affidare a una squadra una **missione**: il coordinatore propone un piano, il lavoro parte quando lo confermi, e controlli la consegna sui criteri che hai scritto tu.
- Per il lavoro tra bot il modello integrato viene sempre per primo. Dopo puoi aggiungere fino a tre modelli, con una spesa massima per lavoro (all’inizio 0,20 dollari).
- I bot si passano il lavoro in modo onesto: se uno è occupato, il messaggio va in coda con l'orario di partenza, e puoi annullarlo.
- **Routine**: lavori che partono a un orario, o quando arriva un’e-mail, si avvicina un evento del calendario, cambia un file, cambia un prezzo, torna disponibile un articolo, un connettore ha novità, arriva una chiamata web o torni al computer. Homun può anche suggerirle dalle tue chat.
  - Nel filtro facoltativo del webhook scegli JSON, GitHub CI, GitHub Push, GitHub PR o GitHub Review. I pulsanti GitHub compilano il nome del campo. Inserisci il valore seguendo l'esempio. Puoi passare da un pulsante all'altro senza perdere le bozze finché l'editor è aperto. Si salva solo la coppia visibile.
  - Se un webhook locale riceve eventi GitHub CI, apri il filtro facoltativo. Inserisci `github:ci` come campo e, ad esempio, `owner/repo#42:success` come valore. La routine richiede un controllo, una suite o un workflow concluso con successo per la pull request 42 di quel repository. Il controllo può indicare la pull request anche nella suite. Gli altri esiti previsti sono `failure`, `cancelled`, `timed_out`, `skipped`, `neutral`, `action_required`, `stale` e `startup_failure`.
  - Per un push su un ramo usa `github:push` con `owner/repo:Feature/Intro`. Per il repository le maiuscole sono indifferenti. Il nome del ramo deve coincidere esattamente, quindi `Main` e `main` sono distinti. Nel ramo usa lettere e cifre ASCII o `._/+@-`, senza caratteri jolly. Servono il riferimento completo del ramo, un identificativo di commit diverso da zero in `after` e `deleted: false`. Anche la creazione del ramo può attivare la routine. Tag ed eliminazioni sono esclusi.
  - Per una pull request specifica usa `github:pr` con `owner/repo#42:merged`. Scegli `opened` per la prima apertura, `closed` per la chiusura senza fusione o `merged` per la fusione completata. Il numero della richiesta deve coincidere nei due livelli del JSON. Azione, stato e indicatore booleano di fusione devono essere coerenti. La routine riceve solo repository, numero ed evento. Per un nuovo tentativo ripeti lo stesso corpo originale.
  - Scegli GitHub Review e inserisci `owner/repo#42:approved` oppure `owner/repo#42:changes_requested`. Il filtro considera una singola revisione inviata. L’approvazione di un revisore non garantisce che la PR si possa integrare. La routine riceve repository, numero della PR, evento, stato e identificativo della revisione.
  - L’inoltro locale richiede il token della routine. GitHub Review richiede anche il corpo originale e la firma `X-Hub-Signature-256`. Usa un segreto distinto per il webhook. Ripeti gli stessi byte a ogni tentativo. Finché conserva la ricevuta, Homun riconosce le consegne firmate duplicate dal corpo. Per i filtri senza firma riutilizza la stessa `Idempotency-Key` a ogni tentativo. Il solo JSON non certifica la provenienza.

**Plugin**
- Una pagina **Plugin** per tutto ciò che dà capacità ai bot: connettori di app, server MCP e skill.
- Controlla l’anteprima di un file JSON locale OpenAPI o GraphQL senza contattare il servizio. Verifica bot, destinazione HTTPS e operazione prima di attivare la lettura. Inserisci un token Bearer solo per un servizio di cui ti fidi. Homun elimina la propria autorizzazione dopo dieci minuti o al primo tentativo. Il token può restare valido presso il servizio. Ogni richiesta richiede conferma. La risposta può raggiungere il modello cloud e restare nella cronologia della chat.
- Colleghi le app direttamente via MCP o dal catalogo di Composio; importi i server MCP e le skill che usi già in altre app.
- Per ogni servizio Homun preferisce il server del fornitore, poi un server verificato nel computer isolato, e Composio solo quando mancano entrambi.
- Autorizzazioni per gruppo (lettura / scrittura / altro), accesso per bot e uno stato che dice *perché* qualcosa non va.

**Il computer del bot**
- I bot condividono il container e la cartella `/workspace`. Ogni bot usa la propria cartella di lavoro insieme ai suoi sottoagenti.
- Quando Homun ricrea il container riutilizza il volume dati corrente. Ripristinare un bot dall’archivio lascia i file come sono. Nessuna delle due operazioni recupera una versione precedente o un volume perso. Conserva una copia separata dei file importanti.
- Un browser vero che il bot usa, con lo schermo dal vivo in una finestra a parte.
- I file scaricati da un sito finiscono nella cartella `Downloads` del bot (fino a 25 MB, niente programmi). Caricare un file su un sito chiede sempre, con nome, dimensione e sito.
- Se cade la rete dei bot, Homun la ripristina da solo quando nessun bot sta lavorando.
- Le cartelle del Mac si collegano a ogni bot, in sola lettura o in lettura e scrittura. Senza, il bot non cerca né legge i tuoi file.
- Se vuoi, il controllo delle app del tuo Mac (schermate, clic, digitazione), ogni azione approvata da te.

**Sicurezza di progetto**
- Tre livelli, per tutti i bot o per uno solo: **Chiedi approvazione**, **Approva per me** (un modello controlla ogni azione rispetto alla tua richiesta e chiede se ha dubbi) e **Accesso completo**. I blocchi e le protezioni obbligatorie restano sempre.
- Le approvazioni in un posto solo, ovunque tu sia: sopra il campo di scrittura, in «Da approvare», sul badge del Dock e nelle notifiche.
- **Contenuti non fidati**: dopo che un bot ha letto una pagina web o una email, le sue azioni di scrittura tornano a chiedere, anche quelle che avevi consentito. Una prima difesa contro la prompt injection.
- La **Cassaforte** cifra login, segreti e contatti con AES-256-GCM. Su macOS, Homun conserva la chiave in `keys.json`, protetta tramite `safeStorage` e il Portachiavi. Quando un bot elenca le credenziali, vede nomi e metadati. Quando cerca un contatto per una bozza, può leggere i recapiti e le note.
- In Cassaforte puoi attivare separatamente la protezione delle chat. Cifra i messaggi personali e di squadra del profilo, anche precedenti. Salva la chiave di recupero su un supporto separato, riaprila per verificarla e conferma la conversione. Se perdi sia la chiave sia l’accesso al dispositivo, le chat potrebbero diventare illeggibili. Conserva anche una copia dei dati. La sola chiave non ripristina i file persi.
- Allegati, documenti della Libreria, metadati, attività, registri, memoria e copie precedenti possono contenere testo in chiaro. Chiunque abbia il file di esportazione personale di un bot può leggerlo. Conservalo in un luogo privato.

**Il tuo lavoro, conservato**
- Una **Libreria** con i documenti prodotti dai bot, con le anteprime e le versioni da ripristinare.
- **Il tuo Homun, sempre tuo**: salvi bot, squadre, conversazioni, memoria, documenti, file e routine in una cartella, in file leggibili, e la apri su un altro Mac. Lì non viene sostituito niente, le routine arrivano in pausa, e restano fuori permessi, chiavi, collegamenti e modelli. La cartella non è cifrata.
- Memoria a lungo termine con **[Engramma](https://github.com/homun-app/engramma)**, il nostro motore di memoria open source scritto in Rust. Funziona anche da solo, condiviso da Claude, Cursor, Codex e altri client MCP.
- Il costo di ogni lavoro accanto al risultato, e i consumi per modello, bot o origine.

## Come funziona

```mermaid
flowchart LR
  UI["App Homun<br/>Electron + React"] <-- RPC locale --> D["Daemon di Homun<br/>agenti · approvazioni · cassaforte"]
  D --> M["Modelli<br/>Ollama · LM Studio<br/>compatibili OpenAI · Anthropic"]
  D --> B["Computer condiviso dai bot<br/>terminale · file · browser"]
  D --> P["Plugin<br/>server MCP · connettori · skill"]
  D --> E["Engramma<br/>memoria"]
```

- Il **daemon** fa lavorare i bot in background, anche a finestra chiusa. Uscire da Homun ferma bot, routine e il loro computer. Se un bot lavora Homun chiede prima, e il lavoro può riprendere alla riapertura.
- Ogni chiamata a uno strumento passa dal **controllo dei permessi**: i comandi del terminale sono analizzati con tree-sitter, quindi consentire `git status` non consente mai `git push`.
- Le conversazioni sono salvate come **eventi** in un database SQLite locale. Dal tuo Mac escono le richieste ai modelli e alle app che configuri tu, le pagine che i bot aprono, le ricerche web (i servizi gratuiti sono accesi di partenza e si possono spegnere), il controllo degli aggiornamenti e i download che avvii tu.

## Installazione

1. Scarica l'ultimo `.dmg` dalle [Release](https://github.com/homun-app/homun-releases/releases) (macOS su Apple Silicon). La 0.3.1002 è la prima release stabile.
2. Trascina Homun in Applicazioni e aprilo. L'app è firmata e notarizzata.
3. La guida iniziale ti aiuta a scegliere un modello, locale o cloud, e a creare il primo bot.

Homun controlla se ci sono aggiornamenti e li installa quando dici tu. Le versioni di prova si accendono nelle Impostazioni. L’uso di tutti i giorni è nella [guida](https://homun.app/it/docs/).

### Dal codice sorgente

Servono Node.js 24 e macOS su Apple Silicon.

```bash
git clone https://github.com/homun-app/homun.git
cd homun
npm install
npm run dev
```

I controlli: `npm run typecheck` e `npm test`.

## Roadmap

- **Windows e Linux** — lo stesso computer isolato (WSL2 su Windows, Podman su Linux).
- **Altri modelli locali**, scelti in base all'hardware. Oggi ce n’è uno, Qwen3.5 4B, adatto alle domande semplici più che ai lavori lunghi.
- **Instradamento intelligente** tra modelli locali e cloud in ogni chat, con il «perché è andato lì». Oggi vale per il lavoro tra bot.
- **Homun per l'ufficio** — un Homun su ogni computer, che condividono memoria e compiti da pari a pari, senza un server centrale con i tuoi dati.

## Community

- **Vuoi correggere la bozza di una missione?** Scegli **Chiedi correzione** sulla bozza nella chat della squadra e descrivi cosa cambiare. La squadra riceve la richiesta per quella versione. Evita di pubblicare bozze e conversazioni private nelle issue.
- **Un'idea per Homun?** Usa il [modulo delle idee](https://github.com/homun-app/homun/issues/new?template=roadmap-idea.yml). Leggiamo ogni idea; quelle che realizziamo compaiono nel [changelog](https://homun.app/vision/).
- **Un difetto o un crash?** [Apri una issue](https://github.com/homun-app/homun/issues/new/choose) con la versione che vedi nelle Impostazioni.
- **Una domanda?** Apri una [discussione](https://github.com/homun-app/homun/discussions).
- **Un problema di sicurezza?** Non aprire una issue pubblica: leggi [SECURITY.md](SECURITY.md).

## Contribuire

Le pull request sono benvenute. Per modifiche grandi apri prima una issue, così concordiamo la direzione, e prima di inviare esegui `npm run typecheck` e `npm test`. Vedi [CONTRIBUTING.md](CONTRIBUTING.md).

## Licenza

[AGPL-3.0-or-later](LICENSE) — © The Homun authors. Le versioni fino alla 0.3.1003 mantengono la licenza con cui sono uscite.

Codice e librerie di altri mantengono la propria licenza: vedi [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
