import {test, expect, type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';

// Stands in for the YouTube IFrame API so the tests run offline and can observe player calls.
const fakeYouTube = `
window.ytCalls = [];
window.YT = {Player: class {
  constructor(element, options) {
    this.time = 40; this.options = options; window.ytPlayer = this;
    this.frame = document.createElement('iframe'); this.frame.dataset.videoId = options.videoId; element.replaceWith(this.frame);
    setTimeout(() => options.events.onReady({target: this}), 0);
  }
  getIframe() { return this.frame; }
  getCurrentTime() { return this.time; }
  seekTo(seconds) { window.ytCalls.push(['seekTo', seconds]); this.time = seconds; }
  setPlaybackRate(rate) { window.ytCalls.push(['rate', rate]); this.options.events.onPlaybackRateChange({data: rate}); }
  getPlaybackRate() { return 1; }
  destroy() {}
}};
window.onYouTubeIframeAPIReady();
`;

const seeded = (name:string) => readFileSync(`/private/tmp/songbook-auth-e2e-${name}-id`,'utf8');
const fakeApi = (page:Page) => page.route('https://www.youtube.com/iframe_api', route => route.fulfill({contentType:'text/javascript', body:fakeYouTube}));
const source = (page:Page, id:string) => page.evaluate(async id => (await (await fetch(`/api/arrangements/${id}`)).json()).source as string, id);
const video = (page:Page, id:string) => page.locator(`iframe[data-video-id="${id}"]`);
const player = (page:Page) => page.evaluate(() => (window as any).ytPlayer.time as number);
const setTime = (page:Page, seconds:number) => page.evaluate(seconds => {(window as any).ytPlayer.time = seconds;}, seconds);

test('adds a YouTube link from the player and drives playback controls', async ({page}) => {
  const id = seeded('video');
  await fakeApi(page);
  await page.goto(`/player?id=${id}`);
  await expect(page.getByTestId('song')).toContainText('Video Test');

  await page.getByRole('button',{name:'Add video'}).click();
  await page.getByLabel('YouTube link').fill('https://vimeo.com/1');
  await page.getByRole('button',{name:'Save link'}).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a YouTube video link.');
  await expect(page.getByLabel('YouTube link')).toHaveAttribute('aria-invalid','true');
  await page.getByLabel('YouTube link').fill('https://youtu.be/dQw4w9WgXcQ?si=share');
  await page.getByRole('button',{name:'Save link'}).click();
  await expect(video(page,'dQw4w9WgXcQ')).toHaveAttribute('title','Play-along video');
  await expect(page.getByRole('button',{name:'Change link'})).toBeFocused();
  await expect(page.getByRole('button',{name:'Video',exact:true})).toHaveAttribute('aria-expanded','true');
  expect(await source(page,id)).toBe('{title: Video Test}\n{x_youtube: https://www.youtube.com/watch?v=dQw4w9WgXcQ}\n[C]Play along\n');

  await page.getByRole('button',{name:'0.75×'}).click();
  await expect(page.getByRole('button',{name:'0.75×'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Back 5 seconds'}).click();
  expect(await player(page)).toBe(35);
  await setTime(page,2);
  await page.getByRole('button',{name:'Back 5 seconds'}).click();
  expect(await player(page)).toBe(0);
  await page.getByRole('button',{name:'Forward 5 seconds'}).click();
  expect(await player(page)).toBe(5);

  await setTime(page,30);
  await page.getByRole('button',{name:'Set start'}).click();
  await expect(page.getByRole('status').filter({hasText:'Loop'})).toHaveText('Loop starts at 0:30');
  await setTime(page,20);
  await page.getByRole('button',{name:'Set end'}).click();
  await expect(page.getByRole('status').filter({hasText:'Loop'})).toHaveText('Loop end must be after 0:30');
  await setTime(page,45);
  await page.getByRole('button',{name:'Set end'}).click();
  await expect(page.getByRole('status').filter({hasText:'Loop'})).toHaveText('Looping 0:30–0:45');
  await setTime(page,46);
  await expect.poll(() => player(page)).toBe(30);
  expect(await page.evaluate(() => (window as any).ytCalls.slice(0,4))).toEqual([['rate',0.75],['seekTo',35],['seekTo',0],['seekTo',5]]);
  await page.getByRole('button',{name:'Clear'}).click();
  await expect(page.getByRole('status').filter({hasText:'Loop'})).toHaveText('Loop cleared');
  await expect(page.getByRole('button',{name:'Set start'})).toBeFocused();
  const seeks = await page.evaluate(() => (window as any).ytCalls.length);
  await setTime(page,50);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).ytCalls.length)).toBe(seeks);

  await page.getByRole('button',{name:'Change link'}).click();
  await expect(page.getByLabel('YouTube link')).toBeFocused();
  await expect(video(page,'dQw4w9WgXcQ')).toBeAttached();
  await page.getByRole('button',{name:'Cancel'}).click();
  await expect(page.getByRole('button',{name:'Change link'})).toBeFocused();
  await page.getByRole('button',{name:'Change link'}).click();
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=9bZkp7q19f0');
  await page.getByRole('button',{name:'Save link'}).click();
  await expect(video(page,'9bZkp7q19f0')).toBeAttached();
  expect((await source(page,id)).match(/x_youtube/g)).toHaveLength(1);

  await page.reload();
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await expect(video(page,'9bZkp7q19f0')).toBeAttached();
  await page.getByRole('button',{name:'Remove video'}).click();
  await expect(page.getByLabel('YouTube link')).toHaveValue('');
  await expect(page.getByLabel('YouTube link')).toBeFocused();
  await expect(page.getByRole('button',{name:'Add video'})).toBeVisible();
  expect(await source(page,id)).not.toContain('x_youtube');
});

test('keeps the link form and explains when saving fails', async ({page}) => {
  const id = seeded('video-failure');
  await fakeApi(page);
  await page.goto(`/player?id=${id}`);
  await page.getByRole('button',{name:'Add video'}).click();
  await page.getByLabel('YouTube link').fill('https://youtu.be/dQw4w9WgXcQ');
  for (const [failure, message] of [
    [(route:any) => route.fulfill({status:409, json:{code:'conflict'}}), 'This song changed elsewhere. Reload the page, then try again.'],
    [(route:any) => route.fulfill({status:500, json:{code:'error'}}), 'Could not save the video link.'],
    [(route:any) => route.abort(), 'Could not save the video link. Check your connection and try again.'],
  ] as const) {
    await page.route(`**/api/arrangements/${id}`, route => route.request().method() === 'PUT' ? failure(route) : route.fallback());
    await page.getByRole('button',{name:'Save link'}).click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByLabel('YouTube link')).toHaveValue('https://youtu.be/dQw4w9WgXcQ');
    await expect(page.getByRole('button',{name:'Save link'})).not.toHaveAttribute('aria-disabled','true');
    await page.unroute(`**/api/arrangements/${id}`);
  }
  expect(await source(page,id)).not.toContain('x_youtube');
});

test('offers the video on YouTube when the player cannot load', async ({page}) => {
  const id = seeded('video-linked');
  await page.route('https://www.youtube.com/iframe_api', route => route.abort());
  await page.goto(`/player?id=${id}`);
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Could not load the YouTube player.');
  await expect(page.getByRole('link',{name:'open the video on YouTube'})).toHaveAttribute('href','https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await page.unroute('https://www.youtube.com/iframe_api');
  await fakeApi(page);
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await expect(video(page,'dQw4w9WgXcQ')).toBeAttached();
});

test('shows a saved video without editing controls in the offline copy', async ({page}) => {
  await fakeApi(page);
  for (const name of ['video-linked','video-plain']) {
    await page.goto(`/player?id=${seeded(name)}`);
    await expect(page.getByText('Saved for offline')).toBeVisible();
  }
  await page.goto(`/player?id=${seeded('video-linked')}&cached=1`);
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await expect(video(page,'dQw4w9WgXcQ')).toBeAttached();
  await expect(page.getByRole('button',{name:'Change link'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Remove video'})).toHaveCount(0);
  await page.goto(`/player?id=${seeded('video-plain')}&cached=1`);
  await expect(page.getByTestId('song')).toContainText('Plain Video Test');
  await expect(page.getByRole('button',{name:/video/i})).toHaveCount(0);
});

test('keeps the Video button in step with what is on screen', async ({page}) => {
  await fakeApi(page);
  await page.goto(`/player?id=${seeded('video-linked')}`);
  const button = page.getByRole('button',{name:'Video',exact:true});
  await page.getByRole('button',{name:'Focus view'}).click();
  await expect(button).toBeHidden();
  await page.getByRole('button',{name:'Exit focus'}).first().click();
  await page.setViewportSize({width:390,height:844});
  await button.click();
  await expect(page.getByRole('complementary',{name:'Player tools'})).toBeVisible();
  await expect(video(page,'dQw4w9WgXcQ')).toBeAttached();
  await expect(button).toHaveAttribute('aria-expanded','true');
  await page.getByRole('button',{name:'Close tools'}).click();
  await expect(button).toHaveAttribute('aria-expanded','false');
  await button.click();
  await expect(page.getByRole('complementary',{name:'Player tools'})).toBeVisible();
  await expect(video(page,'dQw4w9WgXcQ')).toBeAttached();
});

test('sets and removes a YouTube link from the arrangement editor', async ({page}) => {
  const id = seeded('video-editor');
  await page.goto(`/edit?id=${id}`);
  await expect(page.getByLabel('ChordPro source')).toHaveValue(/Editor Video Test/);
  const field = page.getByLabel('YouTube link');
  await field.fill('not a link');
  await page.getByRole('button',{name:'Save video link'}).click();
  await expect(page.getByText('Enter a YouTube video link.')).toBeVisible();
  await expect(field).toHaveAttribute('aria-invalid','true');
  await field.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s');
  await page.getByRole('button',{name:'Save video link'}).click();
  await expect(page.getByText('Arrangement saved')).toBeVisible();
  await expect(field).toBeFocused();
  await expect(page.getByLabel('ChordPro source')).toHaveValue(/\{x_youtube: https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\}/);
  await expect(field).toHaveValue('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await expect(page.getByRole('button',{name:'Save video link'})).toBeDisabled();
  await field.fill('');
  await page.getByRole('button',{name:'Remove video'}).click();
  await expect(page.getByLabel('ChordPro source')).not.toHaveValue(/x_youtube/);
  await expect.poll(() => source(page,id)).not.toContain('x_youtube');
});
