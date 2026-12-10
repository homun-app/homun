# For the redesign: the elements that stay as they are

Catalog-migration phase (M3). The entries the codemod would have replaced —
same DOM, green proof by construction — and that instead stay hand-written,
with their ceiling point. Every entry says **why**: the redesign picks them up
from there. Nothing is approved and no test is changed.

After an entry is put back by hand, `--applica` is never run again on that file:
the rule would replace it again. The ceiling is recomputed with
`node scripts/migrazione/mappa.mjs --tetto`.

**Count: 2 entries** (4 ceiling points).

## Batch 1 · settings

| file:line | the element | reason |
|---|---|---|
| `src/renderer/src/components/plugin/plugin-detail.tsx:25` | `<span className="block truncate text-title font-semibold">{humanizeSkillName(name)}</span>` | A test looks for the classes written in the source: `src/renderer/src/__tests__/skills-window-ritocchi.test.ts:125` (design phase, DS4) does `toContain('text-title font-semibold">{humanizeSkillName(name)}')`. It would be `<Text as="span" size="title" weight="semibold" truncate shrink={false} className="block">` (2 points). |
| `src/renderer/src/components/plugin/catalog-preview.tsx:81` | `<span className="block truncate text-title font-semibold" data-testid="skills-catalog-preview-title">{humanizeSkillName(entry.id)}</span>` | The same test, line 126: `toContain('text-title font-semibold" data-testid="skills-catalog-preview-title">{humanizeSkillName(entry.id)}')`. It would be `<Text as="span" size="title" weight="semibold" truncate shrink={false} className="block" data-testid="skills-catalog-preview-title">` (2 points). |

The guard checks a design fact (the skill name is the title of the sheet) by
reading the source text: at the redesign it moves to the rendered DOM.
