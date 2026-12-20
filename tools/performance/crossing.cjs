// Run with a built hangar on port 8000. Capture two passes without writing telemetry.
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
  await page.waitForSelector('#fleet:enabled')
  assert.ok(await page.isDisabled('#repeat'))
  await page.check('#opposing')
  assert.ok(await page.isChecked('#repeat'))
  assert.ok(await page.isChecked('#groups'))
  await page.selectOption('#count','1024')
  assert.ok(await page.isHidden('#groups'))
  await page.selectOption('#count','4096')
  assert.ok(await page.isVisible('#groups'))
  await page.uncheck('#repeat')
  assert.match(await page.textContent('#route'),/Один проход/)
  await page.check('#repeat')
  assert.match(await page.textContent('#route'),/30 с/)
  if(process.env.SCREENSHOTS)await page.screenshot({path:'target/liveCourses.jpg'})
  await page.click('#fleet')
  await page.waitForFunction(()=>document.querySelector('#stats dd').textContent==='100 м/с')
  await page.keyboard.press('h')
  const start=Date.now()
  for(const t of [1,5,5.5,6,8,10,13,17,32,36,40]){
    await page.waitForTimeout(Math.max(0,start+1000*t-Date.now()))
    const p=samples.at(-1)
    if(p)console.log(t,p.mode,p.fps?.toFixed(1),p.calls,p.triangles,p.missed)
    if(process.env.SCREENSHOTS)await page.screenshot({path:'target/liveCourse'+t+'.jpg'})
  }
  const rows=samples.filter(p=>p.mode.includes('Встречные ↻')&&p.frames>=30)
  assert.ok(rows.length>25)
  console.log('samples',rows.length,'range',Math.min(...rows.map(p=>p.fps)),Math.max(...rows.map(p=>p.fps)),'missed',rows.reduce((a,r)=>a+r.missed,0))
  assert.ok(rows.every(p=>p.mode.includes('Группы')))
  await page.keyboard.press('h')
  await page.click('#launch')
  await page.uncheck('#groups')
  await page.uncheck('#repeat')
  await page.click('#fleet')
  await page.waitForTimeout(1500)
  assert.match(samples.at(-1).mode,/Встречные ×1/)
  assert.ok(!samples.at(-1).mode.includes('Группы'))
  assert.deepEqual(errors,[])
}
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--enable-gpu','--use-angle=gl']})
  try{await run(browser)}finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
