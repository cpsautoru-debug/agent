"""Local interactive diagnostic. No Telegram, no persistence, no third-party packages."""
import getpass
import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.error
import urllib.request

URL = "https://autosklad63-office-staging.pages.dev/api/jarvis/overview"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def main():
    secret = getpass.getpass("JARVIS overview secret: ")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", secret):
        raise SystemExit("Invalid credential format.")
    stamp = str(time.time_ns() // 1_000_000)
    nonce = secrets.token_hex(16)
    message = "\n".join(("GET", URL, stamp, nonce)).encode("utf-8")
    signature = hmac.new(secret.encode("ascii"), message, hashlib.sha256).hexdigest()
    req = urllib.request.Request(URL, method="GET", headers={
        "X-Jarvis-Time": stamp, "X-Jarvis-Nonce": nonce,
        "X-Jarvis-Signature": signature, "Accept": "application/json",
    })
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(req, timeout=25) as response:
            raw = response.read(65537)
            if len(raw) > 65536:
                raise SystemExit("Response exceeds limit.")
            data = json.loads(raw)
    except urllib.error.HTTPError as exc:
        raise SystemExit(f"HTTP {exc.code}; no response body printed.") from None
    except (OSError, ValueError):
        raise SystemExit("Network or response error.") from None
    if (not isinstance(data, dict) or data.get("code") != "jarvis_overview_readiness"
            or data.get("schemaVersion") != 1 or data.get("readOnly") is not True
            or data.get("changedBusinessRecords") != 0):
        raise SystemExit("Unexpected API contract.")
    print(json.dumps(data, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
