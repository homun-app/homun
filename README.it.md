<div align="center">

<img src="build/icon.png" alt="Homun" width="112" />

# Homun

**Una squadra di agenti AI che vive sul tuo Mac.**<br/>
Ogni bot usa il modello che scegli tu — locale o cloud —<br/>
e niente di importante succede senza il tuo OK.

[![Release](https://img.shields.io/github/v/release/homun-app/homun-releases?label=release&color=157A6E)](https://github.com/homun-app/homun-releases/releases)
[![Piattaforma](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](https://github.com/homun-app/homun-releases/releases)
[![Licenza](https://img.shields.io/badge/licenza-Apache--2.0-blue)](LICENSE)

[**Scarica**](https://github.com/homun-app/homun-releases/releases) · [Cosa fa](#cosa-puoi-fare) · [Come funziona](#come-funziona) · [Roadmap](#roadmap) · [English](README.md)

</div>

## Perché Homun

Quasi tutti gli assistenti AI sono una chat sola, con un modello solo, sul server di qualcun altro. Homun è diverso:

- **I tuoi modelli, i tuoi dati, la tua spesa.** Tutto in locale con Ollama o LM Studio, oppure qualsiasi API compatibile OpenAI o Anthropic. Li mescoli per bot: un modello piccolo e locale per il lavoro privato o semplice, uno grande nel cloud solo dove conviene.
- **Una squadra, non un chatbot.** Crei bot con il loro ruolo, li metti in un team con un coordinatore e li guardi dividersi il lavoro, chiedersi aiuto e consegnarti documenti finiti.
- **Un computer condiviso dai bot.** In modalità isolata i bot lavorano nello stesso container Linux con file, terminale, browser e accesso alla rete sotto controllo.
- **Decidi tu.** Ogni azione che conta chiede prima. La consenti una volta, sempre, per un sito o per una missione; pagamenti e messaggi inviati a nome tuo chiedono sempre. Ogni decisione finisce in un registro che puoi rivedere e revocare.

## Cosa puoi fare

**Bot e team**
- Ogni bot ha un nome, un ruolo e un modello.
- Raggruppi i bot in un **team**: il coordinatore pianifica, i membri eseguono e la chat di squadra racconta il lavoro.
- I bot si passano il lavoro in modo onesto: se uno è occupato, il messaggio va in coda con l'orario di partenza, e puoi annullarlo.
- **Routine**: lavori ricorrenti a orario, e suggerimenti da ciò che chiedi spesso.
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
- Autorizzazioni per gruppo (lettura / scrittura / altro), accesso per bot e uno stato che dice *perché* qualcosa non va.

**Il computer del bot**
- I bot condividono il container e la cartella `/workspace`. Ogni bot usa la propria cartella di lavoro insieme ai suoi sottoagenti.
- Quando Homun ricrea il container riutilizza il volume dati corrente. Ripristinare un bot dall’archivio lascia i file come sono. Nessuna delle due operazioni recupera una versione precedente o un volume perso. Conserva una copia separata dei file importanti.
- Un browser vero che il bot usa, con lo schermo dal vivo in una finestra a parte.
- Se vuoi, il controllo delle app del tuo Mac (schermate, clic, digitazione), ogni azione approvata da te.

**Sicurezza di progetto**
- Le approvazioni in un posto solo, ovunque tu sia: sopra il campo di scrittura, in «Da approvare», sul badge del Dock e nelle notifiche.
- **Contenuti non fidati**: dopo che un bot ha letto una pagina web o una email, le sue azioni di scrittura tornano a chiedere, anche quelle che avevi consentito. Una prima difesa contro la prompt injection.
- La **Cassaforte** cifra login, segreti e contatti con AES-256-GCM. Su macOS, Homun conserva la chiave in `keys.json`, protetta tramite `safeStorage` e il Portachiavi. Quando un bot elenca le credenziali, vede nomi e metadati. Quando cerca un contatto per una bozza, può leggere i recapiti e le note.
- In Cassaforte puoi attivare separatamente la protezione delle chat. Cifra i messaggi personali e di squadra del profilo, anche precedenti. Salva la chiave di recupero su un supporto separato, riaprila per verificarla e conferma la conversione. Se perdi sia la chiave sia l’accesso al dispositivo, le chat potrebbero diventare illeggibili. Conserva anche una copia dei dati. La sola chiave non ripristina i file persi.
- Allegati, documenti della Libreria, metadati, attività, registri, memoria e copie precedenti possono contenere testo in chiaro. Chiunque abbia il file di esportazione personale di un bot può leggerlo. Conservalo in un luogo privato.

**Il tuo lavoro, conservato**
- Una **Libreria** con i documenti prodotti dai bot, con le anteprime.
- Memoria a lungo termine con **[Engramma](https://github.com/homun-app/engramma)**, il nostro motore di memoria open source scritto in Rust. Funziona anche da solo, condiviso da Claude, Cursor, Codex e altri client MCP.
- Uso e costi per modello, per sapere sempre quanto spendi.

## Come funziona

```mermaid
flowchart LR
  UI["App Homun<br/>Electron + React"] <-- RPC locale --> D["Daemon di Homun<br/>agenti · approvazioni · cassaforte"]
  D --> M["Modelli<br/>Ollama · LM Studio<br/>compatibili OpenAI · Anthropic"]
  D --> B["Computer condiviso dai bot<br/>terminale · file · browser"]
  D --> P["Plugin<br/>server MCP · connettori · skill"]
  D --> E["Engramma<br/>memoria"]
```

- Il **daemon** fa lavorare i bot in background, anche a finestra chiusa.
- Ogni chiamata a uno strumento passa dal **controllo dei permessi**: i comandi del terminale sono analizzati con tree-sitter, quindi consentire `git status` non consente mai `git push`.
- Le conversazioni sono salvate come **eventi** in un database SQLite locale. Dal tuo Mac escono solo le richieste ai fornitori di modelli e alle app che configuri tu.

## Installazione

1. Scarica l'ultimo `.dmg` dalle [Release](https://github.com/homun-app/homun-releases/releases) (macOS su Apple Silicon). La 0.3.1002 è la prima release stabile.
2. Trascina Homun in Applicazioni e aprilo. L'app è firmata e notarizzata.
3. La guida iniziale ti aiuta a scegliere un modello, locale o cloud, e a creare il primo bot.

Homun si aggiorna da solo; il canale stabile o beta si sceglie nelle Impostazioni.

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
- **Un modello locale adatto alla tua macchina**, incluso e scelto in base all'hardware.
- **Instradamento intelligente** tra modelli locali e cloud, con un tetto di spesa e il «perché è andato lì».
- **Homun per l'ufficio** — un Homun su ogni computer, che condividono memoria e compiti da pari a pari, senza un server centrale con i tuoi dati.

## Community

- **Vuoi correggere la bozza di una missione?** Scegli **Chiedi correzione** sulla bozza nella chat del team e descrivi cosa cambiare. Il team riceve la richiesta per quella versione. Evita di pubblicare bozze e conversazioni private nelle issue.
- **Un'idea per Homun?** Usa il [modulo delle idee](https://github.com/homun-app/homun/issues/new?template=roadmap-idea.yml). Leggiamo ogni idea; quelle che realizziamo compaiono nel [changelog](https://homun.app/vision/).
- **Un difetto o un crash?** [Apri una issue](https://github.com/homun-app/homun/issues/new/choose) con la versione che vedi nelle Impostazioni.
- **Una domanda?** Apri una [discussione](https://github.com/homun-app/homun/discussions).
- **Un problema di sicurezza?** Non aprire una issue pubblica: leggi [SECURITY.md](SECURITY.md).

## Contribuire

Le pull request sono benvenute. Per modifiche grandi apri prima una issue, così concordiamo la direzione, e prima di inviare esegui `npm run typecheck` e `npm test`. Vedi [CONTRIBUTING.md](CONTRIBUTING.md).

## Licenza

[Apache-2.0](LICENSE) — © The Homun authors.
