import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
export const runtime = 'nodejs';
async function init(){
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_batches (id text PRIMARY KEY, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_records (id text PRIMARY KEY, barcode text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_image_library (barcode text PRIMARY KEY, filename text NOT NULL,image text NOT NULL,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now())`);
 await db.execute(sql`CREATE TABLE IF NOT EXISTS promotion_poster_catalog (barcode text PRIMARY KEY, payload jsonb NOT NULL)`);
}
export async function GET(req: NextRequest){
 await init();
 const b=req.nextUrl.searchParams.get('barcode');
 if(!b) {
 const batch=req.nextUrl.searchParams.get('batch');
 if(batch){const found=await db.execute(sql`SELECT * FROM promotion_poster_batches WHERE id=${batch}`);if(found[0])return NextResponse.json(found[0]);const old=await db.execute(sql`SELECT id,jsonb_build_array(payload) AS payload,created_at,created_at AS updated_at FROM promotion_poster_records WHERE id=${batch}`);return old[0]?NextResponse.json(old[0]):NextResponse.json({error:'Batch not found'},{status:404});}
 return NextResponse.json(await db.execute(sql`SELECT id,created_at,updated_at,jsonb_array_length(payload) AS count FROM promotion_poster_batches UNION ALL SELECT id,created_at,created_at AS updated_at,1 AS count FROM promotion_poster_records WHERE NOT EXISTS (SELECT 1 FROM promotion_poster_batches b WHERE b.id=promotion_poster_records.id) ORDER BY updated_at DESC LIMIT 200`));
 }
 const code=b.trim();
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(code)) return NextResponse.json({error:'Invalid barcode or ItemCode'},{status:400});
 const matches=await db.execute(sql`
 SELECT DISTINCT p.id AS product_id,p.name,s.store_product_code AS item_code
 FROM store_products s JOIN products p ON p.id=s.product_id
 WHERE s.is_active AND p.is_active AND (upper(s.store_product_code)=upper(${code}) OR EXISTS (SELECT 1 FROM product_barcodes x WHERE x.store_product_id=s.id AND x.barcode=${code}))
 ORDER BY p.id,s.store_product_code
 `);
 const ids=[...new Set(matches.map(x=>Number(x.product_id)))];
 if(ids.length>1)return NextResponse.json({error:'Identifier matches multiple products; use a unique barcode'},{status:409});
 if(!ids.length){
 if(!/^\d+$/.test(code))return NextResponse.json({error:'ItemCode not found'},{status:404});
 const saved=await db.execute(sql`SELECT payload FROM promotion_poster_catalog WHERE barcode=${code}`);
 const image=await db.execute(sql`SELECT image FROM promotion_image_library WHERE barcode=${code}`);
 return NextResponse.json({...((saved[0]?.payload||{}) as Record<string,unknown>),barcode:code,image:image[0]?.image||((saved[0]?.payload||{}) as Record<string,unknown>).image||''});
 }
 const productId=ids[0];
 const aliases=await db.execute(sql`
 SELECT b.barcode,max(b.created_at) AS added FROM product_barcodes b JOIN store_products s ON s.id=b.store_product_id
 WHERE s.product_id=${productId} AND s.is_active GROUP BY b.barcode ORDER BY added DESC,b.barcode
 `);
 const barcodes=aliases.map(x=>String(x.barcode)).filter(x=>/^\d+$/.test(x));
 const barcode=barcodes.includes(code)?code:barcodes[0];
 if(!barcode)return NextResponse.json({error:'Product has no usable barcode'},{status:422});
 const itemCode=String(matches.find(x=>String(x.item_code).toUpperCase()===code.toUpperCase())?.item_code||matches[0].item_code);
 const keys=[...new Set([barcode,itemCode,...barcodes])];
 let image='',imageCode='',details:Record<string,unknown>={};
 for(const key of keys){
 const saved=await db.execute(sql`SELECT payload FROM promotion_poster_catalog WHERE barcode=${key}`);
 const payload=(saved[0]?.payload||{}) as Record<string,unknown>;
 if(!details.brand&&payload.brand)details.brand=payload.brand;
 if(!details.weight&&payload.weight)details.weight=payload.weight;
 const library=await db.execute(sql`SELECT image FROM promotion_image_library WHERE barcode=${key}`);
 if(!image&&(library[0]?.image||payload.image)){image=String(library[0]?.image||payload.image);imageCode=key;}
 }
 return NextResponse.json({...details,name:matches[0].name,barcode,itemCode,productId,image,imageCode,barcodes});
}
export async function POST(req:NextRequest){
 const body=await req.json();
 const rows=body.rows;const id=body.id;
 if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))return NextResponse.json({error:'Invalid batch ID'},{status:400});
 if(!Array.isArray(rows)||rows.length>500) return NextResponse.json({error:'Invalid batch'},{status:400});
 for(const r of rows){
 if(!r||typeof r.barcode!=='string'||!/^\d{1,100}$/.test(r.barcode)||typeof r.name!=='string'||!r.name.trim()||!validPrice(r.price)||!/^\d{4}-\d{2}-\d{2}$/.test(r.start)||(!r.open&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.end)||r.end<r.start))||typeof r.image!=='string'||r.image.length>3000000||(r.image&&!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r.image))) return NextResponse.json({error:'Invalid product, price, dates or image'},{status:400});
 }
 await init();
 await db.transaction(async tx=>{
 await tx.execute(sql`INSERT INTO promotion_poster_batches(id,payload,created_at) VALUES (${id},${JSON.stringify(rows)}::jsonb,COALESCE((SELECT created_at FROM promotion_poster_records WHERE id=${id}),now())) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=now()`);
 for(const r of rows){
 const catalog=JSON.stringify({name:r.name,brand:r.brand,weight:r.weight,image:r.image});

 await tx.execute(sql`INSERT INTO promotion_poster_catalog(barcode,payload) VALUES (${r.barcode},${catalog}::jsonb) ON CONFLICT(barcode) DO UPDATE SET payload=excluded.payload`);
 }
 });
 return NextResponse.json({ok:true,id});
}

function validPrice(v:unknown){const m=String(v).trim().match(/^(?:(\d+)\s+FOR\s+)?£?(\d+(?:\.\d{1,2})?)$/i);return !!m&&(!m[1]||Number(m[1])>0)&&Number(m[2])>0}
