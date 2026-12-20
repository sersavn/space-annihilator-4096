// Enforce the portable dependency boundary even for target-specific dependencies.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const cargo = (...args) => execFileSync('cargo',args,{encoding:'utf8',stdio:['ignore','pipe','inherit']})
const metadata = JSON.parse(cargo('metadata','--locked','--no-deps','--format-version','1'))
const allowed = {
  'space-core': ['glam'],
  'space-game': ['space-core','glam','serde','toml','rayon'],
  'space-view': ['space-game','wgpu','glam','bytemuck']
}
for (const [name,names] of Object.entries(allowed)) {
  const pkg = metadata.packages.find(p=>p.name===name)
  assert.ok(pkg, 'Missing workspace member '+name)
  for (const dep of pkg.dependencies) {
    assert.ok(names.includes(dep.name), name+' cannot import '+dep.name)
  }
}
for (const target of [[],['--target','wasm32-unknown-unknown']]) {
  const tree = cargo('tree','--locked','-p','space-game','--prefix','none','--edges','normal',...target)
  assert.match(tree,/^space-core /m)
  assert.doesNotMatch(tree,/^(wgpu|winit|web-sys|js-sys|wasm-bindgen|web-time|space-view|annihilator-engine) /m)
  cargo('check','--locked','--lib','-p','space-game',...target)
  console.log('PASS headless game',target[1] ?? 'native')
}
