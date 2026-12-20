// Optional browser regression test. Requires playwright-core and Chrome.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')

async function run(browser){
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/sample',r=>r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}}))
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype
    window.c={}
    for(const k of ['bufferData','texSubImage2D','texImage2D','compileShader','linkProgram','generateMipmap','drawElements']){
      const fn=gl[k]
      gl[k]=function(...args){
        window.c[k]=(window.c[k]||0)+1
        if(k==='bufferData')window.c.bytes=(window.c.bytes||0)+(args[1]?.byteLength||0)
        return fn.apply(this,args)
      }
    }
  })
  await page.goto('http://127.0.0.1:8000/hangar/')
  await page.click('[data-name=Meridian]')
  const results=await page.evaluate(async()=>{
    const frame=()=>new Promise(requestAnimationFrame)
    const out=[]
    async function sample(name,action){
      await frame()
      window.c={}
      const start=performance.now()
      action()
      const sync=performance.now()-start
      await frame()
      out.push({name,sync:Math.round(sync),elapsed:Math.round(performance.now()-start),heap:Math.round(performance.memory.usedJSHeapSize/1048576),...window.c})
      await frame()
    }
    const click=id=>()=>document.getElementById(id).click()
    await sample('launch',click('launch'))
    await sample('cabin',click('camera'))
    await sample('stand',click('seat'))
    const canvas=document.getElementById('scene')
    await sample('turn',()=>{
      canvas.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,clientX:30,clientY:300}))
      canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:1077,clientY:300}))
    })
    await sample('outside',click('camera'))
    await sample('return',click('camera'))
    return out
  })
  console.log(JSON.stringify(results))
  assert.deepEqual(errors,[])
  assert.match(await page.textContent('#mode'),/палубе/i)
  for(const r of results.slice(1)){
    assert(r.drawElements>0)
    if(!process.argv.includes('--baseline')){
      assert.equal(r.compileShader??0,0,r.name+' shaders')
      assert.equal(r.bufferData??0,0,r.name+' static buffers')
      assert.equal(r.texSubImage2D??0,0,r.name+' static textures')
    }
  }
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  try{for(let i=0;i<3;i++)await run(browser)}finally{await browser.close()}
})()
