import { expect,test } from "@playwright/test";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";
import { todayIso,addDaysIso } from "../../src/utils/order-sheet-form";

test("office sales dashboard separates store periods from automation",async({page,request},info)=>{
  const db=postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable",{max:1,prepare:false});
  const credential=issueSessionToken();
  const today=todayIso(), yesterday=addDaysIso(today,-1);
  try{
    const [actor]=await db`INSERT INTO mrms_identity.users(username,display_name,password_hash,must_change_password)
      VALUES('sales.preview.fixture','Office Preview',repeat('x',80),false) RETURNING id`;
    await db`INSERT INTO mrms_identity.user_roles(user_id,role_code) VALUES(${actor.id},'super_admin')`;
    await db`INSERT INTO mrms_identity.sessions(user_id,token_digest,expires_at)
      VALUES(${actor.id},${credential.digest},now()+interval '20 minutes')`;
    await db`INSERT INTO daily_sales(store_product_id,sales_date,sold_qty)
      SELECT 41,d::date,CASE WHEN d::date >= ${addDaysIso(today,-7)}::date THEN 144 ELSE 120 END
      FROM generate_series(${addDaysIso(today,-34)}::date,${today}::date,interval '1 day') d
      ON CONFLICT(store_product_id,sales_date) DO UPDATE SET sold_qty=excluded.sold_qty`;
    await db`INSERT INTO data_import_runs(store_id,source_type,trigger_type,status,source_start_date,source_end_date,imported_at)
      SELECT 4,'normal_sales','manual','success',d::date,d::date,now()
      FROM generate_series(${addDaysIso(today,-34)}::date,${yesterday}::date,interval '1 day') d`;
    await db`INSERT INTO data_import_runs(store_id,source_type,trigger_type,status,source_start_date,source_end_date,imported_at)
      VALUES(2,'normal_sales','manual','success',${yesterday},${yesterday},now())`;
    await db`INSERT INTO daily_sales(store_product_id,sales_date,sold_qty) VALUES(61,${yesterday},53)
      ON CONFLICT(store_product_id,sales_date) DO UPDATE SET sold_qty=excluded.sold_qty`;
  } finally {await db.end();}
  await page.context().addCookies([{name:"mrms-local-session",value:credential.token,url:"http://127.0.0.1:3100"}]);
  await page.setViewportSize({width:1440,height:1040});
  expect((await page.goto("/"))?.status()).toBe(200);
  const grid=page.getByRole("grid",{name:"Store sales summary"});
  const row=(store:string)=>grid.getByRole("row").filter({has:page.getByRole("gridcell",{name:store,exact:true})});
  await expect(row("Hayes").getByRole("gridcell").nth(3)).toHaveText("1008");
  await expect(row("Hayes").getByRole("gridcell",{name:"20.0",exact:true})).toBeVisible();
  await expect(row("Perivale").getByRole("gridcell").nth(1)).toHaveText("0");
  await expect(row("Perivale").getByRole("gridcell",{name:"1/7 verified",exact:true}).first()).toBeVisible();
  await expect(row("Watford").getByRole("gridcell",{name:"Not verified",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Live data import monitoring"})).toHaveCount(0);
  const nav=page.getByRole("navigation",{name:"Main navigation"});
  const groups=nav.locator('button[aria-controls]');
  expect((await groups.allTextContents()).slice(0,4)).toEqual(["Dashboard & Sales","Bookkeeping","Deliveries","Orders & Stock"]);
  await page.getByRole("button",{name:"Reports & Automation"}).click();
  await expect(nav.getByRole("link",{name:"Office Operations"})).toBeVisible();
  await page.screenshot({path:info.outputPath("MRMS-Store-Sales-Dashboard.png"),animations:"disabled"});
  // The same real dashboard at a short desktop viewport must scroll independently
  // of the desktop column. Capture viewport screenshots, never full-page images
  // which visually misrepresent fixed-position elements.
  await page.setViewportSize({width:1440,height:650});
  const sidebar=page.getByRole("complementary",{name:"Desktop sidebar"});
  const scrollMenu=nav.getByRole("region",{name:"Scrollable navigation links"});
  const search=nav.getByRole("searchbox",{name:"Search navigation"});
  const brand=sidebar.getByRole("link",{name:"Mieszko Retail Management System"});
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect(sidebar).toBeVisible();
  await expect(search).toBeInViewport();
  const sidebarStart=await sidebar.boundingBox();
  expect(sidebarStart).toMatchObject({x:0,y:0,height:650});
  expect(await page.evaluate(()=>document.documentElement.scrollHeight)).toBeGreaterThan(650);
  await page.screenshot({path:info.outputPath("MRMS-Sidebar-Top.png"),animations:"disabled"});
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(100);
  const mainScroll=await page.evaluate(()=>window.scrollY);
  expect(await sidebar.boundingBox()).toEqual(sidebarStart);
  await expect(brand).toBeInViewport();
  await expect(search).toBeInViewport();
  await page.screenshot({path:info.outputPath("MRMS-Sidebar-Page-Scrolled.png"),animations:"disabled"});
  await search.fill("a");
  await expect.poll(()=>scrollMenu.evaluate(element=>element.scrollHeight-element.clientHeight)).toBeGreaterThan(100);
  await scrollMenu.evaluate(element=>{element.scrollTop=element.scrollHeight});
  await expect.poll(()=>scrollMenu.evaluate(element=>element.scrollTop)).toBeGreaterThan(100);
  expect(await page.evaluate(()=>window.scrollY)).toBe(mainScroll);
  await expect(brand).toBeInViewport();
  await expect(search).toBeInViewport();
  expect(await sidebar.boundingBox()).toEqual(sidebarStart);
  await page.screenshot({path:info.outputPath("MRMS-Sidebar-Menu-Scrolled.png"),animations:"disabled"});
  await search.clear();
  // Stress the shell beyond the dashboard's natural content length too.
  const main=page.locator("main");
  await main.evaluate(element=>{element.style.minHeight="3400px"});
  await page.evaluate(()=>window.scrollTo(0,2800));
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(2500);
  expect(await sidebar.boundingBox()).toEqual(sidebarStart);
  await expect(search).toBeInViewport();
  await main.evaluate(element=>{element.style.minHeight=""});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.setViewportSize({width:1440,height:1040});

  await page.getByLabel("Store",{exact:true}).selectOption("4");
  await page.getByRole("button",{name:"Apply",exact:true}).click();
  await page.getByRole("navigation",{name:"Sales periods"}).getByRole("link",{name:"Daily sales",exact:true}).click();
  const daily=page.getByRole("grid",{name:"Daily sales by store"});
  await expect(daily.locator("tbody tr")).toHaveCount(14);
  await expect(daily.getByRole("gridcell",{name:today,exact:true})).toHaveCount(0);
  await expect(daily.getByRole("gridcell",{name:"Watford",exact:true})).toHaveCount(0);
  await page.getByRole("navigation",{name:"Sales periods"}).getByRole("link",{name:"Weekly sales",exact:true}).click();
  await expect(page.getByRole("grid",{name:"Weekly sales by store"}).locator("tbody tr")).toHaveCount(4);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("heading",{name:"Store sales at a glance"})).toBeVisible();
  await expect(page.getByRole("grid",{name:"Weekly sales by store"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:info.outputPath("MRMS-Store-Sales-Mobile.png"),animations:"disabled",fullPage:true});
  await page.goto("/operations");
  await expect(page.getByRole("region",{name:"Live data import monitoring"})).toBeVisible();
  await page.getByRole("link",{name:"Open CRM scheduling settings"}).click();
  await expect(page.getByRole("heading",{name:"CRM Downloads",exact:true})).toBeVisible();
  expect((await request.get("/",{maxRedirects:0})).status()).toBe(303);
});
