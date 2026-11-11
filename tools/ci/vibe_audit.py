"""Vibe security audit, the pattern checks (11 Nov 2026). Runs the searchable checks of Kedasha Kerr's Vibe Security Audit skill
(.claude/skills/vibe-security-audit, MIT) on every change, in the static gate. The judgement checks (auth on every route,
row security, rate limits, AI cost caps, backups...) are covered by the test suites and recorded in
project-docs/Saaz_VibeSecurityAudit_2026-11-11.md; this script keeps the patterns from coming back.

Every place that matches a pattern on purpose is listed in ALLOW with the reason. A new match anywhere else fails the gate.
  python3 tools/ci/vibe_audit.py              check
  python3 tools/ci/vibe_audit.py --self-test  prove each pattern catches what it should"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SKIP_DIRS = {"docs", "node_modules", ".git", "sbtest", "__pycache__", ".ruff_cache", ".claude", "storage", "srv"}
SKIP_FILES = {"src/scripts/supabase.js", "src/scripts/qrcode.min.js", "tools/ci/vibe_audit.py", "tools/ci/secret_scan.py"}   # vendored, or lists the patterns itself
EXT = {".js", ".mjs", ".ts", ".py", ".sh", ".html", ".json", ".toml", ".yml", ".yaml", ".sql", ".conf"}

CHECKS = {   # id: (skill check, severity /10, pattern)
    "secret-key": ("1 Secrets", 10, r"sk-[a-zA-Z0-9]{20,}|sk_live_[a-zA-Z0-9]+|ghp_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{60,}|AKIA[0-9A-Z]{16}|xox[baprs]-[a-zA-Z0-9-]+|-----BEGIN (RSA |EC |DSA )?PRIVATE KEY-----"),
    "secret-url": ("1 Secrets", 10, r"(postgres|mysql|mongodb|redis)(ql)?://[^/\s:@]+:[^/\s@]+@"),
    "secret-assign": ("1 Secrets", 10, r"""(api[_-]?key|api[_-]?secret|password|passwd|secret|auth[_-]?token)\s*[:=]\s*["'][^"']{8,}["']"""),
    "bearer": ("1 Secrets", 10, r"Bearer\s+[a-zA-Z0-9._-]{20,}"),
    "weak-hash": ("3 Custom auth", 9, r"createHash\s*\(\s*['\"](md5|sha1)['\"]|hashlib\.(md5|sha1)\b|jwt\.sign\s*\("),
    "token-storage": ("3 Custom auth", 9, r"localStorage\.setItem\s*\(.*token"),
    "sql-interp": ("5 Injection", 10, r"(query|execute)\s*\(\s*`[^`]*\$\{|\.raw\s*\(\s*`|execute\s*\(\s*f[\"']|cursor\.execute\s*\([^,)]*\+|execute\s*\(.*\.format\("),
    "eval": ("5 Injection", 10, r"(?<![\w$])eval\s*\(|\bnew Function\s*\(|Function\s*\(\s*['\"]return|dangerouslySetInnerHTML|v-html\s*="),
    "cors-any": ("11 CORS", 8, r"cors\(\s*\)|origin:\s*['\"]\*['\"]|origin:\s*true\b|Access-Control-Allow-Origin['\"]?\s*[,:]\s*['\"]\*"),
    "redirect": ("12 Open redirects", 6, r"redirect\s*\(\s*req\.(query|params|body)|res\.redirect\s*\(\s*req\.|window\.location\s*=\s*.*searchParams|location\.(href|assign|replace)\s*[=(]\s*[^\"'#]*\b(searchParams|get\(\s*['\"](next|redirect|url|returnUrl|goto)['\"])"),
    "debug-log": ("14 Debug statements", 5, r"console\.log\s*\(.*\b(token|password|secret|session|credential)s?\b|\bprint\s*\(.*\b(password|token)\b"),
    "error-leak": ("19 Error leakage", 6, r"res\.(json|send)\s*\(\s*(\{?\s*error:\s*err\b|err\.(message|stack))|stack:\s*err\.stack|traceback\.format_exc"),
    "test-keys": ("30 Environment separation", 7, r"sk_test_|pk_test_|STRIPE_TEST"),
}
ALLOW = {   # (file, check id): reason. Reviewed 11 Nov 2026.
    ("tests/stack/pgrst.conf", "secret-assign"): "the local test stack's own JWT secret; never used live",
    ("tests/stack/fakesb.py", "cors-any"): "the local Supabase stand-in used only by tests; live functions allow only Saaz's own origin",
    ("tests/unit/core.test.mjs", "eval"): "the unit test loads Saaz's own script into a test browser",
    ("tests/unit/guide.test.mjs", "eval"): "the unit test loads Saaz's own script into a test browser",
    ("tests/db_promotions_test.py", "weak-hash"): "recomputes the public draw (md5 of seed and entry, part 23) to prove it fair; not a password",
    ("tools/check_layout.py", "debug-log"): "\"token\" here means a design token (spacing, colour), not a credential",
    ("tests/browser_session_test.py", "token-storage"): "the test plants an expired session to prove Saaz signs the person out",
}
# Values that look like secrets but are the local test stack's own, public on purpose. A line whose only match is one of these
# is not a finding. Anything else that looks like a secret still fails.
TEST_VALUES = {
    "JBSWY3DPEHPK3PXP": "the example authenticator key from the TOTP documentation; tests sign staff in with it on the local stack only",
    "demo1234": "the password of the test accounts the local stack creates",
    "LOCALANON": "the placeholder public key the local stack uses instead of Supabase's anon key",
}
# Computing an authenticator (TOTP) code: HMAC-SHA1 is what RFC 6238 and every authenticator app use. Not password hashing.
TOTP_LINE = re.compile(r"hmac\.new\(.*hashlib\.sha1")

GITIGNORE_NEEDS = [".env", ".env.*", "*.pem", "*.key", "credentials.json", "service-account*.json", "node_modules/", "__pycache__/", ".DS_Store", "*.log"]

def files():
    for p in ROOT.rglob("*"):
        rel = p.relative_to(ROOT).as_posix()
        if p.is_file() and p.suffix in EXT and not (set(p.relative_to(ROOT).parts[:-1]) & SKIP_DIRS) and rel not in SKIP_FILES: yield rel, p

def scan(text, rel):
    out = []
    for cid, (_, sev, pat) in CHECKS.items():
        rx = re.compile(pat, re.I if cid in ("secret-assign", "debug-log") else 0)
        for n, line in enumerate(text.splitlines(), 1):
            m = rx.search(line)
            if not m: continue
            if cid == "weak-hash" and TOTP_LINE.search(line): continue
            if cid == "secret-assign" and all(any(v in mm.group(0) for v in TEST_VALUES) for mm in rx.finditer(line)): continue
            out.append((rel, n, cid, sev, line.strip()[:120]))
    return out

def run():
    found, used = [], set()
    for rel, p in files():
        try: text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError): continue
        for hit in scan(text, rel):
            if (hit[0], hit[2]) in ALLOW: used.add((hit[0], hit[2])); continue
            found.append(hit)
    gi = (ROOT / ".gitignore").read_text().splitlines() if (ROOT / ".gitignore").exists() else []
    missing = [g for g in GITIGNORE_NEEDS if g not in gi]
    stale = sorted(set(ALLOW) - used)
    for rel, n, cid, sev, line in found: print(f"FAIL {CHECKS[cid][0]} ({sev}/10) {rel}:{n}  {line}")
    if missing: print("FAIL 6 Gitignore coverage: add " + ", ".join(missing))
    if stale: print("FAIL allowances that no longer match anything (remove them): " + ", ".join(f"{a}:{b}" for a, b in stale))
    if found or missing or stale: sys.exit(1)
    print(f"Vibe audit patterns: {len(CHECKS)} patterns, {len(used)} reviewed allowances, gitignore covered.")

def self_test():   # the Postgres example below is split in two so the repository's own secret scan does not flag it
    bad = {"secret-key": "k = 'sk-" + "a" * 24 + "'", "secret-url": "u = 'postgres" + "://saaz:hunter2@db'", "secret-assign": "password = 'hunter2hunter2'  # next to: JBSWY3DPEHPK3PXP",
           "bearer": "Authorization: Bearer abcdefghijklmnopqrstuvwxyz", "weak-hash": "h = hashlib.md5(pw)", "token-storage": "localStorage.setItem('token', t)",
           "sql-interp": "db.query(`select * from x where id=${id}`)", "eval": "eval(userInput)", "cors-any": "'Access-Control-Allow-Origin': '*'",
           "redirect": "res.redirect(req.query.next)", "debug-log": "console.log('token', t)", "error-leak": "res.json({ error: err })", "test-keys": "key = 'sk_test_123'"}
    for cid, line in bad.items():
        assert any(h[2] == cid for h in scan(line, "x.js")), f"{cid} missed: {line}"
    good = ["h = hmac.new(k, msg, hashlib.sha1).digest()", "SECRET = 'JBSWY3DPEHPK3PXP'", "print(f'{n} tokens checked')", "S.db.rpc('browse_listings', {})", "el.textContent = name", "const s = await S.db.auth.getSession()", "S.evaluate(x)", "history.replaceState(null, '', location.pathname)"]
    for line in good: assert not scan(line, "x.js"), f"false alarm: {line} -> {scan(line, 'x.js')}"
    print(f"vibe audit self-test: {len(bad)} patterns catch, {len(good)} safe lines pass")

if __name__ == "__main__":
    self_test() if "--self-test" in sys.argv else run()
