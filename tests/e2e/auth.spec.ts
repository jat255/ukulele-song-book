import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('opens the songbook without a password and serves retained originals only to a session', async ({page, request}) => {
  const sourceId = readFileSync('/private/tmp/songbook-auth-e2e-source-id', 'utf8');
  expect((await request.get(`/api/sources/${sourceId}/original`)).status()).toBe(401);
  await page.goto('/');
  await expect(page.getByRole('heading', {name:'Songbook'})).toBeVisible();
  await expect(page.getByRole('heading', {name:'Library', exact:true})).toBeVisible();
  expect(await page.evaluate(async id => (await fetch(`/api/sources/${id}/original`)).status, sourceId)).toBe(200);
});
