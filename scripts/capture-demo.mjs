import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
const base = process.env.CAPTURE_URL || 'http://127.0.0.1:8087';
const browser = await chromium.launch();
const context = await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU',timezoneId:'Europe/Moscow',reducedMotion:'reduce'});
const page = await context.newPage();
const failures=[];
page.on('pageerror',e=>failures.push(e.message));
await page.goto(base+'/login');
await page.getByLabel('Логин').fill('timofey');
await page.getByLabel('Пароль', {exact:false}).first().fill('demo-timofey-2026');
await page.getByRole('button',{name:'Войти',exact:true}).click();
await page.waitForURL('**/today');
await mkdir('.impeccable/review',{recursive:true});
const captures=[['home','/today',390,844],['preset-editor','/presets/1',390,844],['shopping','/shopping',390,844],['contribution','/contribution',390,844],['home','/today',1440,900],['contribution','/contribution',1440,900]];
for(const [name,path,width,height] of captures){
 await page.setViewportSize({width,height});await page.goto(base+path);await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:`.impeccable/review/demo-${name}-${width}.png`,fullPage:true});
 const bounds=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
 console.log(name,width,JSON.stringify(bounds));
}
console.log('PAGE_ERRORS',JSON.stringify(failures));
await browser.close();
