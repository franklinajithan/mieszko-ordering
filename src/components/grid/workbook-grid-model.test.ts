import {expect,it} from "vitest";
import {exportGridValue,filterGrid,localGridHref,rangeTsv,type GridColumn,type GridRow} from "./workbook-grid-model";
const columns:GridColumn[]=[{key:"code",label:"Code"},{key:"qty",label:"Quantity",kind:"number"}];
const rows:GridRow[]=[
  {id:"one",cells:{code:{text:"0007"},qty:{text:"10"}}},
  {id:"two",cells:{code:{text:"0002"},qty:{text:"2"}}},
  {id:"three",cells:{code:{text:"=danger"},qty:{text:""}}},
];
it("combines filters and sorts numeric cells without turning blanks into zeros",()=>{
  expect(filterGrid(rows,columns,"000",{},null).map(x=>x.id)).toEqual(["one","two"]);
  expect(filterGrid(rows,columns,"",{qty:"0"},null).map(x=>x.id)).toEqual(["one"]);
  expect(filterGrid(rows,columns,"",{},{key:"qty",direction:"asc"}).map(x=>x.id)).toEqual(["two","one","three"]);
  expect(filterGrid(rows,columns,"",{},{key:"qty",direction:"desc"}).map(x=>x.id)).toEqual(["one","two","three"]);
});
it("copies only the selected rectangle and treats formula-like clipboard text as text",()=>{
  expect(rangeTsv(rows,columns,{anchor:{row:2,col:1},focus:{row:1,col:0}})).toBe("0002\t2\n'=danger\t");
});
it("preserves leading zeros and precise values in Excel",()=>{
  expect(exportGridValue(rows[0].cells.code,columns[0])).toBe("0007");
  expect(exportGridValue(rows[0].cells.qty,columns[1])).toBe(10);
  expect(exportGridValue({text:"99999999999999999"},columns[1])).toBe("99999999999999999");
  expect(exportGridValue({text:"-0.05"},columns[1])).toBe(-0.05);
});
it("only creates internal navigation links",()=>{
  expect(localGridHref("/invoices/31?delivery=3")).toBe("/invoices/31?delivery=3");
  for(const href of ["//outside.example","/\\outside.example","javascript:alert()","https://outside.example","/\nred"])
    expect(localGridHref(href)).toBeUndefined();
});
