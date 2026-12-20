import {test} from 'node:test'
import assert from 'node:assert/strict'
import {analyze} from './analysis.mjs'

const config = {limits:{functionLines:3}, layers:[
  {name:'core', match:'^core/', pure:true, allow:[]},
  {name:'ui', match:'^ui/', allow:['core']}
]}
function scan(code, extra = {}) {
  return analyze(new Map(Object.entries({'core/a.mjs':code,...extra})),config)
}
test('cycles, forbidden layer and missing module', () => {
  const result = scan("import '../ui/b.mjs'; import './missing.mjs'",{'ui/b.mjs':"import '../core/a.mjs'"})
  assert.deepEqual(result.issues.map(i=>i.rule).sort(),['boundary','cycle','cycle','outside-scope'])
})
test('platform access, time, random, dynamic imports and external packages', () => {
  const result = scan("import fs from 'node:fs'; document.title; Math.random(); Date.now(); import(name)")
  assert.deepEqual(result.issues.map(i=>i.rule).sort(),['computed-import','external','host-api','nondeterministic','nondeterministic'])
})
test('local bindings are allowed and size thresholds only warn', () => {
  const result = scan("export function f(window){\nreturn window.x\n}")
  assert.deepEqual(result.issues,[])
  assert.equal(result.warnings[0].rule,'functionLines')
})
test('unknown layer, empty scope and syntax failures cannot silently pass', () => {
  assert.equal(analyze(new Map(),config).issues[0].rule,'empty-scope')
  const result=scan('const =',{'other.js':''})
  assert.deepEqual(result.issues.map(i=>i.rule),['syntax','unclassified'])
})
