import { parse } from '@babel/parser'
import type { Outline } from '../../../../shared/preview-formats'

export function symbols(ext: string, lines: string[], partial: boolean) {
  const result: Outline[] = []
  if (!partial && /^(?:[cm]?js|jsx|tsx?)$/.test(ext)) {
    try {
      const ast = parse(lines.join('\n'), {
        sourceType: 'unambiguous',
        plugins: [...(ext.startsWith('ts') ? ['typescript' as const] : []), ...(ext !== 'ts' ? ['jsx' as const] : [])]
      })
      for (const statement of ast.program.body) {
        const node =
          statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
            ? statement.declaration
            : statement
        if (!node?.loc) continue
        if (node.type === 'VariableDeclaration') {
          for (const item of node.declarations)
            if (item.id.type === 'Identifier' && item.loc)
              result.push({ line: item.loc.start.line, label: item.id.name })
        } else if ('id' in node && node.id?.type === 'Identifier')
          result.push({ line: node.loc.start.line, label: node.id.name })
        if (node.type === 'ClassDeclaration')
          for (const method of node.body.body)
            if (method.type === 'ClassMethod' && method.key.type === 'Identifier' && method.loc)
              result.push({ line: method.loc.start.line, label: method.key.name })
      }
    } catch {
      return []
    }
  } else {
    lines.forEach((value, i) => {
      const match =
        /^\s*(?:export\s+)?(?:async\s+)?(?:def|func|fn|class|function|struct|interface|enum|trait|fun)\s+([\w$]+)/.exec(
          value
        )
      if (match) result.push({ line: i + 1, label: match[1] })
    })
  }
  return result
}
