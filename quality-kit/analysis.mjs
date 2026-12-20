import ts from 'typescript'
import { parseModules } from './syntax.mjs'
import { cycles, resolve } from './graph.mjs'

export function analyze(files, config) {
  const issues = [], warnings = [], edges = [], modules = []
  const layers = new Map([...files.keys()].map(file =>
    [file, config.layers.find(layer => new RegExp(layer.match).test(file))]))
  const report = (file, line, rule, detail, message) =>
    issues.push({file, line, rule, detail: message ?? detail})
  if (!files.size) report('.', 1, 'empty-scope', 'No source files')
  for (const {file, flags, imports, source} of parseModules(files)) {
    const layer = layers.get(file)
    if (!layer) report(file, 1, 'unclassified', 'Missing layer')
    for (const {line, rule, detail} of flags) {
      if (layer?.pure || !['host-api','nondeterministic'].includes(rule))
        report(file, line, rule, detail)
    }
    for (const {name, line} of imports) {
      const to = resolve(file, name, files)
      if (!to) {
        if (layer?.pure && !layer.packages?.includes(name)) report(file,line,'external',name)
        continue
      }
      if (!files.has(to)) {
        report(file,line,'outside-scope',to)
        continue
      }
      edges.push({from:file,to,file,line})
      const target = layers.get(to)
      if (layer && target && layer !== target && !layer.allow.includes(target.name))
        report(file,line,'boundary',to)
    }
    const lines = source.text.trimEnd().split(/\r?\n/).length
    const dependencies = new Set(imports.map(i => i.name)).size
    function check(rule, value, line = 1) {
      const limit = config.limits[rule]
      if (value >= limit) warnings.push({file,line,rule,detail:value+' ≥ '+limit})
    }
    check('fileLines',lines)
    check('dependencies',dependencies)
    function visit(node) {
      if (ts.isFunctionLike(node) && node.body) {
        const line = pos => source.getLineAndCharacterOfPosition(pos).line + 1
        const start = line(node.getStart(source))
        check('functionLines', line(node.end) - start + 1, start)
      }
      ts.forEachChild(node,visit)
    }
    visit(source)
    modules.push({file,layer:layer?.name ?? '?',lines,dependencies})
  }
  cycles(edges,'cycle',report)
  return {modules,edges,issues,warnings}
}
