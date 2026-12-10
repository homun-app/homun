# The app catalog logos

This is where `scripts/aggiorna-catalogo-composio.mjs` puts the logos (app
catalog phase, P1): one per app, `<slug>.svg|png|webp`, at most 200 KB, with
the SVGs cleaned up (`<script>`, `on*` attributes, external `href` and
`<foreignObject>` removed). The file
`src/shared/app-catalog/composio-catalog.json` carries the name in `logo`.

The starting catalog in the repo is the TEST one, with `logo: null`: the real
logos arrive when the script is run with the project key.
