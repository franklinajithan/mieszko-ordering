"""Offline wrapper integration test: no login, browser, or network."""
import csv
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

WRAPPER = pathlib.Path(__file__).with_name("lifecycle_downloader.py")
FAKE = r'''
import pathlib,sys
class Check:
    def __init__(self): self.selected=False
    def evaluate(self,_): return True
    def is_checked(self): return self.selected
    def set_checked(self,value): self.selected=value
class Button:
    def click(self): pass
class Frame:
    def __init__(self): self.checks={n:Check() for n in ("Open","Suspended","Closed","Cancelled","Delete")}
    def get_by_label(self,name): return [self.checks[name]]
class Control:
    def __init__(self,n): self.n=n
    def evaluate(self,_): return "Unknown"
def visible(c): return c
def exact_text(n): return n
def selector_override(*args): return Button()
def near_label(*args): return Button()
def dropdown(*args): raise AssertionError("must use verified wrapper")
def filters_preserved(*args): return True
def progress(*args): pass
def list_controls(frame,settings): return [Control(n) for n in frame.ids]
def row_id(c,settings): return c.n
def click_view_delivery(page,frame,settings,delivery_id,store): pass
def download_detail(page,settings,store,delivery_id,start,end,out,log,dry,suppliers=None):
    log_record(log,store,delivery_id,"DOWNLOADED",supplier="New",delivery_date="2026-12-23",dispatch="X")
def append_log(*args): raise AssertionError("must use combined manifest")
def log_record(log,store,delivery_id="",status="",message="",supplier="",delivery_date="",dispatch="",file=""):
    append_log(log,dict(store=store,supplier=supplier,delivery_date=delivery_date,delivery_no=delivery_id,dispatch_no=dispatch,status=status,file=file,message=message))
def run_store(browser,store,settings,start,end,suppliers,ids,out,log,dry,limit):
    frame=Frame()
    dropdown(frame,settings,"status_control","Status",["Open","Suspended","Closed"])
    selected=[k for k,v in frame.checks.items() if v.selected]
    assert len(selected)==1
    frame.ids={"Open":["42"],"Suspended":["43"],"Closed":["41","44"]}[selected[0]]
    for n in frame.ids:
        click_view_delivery(None,frame,settings,n,store)
        download_detail(None,settings,store,n,start,end,out,log,dry)
    return 0
def main():
    out=pathlib.Path(sys.argv[sys.argv.index("--output")+1]);out.mkdir(exist_ok=True)
    for store in ["WAT","HAY"]:
        run_store(None,store,{},None,None,[],set(),out,out/"delivery_manifest.csv",False,0)
    return 0
'''
class LifecycleTest(unittest.TestCase):
    def test_closed_only_reuse_and_store_identity(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)
            (p/"fake.py").write_text(FAKE)
            (p/"request.json").write_text(json.dumps({"closedByStore":{"WAT":{"41":{"id":"1","supplier":"Saved","date":"2026-12-23","dispatch":"D"},"42":{"id":"2","supplier":"Saved","date":"2026-12-23","dispatch":"D"}}}}))
            subprocess.run([sys.executable,str(WRAPPER),str(p/"fake.py"),"--output",str(p/"Deliveries")],check=True)
            with (p/"Deliveries"/"delivery_manifest.csv").open() as f:
                rows={(r["store"],r["delivery_no"]):r for r in csv.DictReader(f)}
            self.assertEqual(rows["WAT","41"]["status"],"ARCHIVED_CLOSED")
            self.assertEqual(rows["WAT","41"]["lifecycle"],"Closed")
            self.assertEqual(rows["WAT","42"]["status"],"DOWNLOADED")
            self.assertEqual(rows["WAT","42"]["lifecycle"],"Open")
            self.assertEqual(rows["WAT","43"]["lifecycle"],"Suspended")
            self.assertEqual(rows["HAY","41"]["status"],"DOWNLOADED")
            self.assertEqual(rows["HAY","41"]["lifecycle"],"Closed")
if __name__=="__main__": unittest.main()
