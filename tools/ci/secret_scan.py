"""Secret scan: fails if anything that looks like a private key, token or password is in the files about to be shipped.
The Supabase anon key is public by design (it is in every page) and is allowed only when its token says role "anon".
Usage: python3 tools/ci/secret_scan.py [folder]   (default: the repo; skips .git, node_modules and binary files)"""
import base64, json, pathlib, re, sys

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
SKIP_DIRS = {".git", "node_modules", "__pycache__", "sbtest", "storage", "srv"}
TEXT = {".py", ".js", ".mjs", ".ts", ".json", ".html", ".css", ".sql", ".sh", ".md", ".toml", ".yml", ".yaml", ".conf", ".txt", ".env", ""}
# The local test stack's JWT secret: a made-up value used only against the stand-in on 127.0.0.1 (tests/stack/pgrst.conf)
ALLOWED = {"saaz-local-test-secret-saaz-local-test-secret"}
PATTERNS = [
    ("private key", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY")),
    ("Anthropic API key", re.compile(r"sk-ant-[A-Za-z0-9_\-]{20,}")),
    ("Supabase secret key", re.compile(r"sb_secret_[A-Za-z0-9_\-]{10,}")),
    ("Supabase access token", re.compile(r"sbp_[a-f0-9]{30,}")),
    ("GitHub token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}")),
    ("Africa's Talking key", re.compile(r"\batsk_[a-f0-9]{30,}")),
    ("AWS key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Postgres URL with password", re.compile(r"postgres(?:ql)?://[^:\s/'\"]+:(?!\$|\{|<|\*|password|PASSWORD|YOUR)[^@\s'\"]{6,}@")),
    ("JWT secret setting", re.compile(r"jwt[-_]secret\s*[=:]\s*['\"]?([^'\"\s]{16,})", re.I)),
]
JWT = re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")

def jwt_role(tok):
    try:
        p = tok.split(".")[1]; return json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4))).get("role")
    except Exception: return "unreadable"

found = []
for p in ROOT.rglob("*"):
    if not p.is_file() or any(part in SKIP_DIRS for part in p.relative_to(ROOT).parts): continue
    if p.suffix.lower() not in TEXT or p.stat().st_size > 2_000_000: continue
    try: text = p.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError): continue
    rel = p.relative_to(ROOT)
    for name, rx in PATTERNS:
        for m in rx.finditer(text):
            if any(a in m.group(0) for a in ALLOWED): continue
            found.append(f"{rel}:{text.count(chr(10), 0, m.start()) + 1}: {name}")
    for m in JWT.finditer(text):
        role = jwt_role(m.group(0))
        if role != "anon": found.append(f"{rel}:{text.count(chr(10), 0, m.start()) + 1}: signed token with role {role!r} (only the anon key may be committed)")

if found:
    print("Possible secrets (the value is not printed):\n  " + "\n  ".join(found)); sys.exit(1)
print("Secret scan: nothing found.")
