#!/usr/bin/env python3
"""Sicily House local server. Python 3.8+ standard library only."""
import base64, hashlib, hmac, json, os, re, secrets, shutil, sys, threading, time, urllib.request
from contextlib import contextmanager
from urllib.parse import parse_qs, urlsplit
from datetime import date, datetime
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC, DATA = ROOT / "public", ROOT / "data"
UPLOADS, DB = DATA / "uploads", DATA / "db.json"
PORT = int(os.environ.get("PORT", "8000"))
LOCK = threading.RLock()
SESSIONS = {}
MAX_UPLOAD = 4 * 1024 * 1024


class Bad(Exception):
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code


# On Vercel the disk is read-only, so data and photos live in Upstash Redis.
CLOUD = bool(os.environ.get("VERCEL"))
REDIS_URL = os.environ.get("KV_REST_API_URL") or os.environ.get("UPSTASH_REDIS_REST_URL")
REDIS_TOKEN = os.environ.get("KV_REST_API_TOKEN") or os.environ.get("UPSTASH_REDIS_REST_TOKEN")


def redis(*command):
    if not (REDIS_URL and REDIS_TOKEN):
        raise Bad("Database not connected. Add Upstash Redis in Vercel, then redeploy.", 503)
    request = urllib.request.Request(REDIS_URL, json.dumps(command).encode(),
                                     {"Authorization": "Bearer " + REDIS_TOKEN, "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=8) as response:
        return json.load(response)["result"]


def load():
    if CLOUD:
        raw = redis("GET", "sicily:db") or (ROOT / "seed.json").read_text(encoding="utf-8")
    else:
        raw = DB.read_text(encoding="utf-8")
    return json.loads(raw)


def save(db):
    if CLOUD:
        redis("SET", "sicily:db", json.dumps(db, ensure_ascii=False))
        return
    tmp = DB.with_suffix(".tmp")
    tmp.write_text(json.dumps(db, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, DB)


@contextmanager
def locked():
    """One writer at a time, also across several Vercel instances."""
    if not CLOUD:
        with LOCK:
            yield
        return
    mine = secrets.token_hex(8)
    for _ in range(60):
        if redis("SET", "sicily:lock", mine, "NX", "EX", 15):
            break
        time.sleep(0.1)
    else:
        raise Bad("The server is busy. Please try again.", 503)
    try:
        yield
    finally:
        if redis("GET", "sicily:lock") == mine:
            redis("DEL", "sicily:lock")


def put_image(name, raw):
    if CLOUD:
        redis("SET", "sicily:img:" + name, base64.b64encode(raw).decode())
    else:
        (UPLOADS / name).write_bytes(raw)


def get_image(name):
    if CLOUD:
        value = redis("GET", "sicily:img:" + name)
        return base64.b64decode(value) if value else None
    file = UPLOADS / name
    return file.read_bytes() if file.is_file() else None


def delete_image(name):
    if CLOUD:
        redis("DEL", "sicily:img:" + name)
    else:
        (UPLOADS / name).unlink(missing_ok=True)


def new_session():
    token = secrets.token_urlsafe(32)
    if CLOUD:
        redis("SET", "sicily:session:" + token, "1", "EX", 8 * 3600)
    else:
        SESSIONS[token] = time.time() + 8 * 3600
    return token


def has_session(token):
    if not re.fullmatch(r"[\w-]{20,80}", token):
        return False
    if CLOUD:
        return redis("GET", "sicily:session:" + token) is not None
    return SESSIONS.get(token, 0) > time.time()


def end_session(token):
    if CLOUD:
        redis("DEL", "sicily:session:" + token)
    else:
        SESSIONS.pop(token, None)


def init():
    UPLOADS.mkdir(parents=True, exist_ok=True)
    if not DB.exists():
        shutil.copy(ROOT / "seed.json", DB)


def text(value, limit=200, required=False):
    s = str(value if value is not None else "").strip()[:limit]
    if required and not s:
        raise Bad("Please fill in all required fields.")
    return s


def number(value, low, high):
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise Bad("A number is missing or invalid.")
    if not low <= n <= high:
        raise Bad("Number must be between %d and %d." % (low, high))
    return n


def image(value):
    s = str(value or "").strip()
    if s and not (re.fullmatch(r"/uploads/[\w.-]+", s) or re.fullmatch(r"https://[^\s\"'()<>\\]+", s)):
        raise Bad("Images must be uploaded files or https:// links.")
    return s


def email(value):
    s = text(value, 120, True).lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", s):
        raise Bad("Please enter a valid email address.")
    return s


def ident(value):
    s = str(value or "")
    return s if re.fullmatch(r"[a-z0-9-]{1,40}", s) else secrets.token_hex(4)


def clean_room(r):
    photos = [{"url": image(p.get("url")), "caption": text(p.get("caption"), 160)}
              for p in r.get("photos", [])[:30] if p.get("url")]
    return {"id": ident(r.get("id")), "name": text(r.get("name"), 80, True), "tag": text(r.get("tag"), 40),
            "desc": text(r.get("desc"), 600), "size": text(r.get("size"), 20), "stepFree": text(r.get("stepFree"), 40),
            "guests": number(r.get("guests"), 1, 12), "price": number(r.get("price"), 0, 100000),
            "units": number(r.get("units"), 0, 200), "visible": bool(r.get("visible", True)), "photos": photos}


def clean_offer(o):
    return {"id": ident(o.get("id")), "name": text(o.get("name"), 80, True), "tag": text(o.get("tag"), 40),
            "price": text(o.get("price"), 30), "desc": text(o.get("desc"), 600),
            "img": image(o.get("img")), "visible": bool(o.get("visible", True))}


def clean_settings(s, old):
    return {k: (image(s.get(k, v)) if k.endswith("Image") else text(s.get(k, v), 600)) for k, v in old.items()}


def parse_stay(body):
    try:
        start = date.fromisoformat(str(body.get("checkin")))
        end = date.fromisoformat(str(body.get("checkout")))
    except ValueError:
        raise Bad("Please choose valid dates.")
    if start < date.today() or not 1 <= (end - start).days <= 30:
        raise Bad("Check-in must be today or later, for a stay of 1 to 30 nights.")
    return start, end, number(body.get("guests"), 1, 12)


def free_units(db, room, start, end):
    """Rooms left on the busiest night of the stay."""
    busiest = 0
    for night in range(start.toordinal(), end.toordinal()):
        used = sum(1 for b in db["bookings"]
                   if b["roomId"] == room["id"] and b["status"] != "Cancelled"
                   and date.fromisoformat(b["checkin"]).toordinal() <= night < date.fromisoformat(b["checkout"]).toordinal())
        busiest = max(busiest, used)
    return room["units"] - busiest


def uploads_in(obj):
    return set(re.findall(r"/uploads/([\w.-]+)", json.dumps(obj)))


def remove_orphans(before, db):
    for name in before - uploads_in(db):
        delete_image(name)


def hash_password(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 200000).hex()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    cache = "no-cache"

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cache-Control", self.cache)
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)

    def reply(self, obj, code=200, cookie=None):
        raw = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(raw)

    def token(self):
        jar = cookies.SimpleCookie(self.headers.get("Cookie", ""))
        return jar["sid"].value if "sid" in jar else ""

    def is_admin(self):
        return has_session(self.token())

    def limit(self, kind, most):
        """On the public site, allow only `most` tries per visitor in 10 minutes."""
        if not CLOUD:
            return
        who = self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        key = "sicily:rate:%s:%s" % (kind, who)
        count = redis("INCR", key)
        if count == 1:
            redis("EXPIRE", key, 600)
        if count > most:
            raise Bad("Too many tries. Please wait 10 minutes.", 429)

    def raw_body(self, limit):
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= limit:
            raise Bad("The request is empty or too large.", 413)
        return self.rfile.read(length)

    def body(self):
        try:
            data = json.loads(self.raw_body(1024 * 1024))
        except ValueError:
            raise Bad("Invalid data.")
        if not isinstance(data, dict):
            raise Bad("Invalid data.")
        return data

    def process_request(self, method):
        # Only answer to local host names (blocks DNS rebinding).
        if not CLOUD and self.headers.get("Host", "").split(":")[0] not in ("localhost", "127.0.0.1"):
            return self.send_error(403)
        url = urlsplit(self.path)
        route = parse_qs(url.query).get("route")  # set by the rewrites in vercel.json
        path = "/" + route[0] if route else url.path
        try:
            if path.startswith("/api/"):
                # Custom header stops other websites from posting to this server.
                if method != "GET" and self.headers.get("X-App") != "sicily":
                    raise Bad("Forbidden.", 403)
                return self.api(method, path[5:].strip("/").split("/"))
            if method != "GET":
                raise Bad("Not found.", 404)
            if path.startswith("/uploads/"):
                return self.send_upload(path[9:])
            if path.rstrip("/") == "/admin":
                self.path = "/admin.html"
            return super().do_GET()
        except Bad as error:
            self.reply({"error": str(error)}, error.code)
        except Exception as error:
            print("Error:", repr(error), file=sys.stderr)
            self.reply({"error": "Something went wrong on the server."}, 500)

    def do_GET(self):
        self.process_request("GET")

    def do_POST(self):
        self.process_request("POST")

    def do_PUT(self):
        self.process_request("PUT")

    def do_DELETE(self):
        self.process_request("DELETE")

    def send_upload(self, name):
        raw = get_image(name) if re.fullmatch(r"[\w-]+\.(jpg|png|webp)", name) else None
        if raw is None:
            raise Bad("Not found.", 404)
        kind = name.rsplit(".", 1)[1]
        self.cache = "public, max-age=31536000, immutable"
        self.send_response(200)
        self.send_header("Content-Type", "image/" + {"jpg": "jpeg"}.get(kind, kind))
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def api(self, method, parts):
        head = parts[0]
        arg = parts[1] if len(parts) > 1 else None
        if method == "POST" and head in ("login", "book", "requests", "lookup"):
            self.limit(head, 10 if head == "login" else 30)
        with locked():
            db = load()
            # ---------- public ----------
            if method == "GET" and head == "content":
                admin = self.is_admin()
                return self.reply({"settings": db["settings"],
                                   "rooms": [r for r in db["rooms"] if admin or r["visible"]],
                                   "offers": [o for o in db["offers"] if admin or o["visible"]]})
            if method == "GET" and head == "session":
                return self.reply({"loggedIn": self.is_admin(), "setup": not CLOUD and "admin" not in db})
            if method == "POST" and head in ("setup", "login"):
                password = str(self.body().get("password", ""))
                if CLOUD:
                    secret = os.environ.get("ADMIN_PASSWORD", "")
                    if len(secret) < 8:
                        raise Bad("Set ADMIN_PASSWORD (8+ characters) in Vercel, then redeploy.", 503)
                    correct = hmac.compare_digest(password.encode(), secret.encode())
                else:
                    if head == "setup":
                        if "admin" in db:
                            raise Bad("Admin password already exists.", 403)
                        if len(password) < 8:
                            raise Bad("Use at least 8 characters.")
                        salt = secrets.token_hex(16)
                        db["admin"] = {"salt": salt, "hash": hash_password(password, salt)}
                        save(db)
                    admin = db.get("admin")
                    correct = bool(admin) and hmac.compare_digest(hash_password(password, admin["salt"]), admin["hash"])
                if not correct:
                    time.sleep(0.5)
                    raise Bad("Wrong password.", 401)
                secure = "; Secure" if CLOUD else ""
                return self.reply({"ok": True},
                                  cookie="sid=%s; HttpOnly; SameSite=Strict; Path=/%s" % (new_session(), secure))
            if method == "POST" and head == "availability":
                start, end, guests = parse_stay(self.body())
                nights = (end - start).days
                return self.reply({"nights": nights, "rooms": [
                    {"id": r["id"], "name": r["name"], "total": r["price"] * nights}
                    for r in db["rooms"] if r["visible"] and r["guests"] >= guests and free_units(db, r, start, end) > 0]})
            if method == "POST" and head == "book":
                b = self.body()
                start, end, guests = parse_stay(b)
                room = next((r for r in db["rooms"] if r["id"] == b.get("roomId") and r["visible"]), None)
                if not room or room["guests"] < guests or free_units(db, room, start, end) < 1:
                    raise Bad("Sorry, that room is not available for those dates.", 409)
                booking = {"ref": "SH-%d-%s" % (start.year, secrets.token_hex(3).upper()),
                           "name": text(b.get("name"), 80, True), "email": email(b.get("email")),
                           "roomId": room["id"], "room": room["name"], "checkin": start.isoformat(),
                           "checkout": end.isoformat(), "guests": guests, "extras": text(b.get("extras"), 300),
                           "total": room["price"] * (end - start).days, "status": "Confirmed (demo)",
                           "created": datetime.now().isoformat(timespec="seconds")}
                db["bookings"].insert(0, booking)
                db["bookings"] = db["bookings"][:500]
                save(db)
                return self.reply(booking, 201)
            if method == "POST" and head == "lookup":
                b = self.body()
                ref, mail = text(b.get("ref"), 30).upper(), text(b.get("email"), 120).lower()
                found = next((x for x in db["bookings"] if x["ref"] == ref and x["email"] == mail), None)
                if not found:
                    raise Bad("No booking matches that reference and email.", 404)
                return self.reply(found)
            if method == "POST" and head == "requests" and not arg:
                b = self.body()
                db["requests"].insert(0, {"id": secrets.token_hex(4), "type": text(b.get("type"), 40, True),
                                          "name": text(b.get("name"), 80, True), "email": email(b.get("email")),
                                          "details": text(b.get("details"), 1000),
                                          "marketing": bool(b.get("marketing")), "status": "New",
                                          "created": datetime.now().isoformat(timespec="seconds")})
                db["requests"] = db["requests"][:500]
                save(db)
                return self.reply({"ok": True}, 201)

            # ---------- admin only ----------
            if not self.is_admin():
                raise Bad("Please sign in.", 401)
            if method == "POST" and head == "logout":
                end_session(self.token())
                return self.reply({"ok": True})
            if method == "GET" and head in ("bookings", "requests"):
                return self.reply(db[head])
            if method == "POST" and head == "upload":
                raw = self.raw_body(MAX_UPLOAD)
                if raw[:3] == b"\xff\xd8\xff":
                    ext = "jpg"
                elif raw[:8] == b"\x89PNG\r\n\x1a\n":
                    ext = "png"
                elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
                    ext = "webp"
                else:
                    raise Bad("Only JPG, PNG or WebP images are allowed.")
                name = "%s.%s" % (secrets.token_hex(8), ext)
                put_image(name, raw)
                return self.reply({"url": "/uploads/" + name}, 201)
            if method == "PUT" and head == "content" and arg in ("rooms", "offers", "settings"):
                b = self.body()
                before = uploads_in(db)
                if arg == "settings":
                    db[arg] = clean_settings(b.get("value", {}), db[arg])
                else:
                    cleaner = clean_room if arg == "rooms" else clean_offer
                    db[arg] = [cleaner(x) for x in b.get("value", [])][:60]
                save(db)
                remove_orphans(before, db)
                return self.reply(db[arg])
            if method in ("PUT", "DELETE") and head in ("bookings", "requests") and arg:
                key = "ref" if head == "bookings" else "id"
                item = next((x for x in db[head] if x[key] == arg), None)
                if not item:
                    raise Bad("Not found.", 404)
                if method == "DELETE":
                    db[head].remove(item)
                else:
                    item["status"] = text(self.body().get("status"), 30, True)
                save(db)
                return self.reply({"ok": True})
            raise Bad("Not found.", 404)


if __name__ == "__main__":
    init()
    print("Website:     http://localhost:%d" % PORT)
    print("Admin panel: http://localhost:%d/admin" % PORT)
    print("Press Ctrl+C to stop.")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    except OSError:
        sys.exit("Port %d is busy. Try: PORT=8001 python3 server.py" % PORT)
