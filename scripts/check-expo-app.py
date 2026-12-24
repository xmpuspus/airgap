"""Uses an Expo web build of packages/airgap-core/example/App.tsx like a customer.

Usage: python scripts/check-expo-app.py DIST_FOLDER [--shot FILE]
"""

import argparse
import functools
import http.server
import threading

from playwright.sync_api import expect, sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        # expo-sqlite on the web needs a cross-origin isolated page.
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dist")
    parser.add_argument("--shot")
    args = parser.parse_args()
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=args.dist)
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 390, "height": 700})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{server.server_port}/", wait_until="networkidle")

        def ask(text):
            page.get_by_placeholder("Ask a question").fill(text)
            page.get_by_role("button", name="Ask").click()

        ask("can I get a refund")
        expect(page.get_by_text("within 30 days with the receipt")).to_be_visible()

        context.set_offline(True)
        ask("cancel my order")
        expect(page.get_by_text("only if you say yes")).to_be_visible()
        page.get_by_role("button", name="Yes, send it").click()
        expect(page.get_by_text("Requests that wait: 1")).to_be_visible()
        expect(page.get_by_text("We received")).to_have_count(0)
        if args.shot:
            page.screenshot(path=args.shot)

        # The reply can come only from the app's own send function.
        context.set_offline(False)
        expect(page.get_by_text("Back online. We received: cancel my order")).to_be_visible()
        expect(page.get_by_text("Requests that wait")).to_have_count(0)
        expect(page.get_by_text("**")).to_have_count(0)
        assert not errors, errors
        browser.close()
    server.shutdown()
    print("The Expo app answered, asked first, queued offline and sent the request.")


if __name__ == "__main__":
    main()
