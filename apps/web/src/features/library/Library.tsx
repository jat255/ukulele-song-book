import {ActionPopover} from '../ActionPopover';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ExportButtons} from '../exports/ExportButtons';
import {downloadSelection,verifyAvailability,removeDownload,listOfflineSnapshots,getOfflineSnapshot,getScopedSelections} from '../../offline/downloads';
import type {DownloadManifest} from '../../offline/downloads';
import {prepareShell} from '../../offline/shell';
import {checkDownloads,arrangementSyncStatus,refreshDownloads} from '../../offline/sync';
import {parseSource} from '../../../../../packages/music/src/parser';

type Entry = {cachedOnly?:boolean;source_only:boolean; id:string; song_id:string; revision:string; metadata_revision:number; title:string; artist:string; favorite:boolean; tags:string[]; notes:string};
type BulkDownload = {total:number;pending?:number;processed:number;failed:number};

const christmasTag='christmas';
const christmasModeKey='songbook-christmas-mode';
const christmasSongsKey='songbook-christmas-songs';
const isChristmasTag=(tag:string)=>tag.trim().toLocaleLowerCase()===christmasTag;

function readStored<T>(key:string,fallback:T,valid:(value:unknown)=>value is T):T {
  try {
    const value:unknown=JSON.parse(localStorage.getItem(key) ?? 'null');
    return valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function writeStored(key:string,value:unknown) {
  try {localStorage.setItem(key,JSON.stringify(value));} catch { /* The page works without remembered preferences. */ }
}
const isStringArray=(value:unknown):value is string[]=>Array.isArray(value) && value.every(item=>typeof item==='string');

function ChristmasTreeIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2 7.5 8.5h2.6L6 14h3.2L5 20h6v2h2v-2h6l-4.2-6H18l-4.1-5.5h2.6z"/></svg>;
}

async function downloadArrangement(id:string,includeOriginals:boolean,getShell=prepareShell) {
  const response=await fetch(`/api/downloads/arrangements/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error('Download unavailable');
  const manifest=await response.json() as DownloadManifest;
  await downloadSelection(manifest,includeOriginals,await getShell());
}

export function Library({csrf}: {csrf:string}) {
  const [query,setQuery] = useState('');
  const [artistFilter,setArtistFilter] = useState('');
  const [sort,setSort] = useState('title-asc');
  const [favorites,setFavorites] = useState(false);
  const [recent,setRecent] = useState(false);
  const [onlineEntries,setEntries] = useState<Entry[]>([]);
  const [cachedEntries,setCachedEntries] = useState<Entry[]>([]);
  const [cacheCycle,setCacheCycle] = useState(0);
  const hiddenKey='songbook-hidden-library:'+ (localStorage.getItem('songbook-offline-scope') ?? 'online');
  const [hidden,setHidden]=useState<string[]>(()=>{try{const value=JSON.parse(localStorage.getItem(hiddenKey) ?? '[]');return Array.isArray(value)?value.filter((id:unknown)=>typeof id==='string'):[];}catch{return [];}});
  const [error,setError] = useState('');
  const [tag,setTag] = useState('');
  const [tagFilter,setTagFilter] = useState('');
  const [christmasMode,setChristmasMode]=useState(()=>readStored(christmasModeKey,false,(value):value is boolean=>typeof value==='boolean'));
  // Offline copies have no tags, so remember which songs are Christmas songs from the last online listing.
  const [christmasIds,setChristmasIds]=useState(()=>new Set(readStored(christmasSongsKey,[] as string[],isStringArray)));
  const [selected,setSelected]=useState<Set<string>>(()=>new Set());
  const [tagging,setTagging]=useState(false);
  const [tagStatus,setTagStatus]=useState('');
  const [bulkTag,setBulkTag]=useState('');
  const selectAll=useRef<HTMLInputElement>(null);
  const [downloads,setDownloads]=useState<Record<string,string>>({});
  const [downloadErrors,setDownloadErrors]=useState<Record<string,string>>({});
  const [direct,setDirect]=useState<Record<string,boolean>>({});
  const [syncStates,setSyncStates]=useState<Record<string,string>>({});
  const [syncUnavailable,setSyncUnavailable]=useState<Record<string,boolean>>({});
  const [syncCycle,setSyncCycle]=useState(0);
  const bulkActive=useRef(false);
  const [bulkBusy,setBulkBusy]=useState(false);
  const [bulkProgress,setBulkProgress]=useState<BulkDownload>();
  const [bulkError,setBulkError]=useState('');
  useEffect(() => {
    const update = () => {
      setSyncCycle(value => value+1);
      setCacheCycle(value => value+1);
    };
    window.addEventListener('songbook-sync-complete',update);
    return () => window.removeEventListener('songbook-sync-complete',update);
  }, []);
  useEffect(() => {
    if (!csrf) return;
    let active=true;
    const update=()=>{if(active)setSyncCycle(value=>value+1);};
    void checkDownloads(csrf).then(update,update);
    return ()=>{active=false;};
  }, [csrf]);
  const [originals,setOriginals]=useState<Record<string,boolean>>({});
  async function download(id:string){const previous=downloads[id] ?? 'Online only';try {setDownloadErrors(old=>({...old,[id]:''}));setDownloads(old=>({...old,[id]:'Downloading'}));
    if(direct[id] && syncStates[id]==='outdated'){const report=await refreshDownloads([`arrangement:${id}`]);if(report.failed.length)throw new Error();}
    else await downloadArrangement(id,!!originals[id]);
    setDownloads(old=>({...old,[id]:awaitStatus}));setDirect(old=>({...old,[id]:true}));setSyncStates(old=>({...old,[id]:'current'}));setSyncUnavailable(old=>({...old,[id]:false}));setCacheCycle(value=>value+1);
  }catch{setDownloads(old=>({...old,[id]:previous}));setDownloadErrors(old=>({...old,[id]:'Download failed'}));}}
  const awaitStatus='Downloaded';

  async function downloadAll() {
    if (bulkActive.current) return;
    bulkActive.current=true;
    setBulkBusy(true);
    setBulkProgress(undefined);
    setBulkError('');
    let attempted=false;
    try {
      const response=await fetch('/api/library');
      if (!response.ok) throw new Error('Library unavailable');
      const songs=(await response.json() as Entry[]).filter(entry=>!entry.source_only);
      const progress:BulkDownload={total:songs.length,processed:0,failed:0};
      setBulkProgress({...progress});
      if (!songs.length) return;

      const [snapshots,selections]=await Promise.all([listOfflineSnapshots(),getScopedSelections()]);
      const revisions=new Map(snapshots.map(snapshot=>[snapshot.id,snapshot.revision]));
      const pending=songs.filter(song=>revisions.get(song.id)!==song.revision);
      progress.pending=pending.length;
      setBulkProgress({...progress});
      const includeOriginals=new Map(selections.map(selection=>[selection.manifest.selectionId,selection.includeOriginals]));
      let shell:string|undefined;
      for (const song of pending) {
        attempted=true;
        try {
          await downloadArrangement(song.id,includeOriginals.get(`arrangement:${song.id}`) ?? false,async()=>{
            if (!shell || !await caches.has(shell)) shell=await prepareShell();
            return shell;
          });
        } catch {
          progress.failed++;
        }
        progress.processed++;
        setBulkProgress({...progress});
      }
    } catch {
      setBulkError('Could not prepare library downloads. Please try again.');
    } finally {
      bulkActive.current=false;
      setBulkBusy(false);
      if (attempted) setCacheCycle(value=>value+1);
    }
  }
  useEffect(() => {
    let active=true;
    void listOfflineSnapshots().then(items=>{
      if (!active) return;
      setCachedEntries(items.map(item=>{
        const metadata=parseSource(item.source).metadata;
        return {cachedOnly:true,source_only:false,id:item.id,song_id:item.song_id,revision:item.revision,metadata_revision:0,title:metadata.title?.[0] ?? 'Untitled',artist:metadata.artist?.[0] ?? '',favorite:false,tags:[],notes:''};
      }));
    }).catch(()=>{if(active)setCachedEntries([]);});
    return ()=>{active=false;};
  }, [csrf,cacheCycle]);

  useEffect(() => {
    if (!csrf) return;
    const params = new URLSearchParams({q:query, favorite:String(favorites), recent:String(recent)});
    if (tag.trim()) params.append('tag',tag.trim());
    if (tagFilter) params.append('tag',tagFilter);
    const controller = new AbortController();
    void fetch(`/api/library?${params}`, {signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error();
      const online=await response.json() as Entry[];
      if (controller.signal.aborted) return;
      setEntries(online);
      rememberChristmas(online);
      setError('');
    }).catch(e => {if (e.name !== 'AbortError' && !controller.signal.aborted) setError('Could not load library.');});
    return () => controller.abort();
  }, [query,favorites,tag,tagFilter,recent,csrf]);

  function rememberChristmas(items:Entry[]) {
    setChristmasIds(previous=>{
      const next=new Set(previous);
      for (const item of items) {
        if (item.tags.some(isChristmasTag)) next.add(item.id); else next.delete(item.id);
      }
      writeStored(christmasSongsKey,[...next]);
      return next;
    });
  }
  function toggleChristmasMode() {
    const next=!christmasMode;
    setChristmasMode(next);
    setSelected(new Set());
    setTagStatus('');
    writeStored(christmasModeKey,next);
  }
  async function changeTag(targets:Entry[],name:string,add:boolean) {
    const tagName=name.trim();
    if (!tagName) return;
    const matches=(item:string)=>item.trim().toLocaleLowerCase()===tagName.toLocaleLowerCase();
    setTagging(true);
    setTagStatus('');
    const updated:Entry[]=[];
    let failed=0;
    for (const entry of targets) {
      if (entry.tags.some(matches)===add) {updated.push(entry);continue;}
      const tags=add ? [...entry.tags,tagName] : entry.tags.filter(item=>!matches(item));
      try {
        const response=await fetch(`/api/arrangements/${encodeURIComponent(entry.id)}/metadata`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({revision:entry.metadata_revision,favorite:entry.favorite,tags,notes:entry.notes})});
        if (!response.ok) throw new Error();
        const metadata=await response.json() as {revision:number;tags:string[]};
        updated.push({...entry,tags:metadata.tags,metadata_revision:metadata.revision});
      } catch {
        failed++;
      }
    }
    const byId=new Map(updated.map(entry=>[entry.id,entry]));
    setEntries(items=>items.map(item=>byId.get(item.id) ?? item));
    rememberChristmas(updated);
    setSelected(new Set());
    setTagging(false);
    const songs=`${updated.length} ${updated.length===1?'song':'songs'}`;
    let message=add ? `Tagged ${songs} “${tagName}”.` : `Removed “${tagName}” from ${songs}.`;
    if (updated.length && isChristmasTag(tagName) && add!==christmasMode) message+=add ? ' They are now in Christmas songs.' : ' They are back in the library.';
    setTagStatus(failed ? `${message} ${failed} could not be changed. Refresh the library and try again.` : message);
  }
  useEffect(()=>{
    if (!tagStatus || selected.size) return;
    const timer=window.setTimeout(()=>setTagStatus(''),6000);
    return ()=>window.clearTimeout(timer);
  },[tagStatus,selected]);

  const cachedIds=useMemo(()=>new Set(cachedEntries.map(entry=>entry.id)),[cachedEntries]);
  const entries=useMemo(()=>{
    const online=csrf ? onlineEntries : [];
    if (tag || tagFilter || (csrf && (favorites || recent))) return online;
    const known=new Set(online.map(entry=>entry.id));
    const search=query.toLowerCase();
    const extras=cachedEntries.filter(entry=>
      !known.has(entry.id) && !hidden.includes(entry.id) && entry.title.toLowerCase().includes(search)
    );
    return [...online,...extras];
  },[cachedEntries,csrf,favorites,hidden,onlineEntries,query,recent,tag,tagFilter]);

  useEffect(()=>{
    if (csrf && syncCycle===0) return;
    let active=true;
    void Promise.all(entries.filter(entry=>!entry.source_only).map(async entry=>{
      const own=await verifyAvailability(`arrangement:${entry.id}`);
      const available=own==='downloaded' || cachedIds.has(entry.id);
      const sync=available?await arrangementSyncStatus(entry.id):null;
      return [entry.id,available?'Downloaded':own==='incomplete'?'Incomplete':'Online only',own!=='online-only',sync?.state ?? '',!!sync && !sync.available] as const;
    })).then(results=>{
      if (!active) return;
      setDownloads(Object.fromEntries(results.map(([id,status])=>[id,status])));
      setDirect(Object.fromEntries(results.map(([id,,own])=>[id,own])));
      setSyncStates(Object.fromEntries(results.map(([id,,,state])=>[id,state])));
      setSyncUnavailable(Object.fromEntries(results.map(([id,,,,unavailable])=>[id,unavailable])));
    }).catch(()=>{});
    return ()=>{active=false;};
  },[cachedIds,csrf,entries,syncCycle]);

  async function removeOffline(id:string){try{await removeDownload(`arrangement:${id}`);setDirect(old=>({...old,[id]:false}));const available=!!await getOfflineSnapshot(id);setDownloads(old=>({...old,[id]:available?'Downloaded':'Online only'}));setCacheCycle(value=>value+1);}catch{setError('Could not remove download.');}}
  async function deleteEntry(entry:Entry){
    if(!window.confirm(`Delete ${entry.title} from the library? Originals and revision/import history are retained. Downloaded copies on other devices may remain.`))return;
    try {
      const response=await fetch(entry.source_only ? `/api/sources/${encodeURIComponent(entry.id)}/library` : `/api/arrangements/${encodeURIComponent(entry.id)}`,{method:'DELETE',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({revision:entry.metadata_revision})});
      if(!response.ok){setError(response.status===409?'This entry changed. Refresh the library before deleting.':'Could not delete this library entry.');return;}
      setEntries(old=>old.filter(item=>item.id!==entry.id));
      if(!entry.source_only){const next=[...new Set([...hidden,entry.id])];setHidden(next);try{localStorage.setItem(hiddenKey,JSON.stringify(next));}catch{setError('Deleted from the server library. This browser could not remember hiding its cached copy.');}}
    }catch{setError('Could not confirm deletion. Refresh the library before trying again.');}
  }
  async function favorite(entry:Entry) {
    const response = await fetch(`/api/arrangements/${entry.id}/metadata`, {method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({revision:entry.metadata_revision,favorite:!entry.favorite,tags:entry.tags,notes:entry.notes})});
    if (!response.ok) {setError('Metadata changed. Refresh the library.'); return;}
    const metadata = await response.json() as {revision:number;favorite:boolean};
    setEntries(items => items.map(item => item.id === entry.id ? {...item,favorite:metadata.favorite,metadata_revision:metadata.revision}:item));
  }
  const compare=(a:string,b:string)=>a.replace(/[()]/g,'').localeCompare(b.replace(/[()]/g,''),undefined,{sensitivity:'base'});
  const isChristmas=(entry:Entry)=>entry.cachedOnly ? christmasIds.has(entry.id) : entry.tags.some(isChristmasTag);
  const visibleEntries=entries.filter(entry=>isChristmas(entry)===christmasMode && (!artistFilter || entry.artist.toLocaleLowerCase()===artistFilter.toLocaleLowerCase()));
  const selectable=!!csrf ? visibleEntries.filter(entry=>!entry.source_only && !entry.cachedOnly) : [];
  const chosen=selectable.filter(entry=>selected.has(entry.id));
  useEffect(()=>{if(selectAll.current)selectAll.current.indeterminate=chosen.length>0 && chosen.length<selectable.length;});
  const knownTags=[...new Set(onlineEntries.flatMap(entry=>entry.tags))].sort((a,b)=>a.localeCompare(b));
  function toggleSelected(id:string,checked:boolean){setTagStatus('');setSelected(old=>{const next=new Set(old);if(checked)next.add(id);else next.delete(id);return next;});}
  if(sort!=='recent') {const [field,direction]=sort.split('-') as ['title'|'artist',string];visibleEntries.sort((a,b)=>(direction==='desc'?-1:1)*compare(a[field],b[field]) || compare(a.title,b.title) || a.id.localeCompare(b.id));}
  function sortBy(field:'title'|'artist'){setSort(current=>current===`${field}-asc`?`${field}-desc`:`${field}-asc`);}
  return <section className="library"><div className="library-heading"><h2>{christmasMode?'Christmas songs':'Library'}</h2><div className="library-actions"><button type="button" className="christmas-toggle" aria-pressed={christmasMode} aria-label="Christmas songs" title={christmasMode?'Show the regular library':'Show Christmas songs'} onClick={toggleChristmasMode}><ChristmasTreeIcon/></button><a href="/imports">Import music</a> {csrf && <><ExportButtons csrf={csrf} /><button type="button" disabled={bulkBusy || Object.values(downloads).includes('Downloading')} onClick={()=>void downloadAll()}>Download all for offline</button></>}</div></div>
    {(bulkBusy || bulkProgress || bulkError) && <div className="library-download-progress">
      <span role="status">{bulkError || (bulkBusy
        ? bulkProgress?.pending ? `Downloading songs… ${bulkProgress.processed} of ${bulkProgress.pending} processed` : bulkProgress ? 'Verifying saved songs…' : 'Preparing library downloads…'
        : bulkProgress?.total ? `${bulkProgress.total-bulkProgress.failed} of ${bulkProgress.total} songs available offline.${bulkProgress.failed ? ` ${bulkProgress.failed} failed. Click Download all for offline to retry.` : ''}` : 'No songs to download.')}</span>
      {bulkBusy && <progress aria-label="Library download progress" max={bulkProgress?.pending || 1} value={bulkProgress?.pending ? bulkProgress.processed : undefined}/>}
    </div>}
    <div className="library-filters"><div><label htmlFor="search">Search</label><div className="library-search-field">{artistFilter && <span className="library-artist-chip"><span>Artist: {artistFilter}</span><button type="button" onClick={()=>setArtistFilter('')} aria-label="Clear artist filter">×</button></span>}<input id="search" type="search" placeholder="Find music…" value={query} onChange={event => setQuery(event.target.value)} /></div></div><div><label htmlFor="tag">Tag</label><div className="library-search-field library-tag-field">{tagFilter && <span className="library-artist-chip"><span>{tagFilter}</span><button type="button" onClick={()=>setTagFilter('')} aria-label="Clear tag filter">×</button></span>}<input id="tag" value={tag} onChange={event => setTag(event.target.value)} /></div></div><label><input type="checkbox" checked={favorites} onChange={event => setFavorites(event.target.checked)} />Favorites only</label><label><input type="checkbox" checked={recent} onChange={event => {setRecent(event.target.checked);setSort(event.target.checked?'recent':'title-asc');}} />Recently played</label><div className="library-mobile-sort"><label htmlFor="library-sort">Sort library</label><select id="library-sort" value={sort} onChange={event=>setSort(event.target.value)}><option value="title-asc">Song A–Z</option><option value="title-desc">Song Z–A</option><option value="artist-asc">Artist A–Z</option><option value="artist-desc">Artist Z–A</option>{recent && <option value="recent">Recently played</option>}</select></div></div>{(error || !csrf) && <p role="alert">{error || 'Offline: showing verified downloaded songs.'}</p>}<div className="library-table-scroll" role="region" aria-label="Song library table" tabIndex={0}><table className="library-table" aria-label="Song library"><thead><tr>{!!csrf && <th scope="col" className="select-column"><input ref={selectAll} type="checkbox" aria-label="Select all shown songs" disabled={!selectable.length} checked={selectable.length>0 && chosen.length===selectable.length} onChange={event=>setSelected(event.target.checked?new Set(selectable.map(entry=>entry.id)):new Set())}/></th>}<th scope="col" className="favorite-column">Favorite</th><th scope="col" aria-label="Song" aria-sort={sort.startsWith('title-')?(sort.endsWith('asc')?'ascending':'descending'):undefined}><button className="library-sort-button" aria-label="Sort by Song" onClick={()=>sortBy('title')}>Song {sort.startsWith('title-') && <span aria-hidden="true">{sort.endsWith('asc')?'▲':'▼'}</span>}</button></th><th scope="col" aria-label="Artist" aria-sort={sort.startsWith('artist-')?(sort.endsWith('asc')?'ascending':'descending'):undefined}><button className="library-sort-button" aria-label="Sort by Artist" onClick={()=>sortBy('artist')}>Artist {sort.startsWith('artist-') && <span aria-hidden="true">{sort.endsWith('asc')?'▲':'▼'}</span>}</button></th><th scope="col">Tags</th><th scope="col" className="actions-column">Actions</th></tr></thead><tbody>{visibleEntries.map(entry => <tr key={entry.id}>{!!csrf && <td className="select-column">{!entry.source_only && !entry.cachedOnly && <input type="checkbox" aria-label={`Select ${entry.title}`} checked={selected.has(entry.id)} onChange={event=>toggleSelected(entry.id,event.target.checked)}/>}</td>}<td className="favorite-column">{!entry.source_only && !entry.cachedOnly && !!csrf ? <button onClick={() => void favorite(entry)} aria-pressed={entry.favorite} aria-label={`${entry.favorite ? 'Remove favorite' : 'Favorite'} ${entry.title}`}>{entry.favorite ? '★' : '☆'}</button> : <span aria-label="Favorite unavailable">—</span>}</td><th scope="row"><a href={entry.source_only ? `/api/sources/${encodeURIComponent(entry.id)}/original` : `/player?id=${encodeURIComponent(entry.id)}${entry.cachedOnly ? '&cached=1' : ''}`}>{entry.title}</a>{entry.source_only && <span className="source-only-label">Original PDF</span>}</th><td className="artist-cell">{entry.artist ? <button className="library-artist-button" aria-label={`Filter by ${entry.artist}`} onClick={()=>setArtistFilter(entry.artist)}>{entry.artist}</button> : '—'}</td><td className="tags-cell">{entry.tags.length ? entry.tags.map((item,index)=><React.Fragment key={item}>{index>0 && ', '}<button className="library-artist-button" aria-label={`Filter by tag ${item}`} onClick={()=>setTagFilter(item)}>{item}</button></React.Fragment>) : '—'}</td><td><div className="library-row-actions">{!entry.source_only && !entry.cachedOnly && !!csrf && <ExportButtons csrf={csrf} id={entry.id} />}{(!entry.source_only || (!!csrf && !entry.cachedOnly)) && <ActionPopover label="More" className="offline-actions">{!entry.source_only && <><strong>Offline copy</strong>{downloads[entry.id] && <span>{downloads[entry.id]}</span>}{downloadErrors[entry.id] && <span role="alert">{downloadErrors[entry.id]}</span>}{syncStates[entry.id] && syncStates[entry.id]!=='current' && <span>{syncStates[entry.id]==='outdated'?'Outdated':syncStates[entry.id]==='deleted'?'Deleted':'Unavailable'}</span>}{syncUnavailable[entry.id] && <span>Sync unavailable</span>}{!!csrf && <><label><input type="checkbox" checked={!!originals[entry.id]} onChange={event=>setOriginals(old=>({...old,[entry.id]:event.target.checked}))}/>Include original PDF</label><button disabled={bulkBusy || downloads[entry.id]==='Downloading'} onClick={()=>void download(entry.id)}>{syncStates[entry.id]==='outdated' && direct[entry.id] ? 'Refresh download' : 'Download for offline'}</button>{direct[entry.id] && <button disabled={bulkBusy} onClick={()=>void removeOffline(entry.id)}>Remove download</button>}</>}{downloads[entry.id]==='Downloaded' && <a href={`/player?id=${encodeURIComponent(entry.id)}&cached=1`}>Play cached copy</a>}{!navigator.locks && <small>Shared download files may remain until you remove private downloads when signing out.</small>}</>}{!!csrf && !entry.cachedOnly && <button className="library-delete" onClick={()=>void deleteEntry(entry)}>Delete from library</button>}</ActionPopover>}</div></td></tr>)}</tbody></table>{!visibleEntries.length && <p className="library-empty">{christmasMode && !query && !tag && !tagFilter && !artistFilter && !favorites && !recent ? 'No Christmas songs yet. Tag songs “christmas” to list them here.' : 'No matching songs.'}</p>}</div>
    {!!csrf && <div className={`library-bulk-bar${chosen.length || tagStatus ? ' library-bulk-bar--open' : ''}`}>
      <p role="status">{chosen.length ? '' : tagStatus}</p>
      {chosen.length>0 && <form onSubmit={event=>{event.preventDefault();void changeTag(chosen,bulkTag,true);}}>
        <span>{chosen.length} selected</span>
        <label htmlFor="bulk-tag">Tag</label>
        <input id="bulk-tag" list="bulk-tag-options" value={bulkTag} onChange={event=>setBulkTag(event.target.value)} autoComplete="off"/>
        <datalist id="bulk-tag-options">{knownTags.map(item=><option key={item} value={item}/>)}</datalist>
        <button type="submit" disabled={tagging || !bulkTag.trim()}>Apply tag</button>
        <button type="button" disabled={tagging || !bulkTag.trim()} onClick={()=>void changeTag(chosen,bulkTag,false)}>Remove tag</button>
        <button type="button" disabled={tagging} onClick={()=>setSelected(new Set())}>Clear selection</button>
      </form>}
    </div>}
  </section>;
}
