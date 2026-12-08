import {parseSource} from './parser.js';
import {applySourceEdits} from './source.js';

export const YOUTUBE_DIRECTIVE = 'x_youtube';

/** Returns the 11-character video ID from a YouTube watch, share, Shorts, live, or embed link. */
export function youtubeVideoId(input:string):string|null {
  const text=input.trim();
  if (!text) return null;
  let url:URL;
  try { url=new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host=url.hostname.toLowerCase().replace(/^(?:www\.|m\.|music\.)/,'');
  let id:string|null=null;
  if (host === 'youtu.be') id=url.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id=url.searchParams.get('v');
    else id=url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)?.[1] ?? null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export function youtubeWatchUrl(id:string):string { return `https://www.youtube.com/watch?v=${id}`; }

/** Returns the video ID stored in a ChordPro source, if the source has a valid YouTube link. */
export function sourceYoutubeId(source:string):string|null {
  const value=parseSource(source).metadata[YOUTUBE_DIRECTIVE]?.[0];
  return value ? youtubeVideoId(value) : null;
}

/**
 * Sets, replaces, or removes (value null) a single-value directive in ChordPro source.
 * A new directive goes after the directives at the start of the song, so it stays with the song header.
 */
export function setSourceDirective(source:string, name:string, value:string|null):string {
  if (value !== null && /[{}\r\n]/.test(value)) throw new Error('Directive values cannot contain braces or line breaks');
  const blocks=parseSource(source).blocks;
  const existing=blocks.filter(block => block.kind === 'directive' && block.name === name);
  const newline=source.includes('\r\n') ? '\r\n' : '\n';
  const line=value === null ? '' : `{${name}: ${value}}`;
  if (existing.length) {
    return applySourceEdits(source, existing.map((block,index) => {
      const raw=source.slice(block.span.start,block.span.end);
      const ending=raw.match(/\r\n$|[\r\n]$/)?.[0] ?? '';
      return {span:block.span,text:index === 0 && line ? line+ending : ''};
    }));
  }
  if (!line) return source;
  let offset=0;
  for (const block of blocks) {
    if (block.kind !== 'directive') break;
    offset=block.span.end;
  }
  const before=source.slice(0,offset);
  const prefix=offset > 0 && !/[\r\n]$/.test(before) ? newline : '';
  return before+prefix+line+newline+source.slice(offset);
}
