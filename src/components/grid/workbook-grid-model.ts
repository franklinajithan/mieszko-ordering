import Decimal from "decimal.js";

export type GridColumn = {key:string;label:string;kind?:"text"|"number"|"date"};
type GridPart = {text:string;href?:string};
export type GridCell = GridPart & {parts?: GridPart[]};
export type GridRow = {id:string;cells:Record<string,GridCell>};
export type GridSort = {key:string;direction:"asc"|"desc"};
export type GridPoint = {row:number;col:number};
export type GridRange = {anchor:GridPoint;focus:GridPoint};

const natural=new Intl.Collator("en-GB",{numeric:true,sensitivity:"base"});
const decimalPattern=/^-?\d+(?:\.\d+)?$/;
const exactNumeric=(value:string)=>decimalPattern.test(value);
export function filterGrid(rows:GridRow[],columns:GridColumn[],search:string,filters:Record<string,string>,sort:GridSort|null){
  const q=search.trim().toLocaleLowerCase("en-GB");
  const visible=rows.filter(row=>{
    if(q&&!columns.some(c=>row.cells[c.key]?.text.toLocaleLowerCase("en-GB").includes(q)))return false;
    return columns.every(c=>{
      const term=filters[c.key]?.trim().toLocaleLowerCase("en-GB");
      return !term||row.cells[c.key]?.text.toLocaleLowerCase("en-GB").includes(term);
    });
  });
  if(!sort)return visible;
  const c=columns.find(col=>col.key===sort.key);
  if(!c)return visible;
  return visible.sort((a,b)=>{
    const x=a.cells[c.key]?.text.trim()??"",y=b.cells[c.key]?.text.trim()??"";
    if(!x||!y)return !x&&!y?0:!x?1:-1;
    const xm=exactNumeric(x),ym=exactNumeric(y);
    if(c.kind==="number"&&xm!==ym)return xm?-1:1;
    const cmp=c.kind==="number"&&xm&&ym?new Decimal(x).cmp(y):natural.compare(x,y);
    return sort.direction==="asc"?cmp:-cmp;
  });
}
export function gridBounds({anchor,focus}:GridRange){
  return {top:Math.min(anchor.row,focus.row),bottom:Math.max(anchor.row,focus.row),
    left:Math.min(anchor.col,focus.col),right:Math.max(anchor.col,focus.col)};
}
const excelPlainText=(value:string)=>{
  const flat=value.replace(/[\t\r\n]/g," ");
  // Clipboard text may be interpreted by Excel; XLSX exports set explicit cell types separately.
  return /^[\s\u200b\ufeff]*[=+\-@]/u.test(flat)&&!exactNumeric(flat)? "'"+flat : flat;
};
export function rangeTsv(rows:GridRow[],columns:GridColumn[],range:GridRange){
  const {top,bottom,left,right}=gridBounds(range);
  return rows.slice(top,bottom+1).map(r=>columns.slice(left,right+1).map(c=>excelPlainText(r.cells[c.key]?.text??"")).join("\t")).join("\n");
}
export function exportGridValue(cell:GridCell|undefined,column:GridColumn):string|number|null{
  const value=cell?.text??"";
  if(!value)return null;
  if(column.kind==="number"&&exactNumeric(value)&&value.replace(/[^0-9]/g,"").replace(/^0+/,"").length<=15){
    const numeric=Number(value);
    if(Number.isFinite(numeric))return numeric;
  }
  return value;
}
export function localGridHref(value:string|undefined){
  return value&&/^\/(?![\\/])[^\\\p{Cc}]*$/u.test(value)?value:undefined;
}
