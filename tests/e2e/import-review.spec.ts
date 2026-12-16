import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('reviews and accepts a direct synthetic import', async ({page}) => {
  await page.goto('/imports');
  await page.getByLabel('Song files',{exact:true}).setInputFiles({name:'song.cho', mimeType:'text/plain', buffer:Buffer.from('{title: Test}\n[C]Hello')});
  await page.getByRole('button', {name:'Queue files'}).click();
  await expect(page.getByLabel('ChordPro draft')).toHaveValue('{title: Test}\n[C]Hello', {timeout:15000});
  await expect(page.getByRole('table',{name:'Import queue'})).toContainText('song.cho');
  await page.getByLabel('ChordPro draft').fill('{title: Test}\n[G]Reviewed');
  await page.getByRole('button', {name:'Save draft'}).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('ChordPro draft')).toHaveValue('{title: Test}\n[G]Reviewed');
  await page.getByRole('button', {name:'Accept draft'}).click();
  await expect(page.getByText('Arrangement accepted')).toBeVisible();
  const href = await page.getByRole('link', {name:'Open arrangement'}).getAttribute('href');
  const id = new URL(href!, 'http://localhost').searchParams.get('id');
  const saved = await page.evaluate(async id => (await fetch(`/api/arrangements/${id}`)).json(), id);
  expect(saved.source).toBe('{title: Test}\n[G]Reviewed');
});

test('reviews a selected page of a synthetic PDF', async ({page}) => {
  const csrf = (await (await page.request.get('/api/session')).json()).csrf;
  await page.goto('/imports');
  const headers = {'X-CSRF-Token':csrf, 'Origin':'http://127.0.0.1:4173'};
  const sourceResponse = await page.request.post('/api/imports/sources?filename=review.pdf', {
    headers, data:readFileSync('/private/tmp/songbook-auth-e2e-book.pdf'),
  });
  expect(sourceResponse.ok()).toBe(true);
  const source = await sourceResponse.json();
  const jobResponse = await page.request.post('/api/imports', {
    headers, data:{source_id:source.id, selection:[{pages:[2]}], method:'local', idempotency_key:crypto.randomUUID()},
  });
  expect(jobResponse.ok()).toBe(true);
  await expect(page.getByAltText('Original page 2')).toBeVisible({timeout:15000});
  await expect(page.getByText('No text could be extracted; consult the original page')).toBeVisible();
  await page.getByLabel('ChordPro draft').fill('{title: Reviewed}\n[C]Synthetic');
  await page.getByRole('button', {name:'Save draft'}).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await expect(page.getByLabel('I reviewed the warnings and original')).toHaveCount(0);
  await page.getByRole('button', {name:'Accept draft'}).click();
  await expect(page.getByText('Arrangement accepted')).toBeVisible();
});

test('discards an unaccepted draft attempt',async({page})=>{
 await page.goto('/imports');
 await page.getByLabel('Song files',{exact:true}).setInputFiles({name:'discard.cho',mimeType:'text/plain',buffer:Buffer.from('{title: Discard}\n[C]Synthetic')});await page.getByRole('button',{name:'Queue files'}).click();
 await expect(page.getByLabel('ChordPro draft')).toHaveValue('{title: Discard}\n[C]Synthetic',{timeout:15000});
 const row=page.getByRole('table',{name:'Import queue'}).getByRole('row').filter({hasText:'discard.cho'});page.on('dialog',dialog=>dialog.accept());
 await row.getByRole('button',{name:'Discard attempt',exact:true}).click();await expect(row).toHaveCount(0);await expect(page.getByLabel('ChordPro draft')).toHaveCount(0);
});

test('failed imports explain the problem and next step without provider payloads',async({page})=>{
 await page.goto('/imports');
 await expect(page.getByRole('heading',{name:'Imports',exact:true})).toBeVisible();await page.route('**/api/imports',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:'synthetic-failed',source_id:'none',state:'failed',method:'ai',drafts:[],selection:[{pages:[1]}],error_code:'provider_auth',error_details:{message:'AI service rejected the API credentials.',hint:'Check the saved API key in Settings, then start over.',retryable:false}}])}));
 await page.reload();await expect(page.getByText('AI service rejected the API credentials.')).toBeVisible();await expect(page.getByText('Check the saved API key in Settings, then start over.')).toBeVisible();await expect(page.getByRole('button',{name:'Retry',exact:true})).toHaveCount(0);await page.screenshot({path:'.local/review/import-failure-feedback.png'});
});
