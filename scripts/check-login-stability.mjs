import { chromium, webkit } from '@playwright/test';
const base=process.env.CHECK_URL||'http://127.0.0.1:8087';
for(let i=0;i<60;i++){try{if((await fetch(base+'/api/health')).ok)break;}catch{} await new Promise(r=>setTimeout(r,500));}
let failed=false;
for(const [name,engine] of [['chromium',chromium],['webkit',webkit]]) {
 const browser=await engine.launch();const context=await browser.newContext();const page=await context.newPage();let documents=0;
 page.on('request',request=>{if(request.isNavigationRequest()&&request.frame()===page.mainFrame())documents++;});
 await page.goto(base+'/login',{waitUntil:'commit'});
 await page.waitForTimeout(4000);
 const stable=documents<=1;
 console.log(`${name}: ${documents} document navigations in 4s; ${stable?'PASS':'FAIL reload loop'}`);
 failed ||= !stable;
 if(stable){await page.getByLabel('Логин').fill('wrong-login');await page.getByLabel('Пароль', {exact:false}).first().fill('wrong-password-123');await page.getByRole('button',{name:'Войти',exact:true}).click();await page.waitForTimeout(1000);const noReload=documents<=1;console.log(`${name}: invalid login causes no document reload: ${noReload?'PASS':'FAIL'}`);failed ||= !noReload;}
 await browser.close();
}
process.exitCode=failed?1:0;
