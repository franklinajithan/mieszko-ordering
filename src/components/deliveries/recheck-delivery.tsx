"use client";
import {useState,useRef,useEffect} from 'react';
import {refreshResult,type RefreshRow} from '@/lib/deliveries/nebula-refresh-model';
const API='/api/delivery-imports/nebula';
async function request<T>(url:string,body?:unknown):Promise<T>{const res=await fetch(url,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const result=await res.json();if(!res.ok)throw new Error(result.error??'Refresh failed');return result as T;}
export function RecheckDelivery({store,delivery,day}:{store:string;delivery:string;day:string}){
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false);const active=useRef(false);useEffect(()=>()=>{active.current=false},[]);
 async function refresh(){if(busy)return;setBusy(true);active.current=true;setStatus('Downloading latest delivery…');try{const job=await request<{id:string}>(API,{action:'start',stores:[store],suppliers:[],deliveryIds:[delivery],start:day,end:day,dryRun:false});
 for(let i=0;i<300&&active.current;i++){const data=await request<{status:string;rows:RefreshRow[]}>(API+'?id='+job.id);if(['completed','partial','failed','interrupted'].includes(data.status)){
 const row=refreshResult(data.rows,store,delivery);if(!row)throw new Error('No unique fresh Open or Closed workbook verified. Previous copy kept.');setStatus('Saving latest copy…');const result=await request<{deliveryUrl:string}>(API,{action:'import',id:job.id,index:row.index});if(!/^\/deliveries\/[1-9][0-9]{0,18}$/.test(result.deliveryUrl))throw new Error('Invalid delivery link.');if(active.current)window.location.assign(result.deliveryUrl+'?refreshed=1');return;}
 await new Promise(resolve=>setTimeout(resolve,2500));}if(active.current)throw new Error('Refresh is still running; check download history.');}catch(e){if(active.current)setStatus(e instanceof Error?e.message:'Refresh failed. Previous copy kept.');}finally{if(active.current)setBusy(false);}}
 return <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={refresh}>{busy?'Refreshing…':'↻ Refresh / Recheck'}</button>{status&&<span role="status" className="text-xs text-slate-600">{status}</span>}</div>;
}
