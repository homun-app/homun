import { extension, formats } from './sheets/model'

const groups = {
  sheet: formats,
  pdf: ['pdf'],
  image: 'png jpg jpeg webp gif bmp avif'.split(' '),
  word: ['docx'],
  markdown: ['md', 'markdown'],
  text: 'txt log text ini rst'.split(' '),
  code: 'js mjs cjs jsx ts tsx py rb java kt rs go swift c h cpp hpp cs php json jsonl yaml yml sql css html htm xml sh zsh bash toml vue r dart scala lua scss'.split(
    ' '
  )
}
export type Kind = keyof typeof groups
export const accepted = Object.values(groups).flat()
export function kindOf(file: Pick<File, 'name'>) {
  return (Object.keys(groups) as Kind[]).find((k) => groups[k].includes(extension(file.name)))
}

// Attach only view settings to each draft. Never retain the decoded document.
export function initialView() {
  return {
    zoom: 100,
    turn: 0,
    page: 1,
    start: 1,
    history: [] as number[],
    line: 1,
    plain: false,
    wrap: false,
    query: '',
    x: 0,
    y: 0
  }
}
export type View = ReturnType<typeof initialView>
export type Outline = { line: number; label: string }
export type Section = { lines: string[]; more: boolean; partial: boolean; html?: string; outline?: Outline[] }

export type SectionRequest = { file: File; start: number }
