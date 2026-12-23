"use client";

import {useId,useMemo,useRef,useState,type KeyboardEvent,type ReactNode} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {exportGridValue,filterGrid,gridBounds,localGridHref,rangeTsv,
  type GridCell,type GridColumn,type GridPoint,type GridRange,type GridRow,type GridSort} from "./workbook-grid-model";

export type {GridColumn,GridRow};

function contents(cell:GridCell|undefined){
  const chunks=cell?.parts?.length?cell.parts:cell?[cell]:[];
  if(!chunks.length)return <span className="text-slate-500">—</span>;
  return chunks.map((part,i)=>{
    const href=localGridHref(part.href);
    const css="font-medium text-emerald-800 underline decoration-emerald-400 underline-offset-2";
    return <div key={i}>{href?(href.startsWith("/api/")?<a className={css} href={href}>{part.text}</a>:
      <Link className={css} href={href} prefetch={false}>{part.text}</Link>):part.text||"—"}</div>;
  });
}

export function WorkbookGrid({title,columns,rows,canExport=false,scopeLabel="Loaded rows only",compact=false,renderCell,onRowOpen,canOpenRow,requiredColumns=[],rowTone,canSaveImage=false}:{
  title:string;columns:GridColumn[];rows:GridRow[];canExport?:boolean;scopeLabel?:string;compact?:boolean;renderCell?:(row:GridRow,column:GridColumn)=>ReactNode;onRowOpen?:(row:GridRow)=>void;canOpenRow?:(row:GridRow)=>boolean;requiredColumns?:string[];rowTone?:(row:GridRow)=>"green"|undefined;canSaveImage?:boolean;
}){
  const id=useId(), router=useRouter();
  const [search,setSearch]=useState(""),[filters,setFilters]=useState<Record<string,string>>({});
  const [hidden,setHidden]=useState<string[]>([]),[sort,setSort]=useState<GridSort|null>(null);
  const [range,setRange]=useState<GridRange|null>(null),[showFilters,setShowFilters]=useState(false);
  const [notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
  const cellRefs=useRef(new Map<string,HTMLTableCellElement>());
  const visibleColumns=useMemo(()=>columns.filter(c=>!hidden.includes(c.key)),[columns,hidden]);
  const visibleRows=useMemo(()=>filterGrid(rows,visibleColumns,search,filters,sort),[rows,visibleColumns,search,filters,sort]);
  const rowOpens=(row:GridRow)=>Boolean(onRowOpen&&(!canOpenRow||canOpenRow(row)));
  const active=range?.focus??{row:0,col:0};
  const bounds=range&&gridBounds(range);
  const reset=()=>{setSearch("");setFilters({});setSort(null);setHidden([]);setRange(null);setNotice("");};
  function select(next:GridPoint,extend:boolean,focus=false){
    setRange(prev=>({anchor:extend&&prev?prev.anchor:next,focus:next}));
    if(focus)cellRefs.current.get(next.row+":"+next.col)?.focus();
  }
  async function copy(){
    if(!range||!canExport)return;
    try{
      if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(rangeTsv(visibleRows,visibleColumns,range));
      setNotice("Selected cells copied.");
    }catch{setNotice("Clipboard unavailable. Select text normally or use Excel export.");}
  }
  async function exportXlsx(){
    if(!canExport||!visibleRows.length||busy)return;
    setBusy(true);setNotice("");
    try{
      const {default:ExcelJS}=await import("exceljs");
      const workbook=new ExcelJS.Workbook();
      const sheet=workbook.addWorksheet("Review",{views:[{state:"frozen",xSplit:1,ySplit:1}]});
      sheet.addRow(visibleColumns.map(c=>c.label)).font={bold:true};
      visibleColumns.forEach((c,i)=>{sheet.getColumn(i+1).width=Math.min(42,Math.max(15,c.label.length+5));});
      for(const row of visibleRows)sheet.addRow(visibleColumns.map(c=>exportGridValue(row.cells[c.key],c)));
      const data=await workbook.xlsx.writeBuffer();
      const blob=new Blob([new Uint8Array(data)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      const url=URL.createObjectURL(blob), link=document.createElement("a");
      link.href=url;link.download=(title.replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"")||"MRMS-grid")+".xlsx";
      document.body.append(link);link.click();link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1500);
      setNotice("Excel file prepared from the visible rows and columns.");
    }catch{setNotice("Could not create the Excel file. No data was changed.");}
    finally{setBusy(false);}
  }
  function saveImage(){
    if(!canExport||!canSaveImage||!visibleRows.length||visibleRows.length>50)return;
    try{
      const canvas=document.createElement("canvas"), ctx=canvas.getContext("2d");
      if(!ctx)throw new Error("Image export unavailable");
      const widths=visibleColumns.map(c=>c.key==="product"||c.key==="check"?340:160);
      const wrap=(value:string,width:number)=>{
        const lines:string[]=[]; let line="";
        for(const ch of value){if(ch==="\n"||ctx.measureText(line+ch).width>width-16){lines.push(line);line="";}if(ch!=="\n")line+=ch;}
        lines.push(line);return lines;
      };
      ctx.font="14px sans-serif";
      const table=[visibleColumns.map(c=>c.label),...visibleRows.map(r=>visibleColumns.map(c=>r.cells[c.key]?.text??""))].map(row=>row.map((v,i)=>wrap(v,widths[i])));
      const heights=table.map(row=>Math.max(...row.map(v=>v.length))*19+16);
      canvas.width=widths.reduce((a,b)=>a+b,0)+24;canvas.height=100+heights.reduce((a,b)=>a+b,0);
      if(canvas.height>12000)throw new Error("Image too large");
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle="#14532d";ctx.font="bold 20px sans-serif";ctx.fillText(title,12,28);
      ctx.fillStyle="#334155";ctx.font="14px sans-serif";ctx.fillText(scopeLabel,12,50);ctx.fillText(visibleRows.length+" visible rows · Not a confirmed supplier claim",12,72);
      let y=84;
      table.forEach((row,r)=>{let x=12;row.forEach((lines,c)=>{ctx.fillStyle=r===0?"#e2e8f0":r%2?"#fff":"#f8fafc";ctx.fillRect(x,y,widths[c],heights[r]);ctx.strokeStyle="#cbd5e1";ctx.strokeRect(x,y,widths[c],heights[r]);ctx.fillStyle="#0f172a";lines.forEach((line,n)=>ctx.fillText(line,x+8,y+20+n*19));x+=widths[c];});y+=heights[r];});
      canvas.toBlob(blob=>{if(!blob){setNotice("Could not save image.");return;}const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="MRMS-review.png";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);setNotice("Image saved from the visible rows; not a confirmed claim.");},"image/png");
    }catch{setNotice("Could not save image. Filter to fewer rows and try again.");}
  }
  function onKey(event:KeyboardEvent<HTMLTableCellElement>,r:number,c:number,cell:GridCell|undefined){
    if(event.target!==event.currentTarget)return;
    const direction:Record<string,[number,number]>={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
    const delta=direction[event.key];
    if(delta){
      event.preventDefault();
      select({row:Math.max(0,Math.min(visibleRows.length-1,r+delta[0])),
        col:Math.max(0,Math.min(visibleColumns.length-1,c+delta[1]))},event.shiftKey,true);
    }else if(event.key==="Enter"){
      const href=localGridHref(cell?.href);
      if(href?.startsWith("/api/"))event.currentTarget.querySelector("a")?.click();
      else if(href)router.push(href);
      else {
        const control=event.currentTarget.querySelector<HTMLElement>("a,button");
        if(control)control.focus();
        else if(rowOpens(visibleRows[r])){event.preventDefault();onRowOpen?.(visibleRows[r]);}
      }
    }else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="c"&&canExport&&range&&!window.getSelection()?.toString()){
      event.preventDefault();void copy();
    }
  }
  return <section aria-labelledby={id+"-title"} className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id+"-title"} className="font-semibold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-600" aria-live="polite">{visibleRows.length} of {rows.length} loaded rows · {scopeLabel}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex min-w-40 flex-1 items-center gap-2"><span className="sr-only">Search {title}</span>
          <input value={search} onChange={e=>{setSearch(e.target.value);setRange(null);}}
            placeholder="Search loaded rows…" className="w-full rounded-md border border-slate-300 bg-white px-3 py-2"/></label>
        <button type="button" aria-pressed={showFilters} onClick={()=>setShowFilters(x=>!x)} className="rounded-md border bg-white px-3 py-2">Filters</button>
        <details className="relative">
          <summary className="cursor-pointer rounded-md border bg-white px-3 py-2">Columns</summary>
          <fieldset className="absolute right-0 z-30 mt-1 grid min-w-48 gap-2 rounded-md border bg-white p-3 shadow-lg">
            <legend className="sr-only">Visible columns</legend>
            {columns.map(c=><label className="whitespace-nowrap" key={c.key}>
              <input type="checkbox" aria-label={"Show "+c.label+" column"} checked={!hidden.includes(c.key)} disabled={requiredColumns.includes(c.key)||(visibleColumns.length===1&&!hidden.includes(c.key))}
                onChange={e=>{setHidden(e.target.checked?hidden.filter(k=>k!==c.key):[...hidden,c.key]);setFilters({...filters,[c.key]:""});if(sort?.key===c.key)setSort(null);setRange(null);}}/> {c.label}
            </label>)}
          </fieldset>
        </details>
        <button type="button" onClick={reset} className="rounded-md border bg-white px-3 py-2">Reset view</button>
        {canExport&&<>
          <button type="button" disabled={!range} onClick={()=>void copy()} className="rounded-md border bg-white px-3 py-2 disabled:opacity-45">Copy cells</button>
          {canSaveImage&&<button type="button" disabled={!visibleRows.length||visibleRows.length>50} title="Filter to 50 rows or fewer" onClick={saveImage} className="rounded-md border bg-white px-3 py-2 disabled:opacity-45">Save image</button>}
          <button type="button" disabled={!visibleRows.length||busy} onClick={()=>void exportXlsx()} className="rounded-md bg-emerald-800 px-3 py-2 text-white disabled:opacity-45">{busy?"Preparing…":"Export Excel"}</button>
        </>}
      </div>
      <p className="mt-2 text-xs text-slate-600">{onRowOpen?"Click a delivery row or press Enter to open it. Ctrl + click selects a cell; Shift + click or Shift + arrow selects a range.":"Arrow keys move between cells. Shift + arrow or Shift + click selects a range. Changes here do not edit records."}</p>
      {notice&&<p role="status" className="mt-1 text-sm">{notice}</p>}
    </div>
    <div className="max-h-[60vh] overflow-auto overscroll-contain">
      <table role="grid" aria-label={title} aria-multiselectable="true" className="w-full min-w-max border-separate border-spacing-0 text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-100">
          <tr>{visibleColumns.map((c,n)=><th key={c.key} scope="col" aria-sort={sort?.key===c.key?(sort.direction==="asc"?"ascending":"descending"):"none"}
            className={"whitespace-nowrap border-b border-r border-slate-200 text-slate-700 "+(compact&&n===0?"sticky left-0 z-20 bg-slate-100":"")}>
            <button type="button" className={`w-full text-left font-semibold ${compact?"px-2 py-1.5":"px-3 py-2"}`} onClick={()=>{setSort(sort?.key===c.key?{key:c.key,direction:sort.direction==="asc"?"desc":"asc"}:{key:c.key,direction:"asc"});setRange(null);}}>
              {c.label}<span aria-hidden="true" className="ml-2 text-slate-600">{sort?.key===c.key?(sort.direction==="asc"?"▲":"▼"):"↕"}</span>
            </button>
          </th>)}</tr>
          {showFilters&&<tr>{visibleColumns.map((c,n)=><td key={c.key} className={"border-b border-r border-slate-200 p-1 "+(compact&&n===0?"sticky left-0 z-20 bg-slate-100":"")}>
            <input aria-label={"Filter "+c.label} value={filters[c.key]??""} placeholder="Contains…" className="w-28 min-w-full rounded border bg-white px-2 py-1"
              onChange={e=>{setFilters({...filters,[c.key]:e.target.value});setRange(null);}}/>
          </td>)}</tr>}
        </thead>
        <tbody>
          {visibleRows.map((row,r)=><tr key={row.id} className={rowOpens(row)?"group align-top cursor-pointer":"align-top"}>
            {visibleColumns.map((c,n)=>{
              const cell=row.cells[c.key], selected=Boolean(bounds&&r>=bounds.top&&r<=bounds.bottom&&n>=bounds.left&&n<=bounds.right);
              return <td key={c.key} role="gridcell" aria-selected={selected} tabIndex={active.row===r&&active.col===n?0:-1}
                ref={el=>{const key=r+":"+n;if(el)cellRefs.current.set(key,el);else cellRefs.current.delete(key);}}
                onClick={e=>{
                  if(e.target instanceof Element&&e.target.closest("a,button,input,select,textarea"))return;
                  if(window.getSelection()?.toString())return;
                  if(rowOpens(row)&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey){onRowOpen?.(row);return;}
                  select({row:r,col:n},e.shiftKey,true);
                }}
                onKeyDown={e=>onKey(e,r,n,cell)}
                className={`${compact?"whitespace-nowrap px-2 py-1.5 align-middle":"max-w-md whitespace-pre-wrap break-words px-3 py-2"} border-b border-r border-slate-200 outline-offset-[-2px] focus:outline-2 focus:outline-emerald-800 ${c.kind==="number"?"text-right tabular-nums":""} ${selected?"bg-emerald-100":rowTone?.(row)==="green"?"bg-green-100 text-green-950":r%2?"bg-slate-50":"bg-white"} ${n===0?"sticky left-0 z-[1] font-medium":""} ${rowOpens(row)&&!selected?(rowTone?.(row)==="green"?"group-hover:bg-green-200":"group-hover:bg-emerald-50"):""}`}>
                {renderCell?.(row,c)??contents(cell)}
              </td>;
            })}
          </tr>)}
          {!visibleRows.length&&<tr><td colSpan={Math.max(1,visibleColumns.length)} className="p-5 text-slate-600">{rows.length?"No loaded rows match these filters.":"No rows available."}</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
