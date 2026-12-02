import os,re,time
LOGIN_CODE=os.environ.get("NEBULA_LOGIN_CODE","")
STORES={}
def find_frame(page,selector):
    for f in page.frames:
        try:
            if f.locator(selector).first.is_visible(): return f
        except Exception: pass
def wait_frame(page,selector,timeout=40):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        f=find_frame(page,selector)
        if f:return f
        page.wait_for_timeout(350)
    raise RuntimeError("Element not ready: "+selector)
def login(page,url):
    for _ in range(15):
        try:
            page.goto(url,wait_until="commit",timeout=25000)
            if "layout.aspx" in page.url.lower():return
            field=page.locator("#Barcode").first
            field.fill(LOGIN_CODE,timeout=6500)
            button=page.locator("#btnLoginByBarcode").first
            if button.is_visible():button.click()
            else:field.press("Enter")
            page.wait_for_url(re.compile("layout.aspx",re.I),timeout=12000)
            return
        except Exception:page.wait_for_timeout(1200)
    raise RuntimeError("Login failed")
def open_promotion(page):
    if find_frame(page,"#selectBarcode"):return
    menu=page.locator("text=MAINTENANCE").first
    menu.hover(timeout=7000)
    option=page.get_by_text(re.compile(r"^\s*PROMOTION\s*\(DEAL\)\s*$",re.I))
    for attempt in range(2):
        for candidate in option.all():
            if candidate.is_visible():
                candidate.click()
                wait_frame(page,"#selectBarcode")
                return
        menu.click()
    raise RuntimeError("Promotion menu not found")
def visible_rows(frame):
    for selector in ("#left-panel","#divLeftContent","#divLeftPanel"):
        rows=[]
        for row in frame.locator(selector).first.locator("tr:visible").all():
            cells=row.locator("td")
            if cells.count()>=3 and cells.first.inner_text().strip().isdigit():rows.append(row)
        if rows:return rows
    return []
def extract_deals(page,code,search_timeout,delay,*,include_id=False):
    # Require a different result signature after submitting the barcode.
    f=wait_frame(page,"#selectBarcode")
    f.locator("#selectBarcode").first.fill(code)
    old=tuple(r.inner_text() for r in visible_rows(f))
    button=f.get_by_text("Search",exact=True)
    for b in button.all():
        if b.is_visible():b.click();break
    else:raise RuntimeError("Search not found")
    end=time.monotonic()+search_timeout
    saw_empty = False
    while time.monotonic()<end:
        page.wait_for_timeout(1000)
        f=wait_frame(page,"#selectBarcode",5)
        rows=visible_rows(f)
        sig=tuple(r.inner_text() for r in rows)
        if sig and sig!=old:break
        if not sig and any(re.search(r"no\s+record\s*\(s\)\s*found",x.inner_text(),re.I) for x in f.locator("#left-panel,#divLeftContent,#divLeftPanel").all()):
            saw_empty = True
    else:
        if saw_empty:
            return []  # Provisional only; the worker records this as unverified.
        raise RuntimeError("Search result not verified")
    result=[]
    for i in range(len(sig)):
        current=visible_rows(f)
        if tuple(r.inner_text() for r in current)!=sig:
            raise RuntimeError("Search results changed during detail extraction")
        if include_id and f.locator("#selectBarcode").first.input_value()!=code:
            raise RuntimeError("Search barcode could not be confirmed")
        row=current[i]
        parts=row.inner_text().splitlines()
        row.click()
        page.wait_for_timeout(max(1400,int(delay*600)))
        f=wait_frame(page,"#selectBarcode")
        offer=f.locator("#lblPoName").first.inner_text().strip()
        setting=f.locator("#lblPromStatusText").first.inner_text().strip()
        if not offer or not setting:raise RuntimeError("Incomplete deal")
        deal=(parts[1] if len(parts)>1 else offer,offer,setting)
        if include_id:
            key=parts[0].strip() if parts else ''
            if not key.isdigit() or any(d[0]==key for d in result):
                raise RuntimeError("Deal identity not verified")
            deal=(key,*deal)
        result.append(deal)
    return result
