// Analisi statica dei comandi shell per il gate dei permessi (§5.1 del report).
//
// Perché web-tree-sitter + grammatica wasm: il binding nativo tree-sitter
// richiederebbe un rebuild per ogni versione di Electron; la versione wasm
// gira identica in dev, nei test (nodo puro) e nell'app impacchettata.
//
// Risoluzione dei file .wasm (scelta documentata):
//   1. env SANDBOT_WASM_DIR — override esplicito (test/CI)
//   2. <process.resourcesPath>/vendor — build impacchettata: electron-builder
//      copia qui la directory vendor/ via extraResources
//   3. <projectRoot>/vendor — dev/test, riempita da scripts/prepare-wasm.mjs
//      (pretest/predev/prebuild)
//   4. <projectRoot>/node_modules/{web-tree-sitter,tree-sitter-bash} — fallback
//      naturale quando vendor/ non è stato preparato (funziona anche dentro
//      l'asar, perché il fs di Electron legge i file asar in modo trasparente)
// Il project root si trova risalendo da import.meta.dirname fino alla directory
// con package.json (src/main/agent → sandbot/, bundle out/main → sandbot/,
// app.asar → radice dell'app).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Parser, Language, type Node as SyntaxNode, type Tree } from 'web-tree-sitter'
import { SECRET_REF } from './secrets'
import { LAUNCHERS, LAUNCHERS_WITH_ARGUMENT, VALUE_FLAGS } from './launchers'

export interface ShellCommand {
  name: string
  /** Primo argomento non-flag, solo per i tool a sottocomandi (git, npm, ...) */
  sub?: string
  argv: string[]
  /** true se il comando è preceduto da una o più assegnazioni (FOO=x cmd), o se la riga ne contiene (export PATH=x; cmd): modifica l'ambiente del comando */
  hasEnvPrefix?: boolean
  /**
   * The other names this command answers to: without its path, and what a launcher or a nested
   * line starts. Only for the rules that block or ask: a permission holds for `name` alone.
   */
  also?: string[]
  /** The line does not show which program starts (`$tool x`, `/usr/bin/cur?`): no rule on a name can be sure. */
  hidden?: boolean
}

export interface ShellAnalysis {
  commands: ShellCommand[]
  hasSubstitution: boolean
  /**
   * Destinazioni dei redirect di output verso FILE (>, >>, &>, &>> , >|, <>),
   * compresi quelli in comando con heredoc. Le duplicazioni di fd (2>&1, >&2)
   * NON compaiono: non scrivono su file. Il gate esclude le destinazioni
   * innocue (/dev/null, /dev/stdout, /dev/stderr).
   */
  redirectTargets: string[]
  /** Comodo: true se c'è almeno un redirect di output verso file. */
  hasRedirectToFile: boolean
  /** Nomi dei segreti {{secret:NOME}} presenti nella riga (§5.6: mai auto-approvabili). */
  secretRefs: string[]
  parseError: boolean
}

/** Comandi i cui argomenti iniziano con un sottocomando (per la chiave "name sub"). */
export const SUBCOMMAND_TOOLS = new Set([
  'git', 'npm', 'docker', 'kubectl', 'brew', 'pnpm', 'yarn', 'cargo', 'go'
])

const ARGUMENT_TYPES = new Set(['word', 'string', 'raw_string', 'number_literal', 'concatenation'])

function findProjectRoot(start: string): string | null {
  let dir = start
  for (let i = 0; i < 16; i++) {
    if (existsSync(join(dir, 'package.json'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
  return null
}

function wasmCandidates(): Array<{ core: string; bash: string }> {
  const out: Array<{ core: string; bash: string }> = []
  const add = (dir: string) =>
    out.push({
      core: join(dir, 'web-tree-sitter.wasm'),
      bash: join(dir, 'tree-sitter-bash.wasm')
    })
  if (process.env.SANDBOT_WASM_DIR) add(process.env.SANDBOT_WASM_DIR)
  // build impacchettata (Electron): process.resourcesPath è definito solo lì
  if (process.resourcesPath) add(join(process.resourcesPath, 'vendor'))
  const root = findProjectRoot(import.meta.dirname)
  for (const base of [root, process.cwd()]) {
    if (!base) continue
    add(join(base, 'vendor'))
    add(join(base, 'node_modules', 'web-tree-sitter'))
  }
  // il fallback node_modules usa due directory diverse per i due wasm
  if (root) {
    out.push({
      core: join(root, 'node_modules', 'web-tree-sitter', 'web-tree-sitter.wasm'),
      bash: join(root, 'node_modules', 'tree-sitter-bash', 'tree-sitter-bash.wasm')
    })
  }
  return out
}

let parserPromise: Promise<Parser> | null = null

async function getParser(): Promise<Parser> {
  if (!parserPromise) {
    parserPromise = (async () => {
      const cand = wasmCandidates().find((c) => existsSync(c.core) && existsSync(c.bash))
      if (!cand) throw new Error('wasm tree-sitter non trovati (web-tree-sitter.wasm / tree-sitter-bash.wasm)')
      await Parser.init({ locateFile: () => cand.core })
      const parser = new Parser()
      // Language.load accetta i byte del wasm: niente fetch/URL, funziona anche
      // dentro l'asar e nei test in nodo puro
      parser.setLanguage(await Language.load(new Uint8Array(readFileSync(cand.bash))))
      return parser
    })()
    // se l'init fallisce (es. wasm mancanti) riprova alla prossima chiamata
    parserPromise.catch(() => { parserPromise = null })
  }
  return parserPromise
}

/** Rimuove le virgolette esterne di un token semplice ("x" / 'x'). */
function unquote(text: string): string {
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return text.slice(1, -1)
  }
  return text
}

/** `all`: also the words only the shell will know (`$USER`), so that every option keeps its own value. */
function commandArgv(node: SyntaxNode, all = true): string[] {
  const argv: string[] = []
  for (const child of node.namedChildren) {
    // command_name è il primo argomento; variable_assignment (FOO=bar cmd) e
    // i redirect non sono argomenti posizionali
    if (child.type === 'command_name' || ARGUMENT_TYPES.has(child.type) ||
        (all && child.type !== 'variable_assignment' && child.type !== 'comment' && !child.type.endsWith('redirect'))) {
      argv.push(unquote(child.text))
    }
  }
  return argv
}

interface WalkAcc {
  commands: ShellCommand[]
  hasSubstitution: boolean
  redirectTargets: string[]
  altersEnvironment: boolean
}

// Anything that can change what a later name means, or run text the parser sees as plain, needs a yes.
// Only the plain forms below are let through: what is not recognized counts as a change.
const ENVIRONMENT_STATEMENTS = new Set(['declaration_command', 'unset_command', 'c_style_for_statement', 'function_definition'])
// Loop names that no shell or program gives a meaning.
const PLAIN_VARIABLE = /^(?:[a-z]|dir|file|item|line|name)$/
// The variables whose value nobody chose on this line or the one before: `$_` and `$IFS` are not among them.
const KNOWN_VARIABLE = /^(?:[a-z]|dir|file|item|line|name|HOME|USER|LOGNAME|TMPDIR|LANG|WORKSPACE|[#?@*\d])$/
// For these a file named like a flag, or a value split into words, would be an order.
const FLAGS_THAT_ACT = new Set(['file', 'find', 'git', 'rg', 'rsync', 'sort', 'tar', 'test'])
// No patterns: a file name chosen by somebody else would become the value.
const PLAIN_VALUE = /^(?!-)[\w./~:@%+,-]+$/
const PLAIN_EXPANSION = /^\$\{#?(?:\w+|[@*#?])(?:\[(?:[@*]|\d+)\])?(?::\d+(?::\d+)?|(?::?[-+?]|[#%^,/])[^]*)?\}$/
const PLAIN_ARITHMETIC = /^(?:\$?\(\(|\$\[)[\w\s$#?+\-*/%()<>!&|:,=\]]*$/
const ARITHMETIC_ASSIGNMENT = /(?:^|[^=!<>])=(?!=)|<<=|>>=|\+\+|--/
const PLAIN_NUMBER = /^(?:-?\d+|\$\w+|\$[#?]|\$\{#?\w+\})$/
const NUMERIC_TEST = new Set(['-eq', '-ne', '-lt', '-le', '-gt', '-ge'])
const ASSIGNING_BUILTINS = new Set(['alias', 'enable', 'getopts', 'hash', 'let', 'mapfile', 'read', 'readarray', 'set', 'setopt', 'shopt', 'vared', 'wait', 'zparseopts'])

/** The text as the program gets it, short of its variables. */
const bare = (text: string): string => text.replace(/\\\n|[\\'"]/g, '')
/** Only `$name`, `${name}`, `${#name}`: no operator that could add a flag of its own. */
const simpleVariablesOnly = (text: string): boolean => !text.replace(/\$\{#?\w+\}/g, '').includes('${')

/** True when the line shows what the program will receive, at least whether it is a flag and which one. */
function readableArgument(arg: SyntaxNode): boolean {
  const text = arg.text
  if (arg.type === 'raw_string' || arg.type === 'arithmetic_expansion') return true
  const quoted = arg.type === 'string'
  // without quotes a variable is also split into words, so its value may be a flag wherever it stands
  if (!quoted && (/\$['"]/.test(text) || /(?:^|[^$])\{[^]*(?:,|\.\.)/.test(text) || !simpleVariablesOnly(text))) return false
  if (!quoted && /^['"]*-/.test(text) && /[*?[]/.test(text)) return false
  const inner = quoted ? text.slice(1, -1) : text
  const seen = bare(inner)
  if (seen.startsWith('-')) return !/[\\'"$`{]/.test(inner.split('=')[0]!)
  return !seen.startsWith('$') || /^\$(?:\w+|\{#?\w+\}|[#?@*])(?:\/|$)/.test(seen)
}

function plainTest(text: string): boolean {
  const words = bare(text).split(/\s+/)
  if (/\$['"]/.test(text) || !simpleVariablesOnly(text) || words.includes('-v') || words.includes('-R')) return false
  return words.every((w, i) => !NUMERIC_TEST.has(w) || (PLAIN_NUMBER.test(words[i - 1] ?? '') && PLAIN_NUMBER.test(words[i + 1] ?? '')))
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'su'])
const FIND_LAUNCHES = new Set(['-exec', '-execdir', '-ok', '-okdir'])
/** Launchers inside launchers: deeper than this nobody writes by hand. */
const MAX_NESTING = 4

/** The words that may be the program, or the subcommand, that `name` is given. */
function firstWords(name: string, args: string[]): number[] {
  const found: number[] = []
  const plain = args.map(bare)
  const letters = VALUE_FLAGS[LAUNCHERS.has(name) ? name.replace(/^g/, '') : name]
  let own = LAUNCHERS_WITH_ARGUMENT.has(name) ? 1 : 0
  /** the word after an option: its value for sure, or perhaps */
  let value = null as 'yes' | 'maybe' | null
  for (const [i, a] of plain.entries()) {
    const before = value
    value = null
    if (before === 'yes') continue
    if (a.startsWith('-')) {
      if (a === '-' || a === '--' || a.includes('=')) continue
      // in `-uroot` the value is attached, in `-nu root` it is the next word
      const takes = letters === undefined || a.startsWith('--') ? -1 : [...a.slice(1)].findIndex((c) => letters.includes(c))
      value = before === 'maybe' || letters === undefined || a.startsWith('--') ? 'maybe' : takes === a.length - 2 ? 'yes' : null
      continue
    }
    // assignments, durations and priorities
    if (a.includes('=') || /^(?:\d+\.?\d*|\.\d+)(?:[smhd]|ms)?$/i.test(a)) continue
    found.push(i)
    if (before === null && own-- <= 0) break
  }
  return found
}

interface OtherNames { names: Set<string>; hidden: boolean }

/** Collects every name a command answers to, in lower case: the disk of a Mac does not tell CURL from curl. */
function collectNames(argv: string[], nested: (line: string) => ShellCommand[], found: OtherNames, depth = 0): void {
  const word = argv[0] ?? ''
  // the shell, or xargs and find with their {}, decide the name only when the line runs
  if (/[$`*?{]|\[.*\]/.test(word)) found.hidden = true
  const own = bare(word).split('/').pop()!.toLowerCase()
  const args = argv.slice(1)
  if (!own) return
  found.names.add(own)
  if (SUBCOMMAND_TOOLS.has(own)) for (const i of firstWords(own, args)) found.names.add(`${own} ${bare(args[i]!).toLowerCase()}`)
  const inside = (line: string): void => {
    if (depth >= MAX_NESTING) found.hidden = true
    else for (const c of nested(line)) collectNames(c.argv, nested, found, depth + 1)
  }
  const start = (from: number): void => {
    const first = args[from]
    if (!first) return
    // a whole line in one argument, as in `env -S 'curl x'`
    if (/\s/.test(first)) inside(first)
    else if (depth >= MAX_NESTING) found.hidden = true
    else collectNames(args.slice(from), nested, found, depth + 1)
  }
  if (own === 'find') args.forEach((a, i) => { if (FIND_LAUNCHES.has(bare(a))) start(i + 1) })
  else if (own === 'eval') inside(args.join(' '))
  else if (own === 'trap') inside(args[0] ?? '')
  else if (SHELLS.has(own)) {
    const flag = args.findIndex((a) => /^-[a-z]*c[a-z]*$/i.test(bare(a)))
    const line = flag < 0 ? undefined : args.slice(flag + 1).find((a) => !a.startsWith('-'))
    if (line) inside(line)
  // `command -v curl` only looks where curl is
  } else if (LAUNCHERS.has(own) && !(own === 'command' && /^-[a-z]*v/i.test(bare(args[0] ?? '')))) {
    const words = firstWords(own, args)
    for (const i of words) start(i)
    // `env -S'curl x'`, `env --split-string='curl x'`
    if (own === 'env' || own === 'genv') for (const a of args.slice(0, words.at(-1))) {
      const line = /^(?:-S|--split-string=)([^]+)$/.exec(a)?.[1]
      if (line) inside(line.replace(/^(['"])([^]*)\1$/, '$2'))
    }
  }
}

function altersEnvironment(node: SyntaxNode): boolean {
  if (ENVIRONMENT_STATEMENTS.has(node.type)) return true
  if (node.type === 'variable_assignment') return node.parent?.type !== 'command'
  if (node.type === 'for_statement') {
    return !PLAIN_VARIABLE.test(node.childForFieldName('variable')?.text ?? '') ||
      node.childrenForFieldName('value').some((v) => !v || !PLAIN_VALUE.test(unquote(v.text)))
  }
  if (node.type === 'variable_name' || node.type === 'special_variable_name') {
    // the name an assignment gives is judged with the assignment
    return node.parent?.type !== 'variable_assignment' && !KNOWN_VARIABLE.test(node.text)
  }
  if (node.type === 'expansion') return !PLAIN_EXPANSION.test(node.text)
  if (node.type === 'test_command') return !plainTest(node.text)
  if (/^(?:\$?\(\(|\$\[)/.test(node.text) && node.type !== 'program' && node.type !== 'list' && node.type !== 'string') {
    return !PLAIN_ARITHMETIC.test(node.text) || ARITHMETIC_ASSIGNMENT.test(node.text)
  }
  if (node.type !== 'command') return false
  const own = bare(node.childForFieldName('name')?.text ?? '').split('/').pop()!
  const args = node.namedChildren.filter((c) => c.type !== 'command_name' && c.type !== 'variable_assignment' && !c.type.endsWith('redirect'))
  if (!args.every(readableArgument)) return true
  if (FLAGS_THAT_ACT.has(own) && args.some((a) => a.type !== 'string' && a.type !== 'raw_string' && (/^[*?[]/.test(bare(a.text)) || a.text.includes('$')))) return true
  if (own === 'test') return !plainTest(node.text)
  // printf reads options only before its format
  if (own === 'printf') return !args[0] || !ARGUMENT_TYPES.has(args[0].type) || /^[-$]/.test(bare(args[0].text))
  return ASSIGNING_BUILTINS.has(own)
}

// operatori di redirect che scrivono su file ('>&' con destinazione a parola
// è comunque una scrittura; con fd numerico è una duplicazione, esclusa sotto)
const OUTPUT_REDIRECT_OPS = new Set(['>', '>>', '&>', '&>>', '>|', '<>', '>&'])

function walk(node: SyntaxNode, acc: WalkAcc): void {
  if (node.type === 'command_substitution' || node.type === 'process_substitution') {
    acc.hasSubstitution = true
  }
  if (node.type === 'file_redirect') {
    const dest = node.childForFieldName('destination')
    // destination numerica = duplicazione di fd (2>&1, >&2): innocua, non è un file
    if (dest && dest.type !== 'number') {
      for (let i = 0; i < node.childCount; i++) {
        if (OUTPUT_REDIRECT_OPS.has(node.child(i)!.text)) {
          acc.redirectTargets.push(unquote(dest.text))
          break
        }
      }
    }
  }
  if (altersEnvironment(node)) acc.altersEnvironment = true
  if (node.type === 'command') {
    const nameNode = node.childForFieldName('name')
    const argv = commandArgv(node)
    // FOO=x cmd: le assegnazioni prima del nome modificano l'ambiente del comando
    const hasEnvPrefix = node.namedChildren.some((c) => c.type === 'variable_assignment')
    if (nameNode) {
      const name = unquote(nameNode.text)
      let sub: string | undefined
      if (SUBCOMMAND_TOOLS.has(name)) {
        const arg = commandArgv(node, false).slice(1).find((a) => !a.startsWith('-'))
        if (arg) sub = arg
      }
      acc.commands.push({ name, sub, argv, hasEnvPrefix })
    }
  }
  for (let i = 0; i < node.childCount; i++) walk(node.child(i)!, acc)
}

function analyzeTree(tree: Tree, secretRefs: string[]): ShellAnalysis {
  const acc: WalkAcc = { commands: [], hasSubstitution: false, redirectTargets: [], altersEnvironment: false }
  walk(tree.rootNode, acc)
  if (acc.altersEnvironment) for (const c of acc.commands) c.hasEnvPrefix = true
  return {
    commands: acc.commands,
    hasSubstitution: acc.hasSubstitution,
    redirectTargets: acc.redirectTargets,
    hasRedirectToFile: acc.redirectTargets.length > 0,
    secretRefs,
    parseError: tree.rootNode.hasError
  }
}

/** Adds to each command the other names it answers to. */
function withOtherNames(a: ShellAnalysis, parser: Parser): ShellAnalysis {
  const nested = (line: string): ShellCommand[] => {
    const tree = parser.parse(line)
    return tree ? analyzeTree(tree, []).commands : []
  }
  for (const c of a.commands) {
    const key = c.sub ? `${c.name} ${c.sub}` : c.name
    const found: OtherNames = { names: new Set(), hidden: false }
    collectNames(c.argv, nested, found)
    const also = [...found.names].filter((n) => n !== c.name && n !== key)
    if (also.length) c.also = also
    if (found.hidden) c.hidden = true
  }
  return a
}

/**
 * Analizza una riga di comando shell ed estrae OGNI comando semplice
 * (pipeline, ;, &&, ||, subshell, $(...), backtick). Funzione deterministica:
 * stesso input → stesso output, nessun effetto collaterale oltre alla cache
 * (lazy) del parser.
 */
export async function analyzeCommand(src: string): Promise<ShellAnalysis> {
  // i riferimenti ai segreti vivono nella riga grezza, non nell'AST
  const secretRefs = [...new Set([...src.matchAll(SECRET_REF)].map((m) => m[1]!))]
  const parser = await getParser()
  const tree = parser.parse(src)
  if (!tree) {
    return { commands: [], hasSubstitution: false, redirectTargets: [], hasRedirectToFile: false, secretRefs, parseError: true }
  }
  return withOtherNames(analyzeTree(tree, secretRefs), parser)
}
