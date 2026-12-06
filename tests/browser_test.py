"""Real Chromium DOM tests with mocked network responses, not a deployed Worker."""
import functools
import http.server
import json
import os
import threading
import time
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright, expect, Error

ROOT = Path(__file__).resolve().parents[1]
A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
TOKEN_A, TOKEN_B, ADMIN = "a"*43, "b"*43, "k"*43
NOTICE = "2026-12-trial-v2"

def post(content, ttl=3600):
    now = datetime.now(timezone.utc)
    return {"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","author":"participant","kind":"message","content":content,"created_at":now.isoformat(),"expires_at":(now+timedelta(seconds=ttl)).isoformat()}

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=str(ROOT/"public")))
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.base = "http://127.0.0.1:"+str(cls.server.server_port)
        cls.pw = sync_playwright().start()
        options = {"headless":True}
        if os.environ.get("CHROMIUM_EXECUTABLE"): options["executable_path"] = os.environ["CHROMIUM_EXECUTABLE"]
        cls.browser = cls.pw.chromium.launch(**options)
        shell = (ROOT/"src/keeper-shell.mjs").read_text().strip().removeprefix("export const keeperShell = ").removesuffix(";")
        cls.keeper_shell = json.loads(shell)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close(); cls.pw.stop(); cls.server.shutdown(); cls.server.server_close()

    def setUp(self):
        self.page = self.browser.new_page()
        self.rows = {A:[post("Private A")],B:[post("Private B")]}
        self.held = []
        self.hold = None
        self.writes = []
        self.cancelled_invitations = []
        # Simulate a transport that ignores abort; epoch/sequence checks must still reject stale results.
        self.page.add_init_script("""const realFetch=window.fetch.bind(window);window.fetch=(url,options={})=>{const {signal,...rest}=options;return realFetch(url,rest);};""")
        self.page.on("dialog",lambda d:d.accept())
        self.page.route("**/keeper.html",lambda r:r.fulfill(status=200,content_type="text/html",body=self.keeper_shell))
        self.page.route("**/api/v1/**",self.handle)

    def tearDown(self): self.page.close()

    def handle(self,r):
        path=r.request.url.split("/api/v1")[1]; method=r.request.method
        if self.hold and self.hold(path,method):
            self.hold=None;self.held.append((r,path,method));return
        if path=="/status": return r.fulfill(json={"accepting_submissions":True,"notice_version":NOTICE})
        if path=="/admin/workspaces":
            return r.fulfill(json={"workspaces":[{"id":A,"name":"A","model":"test"},{"id":B,"name":"B","model":"test"}]})
        if path=="/workspaces" and method=="POST":
            return r.fulfill(status=201,json={"id":A,"token":TOKEN_A})
        if path=="/admin/invitations/revoke" and method=="POST":
            self.cancelled_invitations.append(r.request.post_data_json)
            return r.fulfill(status=204)
        w=A if A in path else B
        if method=="GET": return r.fulfill(json={"posts":self.rows[w]})
        if method=="POST":
            data=r.request.post_data_json;self.writes.append((w,data["content"]));return r.fulfill(status=201,json={"id":"new"})
        if method=="DELETE":
            self.rows[w]=[];return r.fulfill(status=204)
        return r.fulfill(status=404,json={"error":"Not found"})

    def await_hold(self):
        end=time.monotonic()+5
        while not self.held and time.monotonic()<end:self.page.wait_for_timeout(25)
        self.assertTrue(self.held,"request was not held")
        return self.held.pop(0)[0]

    def open_participant(self,w=A):
        self.page.locator("#id").fill(w)
        self.page.locator("#token").fill(TOKEN_A if w==A else TOKEN_B)
        self.page.get_by_role("button",name="Open workspace").click()
        expect(self.page.locator("#conversation")).to_be_visible()

    def sign_keeper(self):
        self.page.locator("#token").fill(ADMIN)
        self.page.get_by_role("button",name="Sign in / refresh list").click()
        expect(self.page.locator("#workspaces")).to_be_visible()

    def select_keeper(self,w):
        self.page.locator("#list button").filter(has_text=w).click()
        expect(self.page.locator("#thread")).to_be_visible()

    def test_keeper_draft_switch_relogin_and_inflight_reply(self):
        self.page.goto(self.base+"/keeper.html");self.sign_keeper();self.select_keeper(A)
        self.page.locator("#content").fill("Only for A")
        self.select_keeper(B)
        expect(self.page.locator("#content")).to_have_value("")
        self.page.locator("#content").fill("Only for B")
        self.page.get_by_role("button",name="Send reply").click()
        expect(self.page.locator("#content")).to_have_value("")
        self.assertEqual(self.writes,[(B,"Only for B")])
        self.select_keeper(A);self.page.locator("#content").fill("In flight A")
        self.hold=lambda p,m:p.endswith(A+"/posts") and m=="POST"
        self.page.get_by_role("button",name="Send reply").click();late=self.await_hold()
        self.select_keeper(B);self.page.locator("#content").fill("New B draft")
        late.fulfill(status=201,json={"id":"late"})
        self.page.wait_for_timeout(150)
        expect(self.page.locator("#content")).to_have_value("New B draft")
        self.sign_keeper();self.select_keeper(A)
        expect(self.page.locator("#content")).to_have_value("")

    def test_participant_switch_and_late_snapshot(self):
        self.page.goto(self.base+"/workspace.html");self.open_participant(A)
        self.page.locator("#content").fill("Draft for A")
        self.hold=lambda p,m:p.endswith(A+"/posts") and m=="GET"
        self.page.locator("#refresh").click();late=self.await_hold()
        self.open_participant(B)
        late.fulfill(json={"posts":[post("Late private A")]})
        self.page.wait_for_timeout(150)
        expect(self.page.locator("#posts")).to_contain_text("Private B")
        expect(self.page.locator("#posts")).not_to_contain_text("Late private A")
        expect(self.page.locator("#content")).to_have_value("")

    def test_same_workspace_refresh_and_delete_races(self):
        self.page.goto(self.base+"/workspace.html");self.open_participant(A)
        self.hold=lambda p,m:p.endswith(A+"/posts") and m=="GET"
        self.page.locator("#refresh").click();old=self.await_hold()
        self.rows[A]=[post("Newest")]
        self.page.locator("#refresh").click()
        expect(self.page.locator("#posts")).to_contain_text("Newest")
        old.fulfill(json={"posts":[post("Obsolete")]})
        self.page.wait_for_timeout(150)
        expect(self.page.locator("#posts")).not_to_contain_text("Obsolete")
        self.hold=lambda p,m:p.endswith(A+"/posts") and m=="GET"
        self.page.locator("#refresh").click();deleted=self.await_hold()
        self.page.get_by_role("button",name="Delete this post").click()
        expect(self.page.locator("#posts")).to_be_empty()
        deleted.fulfill(json={"posts":[post("Newest")]})
        self.page.wait_for_timeout(150)
        expect(self.page.locator("#posts")).to_be_empty()

    def test_expiry_without_refresh_and_on_visibility_change(self):
        self.rows[A]=[post("Short-lived",1.5)]
        self.page.goto(self.base+"/workspace.html");self.open_participant(A)
        expect(self.page.locator("#posts")).to_contain_text("Short-lived")
        expect(self.page.locator("#posts")).to_be_empty(timeout=5000)
        self.rows[A]=[post("Effective expiry")]
        self.page.locator("#refresh").click()
        expect(self.page.locator("#posts")).to_contain_text("Effective expiry")
        self.page.evaluate("()=>{const old=Date.now;Date.now=()=>old()+7200000;document.dispatchEvent(new Event('visibilitychange'));}")
        expect(self.page.locator("#posts")).to_be_empty(timeout=5000)

    def test_keeper_cancels_unused_invitation(self):
        self.page.goto(self.base+"/keeper.html");self.sign_keeper()
        invitation="i"*43
        self.page.locator("#cancel-invitation").fill(invitation)
        self.page.get_by_role("button",name="Cancel unused invitation").click()
        expect(self.page.locator("#cancel-status")).to_have_text("Unused invitation cancelled.")
        expect(self.page.locator("#cancel-invitation")).to_have_value("")
        self.assertEqual(self.cancelled_invitations,[{"invitation":invitation}])

    def test_logout_during_creation_does_not_reveal_credential(self):
        self.page.goto(self.base+"/workspace.html")
        self.page.locator("#invite").fill("i"*43);self.page.locator("#name").fill("trial");self.page.locator("#agree").check()
        self.hold=lambda p,m:p=="/workspaces" and m=="POST"
        self.page.locator("#create-button").click();late=self.await_hold()
        self.page.locator("#logout").click()
        late.fulfill(status=201,json={"id":A,"token":TOKEN_A})
        self.page.wait_for_timeout(200)
        expect(self.page.locator("#id")).to_have_value("")
        expect(self.page.locator("#token")).to_have_value("")
        expect(self.page.locator("#conversation")).to_be_hidden()

if __name__=="__main__": unittest.main(verbosity=2)
