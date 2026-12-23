import {expect,test} from '@playwright/test';
import postgres from 'postgres';
import {issueSessionToken} from '../../src/lib/auth/credentials';
import {createHash} from 'node:crypto';
const origin='http://127.0.0.1:3100';
const db=postgres('postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',{max:1,prepare:false});
const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
test.afterAll(()=>db.end());
test('opens exact latest delivery, preserves first copy and refresh observations, shows AI draft and rejects held items',async({page,request},info)=>{
 const token=issueSessionToken();const [user]=await db`INSERT INTO mrms_identity.users(username,display_name,password_hash,must_change_password) VALUES('nebula.workspace.fixture','Preview',repeat('x',80),false) RETURNING id`;
 await db`INSERT INTO mrms_identity.user_roles(user_id,role_code) VALUES(${user.id},'super_admin')`;
 await db`INSERT INTO mrms_identity.sessions(user_id,token_digest,expires_at) VALUES(${user.id},${token.digest},now()+interval '1 hour')`;
 const day='2026-12-23';
 async function imp(store:number,ref:string,name:string,code:string,quantity:string,net:string){
  const [i]=await db`INSERT INTO mrms_delivery.imports(store_id,imported_by,original_name,sha256,original_file,mapping,row_count) VALUES(${store},${user.id},${name},${hash(name+store)},decode('504b','hex'),${db.json({nebula:{delivery:ref,supplier:'SUPPLIER DEMO',date:day,dispatch:'DISP-'+ref}})},1) RETURNING id`;
  await db`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values) VALUES(${i.id},2,${ref},${day},'SUPPLIER DEMO',${quantity},${db.json({itemCode:code,barcode:'1234567890',supplierProductCode:'ABC-1',productName:'Sample item',unitOfMeasure:'each',unitCost:'2'})},${db.json({'Item Code':code,'Supp. Code':'ABC-1','Inner EAN':'1234567890','Item Name (Long)':'Sample item','Del Total Unit':quantity,'Total Net Cost':net,'Delivery New Margin':'18'})})`;
  return String(i.id);
 }
 async function evt(id:string,k:string,status:string,at:string){await db`INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at) VALUES(${k.repeat(32)},0,${id},${status},${at})`;}
 const first=await imp(1,'14501','first-copy.xlsx','OLD-ITEM','1','2'), latest=await imp(1,'14501','latest-copy.xlsx','NEW-ITEM','2','4'), closed=await imp(1,'14502','closed-copy.xlsx','CLOSED-ITEM','2','4'),other=await imp(2,'14501','other-store.xlsx','OTHER-ITEM','2','4');
 await evt(first,'a','Open',day+'T09:00:00Z');await evt(latest,'b','Open',day+'T10:00:00Z');await evt(latest,'c','Open',day+'T11:00:00Z');await evt(closed,'d','Closed',day+'T10:00:00Z');await evt(other,'e','Open',day+'T10:00:00Z');
 await db`UPDATE mrms_delivery.imports SET row_count=2 WHERE id=${latest}`;
 await db`INSERT INTO mrms_delivery.observations(import_id,source_row,delivery_ref,business_date,supplier_ref,delivered_quantity,normalised_values,raw_values) VALUES(${latest},3,'14501',${day},'SUPPLIER DEMO','1',${db.json({itemCode:'EXTRA-SCAN',barcode:'9876543210',productName:'Extra demo scan',unitOfMeasure:'each',unitCost:'0'})},${db.json({'Item Code':'EXTRA-SCAN','Inner EAN':'9876543210','Item Name (Long)':'Extra demo scan','Del Total Unit':'1','Total Net Cost':'0'})})`;
 const extracted={supplierName:'SUPPLIER DEMO',supplierId:'SUPPLIER DEMO',invoiceNumber:'DEMO-001',invoiceDate:day,currency:'GBP',netTotal:'6',vatTotal:'0',grossTotal:'6',lines:[{description:'Supplier description',supplierProductCode:null,barcode:'1234567890',quantity:'3',unit:'each',netUnitCost:'2',vatRate:'0',netLineTotal:'6'}]};
 await db`INSERT INTO mrms_invoice.delivery_scans(store_id,import_id,source_row,uploaded_by,file_name,file_sha256,mime_type,original_file,status,extracted,document_kind) VALUES(1,${first},2,${user.id},'sample-invoice.pdf',${hash('sample-invoice')},'application/pdf',decode('255044462d','hex'),'review',${db.json(extracted)},'invoice')`;
 await page.context().addCookies([{name:'mrms-local-session',value:token.token,url:origin}]);await page.setViewportSize({width:1440,height:900});
 expect((await page.goto('/bookkeeping?store=1&day='+day))?.status()).toBe(200);
 const grid=page.getByRole('grid',{name:'Open deliveries'});await expect(grid.getByRole('gridcell',{name:'14501',exact:true})).toHaveCount(1);await expect(grid.getByRole('gridcell',{name:'14502',exact:true})).toHaveCount(0);
 await page.screenshot({path:info.outputPath('open-delivery-grid.png')});
 await grid.getByRole('gridcell',{name:'SUPPLIER DEMO',exact:true}).click();await expect(page).toHaveURL(new RegExp('/deliveries/'+latest+'$'));await expect(page.getByRole('grid',{name:'Scanned Delivery'}).getByRole('gridcell',{name:'NEW-ITEM',exact:true})).toBeVisible();await expect(page.getByRole('gridcell',{name:'OLD-ITEM',exact:true})).toHaveCount(0);
 await expect(page.getByText('£4.00',{exact:true})).toBeVisible();await expect(page.getByText('£6.00',{exact:true})).toBeVisible();await expect(page.getByText('£2.00',{exact:true})).toBeVisible();await expect(page.getByText('Review required',{exact:true})).toBeVisible();
 await page.screenshot({path:info.outputPath('scanned-delivery.png')});
 await page.getByRole('navigation',{name:'Delivery workspace sections'}).getByRole('link',{name:'Documents',exact:true}).click();
 const versions=page.getByRole('grid',{name:'Original delivery copies'});await expect(versions.getByRole('gridcell',{name:'1st Copy',exact:true})).toHaveCount(1);await expect(versions.getByRole('link',{name:'first-copy.xlsx',exact:true})).toHaveAttribute('href','/api/delivery-imports/'+first);await expect(versions.getByRole('link',{name:'latest-copy.xlsx',exact:true})).toHaveCount(2);
 await expect(page.getByRole('grid',{name:'Attached invoice PDFs and images'}).getByRole('link',{name:'sample-invoice.pdf',exact:true})).toBeVisible();await page.screenshot({path:info.outputPath('documents-first-copy.png')});
 await page.getByRole('navigation',{name:'Delivery workspace sections'}).getByRole('link',{name:'Discrepancies',exact:true}).click();const comparison=page.getByRole('grid',{name:'Invoice quantity and identity checks'});await expect(comparison.getByRole('gridcell',{name:'NEW-ITEM',exact:true})).toBeVisible();await page.getByLabel('Verified units, currency and net price basis').check();await page.getByRole('button',{name:'Compare numeric values'}).click();await expect(comparison.getByText('Reported quantity differs',{exact:false})).toBeVisible();await page.screenshot({path:info.outputPath('draft-comparison.png')});const download=page.waitForEvent('download');await page.getByRole('button',{name:'Save image'}).click();expect((await download).suggestedFilename()).toBe('MRMS-review.png');
 await expect(page.getByRole('grid',{name:'Scanned rows without a unique invoice match'}).getByRole('gridcell',{name:'EXTRA-SCAN',exact:true})).toBeVisible();
 await page.getByRole('navigation',{name:'Delivery workspace sections'}).getByRole('link',{name:'Description Issues',exact:true}).click();
 await expect(page.getByRole('grid',{name:'Invoice description checks'}).getByText('Descriptions differ',{exact:true})).toBeVisible();
 await page.getByRole('navigation',{name:'Delivery workspace sections'}).getByRole('link',{name:'Supplier Code Issues',exact:true}).click();
 await expect(page.getByRole('grid',{name:'Invoice supplier code checks'}).getByText('Supplier code missing',{exact:true})).toBeVisible();
 // Exercise the actual UI and exact request contract, while simulating the offline external worker response.
 let queued=false, imported=false;
 await page.route('**/api/delivery-imports/nebula**',async route=>{const req=route.request();if(req.method()==='POST'){const body=req.postDataJSON();if(body.action==='start'){expect(body.deliveryIds).toEqual(['14501']);expect(body.stores).toEqual(['HNS']);queued=true;await route.fulfill({json:{id:'a'.repeat(32)}});}else{expect(body.action).toBe('import');expect(body.index).toBe(1);imported=true;await route.fulfill({json:{deliveryUrl:'/deliveries/'+latest}})}}else await route.fulfill({json:{status:'completed',rows:[{index:1,store:'HNS',delivery:'14501',lifecycle:'Open',status:'DOWNLOADED',available:true,observedAt:day+'T12:00:00Z'}]}})});
 await page.getByRole('button',{name:'Refresh / Recheck'}).click();await expect(page).toHaveURL(new RegExp('refreshed=1'));expect(queued&&imported).toBeTruthy();
 // The other store is never included in the selected store grid. A later closed transition hides the delivery.
 await evt(latest,'f','Closed',day+'T13:00:00Z');await page.goto('/bookkeeping?store=1&day='+day);await expect(page.getByRole('grid',{name:'Open deliveries'}).getByRole('gridcell',{name:'14501',exact:true})).toHaveCount(0);
});
