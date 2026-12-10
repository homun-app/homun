# Italian → English glossary (phase 17a; extended by 17c)

The fixed choices used THROUGHOUT the `en` catalog. When a new recurring word
is needed, it is added here before translating it. Homun stays Homun.

| Italian | English |
|---|---|
| bot | bot |
| Bot principale / Principale | Main bot / Main |
| box, computer condiviso | computer, shared computer |
| Libreria | Library |
| Cassaforte | Vault |
| Routine | Routines |
| Aspetta te | Waiting for you |
| Connetti app | Connect apps |
| Revisione automatica | Auto-review |
| Modulo sicuro | Secure form |

Choices added while translating the catalog (used everywhere):

| Italian | English |
|---|---|
| agente | agent |
| Sottoagente | Subagent |
| Impostazioni | Settings |
| Generali | General |
| Permessi | Permissions |
| Tema / Chiaro / Scuro / Sistema | Theme / Light / Dark / System |
| Lingua | Language |
| bozza | draft |
| connettore | connector |
| concessione | grant |
| attiva / in pausa / in pausa per assenza | active / paused / paused for absence |
| predefinito / riserva | default / fallback |
| mascotte: Creatura / Robottino / Tech / Gelatina / Pixel | Creature / Robot / Tech / Jelly / Pixel |
| Sta pensando… / Sta scrivendo… / Sta facendo: | Thinking… / Typing… / Working on: |
| Online / Offline / Aspetta te | Online / Offline / Waiting for you |
| consiglio/salva cifrato | stored encrypted / save encrypted |
| riepilogo (turni precedenti) | summary (of earlier turns) |
| Fissa / Sblocca (libreria) | Pin / Unpin |
| cartella collegata / Collega una cartella (fase cartelle-mac) | linked folder / Link a folder |
| Solo lettura / Lettura e scrittura (il permesso su una cartella) | Read only / Read and write |
| Togli (una cartella collegata) | Remove |
| Esporta | Export |
| Archivia / Archiviati / Ripristina (libreria) | Archive / Archived / Restore |
| Elimina / Annulla | Delete / Cancel |
| voce / voci (della Libreria); selezione | item / items; selection |
| merce: tutte le date e le ore | `en-GB` format (day before month, 24 h) |

Translation notes:

- The names of the languages in the selector (Italiano, English) are NOT
  translated.
- Proper names and brands are not translated: Homun, Ollama, LM Studio, Docker,
  GitHub, Keychain, LaunchAgent, You.com, Exa, Tavily, Slack, ASPI, Vega-Lite,
  Mermaid, MCP, OAuth, CIMD/DCR.
- Technical identifiers stay: `mcp__<server>__<tool>`, `list-credentials`,
  `fill_credential`, `{{secret:NOME}}`, `idField`, `args`, the names of the
  tools.
- The text that comes from the daemon (bot messages, trigger descriptions in
  `cron-human`, card summaries, proposed auto-review rules) is NOT in this
  catalog: that is phase 17b.
