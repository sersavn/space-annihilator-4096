// Integration check against npm run dev. No gameplay telemetry or F6 writes.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')

async function run(){
  const browser=await chromium.launch({
    executablePath:process.env.CHROME||'/usr/bin/google-chrome',
    args:process.argv.includes('--gl')?['--enable-gpu','--use-angle=gl']:[]
  })
  try{
    const page=await browser.newPage()
    const errors=[],writes=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>{
      if(route.request().method()==='GET')return route.continue()
      writes.push(route.request().url())
      return route.abort()
    })
    await page.goto('http://127.0.0.1:4187/')
    await page.click('#run')
    const result=page.frameLocator('#result')
    await result.locator('#score').filter({hasText:/вне экрана|остановлен/}).waitFor({timeout:90000})
    console.log(await result.locator('body').innerText())
    assert.match(await result.locator('#score').innerText(),/^[\d.]+ кадров\/с · вне экрана/)
    assert.deepEqual(errors,[])
    assert.deepEqual(writes,[])
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
