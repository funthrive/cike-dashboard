import { copy } from './../translations';
import {useEffect,useState} from 'react';
import {api,errorText} from '../api';
import {SharePublishedTime,type DailyCardData} from './DailyShare';
import './DailyShare.css';

type Prefs={weather:boolean;city:boolean;sentence:boolean};
type Result={card:DailyCardData|null;familyVisible:boolean;draft?:{kind?:DailyCardData['kind'];text?:string}|null;wordPrefs?:Prefs};
const initialPrefs={weather:false,city:false,sentence:false};

function DailyCard({card}:{card:DailyCardData}){
 return <section className="card daily-share" aria-label={copy("分享预览")}>
  <p className="daily-text">{card.text}</p>
  <SharePublishedTime at={card.publishedAt} />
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
 const [published,setPublished]=useState(false);
 const [wordNotice,setWordNotice]=useState('');
 const [busy,setBusy]=useState(true);
 useEffect(()=>{
  let active=true;
  void api<Result>('/api/daily-share/settings').then(r=>{
   if(!active)return;
   setResult(r);setPrefs(r.wordPrefs??initialPrefs);setPublished(!!r.draft);
   if(r.draft?.kind==='mood'||r.draft?.kind==='sentence'){setKind(r.draft.kind);setText(r.draft.text??'');}
  }).catch(e=>{if(active)setNotice(errorText(e));}).finally(()=>{if(active)setBusy(false);});
  return()=>{active=false;};
 },[]);
 async function shareAction(action:'preview'|'publish'|'replace'|'clear'){
  setBusy(true);setNotice('');
  try{
   const r=await api<Result>('/api/daily-share',{method:'POST',body:JSON.stringify({action,kind,text})});
   setResult(r);
   if(action==='clear'){setText('');setPublished(false);setNotice(copy("已撤下分享。"));}
   if(action==='replace'||action==='publish'){setNotice(action==='publish'&&published?copy("已保存修改。"):copy("已发布。"));setPublished(true);}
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
   <h2>{copy("状态卡分享")}</h2><p>{copy("发布后一直显示，直到你替换或撤下。")}</p>
   <fieldset disabled={busy} className="daily-fields">
    <label>{copy("分享内容")} <select value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setResult(null);}}><option value="sentence">{copy("一句话")}</option><option value="mood">{copy("心情")}</option></select></label>
    <textarea aria-label={copy("想分享什么")} maxLength={160} rows={2} value={text} placeholder={copy("想分享什么？")} onChange={e=>{setText(e.target.value);setResult(null);}} />
    <div className="daily-actions"><button type="button" className="btn" disabled={!text.trim()} onClick={()=>void shareAction('preview')}>{copy("预览")}</button>
     <button type="button" className="btn" disabled={!text.trim()} onClick={()=>void shareAction('publish')}>{published?copy("保存修改"):copy("发布")}</button>
     {published&&<button type="button" className="btn" disabled={!text.trim()} onClick={()=>void shareAction('replace')}>{copy("发布新分享")}</button>}
     {published&&<button type="button" className="btn" onClick={()=>void shareAction('clear')}>{copy("撤下分享")}</button>}</div>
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
