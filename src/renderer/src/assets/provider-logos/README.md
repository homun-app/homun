# Provider logos

The SVG logos of the model providers, one per **kind**: `ollama.svg`,
`lmstudio.svg`, `anthropic.svg`, `openai.svg`, `mistral.svg`, `zai.svg`,
`openrouter.svg`, `xai.svg`, `deepseek.svg`, `groq.svg`.

They are downloaded with `node scripts/aggiorna-loghi-provider.mjs` (it takes
them from `logos.composio.dev/api/<slug>`, and cleans them with the same
`sanitizeSvg` used for the app logos). We run that script by hand: **the app
never downloads anything on its own**, and as long as a file is missing the
provider's row uses the initial.

In the dark theme the brand sits on a light tile (`dark:bg-white`), like the
app logos on the Plugin page.

## U5 (prima-release phase): Anthropic and OpenAI are curated by hand

`anthropic.svg` (the «A») and `openai.svg` (the flower) come from **Simple Icons
15.0.0**, **CC0** license: they are the real marks, not the generic logos of
the CDN. Both monochrome, with `fill="currentColor"` on a transparent
background.

Rule for the monochrome ones: **no tile** — the logo follows the colour of the
text in both themes (that is why they are rendered INLINE in `ProviderMark`:
inside an `<img>` an SVG does not inherit `currentColor`). The other logos stay
as they are, on the tile of the dark theme.

The script `aggiorna-loghi-provider.mjs` **does not overwrite them**: they are
in the exclusion list `LOGHI_ESCLUSI` (entries curated by hand, not from the
CDN).
