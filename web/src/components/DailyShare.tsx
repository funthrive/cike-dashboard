import { uiLanguage } from '../locale';
import { copy } from './../translations';
import {useEffect,useState} from 'react';
import {fmtClock} from '../api';
import type {WordStudy} from './wordStudies';
import './DailyShare.css';

export type DailyCardData={date:string;kind:'mood'|'sentence';text:string;publishedAt?:number|null};
export type DailyWordData={date:string;word:string;gloss:string;example:string};
const wordDateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const shareDateFormat = Object.fromEntries(['zh-CN', 'en'].map(lang => [lang, new Intl.DateTimeFormat(lang, { year:'numeric', month:'long', day:'numeric', timeZone:'Asia/Shanghai' })]));

export function SharePublishedTime({at}:{at?:number|null}){
 if(typeof at!=='number'||!Number.isFinite(at))return null;
 const date=new Date(at);
 if(!Number.isFinite(date.getTime()))return null;
 return <time className="share-published" dateTime={date.toISOString()}>{uiLanguage() === "en" ? `Published ${shareDateFormat.en.format(date)} at ${fmtClock(at)}` : `${shareDateFormat["zh-CN"].format(date)} ${fmtClock(at)} 发布`}</time>;
}

export function HeroDailyShare({card}:{card:DailyCardData}){
 return <section className="hero-daily-share" aria-label={copy("发布内容")}>
  <div className="hero-daily-mark" aria-hidden="true">{card.kind==='mood'?'✦':'“'}</div>
  <div className="hero-share-copy">
    {card.kind==='sentence'?<blockquote>{card.text}</blockquote>:<p>{card.text}</p>}
    <SharePublishedTime at={card.publishedAt} />
  </div>
 </section>;
}

export function DailyWordCard({entry}:{entry:DailyWordData}){
 const [revealed,setRevealed]=useState(false);
 const faceId='daily-word-face';
 const primeGloss=()=>{void import('./wordStudies').catch(()=>{});};
 const wordKey=entry.word.toLowerCase();
 const [vocab,setVocab]=useState<{study:WordStudy; definitions:readonly string[]}|null>(null);
 const study = vocab?.study;
 const english = uiLanguage() === 'en';
 // Keep the word visible even if the optional dictionary cannot be fetched.
 useEffect(()=>{
  if(!revealed||study)return;
  let current=true;
  void import('./wordStudies').then(({wordStudies, englishDefinitions})=>{
   if(current&&Object.hasOwn(wordStudies,wordKey))setVocab({study:wordStudies[wordKey],definitions:englishDefinitions[wordKey] ?? []});
  }).catch(()=>{ /* Today's short meaning and example are already in the stream. */ });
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
   <button type="button" className="word-reveal" aria-label={revealed?copy("收起释义"):copy("展开释义")} aria-controls={faceId} aria-expanded={revealed}
     onPointerDown={primeGloss} onFocus={primeGloss} onClick={()=>setRevealed(v=>!v)}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="m4.75 7.5 5.25 5.25 5.25-5.25" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
   </button>
  </div>
  <div id={faceId} className="word-face-in word-revealed" hidden={!revealed}>
   {revealed && (study ? <>
    <ul className="word-senses">{study.senses.map(([part,meaning,example,translation],index)=><li key={part+meaning}>
     <p className="word-gloss" lang={english && vocab?.definitions[index] ? "en" : "zh-CN"}><span className={'word-part word-part-'+part.replace('.','')} lang="en">{part}</span>{english ? vocab?.definitions[index] ?? meaning : meaning}</p>
     <blockquote className="word-example" lang="en">{example}</blockquote>
     {!english && <p className="word-translation" lang="zh-CN">{translation}</p>}
    </li>)}</ul>
    <div className="word-phrase"><h3>{copy("常见搭配")}</h3><p><span lang="en">{study.phrase[0]}</span>{!english && <span className="word-translation" lang="zh-CN"> · {study.phrase[1]}</span>}</p></div>
   </> : <>{english && <small>Chinese meaning</small>}<p className="word-gloss" lang="zh-CN">{entry.gloss}</p><blockquote className="word-example" lang="en">{entry.example}</blockquote></>)}
  </div>
 </section>;
}
