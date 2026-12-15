import { uiLanguage } from '../locale';
import { copy } from './../translations';
import {useEffect,useState} from 'react';
import {api,errorText} from '../api';
import type {WordStudy} from './wordStudies';
import './DailyShare.css';

export type DailyCardData={date:string;kind:'mood'|'sentence';text:string};
export type DailyWordData={date:string;word:string;gloss:string;example:string};
type Prefs={weather:boolean;city:boolean;sentence:boolean};
type Result={card:DailyCardData|null;familyVisible:boolean;draft?:{kind?:DailyCardData['kind'];text?:string}|null;wordPrefs?:Prefs};
const initialPrefs={weather:false,city:false,sentence:false};
const wordDateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

export function DailyCard({card}:{card:DailyCardData}){
 return <section className="card daily-share" aria-label={copy("今日分享")}>
  <span className="daily-kicker">{card.kind==='mood'?copy("今日心情"):copy("今日一句")}</span><p className="daily-text">{card.text}</p>
 </section>;
}

export function HeroDailyShare({card}:{card:DailyCardData}){
 return <figure className="hero-daily-share" aria-label={card.kind==='mood'?copy("今日心情"):copy("今日一句")}>
  <div className="hero-daily-mark" aria-hidden="true">{card.kind==='mood'?'✦':'“'}</div>
  <div><figcaption>{card.kind==='mood'?copy("今日心情"):copy("今日一句")}</figcaption>
    {card.kind==='sentence'?<blockquote>{card.text}</blockquote>:<p>{card.text}</p>}</div>
 </figure>;
}

export function DailyWordCard({entry}:{entry:DailyWordData}){
 const [revealed,setRevealed]=useState(false);
 const faceId='daily-word-face';
 const wordKey=entry.word.toLowerCase();
 const [data,setData]=useState<{ key:string; study:WordStudy; definitions:readonly string[] }|null>(null);
 const study=data?.key===wordKey?data.study:null;
 const english=uiLanguage()==='en';
 useEffect(()=>{
   if(!revealed||study)return;
   let current=true;
   void import('./wordStudies').then(({wordStudies,englishDefinitions})=>{
     if(current&&Object.hasOwn(wordStudies,wordKey))setData({key:wordKey,study:wordStudies[wordKey],definitions:englishDefinitions[wordKey]??[]});
   }).catch(()=>{});
   return()=>{current=false;};
 },[revealed,study,wordKey]);
 const day=wordDateFormat.format(new Date(entry.date+'T00:00:00Z'));
 return <section className="card word-card" aria-labelledby="word-card-heading">
  <header className="word-card-top">
   <h2 id="word-card-heading"><span className="word-card-badge" aria-hidden="true">Aa</span> {copy("每日单词")}</h2>
   <time lang="en" dateTime={entry.date}>{day}</time>
  </header>
  <div className="word-card-face">
   <p className="word-head" lang="en">{entry.word}</p>
   <button type="button" className="word-reveal" aria-label={revealed?copy("收起释义"):copy("展开释义")} aria-controls={faceId} aria-expanded={revealed} onClick={()=>setRevealed(v=>!v)}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="m4.75 7.5 5.25 5.25 5.25-5.25" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
   </button>
  </div>
  <div id={faceId} className="word-face-in word-revealed" hidden={!revealed}>
   {revealed && (study ? <>
    <ul className="word-senses">{study.senses.map(([part,meaning,example,translation],index)=><li key={part+meaning}>
     <p className="word-gloss" lang={english && data?.definitions[index] ? "en" : "zh-CN"}><span className={'word-part word-part-'+part.replace('.','')} lang="en">{part}</span>{english ? data?.definitions[index] ?? meaning : meaning}</p>
     <blockquote className="word-example" lang="en">{example}</blockquote>
     {!english && <p className="word-translation" lang="zh-CN">{translation}</p>}
    </li>)}</ul>
    <div className="word-phrase"><h3>{copy("常见搭配")}</h3><p><span lang="en">{study.phrase[0]}</span>{!english && <span className="word-translation" lang="zh-CN"> · {study.phrase[1]}</span>}</p></div>
   </> : <>{english && <small>Chinese meaning</small>}<p className="word-gloss" lang="zh-CN">{entry.gloss}</p><blockquote className="word-example" lang="en">{entry.example}</blockquote></>)}
  </div>
 </section>;
}

export function DailyShareSettings(){
 const [kind,setKind]=useState<DailyCardData['kind']>('sentence');
 const [text,setText]=useState('');
 const [event,setEvent]=useState('');
 const [eventEdited,setEventEdited]=useState(false);
 const [prefs,setPrefs]=useState<Prefs>(initialPrefs);
 const [result,setResult]=useState<Result|null>(null);
 const [notice,setNotice]=useState('');
 const [wordNotice,setWordNotice]=useState('');
 const [busy,setBusy]=useState(true);
 useEffect(()=>{
  let active=true;
  void api<Result>('/api/daily-share/settings').then(r=>{
   if(!active)return;
   setResult(r);setPrefs(r.wordPrefs??initialPrefs);
   if(r.draft?.kind==='mood'||r.draft?.kind==='sentence'){setKind(r.draft.kind);setText(r.draft.text??'');}
  }).catch(e=>{if(active)setNotice(errorText(e));}).finally(()=>{if(active)setBusy(false);});
  return()=>{active=false;};
 },[]);
 async function shareAction(action:'preview'|'publish'|'clear'){
  setBusy(true);setNotice('');
  try{
   const r=await api<Result>('/api/daily-share',{method:'POST',body:JSON.stringify({action,kind,text})});
   setResult(r);
   if(action==='clear'){setText('');setNotice(copy("已撤下今日分享。"));}
   if(action==='publish')setNotice(copy("已发布，仅今天有效。"));
  }catch(e){setNotice(errorText(e));}finally{setBusy(false);}
 }
 async function saveWord(){
  setBusy(true);setWordNotice('');
  try{
    await api('/api/daily-share',{method:'POST',body:JSON.stringify({action:'word-settings',...prefs,event,keepEvent:!eventEdited})});
    setWordNotice(copy("已保存，单词会自动出现，不用另行发布。"));setEvent('');setEventEdited(false);
  }catch(e){setWordNotice(errorText(e));}finally{setBusy(false);}
 }
 return <>
  <section className="card daily-share daily-editor">
   <h2>{copy("今日分享")}</h2><p>{copy("写一句话或记个心情。留空就不展示，不影响单词卡片。")}</p>
   <fieldset disabled={busy} className="daily-fields">
    <label>{copy("分享内容")} <select value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setResult(null);}}><option value="sentence">{copy("今日一句")}</option><option value="mood">{copy("今日心情")}</option></select></label>
    <textarea aria-label={copy("今天想分享什么")} maxLength={160} rows={2} value={text} placeholder={copy("今天想分享什么？")} onChange={e=>{setText(e.target.value);setResult(null);}} />
    <div className="daily-actions"><button type="button" className="btn" disabled={!text.trim()} onClick={()=>void shareAction('preview')}>{copy("预览")}</button>
     <button type="button" className="btn" disabled={!text.trim()} onClick={()=>void shareAction('publish')}>{copy("发布今天")}</button>
     <button type="button" className="btn" onClick={()=>void shareAction('clear')}>{copy("撤下今日分享")}</button></div>
   </fieldset>
   {notice&&<p role="status">{notice}</p>}
   {result?.card&&(result.familyVisible?<DailyCard card={result.card}/>:<p>{copy("当前家人看不到这条分享。")}</p>)}
  </section>
  <section className="card daily-share daily-editor">
   <h2>{copy("单词卡片")}</h2><p>{copy("每天自动换一个英文单词。下面的线索可选，不会展示原文或地名。")}</p>
   <fieldset disabled={busy} className="daily-fields">
    <label>{copy("今天做了什么？（可选）")}<input maxLength={60} value={event} placeholder={copy("例如：读书、散步")} onChange={e=>{setEvent(e.target.value);setEventEdited(true);}}/></label>
    <label><input type="checkbox" checked={prefs.sentence} onChange={e=>setPrefs({...prefs,sentence:e.target.checked})}/> {copy("参考我已发布的一句话")}</label>
    <label><input type="checkbox" checked={prefs.weather} onChange={e=>setPrefs({...prefs,weather:e.target.checked})}/> {copy("参考天气")}</label>
    <label><input type="checkbox" checked={prefs.city} onChange={e=>setPrefs({...prefs,city:e.target.checked})}/> {copy("参考所在城市")}</label>
    <div className="daily-actions"><button className="btn" type="button" onClick={()=>void saveWord()}>{copy("保存单词设置")}</button></div>
   </fieldset>
   {wordNotice&&<p role="status">{wordNotice}</p>}
  </section>
 </>;
}
