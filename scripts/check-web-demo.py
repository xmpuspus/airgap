"""Uses the browser demo like a visitor: ask, go offline, reload, and paste a FAQ.

Usage: python scripts/check-web-demo.py [--shots DIR] [--url URL]
Without --url it serves the web folder. Build it first: npm run web:build
"""

import argparse
import functools
import http.server
import json
import pathlib
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FAQ = """# Returns
Return an item within 30 days with the receipt.

# Delivery
Delivery takes 2 days and costs $5.
"""


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def ask(page, text):
    before = page.locator(".message.bot").count()
    page.locator("#question").fill(text)
    page.keyboard.press("Enter")
    expect(page.locator(".message.bot")).to_have_count(before + 1)
    return page.locator(".message.bot").last


def check_size(browser, base, width, height, shots):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors, outside = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on(
        "request",
        lambda r: None if r.url.startswith((base, "data:")) else outside.append(r.url),
    )

    def shot(name):
        if shots:
            page.screenshot(path=str(shots / f"demo-{width}-{name}.png"), full_page=True)

    page.goto(f"{base}/demo.html", wait_until="networkidle")
    expect(page.locator("#bot-name")).to_have_text("Alice")
    assert page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1
    shot("start")

    expect(ask(page, "cheapest plan")).to_contain_text("PHP 50")
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")

    context.set_offline(True)
    expect(page.locator("#connection")).to_have_text("Offline, still answering")
    expect(ask(page, "What are your roaming rates in Japan?")).to_contain_text("Zone B")
    shot("offline-answer")
    expect(ask(page, "what is the fee to change my plan")).not_to_contain_text("say yes")
    expect(page.locator("#outbox-panel")).to_be_hidden()

    expect(ask(page, "change my plan to 999")).to_contain_text("only if you say yes")
    expect(page.locator("#outbox-panel")).to_be_hidden()
    page.get_by_role("button", name="Yes, send it").click()
    expect(page.locator("#outbox li em")).to_have_text("Waiting")
    shot("outbox")

    page.reload(wait_until="load")
    expect(page.locator("#bot-name")).to_have_text("Alice")
    expect(ask(page, "How do I check my balance?")).to_contain_text("*123#")

    page.locator("#own-text").fill(FAQ)
    page.get_by_role("button", name="Use this text").click()
    expect(page.locator("#own-status")).to_contain_text("2 topics")
    expect(ask(page, "how long do I have to return something")).to_contain_text("30 days")
    shot("own-text")

    context.set_offline(False)
    expect(page.locator("#connection")).to_have_text("Online")

    # A request that waited offline goes out when the connection is back.
    page.locator("#template").select_option("banking")
    expect(page.locator("body[data-template='banking'] .message.bot")).to_have_count(1)
    context.set_offline(True)
    ask(page, "I lost my card")
    page.get_by_role("button", name="Yes, send it").click()
    expect(page.locator("#outbox li em")).to_have_text("Waiting")
    # An open question comes again after that, so "ok" to the reply cannot answer it.
    ask(page, "I lost my card")
    context.set_offline(False)
    expect(page.locator("#outbox li em")).to_have_text("Sent")
    expect(page.locator(".message.bot").nth(-2)).to_contain_text("Back online")
    question = page.locator(".message.bot").last
    expect(question).to_contain_text("Do you want me to send")
    expect(question).to_contain_text("I lost my card")
    expect(page.get_by_role("button", name="Yes, send it")).to_have_count(1)

    # It also goes out when the visitor looks at another company by then.
    context.set_offline(True)
    expect(page.locator("#connection")).to_have_text("Offline, still answering")
    ask(page, "I lost my card")
    page.get_by_role("button", name="Yes, send it").click()
    expect(page.locator("#outbox li em")).to_have_text(["Sent", "Waiting"])
    page.locator("#template").select_option("telco")
    expect(page.locator("body[data-template='telco'] .message.bot")).to_have_count(1)
    context.set_offline(False)
    expect(page.locator("#connection")).to_have_text("Online")
    page.locator("#template").select_option("banking")
    expect(page.locator("#outbox li em")).to_have_text(["Sent", "Sent"])

    options = page.locator("#template option:not(#own-option)").all()
    names = [option.get_attribute("value") for option in options]
    for name in names[::-1]:
        page.locator("#template").select_option(name)
        expect(page.locator(f"body[data-template='{name}'] .message.bot")).to_have_count(1)
        first = page.locator("#replies button").first
        before = page.locator(".message.bot").count()
        first.click()
        expect(page.locator(".message.bot")).to_have_count(before + 1)
        assert page.locator(".message.bot").last.inner_text().strip(), name
        # A question about another topic shows the reply with the contact details.
        reply = ask(page, "zzxq vvkw")
        expect(reply).not_to_contain_text("{{")
        config = json.loads((ROOT / "examples" / name / "airgap.config.json").read_text())
        if "{{website}}" in config["prompts"].get("fallback", ""):
            expect(reply).to_contain_text(config["brand"]["website"])
        if name == "government-services":
            # The note counts only the records that can give an answer.
            records = [
                record
                for file in (ROOT / "examples" / name / "knowledge").glob("*.json")
                for record in json.loads(file.read_text())
            ]
            usable = sum(bool(record["metadata"].get("publicEvidence")) for record in records)
            assert usable < len(records)
            expect(page.locator("#chat-note")).to_contain_text(f"come from {usable} documents")

    offline_noise = [e for e in errors if "ERR_INTERNET_DISCONNECTED" not in e]
    assert not offline_noise, offline_noise
    assert not outside, f"The demo contacted another site: {outside}"
    context.close()
    return {"width": width, "templates": len(names)}


def check_home_link(browser, base):
    """The template list on the home page opens the demo of the chosen company."""
    page = browser.new_page()
    page.goto(f"{base}/index.html", wait_until="networkidle")
    page.locator("#vertical").select_option("banking")
    link = page.locator("#try-template")
    expect(link).to_have_attribute("href", "demo.html?template=banking")
    link.click()
    expect(page.locator("body[data-template='banking'] .message.bot")).to_have_count(1)
    page.close()


def check_lab_date(browser, base):
    """The lab says which date it uses for its answers."""
    page = browser.new_page()
    page.goto(f"{base}/lab.html", wait_until="networkidle")
    note = page.locator("#records-date")
    expect(note).to_contain_text("the day of the last review")
    page.locator("#use-today").check()
    expect(note).to_contain_text("Answering as of today")
    page.locator("#use-today").uncheck()
    expect(note).to_contain_text("the day of the last review")
    page.close()


def check_fast_switching(browser, base):
    """A late answer or a late file must not change the chat that is on the page."""
    # The service worker would answer before the page route can hold a file.
    context = browser.new_context(service_workers="block")
    page = context.new_page()
    held = []
    page.route("**/dist/banking.js", held.append)
    page.goto(f"{base}/demo.html", wait_until="networkidle")
    expect(page.locator("#bot-name")).to_have_text("Alice")

    def hold_banking():
        with page.expect_request("**/dist/banking.js"):
            page.locator("#template").select_option("banking")
        page.wait_for_timeout(100)

    # A file that fails late does not change the note of the company on the page.
    hold_banking()
    page.locator("#own-text").fill(FAQ)
    page.get_by_role("button", name="Use this text").click()
    expect(page.locator("#own-status")).to_contain_text("2 topics")
    held.pop().abort()
    page.wait_for_timeout(300)
    expect(page.locator("#chat-note")).to_contain_text("Answers come from")
    expect(page.locator("#own-status")).to_contain_text("2 topics")

    # "Your own text" without text is a choice too, so the late file does not win.
    hold_banking()
    page.locator("#own-text").fill("")
    page.locator("#template").select_option("your-text")
    expect(page.locator("#own-status")).to_have_text("Paste some text first.")
    held.pop().abort()
    page.wait_for_timeout(300)
    expect(page.locator("#chat-note")).to_contain_text("Answers come from")
    expect(page.locator("#own-status")).to_have_text("Paste some text first.")

    hold_banking()
    page.locator("#template").select_option("telco")
    with page.expect_response("**/dist/banking.js"):
        held[0].continue_()
    page.wait_for_timeout(300)
    expect(page.locator("#bot-name")).to_have_text("Alice")
    expect(ask(page, "cheapest plan")).to_contain_text("PHP 50")

    page.locator("#template").select_option("airline")
    expect(page.locator("body[data-template='airline'] .message.bot")).to_have_count(1)
    # window.airgap is the engine that loaded last.
    page.evaluate(
        """() => {
          const {ask} = window.airgap;
          window.airgap.ask = async text => {
            const answer = await ask(text);
            await new Promise(done => setTimeout(done, 400));
            return answer;
          };
        }"""
    )
    page.locator("#question").fill("What is the baggage allowance?")
    page.keyboard.press("Enter")
    page.locator("#template").select_option("telco")
    page.locator("#template").select_option("airline")
    page.wait_for_timeout(700)
    expect(page.locator(".message")).to_have_count(1)
    context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--shots", type=pathlib.Path)
    parser.add_argument("--url")
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    server = None
    base = args.url and args.url.rstrip("/")
    if not base:
        handler = functools.partial(QuietHandler, directory=str(ROOT / "web"))
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        sizes = [
            check_size(browser, base, width, height, args.shots)
            for width, height in [(1440, 900), (375, 812)]
        ]
        check_fast_switching(browser, base)
        check_home_link(browser, base)
        check_lab_date(browser, base)
        browser.close()
    if server:
        server.shutdown()
    print(json.dumps({"passed": True, "sizes": sizes}))


if __name__ == "__main__":
    main()
