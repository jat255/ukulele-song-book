import type {ChordDefinition,MusicDocument} from './model.js';
import {gridChords} from './grid.js';

export type DiagramResult = {status:'known';frets:number[];fingers:number[]|null;pitches:number[];source:'builtin'|'custom'} | {status:'unknown';reason:string};
const shapes:Record<string,number[]> = {C:[0,0,0,3],G:[0,2,3,2],F:[2,0,1,0],Am:[2,0,0,0],A:[2,1,0,0],D:[2,2,2,0],Em:[0,4,3,2]};
const generated=new Map<string,number[]>();
const note:Record<string,number>={C:0,'B#':0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,Fb:4,F:5,'E#':5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11,Cb:11};
const qualities:Record<string,number[]>={
  '':[0,4,7],M:[0,4,7],maj:[0,4,7],Maj:[0,4,7],
  m:[0,3,7],min:[0,3,7],'-':[0,3,7],
  '5':[0,7],
  '7':[0,4,7,10],
  maj7:[0,4,7,11],Maj7:[0,4,7,11],M7:[0,4,7,11],ma7:[0,4,7,11],'Δ':[0,4,7,11],'Δ7':[0,4,7,11],
  m7:[0,3,7,10],min7:[0,3,7,10],'-7':[0,3,7,10],
  mmaj7:[0,3,7,11],mMaj7:[0,3,7,11],mM7:[0,3,7,11],'m(maj7)':[0,3,7,11],minmaj7:[0,3,7,11],
  dim:[0,3,6],'°':[0,3,6],o:[0,3,6],
  dim7:[0,3,6,9],'°7':[0,3,6,9],o7:[0,3,6,9],
  m7b5:[0,3,6,10],'m7(b5)':[0,3,6,10],min7b5:[0,3,6,10],'ø':[0,3,6,10],'ø7':[0,3,6,10],
  aug:[0,4,8],'+':[0,4,8],
  aug7:[0,4,8,10],'+7':[0,4,8,10],'7#5':[0,4,8,10],'7+5':[0,4,8,10],'7(#5)':[0,4,8,10],
  sus:[0,5,7],sus4:[0,5,7],sus2:[0,2,7],
  '7sus':[0,5,7,10],'7sus4':[0,5,7,10],'7sus2':[0,2,7,10],
  '6':[0,4,7,9],maj6:[0,4,7,9],m6:[0,3,7,9],
  '6/9':[0,4,9,2],'69':[0,4,9,2],
  '9':[0,4,10,2],maj9:[0,4,11,2],Maj9:[0,4,11,2],M9:[0,4,11,2],m9:[0,3,10,2],
  '7b9':[0,4,10,1],'7#9':[0,4,10,3],
  add9:[0,4,7,2],add2:[0,4,7,2],madd9:[0,3,7,2],'m(add9)':[0,3,7,2],
};
// Chords with five or more tones omit the fifth so they fit on four strings.
function required(chord:string):{classes:Set<number>;bass:number|null}|null {
  const match=chord.match(/^([A-G](?:#|b)?)(.*?)(?:\/([A-Ga-g](?:#|b)?))?$/);
  const bassName=match?.[3] ? match[3][0].toUpperCase()+match[3].slice(1) : undefined;
  if (!match || note[match[1]] === undefined || (bassName && note[bassName] === undefined)) return null;
  const intervals=qualities[match[2]];
  if (!intervals) return null;
  const classes=new Set(intervals.map(value => (note[match[1]]+value)%12));
  const bass=bassName ? note[bassName] : null;
  if(bass!==null)classes.add(bass);
  return {classes,bass};
}
/** Chord quality spellings that diagrams recognise, such as 'm7' or 'dim7'. */
export const chordQualities=Object.keys(qualities);

/** True for markers that mean "play nothing here", which have no diagram. */
export function isNoChord(chord:string):boolean { return /^(?:N\.?C\.?|x)$/i.test(chord.trim()); }

/** The distinct chords in a document, in order of first use, for the song's diagram list. */
export function diagramChords(document:MusicDocument):string[] {
  return [...new Set(document.blocks.flatMap(block => block.kind === 'lyric' ? block.segments.flatMap(segment => segment.chord ? [segment.chord] : []) : block.kind === 'grid' ? gridChords(block.text) : []))].filter(chord => !isNoChord(chord));
}
export function resolveDiagram(chord:string, tuning:'high-g'|'low-g', definitions:ChordDefinition[]):DiagramResult {
  if (chord.startsWith('(') && chord.endsWith(')')) chord=chord.slice(1,-1);
  const expected=required(chord);
  if (!expected) return {status:'unknown',reason:'Chord quality or bass is not supported'};
  // In high-G (re-entrant) tuning the C string is the lowest, so a slash bass only has to be in the chord.
  // In low-G tuning the slash bass must be the lowest note.
  const bassLowest=tuning === 'low-g' && expected.bass !== null;
  const key=tuning+':'+chord;
  const definition=definitions.find(item => item.name === chord);
  let frets:number[]|undefined, fingers:number[]|null=null;
  if (definition) {
    if (/\bbase-fret\b/.test(definition.value)) return {status:'unknown',reason:'Base fret definitions need review'};
    const match=definition.value.match(/\bfrets\s+(.+?)(?=\s+fingers\b|$)/);
    const values=match?.[1].trim().split(/\s+/) ?? [];
    if (values.length !== 4 || values.some(value => !/^\d+$/.test(value) || Number(value)>24)) return {status:'unknown',reason:'Definition must have four valid frets'};
    frets=values.map(Number);
    const fingerMatch=definition.value.match(/\bfingers\s+(.+)$/);
    if (fingerMatch) {
      const values=fingerMatch[1].trim().split(/\s+/);
      if (values.length !== 4 || values.some(value => !/^[0-4]$/.test(value))) return {status:'unknown',reason:'Invalid fingering'};
      fingers=values.map(Number);
    }
  } else frets=shapes[chord] ?? generated.get(key);
  // Four strings cannot sound more than four pitch classes.
  if (!frets && expected.classes.size > 4) return {status:'unknown',reason:'No validated voicing is available'};
  if (!frets) {
    const open=tuning==='high-g' ? [67,60,64,69] : [55,60,64,69];
    let best=Infinity;
    for(let a=0;a<=15;a++)for(let b=0;b<=15;b++)for(let c=0;c<=15;c++)for(let d=0;d<=15;d++){
      const candidate=[a,b,c,d], positive=candidate.filter(f=>f>0);
      if(Math.max(...positive)-Math.min(...positive)>3)continue;
      const pitches=candidate.map((f,i)=>open[i]+f), actual=new Set(pitches.map(p=>p%12));
      if(actual.size!==expected.classes.size || [...actual].some(p=>!expected.classes.has(p)) || (bassLowest && Math.min(...pitches)%12!==expected.bass))continue;
      const score=Math.max(...candidate)*10+candidate.reduce((x,y)=>x+y,0);
      if(score<best){best=score;frets=candidate;}
    }
  }
  if (!frets) return {status:'unknown',reason:'No validated voicing is available'};
  if(!definition)generated.set(key,frets);
  const open=tuning==='high-g' ? [67,60,64,69] : [55,60,64,69];
  const pitches=frets.map((fret,index) => open[index]+fret);
  const actual=new Set(pitches.map(pitch=>pitch%12));
  if (actual.size !== expected.classes.size || [...actual].some(pitch=>!expected.classes.has(pitch)) || (bassLowest && Math.min(...pitches)%12 !== expected.bass)) return {status:'unknown',reason:'Frets do not match chord pitches and bass'};
  return {status:'known',frets:[...frets],fingers,pitches,source:definition ? 'custom' : 'builtin'};
}
