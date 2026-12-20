// Chrome smoke test against a running hangar. No dashboard writes.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')

async function run(browser){
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[],samples=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/sample',r=>{
    samples.push(r.request().postDataJSON())
    return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}})
  })
  await page.goto('http://127.0.0.1:8000/hangar/')
  assert.equal(await page.inputValue('#count'),'4096')
  assert.equal(await page.inputValue('#pattern'),'drift')
  assert.equal(await page.inputValue('#seed'),'4096')
  assert.ok(await page.isChecked('#mixed'))
  await page.waitForSelector('#fleet:enabled')
  if(process.env.SCREENSHOTS)await page.screenshot({path:'target/liveSettings.jpg'})
  const runs=[['Finch',4096,'drift',true],['Finch',4096,'straight',false],
    ['Finch',4096,'straight',true],['Meridian',4096,'independent',true],['Finch',16,'drift',false]]
  for(const [name,count,mode,mixed] of runs){
    await page.setChecked('#mixed',mixed)
    await page.selectOption('#pattern',mode)
    assert.equal(await page.isDisabled('#roll'),mode==='straight')
    await page.click('[data-name='+name+']')
    await page.selectOption('#count',String(count))
    samples.length=0
    await page.click('#fleet')
    await page.waitForFunction(()=>document.querySelector('#stats dd').textContent==='100 м/с')
    await page.waitForTimeout(6600)
    const rows=samples.filter(p=>p.mode.startsWith('Флот '+count+' · '+name))
    assert.ok(rows.length>=3,JSON.stringify(errors))
    assert.ok(rows.at(-1).mode.includes(mixed?'Микс':'Один тип'))
    assert.ok(rows.at(-1).mode.includes('#4096'))
    for(const {fps,cpu,gpu,triangles,calls,missed} of rows.slice(-4)){
      console.log(name,count,mode,mixed,fps.toFixed(2),cpu.toFixed(2),gpu?.toFixed(2),triangles,calls,missed)
    }
    if(process.env.SCREENSHOTS) await page.screenshot({path:'target/live'+name+count+mode+mixed+'.jpg'})
    await page.keyboard.down('s')
    await page.waitForTimeout(450)
    await page.keyboard.up('s')
    assert.notEqual(await page.locator('#stats dd').first().innerText(),'100 м/с')
    await page.keyboard.press('v')
    await page.waitForFunction(()=>document.querySelector('#camera').textContent.includes('Сзади')||document.querySelector('#camera').textContent.includes('сзади'))
    await page.keyboard.press('f')
    await page.keyboard.down('w')
    await page.waitForTimeout(300)
    await page.keyboard.up('w')
    assert.match(await page.locator('#mode').textContent(),/палубе/)
    await page.click('#launch')
    assert.ok(await page.isVisible('#fleet'))
  }
  await page.click('#reroll')
  assert.notEqual(await page.inputValue('#seed'),'4096')
  await page.click('#launch')
  await page.waitForFunction(()=>document.querySelector('#stats dd').textContent==='0 м/с')
  assert.deepEqual(errors,[])
}

async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--enable-gpu','--use-angle=gl']})
  try{await run(browser)}finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
