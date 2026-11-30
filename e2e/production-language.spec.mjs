import { test, expect } from '@playwright/test';
import { makePoll, mockRelay } from './support/relay.mjs';

test('the emitted production chunks boot, switch languages and open a poll',async({context,page},testInfo)=>{
  await mockRelay(context,makePoll(),undefined,'http://127.0.0.1:5198');
  await context.addInitScript(()=>{
    localStorage.setItem('interpoll_onboarding_complete','true');
    localStorage.setItem('interpoll_bit_tour_v1','done');
    localStorage.setItem('interpoll_bit_navswap_v1','1');
    localStorage.setItem('interpoll_moderation_onboarding_complete','skipped');
  });
  const errors=[];page.on('pageerror',error=>{ errors.push(error.message); console.error('[built-app exception]',error.message); });
  // The built app ships a Content-Security-Policy; nothing the app itself does may trip it.
  const cspViolations=[];
  page.on('console',message=>{ if(/Content Security Policy|Refused to (execute|load|apply|connect)/i.test(message.text())) cspViolations.push(message.text()); });
  await page.goto('/settings');
  const language=page.getByRole('combobox',{name:'Мова',exact:true});
  await expect(language).toBeVisible({timeout:12000});
  await expect(page.getByRole('heading',{name:'Обліковий запис',exact:true})).toBeVisible();
  await page.screenshot({animations:'disabled',path:testInfo.outputPath('built-settings-uk.png')});
  await language.selectOption('en');
  await expect(page.getByRole('heading',{name:'Account',exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'Language',exact:true}).selectOption('uk');
  await page.goto('/poll/'+makePoll().id);
  await expect(page.getByRole('heading',{name:'Which day should we meet?',exact:true})).toBeVisible();
  await page.getByText('Friday evening',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Проголосувати',exact:true})).toBeEnabled();
  await page.screenshot({animations:'disabled',path:testInfo.outputPath('built-poll-uk.png')});
  const manifestUrl=await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest=await(await page.request.get(manifestUrl)).json();
  expect(manifest.theme_color).toBe('#040506');expect(manifest.background_color).toBe('#040506');
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count()).toBe(1);
  expect(cspViolations).toEqual([]); // the app's own boot, language switch and poll flow
  // A planted inline handler must not run under the policy.
  await page.evaluate(()=>{ const d=document.createElement('div'); d.innerHTML='<img src="x" onerror="window.__cspBypassed=1">'; document.body.appendChild(d); });
  await page.waitForTimeout(500);
  expect(await page.evaluate(()=>!!window.__cspBypassed)).toBe(false);
  expect(cspViolations.length).toBe(1); // exactly the planted handler, blocked
  expect(errors).toEqual([]);
});
