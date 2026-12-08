import {describe,expect,it} from 'vitest';
import {parseSource} from '../src/parser.js';
import {setSourceDirective,sourceYoutubeId,youtubeVideoId} from '../src/youtube.js';

describe('youtubeVideoId', () => {
  it('reads watch, share, Shorts, live, embed, and music links', () => {
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=42s',
      'youtube.com/watch?v=dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/live/dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      '  https://youtu.be/dQw4w9WgXcQ  ',
    ]) expect(youtubeVideoId(link), link).toBe('dQw4w9WgXcQ');
  });
  it('rejects other sites, malformed IDs, and empty input', () => {
    for (const link of ['', 'https://vimeo.com/123', 'https://youtube.com/watch?v=short', 'https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://youtube.com/channel/dQw4w9WgXcQ'])
      expect(youtubeVideoId(link), link).toBeNull();
  });
});

describe('x_youtube directive', () => {
  it('is metadata without an unsupported-directive diagnostic', () => {
    const doc=parseSource('{title: Song}\n{x_youtube: https://youtu.be/dQw4w9WgXcQ}\n[C]La\n');
    expect(doc.metadata.x_youtube).toEqual(['https://youtu.be/dQw4w9WgXcQ']);
    expect(doc.diagnostics).toEqual([]);
    expect(sourceYoutubeId(doc.source)).toBe('dQw4w9WgXcQ');
  });
  it('ignores an invalid stored link', () => {
    expect(sourceYoutubeId('{x_youtube: not a link}\n')).toBeNull();
  });
});

describe('setSourceDirective', () => {
  it('adds a directive after the song header', () => {
    expect(setSourceDirective('{title: Song}\n{artist: Me}\n[C]La\n','x_youtube','URL')).toBe('{title: Song}\n{artist: Me}\n{x_youtube: URL}\n[C]La\n');
  });
  it('adds at the start when the song has no header, and keeps CRLF', () => {
    expect(setSourceDirective('[C]La\r\n','x_youtube','URL')).toBe('{x_youtube: URL}\r\n[C]La\r\n');
    expect(setSourceDirective('{title: Song}','x_youtube','URL')).toBe('{title: Song}\n{x_youtube: URL}\n');
  });
  it('replaces the first directive and removes duplicates', () => {
    expect(setSourceDirective('{title: Song}\n{x_youtube: A}\n[C]La\n{x_youtube: B}\n','x_youtube','C')).toBe('{title: Song}\n{x_youtube: C}\n[C]La\n');
  });
  it('removes the directive when the value is null', () => {
    expect(setSourceDirective('{title: Song}\n{x_youtube: A}\n[C]La\n','x_youtube',null)).toBe('{title: Song}\n[C]La\n');
    expect(setSourceDirective('[C]La\n','x_youtube',null)).toBe('[C]La\n');
  });
  it('rejects values that would break the directive', () => {
    expect(() => setSourceDirective('','x_youtube','a}b')).toThrow();
  });
});
