import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
export const runtime = 'nodejs';
async function init(){
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_records (id text PRIMARY KEY, barcode text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_catalog (barcode text PRIMARY KEY, payload jsonb NOT NULL)`);
}
export async function GET(req: NextRequest){
 await init();
 const b=req.nextUrl.searchParams.get('barcode');
 if(!b) return NextResponse.json(await db.execute(sql`SELECT id,payload,created_at FROM promotion_poster_records ORDER BY created_at DESC LIMIT 100`));
 const saved=await db.execute(sql`SELECT payload FROM promotion_poster_catalog WHERE barcode=${b}`);
 if(saved.length) return NextResponse.json(saved[0].payload);
 const matches=await db.execute(sql`SELECT DISTINCT p.name FROM product_barcodes b JOIN store_products s ON s.id=b.store_product_id JOIN products p ON p.id=s.product_id WHERE b.barcode=${b} LIMIT 20`);
 return NextResponse.json({name:matches.length===1?matches[0].name:'',matches:matches.map(x=>x.name)});
}
export async function POST(req:NextRequest){
 const rows=await req.json();
 if(!Array.isArray(rows)||!rows.length||rows.length>100) return NextResponse.json({error:'Invalid batch'},{status:400});
 for(const r of rows){
 if(!r||typeof r.barcode!=='string'||!/^\d{1,100}$/.test(r.barcode)||typeof r.name!=='string'||!r.name.trim()||!validPrice(r.price)||!/^\d{4}-\d{2}-\d{2}$/.test(r.start)||(!r.open&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.end)||r.end<r.start))||typeof r.image!=='string'||r.image.length>3000000||(r.image&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r.image))) return NextResponse.json({error:'Invalid product, price, dates or image'},{status:400});
 }
 await init();
 await db.transaction(async tx=>{
 for(const r of rows){
 const payload=JSON.stringify(r), catalog=JSON.stringify({name:r.name,brand:r.brand,weight:r.weight,image:r.image});
 await tx.execute(sql`INSERT INTO promotion_poster_records(id,barcode,payload) VALUES (${crypto.randomUUID()},${r.barcode},${payload}::jsonb)`);
 await tx.execute(sql`INSERT INTO promotion_poster_catalog(barcode,payload) VALUES (${r.barcode},${catalog}::jsonb) ON CONFLICT(barcode) DO UPDATE SET payload=excluded.payload`);
 }
 });
 return NextResponse.json({ok:true});
}

function validPrice(v:unknown){const m=String(v).trim().match(/^(?:(\d+)\s+FOR\s+)?£?(\d+(?:\.\d{1,2})?)$/i);return !!m&&(!m[1]||Number(m[1])>0)&&Number(m[2])>0}
