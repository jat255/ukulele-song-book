import React, {useEffect, useRef, useState} from 'react';
import {youtubeVideoId,youtubeWatchUrl} from '../../../../../packages/music/src/youtube';

type YouTubePlayer = {
  getCurrentTime():number; seekTo(seconds:number,allowSeekAhead:boolean):void;
  setPlaybackRate(rate:number):void; getPlaybackRate():number; destroy():void;
};
type YouTubeApi = {Player:new (element:HTMLElement, options:Record<string,unknown>) => YouTubePlayer};
type YouTubeWindow = Window & {YT?:YouTubeApi; onYouTubeIframeAPIReady?:() => void};

let api:Promise<YouTubeApi>|null=null;
function loadApi():Promise<YouTubeApi> {
  const host=window as YouTubeWindow;
  if (host.YT?.Player) return Promise.resolve(host.YT);
  api ??= new Promise<YouTubeApi>((resolve,reject) => {
    const previous=host.onYouTubeIframeAPIReady;
    host.onYouTubeIframeAPIReady=() => {previous?.(); resolve(host.YT!);};
    const script=document.createElement('script');
    script.src='https://www.youtube.com/iframe_api';
    script.onerror=() => {api=null; script.remove(); reject(new Error('YouTube player unavailable'));};
    document.head.appendChild(script);
  });
  return api;
}

const rates=[0.5,0.75,1];
const time=(seconds:number) => `${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;

function Video({videoId,actions}:{videoId:string;actions?:React.ReactNode}) {
  const mount=useRef<HTMLDivElement>(null);
  const player=useRef<YouTubePlayer|null>(null);
  const [ready,setReady]=useState(false);
  const [failed,setFailed]=useState(false);
  const [rate,setRate]=useState(1);
  const [loop,setLoop]=useState<{start:number;end:number|null}|null>(null);
  useEffect(() => {
    let live=true;
    setReady(false); setFailed(false); setRate(1); setLoop(null);
    const target=document.createElement('div');
    mount.current?.replaceChildren(target);
    void loadApi().then(YT => {
      if (!live) return;
      player.current=new YT.Player(target,{
        videoId, host:'https://www.youtube-nocookie.com', width:'100%', height:'100%',
        playerVars:{playsinline:1, rel:0},
        events:{onReady:() => {if (live) setReady(true);}, onPlaybackRateChange:(event:{data:number}) => {if (live) setRate(event.data);}},
      });
    }).catch(() => {if (live) setFailed(true);});
    return () => {live=false; player.current?.destroy(); player.current=null;};
  }, [videoId]);
  const end=loop?.end ?? null, start=loop?.start ?? 0;
  useEffect(() => {
    if (end === null) return;
    const timer=window.setInterval(() => {
      const current=player.current?.getCurrentTime();
      if (current !== undefined && current >= end) player.current?.seekTo(start,true);
    },150);
    return () => window.clearInterval(timer);
  }, [start,end]);
  const now=() => player.current?.getCurrentTime() ?? 0;
  const skip=(seconds:number) => player.current?.seekTo(Math.max(0,now()+seconds),true);
  const changeRate=(value:number) => {player.current?.setPlaybackRate(value); setRate(value);};
  if (failed) return <><p role="alert">Could not load the YouTube player. Check your connection, or <a href={youtubeWatchUrl(videoId)} target="_blank" rel="noreferrer">open the video on YouTube</a>.</p>{actions}</>;
  return <div className="play-along-video">
    <div className="play-along-frame" ref={mount} />
    <div className="play-along-controls" aria-label="Play-along controls" role="group">
      <div className="play-along-row"><button disabled={!ready} onClick={() => skip(-5)}>Back 5s</button><button disabled={!ready} onClick={() => skip(5)}>Forward 5s</button></div>
      <div className="play-along-row" role="group" aria-label="Playback speed"><span>Speed</span>{rates.map(value => <button key={value} disabled={!ready} aria-pressed={rate === value} onClick={() => changeRate(value)}>{value}×</button>)}</div>
      <div className="play-along-row" role="group" aria-label="Loop"><span>Loop</span>
        <button disabled={!ready} onClick={() => setLoop({start:now(),end:null})}>Set start</button>
        <button disabled={!ready || !loop} onClick={() => {const value=now(); if (loop && value > loop.start) setLoop({...loop,end:value});}}>Set end</button>
        <button disabled={!loop} onClick={() => setLoop(null)}>Clear</button>
        {loop && <span role="status">{loop.end === null ? `From ${time(loop.start)}` : `Looping ${time(loop.start)}–${time(loop.end)}`}</span>}
      </div>
      {actions}
    </div>
  </div>;
}

export function PlayAlong({link,editable,onSave}:{link:string;editable:boolean;onSave:(link:string|null) => Promise<string|null>}) {
  const videoId=youtubeVideoId(link);
  const [editing,setEditing]=useState(!videoId);
  const [draft,setDraft]=useState(link);
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  async function save(value:string|null) {
    if (value !== null && !youtubeVideoId(value)) {setMessage('Enter a YouTube video link.'); return;}
    setSaving(true);
    const error=await onSave(value === null ? null : youtubeWatchUrl(youtubeVideoId(value)!));
    setSaving(false);
    if (error) {setMessage(error); return;}
    setMessage(''); setEditing(value === null); setDraft(value ?? '');
  }
  return <section className="play-along" aria-label="Play-along video">
    {videoId && !editing && <Video videoId={videoId} actions={editable && <div className="play-along-row"><button onClick={() => {setDraft(link); setEditing(true);}}>Change link</button><button disabled={saving} onClick={() => void save(null)}>Remove video</button></div>} />}
    {!videoId && !editable && <p>This song has no video.</p>}
    {editable && editing && <form className="play-along-link" onSubmit={event => {event.preventDefault(); void save(draft);}}>
          <label htmlFor="youtube-link">YouTube link</label>
          <input id="youtube-link" type="url" inputMode="url" placeholder="https://youtu.be/…" value={draft} onChange={event => {setDraft(event.target.value); setMessage('');}} />
          <button type="submit" disabled={saving || !draft.trim()}>Save link</button>
          {videoId && <button type="button" onClick={() => {setEditing(false); setDraft(link); setMessage('');}}>Cancel</button>}
        </form>}
    {message && <p role="alert">{message}</p>}
  </section>;
}
