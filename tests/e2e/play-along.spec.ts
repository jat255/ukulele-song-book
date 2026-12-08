import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

// Stands in for the YouTube IFrame API so the test runs offline and can observe player calls.
const fakeYouTube = `
window.ytCalls = [];
window.YT = {Player: class {
  constructor(element, options) {
    this.time = 40; this.options = options; window.ytPlayer = this;
    const frame = document.createElement('iframe'); frame.title = 'YouTube video ' + options.videoId; element.replaceWith(frame);
    setTimeout(() => options.events.onReady({target: this}), 0);
  }
  getCurrentTime() { return this.time; }
  seekTo(seconds) { window.ytCalls.push(['seekTo', seconds]); this.time = seconds; }
  setPlaybackRate(rate) { window.ytCalls.push(['rate', rate]); }
  getPlaybackRate() { return 1; }
  destroy() {}
}};
window.onYouTubeIframeAPIReady();
`;

test('adds a YouTube link from the player and drives playback controls', async ({page}) => {
  const id = readFileSync('/private/tmp/songbook-auth-e2e-video-id','utf8');
  await page.route('https://www.youtube.com/iframe_api', route => route.fulfill({contentType:'text/javascript', body:fakeYouTube}));
  await page.goto(`/player?id=${id}`);
  await expect(page.getByTestId('song')).toContainText('Video Test');

  await page.getByRole('button',{name:'Add video'}).click();
  await page.getByLabel('YouTube link').fill('https://vimeo.com/1');
  await page.getByRole('button',{name:'Save link'}).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a YouTube video link.');
  await page.getByLabel('YouTube link').fill('https://youtu.be/dQw4w9WgXcQ?si=share');
  await page.getByRole('button',{name:'Save link'}).click();
  await expect(page.getByTitle('YouTube video dQw4w9WgXcQ')).toBeAttached();
  await expect(page.getByRole('button',{name:'Video',exact:true})).toHaveAttribute('aria-expanded','true');
  const saved = await page.evaluate(async id => (await (await fetch(`/api/arrangements/${id}`)).json()).source, id);
  expect(saved).toBe('{title: Video Test}\n{x_youtube: https://www.youtube.com/watch?v=dQw4w9WgXcQ}\n[C]Play along\n');

  await page.getByRole('button',{name:'0.75×'}).click();
  await expect(page.getByRole('button',{name:'0.75×'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Back 5s'}).click();
  await page.evaluate(() => {(window as any).ytPlayer.time = 30;});
  await page.getByRole('button',{name:'Set start'}).click();
  await page.evaluate(() => {(window as any).ytPlayer.time = 45;});
  await page.getByRole('button',{name:'Set end'}).click();
  await expect(page.getByText('Looping 0:30–0:45')).toBeVisible();
  await page.evaluate(() => {(window as any).ytPlayer.time = 46;});
  await expect.poll(() => page.evaluate(() => (window as any).ytPlayer.time)).toBe(30);
  expect(await page.evaluate(() => (window as any).ytCalls)).toEqual([['rate',0.75],['seekTo',35],['seekTo',30]]);

  await page.reload();
  await page.getByRole('button',{name:'Video',exact:true}).click();
  await expect(page.getByTitle('YouTube video dQw4w9WgXcQ')).toBeAttached();
  await page.getByRole('button',{name:'Remove video'}).click();
  await expect(page.getByLabel('YouTube link')).toHaveValue('');
  await expect(page.getByRole('button',{name:'Add video'})).toBeVisible();
});

test('sets a YouTube link from the arrangement editor', async ({page}) => {
  const id = readFileSync('/private/tmp/songbook-auth-e2e-video-id','utf8');
  await page.goto(`/edit?id=${id}`);
  await expect(page.getByLabel('ChordPro source')).toHaveValue(/Video Test/);
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s');
  await page.getByRole('button',{name:'Save video link'}).click();
  await expect(page.getByText('Arrangement saved')).toBeVisible();
  await expect(page.getByLabel('ChordPro source')).toHaveValue(/\{x_youtube: https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\}/);
  await expect(page.getByLabel('YouTube link')).toHaveValue('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});
