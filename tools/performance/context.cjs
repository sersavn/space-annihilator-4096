// Optional smoke test against the built hangar on port 8000.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const url='http://127.0.0.1:8000/hangar/'

async function check(disabled){
  const args=disabled?['--disable-webgl']:['--enable-gpu','--use-angle=gl']
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args})
  try{
    const page=await browser.newPage()
    page.setDefaultTimeout(10000)
    await page.route('**/sample',r=>r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}}))
    if(!disabled)await page.addInitScript(()=>{
      const proto=HTMLCanvasElement.prototype, get=proto.getContext
      window.attempts=[]
      proto.getContext=function(type,options){
        if(this.id==='scene' && type==='webgl2'){
          window.attempts.push(options.antialias)
          if(options.antialias)return null
        }
        return get.call(this,type,options)
      }
    })
    await page.goto(url)
    if(disabled){
      await page.waitForSelector('#status button')
      assert.match(await page.textContent('#status'),/WebGL 2 недоступен/)
      assert.ok(await page.isDisabled('#fleet'))
      console.log('PASS disabled WebGL')
    }else{
      await page.click('#fleet')
      await page.waitForFunction(()=>document.querySelector('#stats dd').textContent==='100 м/с')
      assert.deepEqual(await page.evaluate(()=>window.attempts),[true,false])
      console.log('PASS fleet without antialiasing')
    }
  }finally{await browser.close()}
}
check(true).then(()=>check(false)).catch(e=>{console.error(e);process.exitCode=1})
