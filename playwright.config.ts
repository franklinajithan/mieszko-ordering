import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';
const enforced = process.env.MRMS_TEST_ENFORCE === "1";
const tls = process.env.MRMS_TEST_HTTPS === "1";
const automation = process.env.MRMS_TEST_AUTOMATION === "1";
const databaseName = automation ? "mieszko_mrms_v2" : "postgres";
export default defineConfig({
  testDir:'./tests/e2e',fullyParallel:false,workers:1,timeout:90000,
  expect:{timeout:15000},retries:0,
  reporter:[['list'],['json',{outputFile:'test-results/system-results.json'}]],
  use:{baseURL:'http://127.0.0.1:3100',headless:true,actionTimeout:15000,launchOptions:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined,trace:'retain-on-failure',screenshot:'only-on-failure'},
  webServer:[
    {command:'node tests/support/test-database.mjs',port:55432,reuseExistingServer:false,timeout:60000},
    {command:'npm run start -- --hostname 127.0.0.1 --port 3100',port:3100,reuseExistingServer:false,timeout:90000,
      env:{MRMS_AUTH_ENFORCE:enforced?'1':'0',DATABASE_URL:`postgresql://postgres:postgres@127.0.0.1:55432/${databaseName}?sslmode=disable`,MRMS_IMPORT_AUTOMATION_ENABLED:automation?"1":"0",MRMS_REPORT_AUTOMATION_ENABLED:automation?"1":"0",MRMS_PROMOTION_AUTOMATION_ENABLED:automation?"1":"0",DATABASE_POOL_SIZE:'1',PORT:'3100',APP_URL:'http://127.0.0.1:3100',MRMS_AUTH_ORIGIN:tls?'https://127.0.0.1:3444':'http://127.0.0.1:3100',MRMS_AUTH_ALLOW_LOCAL_HTTP:tls?'0':'1',MRMS_DELIVERY_IMPORT_ENABLED:'1',MRMS_INVOICES_ENABLED:'1',MRMS_AUTH_AUDIT_KEY:process.env.MRMS_TEST_AUDIT_KEY??randomBytes(32).toString('hex')}},
    ...(tls ? [{ command:'node tests/support/test-https.mjs', port:3444, reuseExistingServer:false, timeout:60000 }] : []),
  ],
});
