# Changelog

Release notes for every Homun version live here, in English. The section of a
published version becomes the body of its GitHub Release (which the app shows
as "what's new" when it offers an update). Format: `## [x.y.z] — date`, H3
sections named `What's new`, `Improvements` or `Fixes` (the website reads
these names) and one bullet per change.

## [0.3.1005] — 2027-01-01

A small update: bots need you less when they sign up to a site, and one more
safety fix for skills. Mac with Apple silicon only.

### Improvements

- When a bot creates an account on a site, it now generates the password in
  the vault, with your approval, instead of asking you for one.
- When a bot turns on a routine, its answer now includes what it had already
  found while preparing it.

### Fixes

- A small skill file made to grow when Homun saves it again could block the
  app for several seconds or fill the disk. It is now refused with the reason.

## [0.3.1004] — 2026-12-31

A small update: a safety fix for skills, and a new license.

### Improvements

- **Homun is now under the AGPL.** From this version the code is licensed
  under the GNU Affero General Public License, version 3 or later. Nothing
  changes in how you use the app, and versions up to 0.3.1003 keep the license
  they were published with. The license and the notices of the libraries by
  others now come with the app.

### Fixes

- A skill file made to fill the memory could close Homun while it was being
  checked. It is now refused with the reason, before it is read.
- Updated the libraries inside the app that had known faults.

## [0.3.1003] — 2026-12-31

Homun has a new look, teams of bots that work on longer jobs, and routines
that tell you when something went wrong. Mac with Apple silicon only.

### What's new

- **A new look, everywhere.** The sidebar, the chat, the right column, the
  Library, To approve and Settings were redrawn. Bots and teams have their own
  lists, and one window searches bots, teams and messages.
- **The chat stays free while a job runs.** Longer work goes to a job of its
  own, linked under the answer with the step it is on. You can add a detail,
  ask for something else or ask what there is so far without waiting. With the
  model that runs on your Mac, the bot still works in the chat, one thing at a
  time.
- **Follow a job on the right.** See its steps, the sites it reads and its
  document as it grows, write to that job, or stop only that one. You can also
  write "stop the trip" in the chat. If it is not clear which job you mean, the
  bot asks you, or says which one it stopped.
- **Teams.** Give a team an icon and a color. When a message names nobody,
  the coordinator answers. You can also write to one bot of the team beside
  the team chat: the coordinator can read that too.
- **Missions.** Ask a team for a longer job: you confirm the plan first, and
  the delivery is checked before it reaches you. You can set how much it may
  spend.
- **The bot's computer in the right column.** Screen, files, commands and
  terminal are in one place. You can take control of the screen and give it
  back.
- **Files from and to websites.** A bot can download a file from a site.
  Sending one to a site asks you every time.
- **Take your Homun with you.** Save bots, teams, conversations, memory,
  documents and files to a folder of plain files, and open it on another Mac.
- **What each job cost.** The cost is among the details of the job, when the
  provider reports one.

### Improvements

- **Requests in plain words.** A request says what the bot wants to do and
  what your yes covers. It stays open for 30 minutes, and you can take up an
  expired one. In a bot's chat, a job asks once, above the text field.
- **Stricter permissions.** A blocked command stays blocked when another
  program starts it, and a command asks again when part of it is hidden.
- **Routines you can rely on.** Results arrive at once with a notification. A
  missed time is recovered once and marked as late. A routine that keeps
  failing is paused.
- **Quitting stops everything.** When you quit, bots, routines and their
  computer stop. Homun asks first if a bot is working.
- **Commands you can read at a glance.** Each command says what the bot did,
  who ran it and how it went. Open a row for the full text.
- **Honest answers from the web.** The bot says which sites it asked, and when
  a search never started or a detail is not confirmed.
- **The first setup has no dead ends.** It asks before preparing the bots'
  computer, says how much space it needs and offers a first job.
- **Space on disk.** Preparing the bots' computer for the first time needs
  about 19 GB free. The tool that builds it is removed afterwards.
- **A document says when it is incomplete.** If a job is stopped or runs out of
  time, what it wrote is kept and marked.

### Fixes

- The memory opens again after an interruption while a permission was
  changing, and is copied before a new engine version opens it.
- The bots' network comes back by itself when it falls.
- After a model error, "Try again" goes on without repeating finished work.
- Looking at a bot's Computer tab no longer turns its browser on.
- A bot whose browser cannot start says so instead of trying forever.

## [0.3.1003-beta.2] — 2026-12-15

A tidier bot panel and a Commands list you can read at a glance: everything
lines up on the same margins, and every command says what the bot did.

### Improvements

- **One pair of margins for the bot panel.** Everything in the bot panel and
  in the Computer panel — header, tabs, status box, group titles, rows, the
  days of the Library, and the Terminal and Screen views — starts and ends
  20 px from the panel edges, also when the scroll bar is visible. The close
  button, the time of a row and the "Open ›" links end on that same line.
- **A clearer hierarchy in the panel.** The bot row is 48 px tall with a
  20 px mascot. The tabs are 36 px tall and the active one is in the accent
  colour; the Library and Computer pills are smaller than the tabs. The
  rows of the Summary and of the Commands tab are 36 px, with the title in
  regular weight and the time in small grey digits.
- **The same spacing between the blocks.** No gap between the bot row and
  the tabs, 12 px from the tabs to the pills, 16 px to the status box or to
  the first row, and 12 px between groups and between days — all on the
  spacing scale of the app.
- **The model pill opens the model picker.** The model name in the bot panel
  opens the same model picker used everywhere else, as a popover under the
  pill: the search on top, "Like the others", the models grouped by
  provider, and a "Connect" row for each provider you have not linked yet.
  "Change model" in the "⋯" menu opens the same popover, and Esc closes it.
- **System messages stay in the reply column.** Notices — an empty reply, a
  model error, a memory notice, "Choose a model" — and the messages about
  automatic starts line up with the bot's text and end where its bubbles
  end, instead of stretching across the whole chat.
- **A quieter folding row.** The folding details of the chat (a decided
  request, a notice) and of the approval cards have no padded background
  anymore: the text and the arrow are in the accent colour, and the focus
  ring is unchanged.
- **The Commands tab says what the bot did.** Bots give each command a
  short description in your language ("Downloads the motorbike listing"),
  and the row shows that, or a label built from the command
  (`curl · cdn-images.subito.it`, `ls · subagents`). The raw command never
  shows in the list. File operations read "Wrote INDICE.md" or "Copied
  from the Mac foto.jpg".
- **Who ran it, and how it went.** When a helper ran the command, its name
  is on a second line under the title. A failed command says "error", and a
  stopped, lost or expired one says so in grey. A successful one shows
  nothing more: the green tick is gone.
- **Commands grouped by day, like the Library.** "Today", "Yesterday", then
  the date. An "Errors · N" switch at the end of the tab's header shows
  only the failed commands; it appears only when there are some.
- **The full command in the details.** Opening a row shows the whole
  command in monospace (it wraps instead of running out of the panel), the
  full path and size for files, the exit code when it is not 0, and the
  tail of the output.
- **The Summary agrees with the tab.** The "Commands" group of the Summary
  shows the same title and the same status as the Commands tab.
- **Alignments in the sidebar and in the panel.** The arrow of an open team
  sits on the column of the icons and no longer moves when the team opens
  or closes. The user row at the bottom of the sidebar lines up with the
  other rows. The Computer tabs are pills like the ones of the Library, and
  the rows of Library and Commands highlight with the same inset and
  corners.

### Fixes

- **The "…" of a command ends.** After a command, the "…" goes away once
  the tail of the output has been read, also when the output is empty.

## [0.3.1003-beta.1] — 2026-12-13

A calmer, more consistent look: one accent colour, a quieter sidebar and bot
panel, and the same spacing everywhere.

### Improvements

- **One accent colour.** A single green marks what is active or needs you;
  the rest of the interface is in greys, with better contrast in light and
  dark mode.
- **A quieter sidebar.** No more coloured dots: a small spinner shows a bot
  at work, a green dot a chat that needs you, a grey dot one with news. The
  time stays on the right and turns into "⋯" when you hover a row. Section
  titles are small capitals, rows are evenly spaced and the lines between
  them are gone.
- **A cleaner bot panel.** The header shows the mascot and the model, the
  tabs are lighter, and the status box says it in one sentence ("Paused — no
  work in progress"). Every group in the Summary has the same layout and a
  short note when it is empty ("none recent", "nothing scheduled").
- **The same spacing everywhere.** Group headings in the model picker and in
  menus look the same as in the panel, with a little space before each
  group. Dialogs have even margins, the close button lines up with the
  title, and every dialog title has the same size.
- **A still mascot in the chat.** The bot's mascot next to its messages is
  smaller and no longer moves.

## [0.3.1002] — 2026-12-13

The first stable release of the new Homun: a team of bots that works on your
Mac, in a safe computer of its own, and asks you before anything that matters.
It gathers six weeks of test versions (0.3.1001-beta.1 to beta.32).

### What's new

- **A team of bots, not a single assistant.** Create bots with their own
  name, colour and model, group them into teams, and talk to a team in one
  chat: a coordinator hands out the work, the others report back, and a
  summary for you closes the round. Bots can ask each other for help, and
  helpers answer in your language.
- **"To approve": every request in one place.** Whatever a bot wants to do
  that needs your say (sending an email, paying, opening a site, running a
  command on your Mac) waits above the message field and in the "To approve"
  page. You can allow it once, for a mission, or for good, for one bot or for
  all of them, and every decision is kept in a log.
- **A safe computer for each bot.** Bots browse, read and write files and run
  commands inside an isolated computer that starts on its own. You can watch
  its screen live, pop it out into a window of its own, and take control
  whenever you want; "I'm done" hands it back.
- **Your folders, when you allow it.** Give a bot one of your Mac folders and
  it can search and read your files there; writing a file and running
  commands on your Mac always ask first.
- **Plugins and connectors.** A Plugins page with a catalogue of apps and
  skills, MCP servers you can add by hand or import from Cursor, Claude or
  ZCode, a test that tells you at once whether a server works, and a Vault
  for tokens and keys.
- **Memory that stays on your Mac.** The Engramma memory engine remembers
  what matters across conversations, uses little RAM, and shows you what it
  keeps.
- **Routines and a delivery window.** Bots can run scheduled work and hold
  non-urgent messages for the hours you choose.
- **Models your way.** Use local models through Ollama, or providers such as
  DeepSeek, Z.ai, Anthropic and OpenAI-compatible servers. A fallback model
  takes over if the main one does not answer, and "Usage and costs" shows
  what each model spends, with custom prices for those that have none.

### Improvements

- **One design for the whole app.** The system font, the same controls on
  every page, thin scroll bars, a header that blurs what scrolls under it, and
  a light and a dark theme that match.
- **A sidebar you can arrange.** Pin bots and teams to the top, drag sections
  into the order you want, move bots between sections, close the sidebar
  completely, or use it as a drawer on narrow windows.
- **A compact bot panel.** One line with the mascot, the name and the model,
  one row of tabs (Summary · Computer · Library), a status box and folding
  groups for helpers, commands, routines and today's work.
- **A calmer chat.** System messages fold into one line, notices are grey and
  in plain words, and the reasoning of the model stays out of your way.
- **Updates that install themselves.** Homun downloads a new version, restarts
  on its own and keeps your data where it is.

### Fixes

- Dozens of fixes from the test versions: Homun opens at the first click, the
  window never shows up empty, long jobs no longer stop halfway, MCP servers
  that use `npx` start, the bot's browser no longer asks to restore pages, and
  the buttons at the top left always respond.

## [0.3.1001-beta.32] — 2026-12-13

A compact bot panel, control of the detached screen, and a round of small fixes.

### What's new

- **A compact bot panel.** The right column now opens with a single line:
  the bot's mascot, its name, the model as a small pill you can click to
  change it, a "⋯" menu and the close button. Below it there is one row of
  tabs, Summary · Computer · Library, instead of two. The Summary starts with
  a status box ("Working · updated 19:29", amber when the bot is waiting for
  you), then folding groups for Helpers, Commands, Computer, Routines and
  today's work, with one short row per item. The team's member panel uses
  the same single-line header and compact rows.
- **Take control from the detached screen.** When you pop the bot's screen
  out into its own window, "Take control" is now there too, and "I'm done"
  hands it back. Only one place controls the screen at a time, and closing
  the window releases control.

### Improvements

- **Ollama cloud models are no longer called local.** Models tagged `:cloud`
  are paid per token: they get a price field in "Usage and costs", their
  usage counts toward the total, and the Ollama provider row says that some
  of its models run in Ollama's cloud.
- **Model groups are easier to tell apart.** In the model picker each
  provider (Ollama, DeepSeek, Z.ai…) has its own heading and some space
  around it.
- **The CI runs once, on releases.** Tests now run in the same job that builds
  and signs a release, and a failing test stops the release before anything
  is uploaded.

### Fixes

- **Titles no longer slide under the top-left buttons.** With the sidebar
  closed, the title of a chat, a document or a page starts after the
  buttons and is shortened with "…" when it does not fit.
- **The bot's browser no longer asks "Restore pages?".** The browser profile
  is marked as cleanly closed before every start.
- **"Move to › New section…" creates the section,** and "Rename" keeps the
  focus in the name field.
- **Switches are centred,** and the delivery-window times show in full.
- **The "Pinned" label is gone:** a thin line separates pinned items from
  the rest.
- **The Plugins filters have room above them.**

## [0.3.1001-beta.31] — 2026-12-12

A fix for the buttons at the top left when the sidebar is closed.

### Fixes

- **The top-left buttons work again with the sidebar closed.** "Open the
  sidebar", "New" and "Search", and the summary pill beside them, could not
  be clicked: the window treated those clicks as an attempt to drag it. The
  same happened to the buttons at the top of the sidebar drawer on narrow
  windows. They now respond to every click.

## [0.3.1001-beta.30] — 2026-12-12

A quieter chat, a sidebar you can arrange or tuck away, and updates that restart on their own.

### What's new

- **Pin what matters to the top of the sidebar.** "Pin to top" works for any
  bot or team; pinned items sit above everything else, in the order you drag
  them into. Your main bot starts pinned, and you can unpin it.
- **Sections that stay where you put them.** Drag a section header to move
  it, Team and Bots included. Sections can be renamed or removed (their bots
  move back to Bots), and they no longer jump around when a bot gets busy.
- **Move bots between sections.** Drag a bot onto another section, or use
  "Move to ›" in its menu, which can also create a new section.
- **Close the sidebar completely.** With the sidebar closed, the chat uses
  the whole window. One small pill at the top tells you how many bots are
  waiting for you and how many are working; click it to see them all, jump
  to one, review pending approvals or open the sidebar again.
- **A drawer on narrow windows.** Below 1000 px the sidebar slides over the
  chat as a drawer instead of squeezing it, and closes when you pick a chat.

### Improvements

- **System messages no longer pile up in the chat.** Automatic starts, model
  errors and queue notices that come one after another are gathered in a
  single line, such as "4 automatic starts · 3 model errors", that you can
  open. While the bot is working the line stays open and shows the latest
  steps; when it is done it closes.
- **Calm grey instead of red.** Every system line is grey; only its icon
  tells you what kind it is. The one problem that still needs you stays
  visible below, with its button.
- **Plain words.** System lines say what happened in everyday language. The
  provider's raw error, such as "Request timed out", is kept in "Technical
  details" for whoever wants it.
- **Queue notices go away** once the bot has answered the queued message.

### Fixes

- **Updates restart Homun again on the Mac.** Installing an update now stops
  Homun's background service and waits for it to exit before handing over to
  macOS, which could otherwise wait forever. If the restart does not happen
  within 30 seconds, Homun comes back and tells you. "Install on quit" is
  replaced by "Later": the update is offered again at the next start.
- **Connectors no longer wake every bot.** When a connector dropped and came
  back (for example during a network outage at night), Homun sent the news
  to every bot, and each one started a turn of the model: many wasted
  requests and a wall of errors in the chat. Now the connector's state shows
  on the Plugins page and each bot learns it at the start of its next turn.
  Brief drops and network outages no longer count as a connector failure.
- **The Plugins page shows each connector's current tool count** and clears
  old errors once a connector works again.
- **The header bar is blurred again.** Text scrolling under the top bar no
  longer shows through it.

## [0.3.1001-beta.29] — 2026-12-11

A lighter, calmer chat and the right warning in the bot's computer panel.

### Improvements

- **A lighter chat.** Your messages sit on a light grey bubble instead of a
  black one, there is more space between messages and between the parts of
  an answer, and the lines that record a decision ("You wrote: …",
  "Always allowed · …") are aligned to the left with the time on the right.
- **The system font.** Homun now uses your system's own font (San Francisco
  on the Mac). Chat messages are 15 px with more comfortable line spacing;
  documents in the Library and the guide stay at 16 px.
- **Thin scroll bars everywhere.** Scroll bars are narrow and translucent and
  become more visible only when you hover over them.
- **Team chats breathe like one-to-one chats,** with the same spacing
  between messages.

### Fixes

- **No more false "Docker Desktop is needed" warning.** The bot's computer
  panel now checks the engine Homun really uses: with Apple's container
  engine running, no warning appears. When the engine is off, the panel
  says so and offers the right button (Start, Install the kernel or
  Install), with Retry beside it.

## [0.3.1001-beta.28] — 2026-12-10

A maintenance release: the inside of Homun is reorganised, nothing changes on
the outside.

### Improvements

- **A sturdier core.** The code that runs every bot turn, the app's internal
  API, the bot's tools and the sandbox commands are split into smaller,
  separate pieces. Homun works exactly as before; the next fixes become
  safer and quicker to make.

## [0.3.1001-beta.27] — 2026-12-07

More trust in Mac commands and a tidier sidebar.

### What's new

- **Mac commands can be allowed for good, for one bot or for all of them.**
  On a Mac command card, under "More choices", you can allow it forever for
  the bot that asked or for every bot: from then on that command no longer
  asks. For some commands, such as `mdfind`, the option stays off and the
  card explains why: they are allowed one time at a time. Permissions you
  have granted can be reviewed and removed in Settings › Approvals.

### Fixes

- **The sidebar is tidier.** Icons and text share the same size, sections
  can be collapsed, a row's menu no longer covers the time, and your name is
  at the bottom.
- **With the sidebar closed, the bot's name is centred again** and no longer
  slides under the button.
- **Reading a Mac folder no longer asks for permission on every command.**
  `cd`, `pwd`, `echo`, `printf`, `basename`, `dirname` and `true` count as
  read-only: a line like `cd … && ls | head` asks only the first time.
- **Forgotten data disappears from the database's working files.** When a
  deleted bot is forgotten, its messages disappear at once from the
  database's working files too. The same goes for model keys after
  encryption: if the database was busy at that moment, the clean-up is
  retried at the next launch until it succeeds.
- **An MCP server that needs setting up can now be set up from the Plugin
  page.** "Set up" opens the server's card with the form for its
  address and access, the same as in the chat: before, that card had no
  fields.

## [0.3.1001-beta.26] — 2026-12-04

Una versione di manutenzione: aggiorna le librerie su cui Homun si appoggia.

### Correzioni

- **Librerie più sicure.** Aggiornate le librerie con difetti di sicurezza
  noti: quella che avvia i server MCP, quella delle connessioni ai modelli
  e quella che pulisce i diagrammi. Per te non cambia niente.

## [0.3.1001-beta.25] — 2026-12-03

I bot possono lavorare con i file del tuo Mac, nelle cartelle che scegli tu.

### Novità

- **Le cartelle del bot.** Nelle impostazioni di ogni bot c'è la sezione
  Cartelle: colleghi le cartelle che il bot può vedere, in sola lettura
  o anche in scrittura. Le altre restano chiuse.
- **Cercare e leggere i tuoi file.** Il bot cerca per nome o nel testo
  e legge PDF, Word (anche i vecchi `.doc`), Excel, PowerPoint e file di
  testo, a pezzi quando sono lunghi.
- **Il bot chiede prima.** Se gli serve una cartella che non hai
  collegato, una card ti chiede il permesso: solo questa volta, sempre
  per questo bot, oppure no.
- **Scrivere un file.** Il bot scrive solo nelle cartelle in scrittura
  e ogni volta ti mostra la card con il percorso e le prime righe. Se
  sostituisce un file, il vecchio finisce nel Cestino.
- **Comandi sul Mac, protetti.** Il bot può eseguire comandi sul Mac
  dentro una protezione: niente rete, niente chiavi SSH, password o
  profili del browser, e scrive solo nelle cartelle che gli hai dato.

### Correzioni

- **Il box si accende da solo.** Se il servizio dei container di Apple
  è spento, Homun lo riaccende quando serve, invece di fermarsi.

## [0.3.1001-beta.24] — 2026-12-02

Homun ha un aspetto nuovo, più pulito e uguale in tutte le schermate.

### Novità

- **Un aspetto nuovo.** In chiaro il fondo è bianco, in scuro è un
  grafite neutro, e la barra laterale si distingue dal resto. I
  bottoni principali sono verdi e segnano l'azione che conta.
- **Le scelte si riconoscono dalle azioni.** Nei selettori (per esempio
  Sistema · Chiaro · Scuro) e nei filtri aperti la voce scelta è neutra,
  non colorata: il verde resta solo ai bottoni che fanno qualcosa.
- **Gli stessi controlli ovunque.** Chat, barra laterale, impostazioni,
  plugin, libreria, attività, pannello destro, squadra e guida iniziale
  usano gli stessi bottoni, interruttori e selettori.

### Correzioni

- **Un bottone disattivato sembra spento**: è grigio, non più un colore
  sbiadito che si confondeva con uno attivo. Un bottone in attesa resta
  del suo colore, con la rotellina.
- **I bottoni tondi con la sola icona** hanno sempre un nome letto dai
  lettori di schermo, e non contengono più testo o contatori.

## [0.3.1001-beta.23] — 2026-11-28

La memoria passa al motore nuovo di Engramma, con una copia di sicurezza
prima dell'aggiornamento, e le card della chat hanno tutte lo stesso
aspetto.

### Novità

- **Il motore della memoria si aggiorna (Engramma 0.6.20).** Alla prima
  apertura Homun fa una copia delle tue memorie accanto alla cartella
  originale, e solo dopo le aggiorna. Le note restano come le avevi
  lasciate. Se il disco non ha spazio per la copia, la memoria aspetta e
  ti dice quanto spazio liberare: il resto dell'app funziona. Come
  tornare indietro dalla copia è spiegato nella guida della memoria.
- **La memoria usa meno RAM**: circa 250 MB in meno quando è a riposo.
- **Le card in chat sono fatte tutte allo stesso modo.** Le proposte di
  server, plugin e app, le richieste di approvazione, le regole proposte
  e la coda della squadra hanno la stessa testata, lo stesso corpo e gli
  stessi bottoni, in chiaro e in scuro.

### Correzioni

- **Gli errori sono in italiano.** Quando una proposta o la memoria non
  riescono, il motivo è scritto in parole tue; il testo tecnico sta in
  «Dettagli tecnici».
- **Il pannello della memoria mostra gli errori** quando salvi, confermi,
  scarti, elimini o ripristini una nota, invece di non dire niente.
- **Una memoria aggiornata da un Engramma più recente** non si rovina: la
  memoria dice di aggiornare Homun e la lascia com'è.
- **Le tue modifiche alla memoria contano come tue**: conferme, scarti ed
  eliminazioni fatte dal pannello non risultano più fatte dal bot.
- **La coda della squadra mostra i nomi dei bot** e scrive «1 comando»,
  «1 pagina web letta».
- **«Scaduta»** al posto di «expired» sulle richieste scadute, e lo stesso
  «Rifiuta» in ogni richiesta.

## [0.3.1001-beta.22] — 2026-11-27

Le pagine di Homun ora sono costruite con gli stessi pezzi: barre,
ricerche, filtri e righe si comportano allo stesso modo ovunque.

### Novità

- **Una sola ricerca e gli stessi filtri in ogni pagina.** Libreria,
  Plugin, Attività, Da approvare e Registro hanno la stessa barra: la
  ricerca a sinistra, i filtri a pillola accanto, la vista a destra. I
  menu a tendina dei filtri diventano pillole («Bot: Tutti i bot ▾»,
  «Tipo: Tutti i tipi ▾»).
- **Plugin › Collegati sta su una riga sola.** Le strade di collegamento
  si scelgono dalla pillola «Strada: tutte ▾», e «Da sistemare» è un
  interruttore che dice quanti sono.
- **Impostazioni più pulite:** le righe stanno a filo, senza i riquadri
  grigi attorno.
- **Attività:** il nome del bot torna nel colore del testo, e il colore
  del bot sta nel suo puntino.
- **I link nei documenti si riconoscono**, sottolineati come nei
  messaggi.

### Correzioni

- **La Libreria mostra il selettore griglia/elenco una volta sola**, e
  la pillola del tipo dice «Tipo» invece di un codice.
- **Con la tastiera si vede sempre dove sei:** l'anello attorno alle
  schede della Libreria, alle righe delle decisioni e alle righe delle
  Impostazioni non spariva più.
- **I bot e i membri di una squadra non si scambiano più di posto**
  nella barra laterale quando sono fermi allo stesso modo.
- **Annullare il download del modello locale non lascia più errori**
  dietro di sé.
- **Il «+» del titolo Team si chiama «Nuovo bot»**, per i lettori di
  schermo.

## [0.3.1001-beta.20] — 2026-11-24

Homun ha un aspetto nuovo, uguale in ogni pagina, e i bot non si
inceppano più in risposte vuote ripetute.

### Novità

- **Un design solo per tutta l'app.** Chat, barra laterale, Plugin,
  Libreria, Da approvare, Attività, Registro, Impostazioni, menu e dialoghi
  seguono le stesse misure, gli stessi testi e gli stessi colori, in chiaro
  e in scuro. La chat ha una colonna di lettura centrata, e titoli e
  tabelle sono curati anche nei messaggi dei bot.
- **Una barra laterale più compatta**, con voci alla misura delle app che
  usi ogni giorno.
- **La testata delle colonne vela il testo che ci scorre sotto**, invece di
  lasciarlo leggibile in mezzo ai controlli.
- **I puntini colorati dei bot si vedono** in chiaro e in scuro.
- **La Libreria:** elimina, archivia, seleziona più documenti insieme e
  ritrovali in «Archiviati». Le schede della griglia hanno tutte la stessa
  altezza e un'anteprima pulita.

### Correzioni

- **Niente più «Avvio automatico» e «Risposta vuota» a catena.** Quando il
  modello risponde a vuoto Homun riprova una volta, poi mostra un solo
  avviso col motivo («il modello ha restituito solo ragionamento», «0 token
  in uscita») e un «Riprova». Gli avvisi uguali si raccolgono in una riga
  con il conteggio.
- **Collegare un'app (per esempio Spotify) non resta più bloccato.** La
  riga dice cosa sta succedendo e si sblocca da sola. Quando l'app non si
  può collegare spiega il perché, e «Come si risolve» porta alla scheda con
  le alternative.
- **Gli elenchi nei messaggi non vanno più a capo sul grassetto.**
- **La chat non mostra più regole interne né markdown crudo** nei messaggi
  tra bot.
- **L'anello arancione del fuoco compare solo quando usi la tastiera**, non
  dopo un clic.
- **Nella pagina Plugin** la pillola della strada di collegamento non si
  schiaccia più, e la colonna mostra il nome del comando invece del
  percorso intero (che resta nel suggerimento).

## [0.3.1001-beta.19] — 2026-11-23

Homun si apre al primo clic, e la pagina Plugin è più ordinata e arriva
fino in fondo.

### Correzioni

- **Homun si apre al primo clic.** A volte il clic sul Dock, su Spotlight
  o sull'app in Applicazioni arrivava al processo in background di Homun,
  che lo ignorava: l'icona c'era ma la finestra no, e bisognava chiudere e
  riaprire. Ora il clic arriva sempre alla finestra, che viene davanti. Ogni
  clic sul Dock non crea più una seconda finestra nascosta.
- **La finestra compare quando è pronta** e torna su uno schermo visibile
  se era rimasta fuori. Se la pagina non parte, Homun la ricarica da solo.
- **La pagina Plugin scorre**, e anche la scheda di ogni plugin: «Rimuovi»,
  «Per sviluppatori» e le autorizzazioni lunghe si raggiungono.
- **I server MCP aggiunti a mano con un token lo usano davvero.** Prima il
  token veniva salvato ma non mandato al server.

### Novità

- **«Cambia token» nella scheda del plugin:** il token, le intestazioni e
  le variabili segrete di un server si sostituiscono dove vive il server,
  senza toglierlo e rimetterlo. Dopo il salvataggio la connessione si prova
  da sola.
- **In Cassaforte, «Dei plugin»:** l'elenco dei segreti dei plugin (solo
  i nomi, mai i valori), con il rimando alla scheda per cambiarli.
- **Una pagina Plugin più pulita:** righe senza riquadri, lo stato
  mostrato solo quando qualcosa non va, i bot solo quando l'accesso è
  limitato, schede come testo sottolineato. Nella scheda di ogni plugin il
  menu «⋯» riunisce prova, ricollega e rimuovi.
- **«App e skill» lascia le Impostazioni:** tutto sta nella pagina Plugin.

## [0.3.1001-beta.18] — 2026-11-23

Una casa sola per i Plugin, richieste di permesso che si vedono e si
ritrovano, e bot che si passano il lavoro senza promesse a vuoto.

### Novità

- **La voce «Plugin» nella barra:** connettori, server MCP e skill stanno
  in un posto solo. Ogni plugin ha la sua scheda con le autorizzazioni per
  gruppo e un interruttore Attivo; «Collegati» mostra cosa usano i bot.
  Le skill si importano anche dalle altre app.
- **Le richieste si decidono sopra il campo di scrittura:** nella chat del
  bot la richiesta sta in basso, dove guardi, con un solo «Consenti». Se
  sono più di una scorri con «1 di N». Fuori dalla finestra trovi il
  numero sull'icona del Dock e una notifica.
- **Le stesse scelte ovunque:** «Altre scelte» offre in chat e in «Da
  approvare» le stesse opzioni (per questo turno, sempre a un bot, sempre
  su un sito, per la missione).
- **Il Registro delle approvazioni:** chi ha deciso, cosa, da dove e
  quando, comprese le azioni passate da sole. In «Consentiti sempre» rivedi
  i permessi fissi e li revochi.
- **Deleghe tra bot oneste:** se un bot è al limite il messaggio va
  davvero in coda e la chat mostra «In coda per … · parte alle HH:MM», con
  Annulla. I bot non promettono più di riprovare da soli.

### Correzioni

- **I bot sanno quali collegamenti funzionano adesso**, anche dopo un
  riassunto della conversazione; propongono di accendere un plugin spento e
  riprendono da soli.
- **Un server MCP spento da Homun dice perché**, e la riparazione automatica
  non spegne più quelli buoni.
- **I riassunti delle conversazioni lunghe** si fanno solo quando servono e
  costano molti meno token.
- **I link nei documenti funzionano:** aprono il documento, il sito nel
  browser o mostrano il percorso del file, senza più rompere la finestra.
- **`/workspace` esiste davvero nel computer isolato.**
- **Le anteprime in Libreria sono testo**, senza markdown grezzo.
- **Due bot non si rispondono più in eco** all'infinito.
- **Niente più il dialogo «A JavaScript error occurred»** quando un log
  non trova più dove scrivere.

## [0.3.1001-beta.17] — 2026-11-21

Meno richieste inutili, server MCP che funzionano davvero, e bot e team
che si gestiscono dalla barra.

### Novità

- **«Consenti sempre su questo sito»:** un permesso per dominio che resta.
  Il bot naviga e cerca su quel sito senza chiederti ogni volta; conferme,
  pagamenti e tuoi dati chiedono sempre.
- **Archivia ed elimina bot e team dalla barra:** con «⋯» o il tasto destro
  trovi Rinomina, Archivia ed Elimina. Gli archiviati stanno in fondo e si
  ripristinano; un'eliminazione si annulla subito e si recupera per 30
  giorni. Eliminando un team i bot restano.
- **Importa da altre app:** oltre a Cursor, Claude e ZCode anche Claude Code,
  Codex, Windsurf, Gemini CLI e VS Code, raggruppati per app e con i
  doppioni uniti.
- **Vedi subito se un server MCP funziona:** verde con il numero di
  strumenti, oppure rosso con il motivo. I bot ricevono una nota quando un
  server è pronto.
- **«Team» al posto di «Squadra»**, e i loghi veri delle app.

### Correzioni

- **I server MCP che usano npx partono** anche se Node è installato con fnm
  o nvm.
- **Chiudere e riaprire Homun funziona sempre**, anche se lo riapri subito
  dopo averlo chiuso.
- **Guardare una pagina non chiede più il permesso**, e scrivere file nel
  computer isolato è libero per tutti i bot.
- **Le richieste degli aiutanti si vedono nella chat dove sei**, e il loro
  compito si legge come un testo, non come codice.
- **Gli stati nella chat** usano gli stessi segni della barra.
- **Il clic sul nome di un team lo apre e lo chiude;** il doppio clic lo
  rinomina.
- **La schermata di avvio mostra l'icona di Homun.**

## [0.3.1001-beta.15] — 2026-11-20

I bot cercano meglio sul web, e i server npm sono chiusi in un recinto vero.

### Correzioni

- **Il bot cerca prima di aprire:** non inventa più indirizzi di pagine o
  di siti. Parte da una ricerca o dalla home del sito e usa la sua ricerca.
- **Quando una pagina non si apre, il bot dice perché:** indirizzo
  inesistente, pagina non trovata, sito che blocca l'accesso automatico o
  sito in manutenzione. Dice «mi bloccano» solo quando è vero.
- **Il bot non si ferma più mentre aspetta un suo aiutante:** ti dà un
  aggiornamento e riprende da solo quando l'aiutante ha finito.
- **Nei campi di ricerca con suggerimenti** (per esempio la stazione di
  partenza) il bot sceglie tra le opzioni proposte invece di inviare a
  vuoto.
- **Server MCP da npm più sicuri:** partono solo quando il computer
  isolato non ha altre uscite verso internet. Il nome del pacchetto è
  controllato con le regole di npm, e il filtro di rete non si può aggirare
  cambiando il nome del sito nella richiesta.

## [0.3.1001-beta.14] — 2026-11-20

Homun si apre sempre, e collega i server MCP che usi già.

### Novità

- **«Importa da Cursor, Claude o ZCode»** nella finestra Server MCP: scegli
  quali server portare in Homun, e token e chiavi finiscono cifrati.
- **I server MCP che girano sul tuo Mac accettano le variabili** (indirizzi,
  token, team), con i valori segreti salvati cifrati. Homun trova `npx` e
  `node` anche quando li hai installati con fnm o nvm.
- **Il bot può proporti un server MCP da npm** quando un servizio non è nel
  catalogo: vedi pacchetto, versione, autore e download prima di
  confermare. Gira nel computer isolato, con la rete aperta solo verso il
  servizio che deve usare, e la versione resta fissa finché non approvi un
  aggiornamento.

### Correzioni

- **Homun si apre sempre al primo clic:** dal Dock o riaprendo l'app,
  la finestra ricompare anche se l'avevi chiusa.
- **All'avvio la finestra non resta più vuota:** dice che sta avviando o
  aggiornando il motore, e dopo un po' offre «Riprova».
- **Il bot non scambia più una pagina web per un server MCP** e ti indica
  la strada giusta per collegarlo.

## [0.3.1001-beta.13] — 2026-11-20

Collegare i tuoi strumenti è più facile da trovare.

### Novità

- **«Server MCP» ha una finestra sua,** nel menu in basso accanto a
  «Skill». Se usi già Cursor o Claude, sono gli stessi server: li
  aggiungi qui con lo stesso comando o lo stesso indirizzo.
- **Se un'app non c'è nel catalogo, il bot non si arrende:** ti chiede se
  hai un server MCP per quel servizio e ti porta con un bottone dove
  aggiungerlo.

### Correzioni

- **Il campo di scrittura non si deforma più con i testi lunghi:** da due
  righe in su il testo va a tutta larghezza e i bottoni scendono sotto.
- **Nella barra di sinistra chi sta lavorando sale in cima,** subito dopo
  chi aspetta te.

## [0.3.1001-beta.12] — 2026-11-20

La barra di sinistra rifinita.

### Correzioni

- **La barra di sinistra è più compatta e ordinata:** testo più piccolo,
  righe più basse, numeri arancio senza riquadro e pulsanti in alto più
  leggeri.
- **I segni di stato sono più discreti:** puntini e pallino più piccoli,
  con un'onda sottile quando un bot aspetta te.

## [0.3.1001-beta.11] — 2026-11-20

Una barra più pulita per chi ha tanti bot, e l'icona nuova.

### Novità

- **La barra di sinistra è più sobria:** una riga per nome, senza
  anteprime. Le squadre hanno il loro piccolo robottino, i bot un pallino
  del loro colore. In alto restano Nuovo, Bot, Da approvare, Attività e
  Libreria.
- **Lo stato si vede da un piccolo segno animato**, lo stesso della
  mascotte: i puntini quando un bot lavora, il pallino arancio quando
  aspetta te, un saltello quando ha finito. Con «Riduci movimento» del Mac
  restano fermi.
- **Chi aspetta te sta in cima** e ogni sezione mostra i più recenti, con
  «Mostra tutti» per il resto. L'ultimo messaggio lo vedi passandoci
  sopra con il mouse.
- **L'icona nuova di Homun,** nel Dock e nella barra dei menu.

### Correzioni

- **«Da approvare» non copre più la chat:** si chiude con «Chiudi» o
  scegliendo un bot, una squadra, la Libreria o l'Attività.

## [0.3.1001-beta.10] — 2026-11-20

Squadre di bot più autonome e tutte le richieste in un posto solo, in
vista della prima versione pubblica.

### Novità

- **«Da approvare»: tutte le richieste in un posto.** Una voce in cima
  alla barra di sinistra raccoglie quello che i bot, le squadre e i loro
  aiutanti ti chiedono, con chi lo chiede e perché. Ogni richiesta si
  decide da lì o dalla chat in cui è nata.
- **Le richieste restano in cima alla chat** finché c'è qualcosa da
  decidere: vedi le due più urgenti senza doverle cercare. Se Homun non è
  in primo piano, ti arriva una notifica.
- **Squadre più autonome nel computer dei bot.** Una squadra crea file e
  lancia comandi nel suo computer isolato senza chiederti ogni volta. Nella
  scheda «Autonomia» scegli quanto fa da sola. Dati tuoi, pagamenti, invii
  verso fuori, azioni sul Mac ed eliminazione di bot chiedono sempre a te.
- **Una chat di squadra che racconta il lavoro:** vedi gli scambi tra i
  bot, i file e i documenti prodotti, e le richieste nel punto in cui sono
  nate.
- **Il pannello «Il team»** mostra cosa fa ogni bot, chi aspetta te e
  cosa ha prodotto la squadra.
- **Quando un bot chiede qualcosa a un altro, la risposta torna da sola**
  a chi ha chiesto, che prosegue il lavoro.
- **«Consenti per questa missione»** lascia proseguire una squadra su un
  sito per 8 ore. Non vale mai per pagamenti e dati tuoi, né dopo che un
  bot ha letto contenuti non fidati.

### Correzioni

- **I documenti della Libreria si aprono** anche con una squadra aperta.
- **La chat di squadra non si blocca più** mentre i bot lavorano.
- **Gli aiutanti dei bot rispondono nella tua lingua.**
- **Un bot tolto da una squadra perde subito i permessi** che aveva in
  quella squadra.

## [0.3.1001-beta.9] — 2026-11-18

Più semplice da usare, in vista della prima versione pubblica.

### Novità

- **La barra di sinistra si apre e si chiude da un bottone** sempre
  visibile in alto, accanto ai semafori, anche quando è stretta.
- **«Libera spazio» libera davvero:** toglie la cache di costruzione del
  computer dei bot, mostra che sta lavorando e dice quanto spazio hai
  recuperato.
- **«Compatibile OpenAI» più completo:** un nome per riconoscerlo, la
  chiave facoltativa per i server che non la chiedono e il modello da
  scrivere a mano quando il server non ne dà l'elenco. È «locale» solo se
  l'indirizzo è sul tuo computer o sulla tua rete.
- **Le approvazioni salvate valgono per il bot:** «Consenti sempre» vale
  per il bot che l'ha chiesto, senza più doppioni. In Impostazioni ›
  Approvazioni le trovi divise per bot.

### Correzioni

- **La finestra a parte dello schermo non fa più sparire Homun:** ha una
  barra sempre visibile e «Riporta in Homun» rimette lo schermo al suo
  posto.
- **«Ho finito» si vede sempre** quando controlli lo schermo, anche con la
  finestra bassa: prende il posto di «Prendi il controllo».
- **Sotto i messaggi resta solo «Copia»**, che ora conferma con una spunta.
- **I loghi di Anthropic e OpenAI sono quelli giusti** e si leggono nei due
  temi.
- **«Elimina» nella Cassaforte cancella davvero** login, segreti e
  contatti.

## [0.3.1001-beta.8] — 2026-11-16

Lo schermo del bot sempre a vista e i lavori lunghi che non si fermano a
metà, dalla prova della beta.7.

### Novità

- **La card «Computer» mostra lo schermo vero:** mentre il bot usa il
  browser vedi cosa sta facendo, dal vivo. Guardare non accende niente e
  non tiene acceso il browser.
- **Lo schermo in una finestra a parte:** «Stacca» lo apre in una piccola
  finestra sempre in primo piano, che puoi spostare e ridimensionare;
  «Riporta qui» lo rimette nella scheda Computer.
- **Il bot ti mostra le foto che cattura** nel suo computer, nella stessa
  galleria della chat.

### Correzioni

- **I lavori lunghi non si fermano più a metà:** il bot ha molti più passi
  a disposizione e si ferma prima solo se ripete la stessa azione senza
  andare avanti.
- **Quando si ferma, il bot risponde sempre:** dice cosa ha fatto, cosa ha
  trovato e cosa resta; scrivi «continua» per andare avanti.

## [0.3.1001-beta.7] — 2026-11-16

Gli aiutanti del bot e le richieste di conferma, dalla prova della beta.6.

### Correzioni

- **Le richieste di un aiutante arrivano in chat:** compaiono sotto la
  card «Aiutante», con la notifica, e le confermi da lì. Anche dal pannello
  dell'aiutante ora la conferma funziona.
- **La card «Aiutante» si segue:** dice quando aspetta te, cosa sta facendo
  in quel momento, da quanto lavora e quanti passi ha fatto.
- **Una richiesta scaduta non torna uguale:** il bot sa che non hai
  risposto, non che hai rifiutato, e non la ripropone identica.
- **Nel computer dei bot i comandi girano senza chiedere**, anche in
  «Chiedi»: è isolato dal Mac. Chiedono ancora i comandi con un segreto e
  lo scambio di file col Mac; sul Mac non cambia niente.
- **Il bot sa che nel suo computer i comandi non vanno su internet** e per
  il web usa la lettura delle pagine o il browser.

## [0.3.1001-beta.6] — 2026-11-16

Le correzioni dalla prova della beta.5 installata da zero.

### Correzioni

- **Il computer dei bot preparato dalla guida si usa davvero.** Prima i
  comandi giravano comunque sul Mac; chi ha già la beta.5 lo trova sistemato
  al primo avvio. In Impostazioni › Generali › Computer dei bot scegli
  «Dove girano i comandi».
- **Il bot legge tutti gli annunci di una pagina**, non solo il primo, e
  non rilegge la stessa pagina a vuoto.
- **Le foto in chat:** il bot ti mostra le immagini della pagina che ha
  letto. Le scarica lui, così il sito non vede il tuo indirizzo.
- **Il bot dice il vero:** un assistente interrotto non risulta finito, e
  un'azione non riuscita non diventa «fatto».
- **Dopo aver collegato un'app il bot ne trova subito gli strumenti.**
- **Una cosa da ricordare che aspetta la tua conferma** compare in chat
  con il bottone per aprirla.

## [0.3.1001-beta.5] — 2026-11-15

### Novità

- **Il computer dei bot funziona senza Docker** su macOS 26 o successivo,
  con Apple container. Docker resta per chi lo preferisce.
- **«Spazio su disco» nelle Impostazioni:** cosa occupa e come liberarlo.
- **Più account per la stessa app** (per esempio due caselle Gmail), e il
  bot sa subito quale hai collegato.
- **Una guida che porta da zero a un bot pronto**, computer del bot
  compreso; i messaggi senza modello ripartono da soli.
- **La card «Computer» dice il vero:** Acceso, In attesa, In avvio, Spento.

### Correzioni

- **Il browser del bot raggiunge internet con Apple container** e riparte
  dopo un riavvio del Mac.

## [0.3.1001-beta.4] — 2026-11-12

Quattro cose che hai chiesto dopo la beta.3.

### Novità

- **Un solo «Nuovo», e il bot si presenta.** Dal «+» crei il bot con nome e
  aspetto: è lui a chiederti a cosa serve, a scriversi la descrizione e a
  partire. Le squadre nascono in chat, e puoi ancora partire da un modello.
- **Il bot sa quali app hai collegato.** Trello, Gmail, i server che hai
  aggiunto: li usa subito, senza cercare un connettore nuovo ogni volta.

### Correzioni

- **Le note dell'aggiornamento si leggono e i bottoni restano visibili.**
- **La creazione dalla chat è più pulita:** le risposte, le anteprime, le
  richieste ai bot e le routine col bottone «Attiva» a portata di clic.

## [0.3.1001-beta.3] — 2026-11-11

Il turno di Trello con 11 card di approvazione e nessuna risposta: chi legge
per rispondere a ciò che hai chiesto non chiede più a ogni passo.

### Approvazioni

- **In Automatico il bot non chiede più per ogni lettura che serve a ciò che
  hai chiesto.** Un modello controlla ogni azione sulla tua richiesta: fa
  passare quello che serve (anche i passi che non hai detto) e ti chiede
  solo quando va chiaramente oltre e non si annulla facilmente: scrivere a
  qualcuno che non hai nominato, pagare, cancellare, pubblicare. Le tue
  regole continuano a venire prima — e ora servono per allargare, non per
  far funzionare l'Automatico.
- **Per le letture dirette c'è «Per questo turno».** Se consenti una
  richiesta diretta di lettura a un'app (per esempio le tue board di
  Trello), le altre letture della stessa app fino a fine turno passano
  senza chiedere di nuovo. Le scritture continuano a chiedere ogni volta.
- **Un nome scritto male non apre più una card.** Se il bot chiama uno
  strumento che non esiste, riceve subito l'errore con i nomi giusti più
  vicini: niente consensi salvati per cose mai esistite.
- **Le card si leggono.** Il titolo delle richieste dirette non contiene
  più l'indirizzo intero (che restava su una riga sola e allargava la
  chat): l'indirizzo completo si vede una volta sola, negli argomenti, e va
  a capo.
- **Il controllo automatico risponde più spesso al primo colpo e aspetta
  abbastanza il modello.** Se la risposta del controllo arriva incompleta,
  il bot riprova una volta da solo invece di aprirti una card; e il
  controllo ha dieci secondi di tempo, non più cinque.

### Connessioni e aggiornamenti

- **Meno interruzioni quando la connessione con un'app cade.** Se una
  lettura già approvata muore per una connessione chiusa, il bot si
  riconnette e la ripete una volta da solo, senza una card nuova per ogni
  tentativo; le scritture non si ripetono mai da sole.
- **Le note dell'aggiornamento si leggono.** Nel dialogo «È disponibile
  Homun…» non si vedono più i tag dell'HTML: elenchi puntati, righe e
  accenti come devono essere, e le note lunghe si tagliano pulite con un
  invito ad aprirle tutte.

## [0.3.1001-beta.2] — 2026-11-10

Correzioni e ritocchi dalla prova della beta.1 sul Mac: l'aggiornamento che
non partiva dall'app copiata a mano, e le cose che chiedevi dopo averla usata.

### Aggiornamenti

- **Se apri Homun fuori da Applicazioni (dal dmg o dai Download), adesso te
  lo dice.** Da lì l'aggiornamento automatico non può sostituire l'app: Homun
  chiede di spostarsi in Applicazioni e lo fa da solo, chiedendoti conferma
  se ci trovi già una tua copia (chat e impostazioni non cambiano). Se
  rispondi «Non ora», l'app funziona lo stesso ma gli aggiornamenti restano
  spenti: in Impostazioni › Generali trovi il motivo e il bottone per
  riprovarci quando vuoi.
- Chi aveva copiato l'app a mano si era ritrovato un Homun di troppo acceso
  in background anche dopo aver chiuso tutto: quello sbagliato ora viene
  fermato e riparte quello giusto.

### Impostazioni

- **Una sola ✕, che non scappa.** Nelle Impostazioni la ✕ scorreva via col
  contenuto e in «App e skill» ce n'erano due sovrapposte: adesso ce n'è
  una, sempre visibile, in ogni scheda.
- **La lingua si sceglie da un elenco.** Al posto dei pulsantini, il menu
  che usi già per la finestra di consegna: «Sistema», «Italiano»,
  «English». Le prossime lingue entreranno lì, senza bottoni in più.

### Il tuo bot

- **Il modello sta nel profilo del bot.** Sotto il nome, nel pannello a
  destra: vedi quale modello usa (o «Come gli altri») e cliccando lo cambi
  lì, senza aprire il foglio delle impostazioni. Anche l'avviso «Configura
  prima un provider e un modello…» in chat porta direttamente alla scelta
  del modello di quel bot.
- **Gli avvisi ripetuti si raggruppano.** Se lo stesso avviso arriva due
  volte di fila lo vedi una volta sola, con un piccolo «×2» accanto.

## [0.3.1001-beta.1] — 2026-11-10

La prima versione del canale di prova: chi vuole vedere Homun 0.3 prima
degli altri può farlo in sicurezza, senza che niente cambi per chi aspetta
la stabile (e senza toccare Homun 2).

### Aggiornamenti

- **«Ricevi le versioni di prova»**: in Impostazioni › Generali, sotto
  «Controlla aggiornamenti». Acceso, le versioni di prova arrivano subito,
  senza riavvio; spento, non compaiono mai. Chi ne installa una continua a
  riceverle finché non esce la versione stabile.
- Le versioni di prova possono avere difetti: per questo le scegli tu, una
  volta sola, e le puoi spegnere quando vuoi. Chi non le chiede (incluso
  Homun 2) continua a vedere solo le stabili.

### App

- La finestra «App» è più semplice: cerca, collegate, tutte le app e le skill
  dei bot — le opzioni da sviluppatore stanno nel foglio «Per sviluppatori».
- Con la tua chiave Composio (piano gratuito) colleghi più di mille app:
  Gmail, Slack, HubSpot e molte altre, attivate una volta sola.
- Ogni app dice da dove passano i suoi dati («Diretta» o «Tramite Composio»),
  e le azioni seguono le regole di sempre: letture libere, invii in bozza,
  scritture con carta di approvazione.

## [0.3.1001] — 2026-11-03

Correzioni dal confronto con Rakazo e dalla prova d'installazione della
0.3.1000.

## Fixes

- **Le email verso i server di posta aggiunti a mano partono davvero.** Se
  colleghi un server che non è nel catalogo, ogni invio diventa comunque una
  bozza che vedi prima di confermare; e se c'è un solo strumento d'invio per
  quel canale, la bozza sa già come usarlo. Prima l'email restava ferma e
  l'errore arrivava solo al clic su Invia.
- **I messaggi automatici non passano più per tuoi.** Il giro che il bot fa
  al tuo rientro e le routine programmate compaiono in chat come piccole
  righe di sistema («⏱ Routine «Backup»», «Al tuo rientro»), non come se li
  avessi scritti tu.
- **Una routine che chiedi tu nasce con un solo consenso.** Prima il bot la
  creava in pausa e poi serviva un'altra conferma per attivarla; adesso una
  sola scheda ti mostra nome, orario e prompt, e approvando la routine parte.
- **Le correzioni a metà lavoro arrivano subito.** Se scrivi mentre un bot è
  occupato, il messaggio entra nel lavoro in corso invece di aspettare la
  fine in coda.
- **Il pannello del bot non copre più la chat.** Con la finestra stretta il
  pannello si affianca stringendo la barra laterale; quando proprio non c'è
  spazio, diventa un foglio sopra la chat, con il resto oscurato.
- **I tuoi messaggi hanno sempre lo stesso colore.** Le bolle a destra della
  chat non prendono più il colore del bot: la chat resta neutra come nelle
  app di messaggistica, e il colore del bot resta alla mascotte e
  all'identità del bot.
- **Con il pannello aperto resta solo la ✕.** Il bottone in alto a destra
  sparisce quando il pannello è già aperto (non due comandi per la stessa
  cosa) e alla chiusura il focus torna a lui.
- **La pillola col nome del bot apre e chiude il pannello.** Un clic sulla
  scritta in alto al centro mostra o nasconde il pannello del bot (nella
  squadra, quello dei membri); il resto della fascia continua a
  trascinare la finestra.

## [0.3.1000] — 2026-11-02

Homun torna: questa versione è il rinnovo completo di Homun 2, con la squadra
di bot che vive sul tuo Mac. **Le conversazioni e i bot di Homun 2 non vengono
importati: restano dove sono**, in `~/Library/Application Support/Homun2`
(apribile dal Finder la prima volta che apri la nuova app), e puoi conservarli
o cancellarli quando vuoi.

## Highlights

- **Un rinnovo, non un'importazione.** Homun 0.3 è la stessa app di sempre —
  stesso bundle, stesso aggiornamento automatico — con il motore rifatto: i
  bot, le routine, la cassaforte e il computer dei bot girano tutti in locale.
- **Il daemon è più sicuro.** Il processo che tiene in vita i bot quando
  chiudi la finestra ora è l'app stessa (niente più modalità «Node spoglio»):
  le build firmate spegnono quel vettore, e le chiavi della cassaforte sono
  legate alla firma dell'app — un altro programma che prova a leggerle fa
  comparire la richiesta di macOS.
- **Docker e git si trovano anche fuori dal Terminale.** Aprire l'app dal
  Finder non tocca più il percorso del box: se manca Docker Desktop, l'app te
  lo dice in parole con il link per installarlo.
- **Aggiornamenti mai in silenzio.** Quando c'è una versione nuova l'app te lo
  dice, scarichi guardando l'avanzamento e scegli se riavviare subito o
  installare alla chiusura. Il controllo parte solo nell'app installata.

## Fixes

- **Le finestre di dialogo si allargano davvero**: le Impostazioni occupano
  ora fino a 1080 px e «Nuovo bot» non sfora più in orizzontale.
- **La pagina è servita dall'app stessa** (protocollo `homun://`), non da
  `file://`, con i permessi del browser chiusi al minimo indispensabile.

## [Unreleased]

## Highlights

- **Il computer dei bot (Docker) resta un requisito** della prima versione
  firmata; la macchina virtuale inclusa nell'app arriva in una versione
  successiva.
