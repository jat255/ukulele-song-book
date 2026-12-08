import {describe,expect,it} from 'vitest';
import {diagramChords,resolveDiagram} from '../src/diagrams.js';
import {parseSource} from '../src/parser.js';

describe('ukulele diagrams', () => {
  it('validates authored GCEA shapes and tuning distinction', () => {
    const high=resolveDiagram('C','high-g',[]), low=resolveDiagram('C','low-g',[]);
    expect(high.status).toBe('known');
    if (high.status === 'known' && low.status === 'known') {
      expect(high.frets).toEqual([0,0,0,3]);
      expect(high.pitches[0]-low.pitches[0]).toBe(12);
    }
    expect(resolveDiagram('C13','high-g',[]).status).toBe('unknown');
  });
  it('rejects invalid custom definitions and six string guitar shapes', () => {
    expect(resolveDiagram('C','high-g',[{name:'C',value:'C frets 0 0 0 3',span:{start:0,end:0}}]).status).toBe('known');
    expect(resolveDiagram('C','high-g',[{name:'C',value:'C frets 3 2 0 0 1 0',span:{start:0,end:0}}]).status).toBe('unknown');
    expect(resolveDiagram('C','high-g',[{name:'C',value:'C frets 0 0 0 2',span:{start:0,end:0}}]).status).toBe('unknown');
  });
});

describe('UkeBuddy chart coverage', () => {
  it('provides correctly voiced chart chords in both GCEA tunings', () => {
    const roots = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
    const qualities: Record<string, number[]> = {
      '':[0,4,7], m:[0,3,7], '7':[0,4,7,10], m7:[0,3,7,10],
      maj7:[0,4,7,11], '6':[0,4,7,9], '9':[0,4,10,2],
      add9:[0,4,7,2], sus2:[0,2,7], sus4:[0,5,7], dim:[0,3,6], aug:[0,4,8],
    };
    for (const [rootIndex, root] of roots.entries()) for (const [quality, intervals] of Object.entries(qualities)) {
      for (const tuning of ['high-g','low-g'] as const) {
        const result = resolveDiagram(root + quality, tuning, []);
        expect(result.status, `${root + quality} ${tuning}`).toBe('known');
        if (result.status === 'known') {
          expect([...new Set(result.pitches.map(p => (p-rootIndex+12)%12))].sort((a,b)=>a-b)).toEqual([...intervals].sort((a,b)=>a-b));
        }
      }
    }
  });
});

describe('requested chord diagrams', () => {
  it('resolves Cadd9 and G/F# with the correct notes in both tunings and the bass lowest in low-G', () => {
    for (const tuning of ['high-g', 'low-g'] as const) {
      const add9 = resolveDiagram('Cadd9', tuning, []);
      expect(add9.status).toBe('known');
      if (add9.status === 'known') expect([...new Set(add9.pitches.map(p => p % 12))].sort((a,b) => a-b)).toEqual([0,2,4,7]);
      const slash = resolveDiagram('G/F#', tuning, []);
      expect(slash.status).toBe('known');
      if (slash.status === 'known') {
        expect([...new Set(slash.pitches.map(p => p % 12))].sort((a,b) => a-b)).toEqual([2,6,7,11]);
        if (tuning === 'low-g') expect(Math.min(...slash.pitches) % 12).toBe(6);
      }
    }
  });
});

it('resolves parenthesized chords using the same shape and custom definitions', () => {
  expect(resolveDiagram('(F#)','high-g',[])).toEqual(resolveDiagram('F#','high-g',[]));
  const definitions=[{name:'C',value:'C frets 0 0 0 3',span:{start:0,end:0}}];
  expect(resolveDiagram('(C)','high-g',definitions)).toEqual(resolveDiagram('C','high-g',definitions));
  expect(resolveDiagram('(unknown)','high-g',[]).status).toBe('unknown');
});

describe('extended chord qualities', () => {
  it('voices sevenths, altered chords, and common aliases in both GCEA tunings', () => {
    const roots = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
    const qualities: Record<string, number[]> = {
      '5':[0,7], dim7:[0,3,6,9], '°7':[0,3,6,9], m7b5:[0,3,6,10], 'ø':[0,3,6,10],
      mMaj7:[0,3,7,11], 'm(maj7)':[0,3,7,11], aug7:[0,4,8,10], '7#5':[0,4,8,10],
      '7sus4':[0,5,7,10], '7sus2':[0,2,7,10], sus:[0,5,7], maj:[0,4,7], min:[0,3,7], M7:[0,4,7,11],
      '°':[0,3,6], '+':[0,4,8], m6:[0,3,7,9], '6/9':[0,4,9,2], maj9:[0,4,11,2], m9:[0,3,10,2],
      '7b9':[0,4,10,1], '7#9':[0,4,10,3], madd9:[0,3,7,2], add2:[0,4,7,2],
    };
    for (const [rootIndex, root] of roots.entries()) for (const [quality, intervals] of Object.entries(qualities)) {
      for (const tuning of ['high-g','low-g'] as const) {
        const result = resolveDiagram(root + quality, tuning, []);
        expect(result.status, `${root + quality} ${tuning}`).toBe('known');
        if (result.status === 'known') {
          expect([...new Set(result.pitches.map(p => (p-rootIndex+12)%12))].sort((a,b)=>a-b)).toEqual([...intervals].sort((a,b)=>a-b));
        }
      }
    }
  });
  it('accepts a slash bass after an extended quality', () => {
    const result = resolveDiagram('C#dim7/E','high-g',[]);
    expect(result.status).toBe('known');
    expect(resolveDiagram('Cfoo','high-g',[]).status).toBe('unknown');
  });
});

describe('chord spellings found in real libraries', () => {
  it('reads Maj spellings and a lowercase slash bass', () => {
    for (const chord of ['CMaj7','BbMaj7','CMaj','CMaj9','Am/c','C/g','G/d'])
      expect(resolveDiagram(chord,'high-g',[]).status, chord).toBe('known');
  });
  it('leaves no-chord markers out of the diagram list', () => {
    expect(diagramChords(parseSource('[C]One [X]two [N.C.]three [G]four [C]five\n'))).toEqual(['C','G']);
  });
});

describe('slash chords', () => {
  it('uses the plain chord shape in high-G tuning when it has the bass note', () => {
    const high=resolveDiagram('D/A','high-g',[]);
    expect(high.status === 'known' && high.frets).toEqual([2,2,2,0]);
    const c=resolveDiagram('C/G','high-g',[]);
    expect(c.status === 'known' && c.frets).toEqual([0,0,0,3]);
  });
  it('puts the slash bass lowest in low-G tuning', () => {
    const low=resolveDiagram('D/A','low-g',[]);
    expect(low.status).toBe('known');
    if (low.status === 'known') expect(Math.min(...low.pitches)%12).toBe(9);
  });
  it('voices slash chords that add a note in high-G tuning', () => {
    for (const chord of ['Am/B','D5/B','Am/G','C/B','G/F#']) expect(resolveDiagram(chord,'high-g',[]).status, chord).toBe('known');
  });
});
