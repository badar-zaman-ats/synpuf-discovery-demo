// Shared by the server and the build scripts: Postgres (read-only use), Claude on Bedrock, paths,
// and the package (which Discover run and which database the demo shows).
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const pg = require("pg");

const readJson = (p, dflt = null) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : dflt);
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 1)); };

const ROOT = __dirname;
const REPO = path.join(ROOT, "..");
const REAL = path.join(REPO, "real");
const DOCS = path.join(REAL, "docs");
// The repo's .env holds the RDS connection (DISCOVERY_DB_*), the AWS settings and the package
// settings below; DISCOVERY_ENV points at another file (by default Discovery's own .env).
const PKG_ENV = path.join(REPO, ".env"); // copy .env.example to .env next to app/
const DISCOVERY_ENV = process.env.DISCOVERY_ENV || (fs.existsSync(PKG_ENV) ? PKG_ENV : path.join(REPO, "..", "ascend-discovery", ".env"));
const DENV = readEnv(DISCOVERY_ENV);
// A setting from the environment, else from the .env file.
const setting = (k) => (process.env[k] || DENV[k] || "").trim();

// ---------------------------------------------------------------- the package
// DISCOVER_PACKAGE: a folder or a .zip with ASCEND Discover's output for one database, and
// optionally the data built for this demo (app/data). Unset, it is this repo (the package unzipped
// into the repo root). Any of these works:
//   - a package zip, or the folder it was unzipped into (app/data/ and discover_output/<run>/)
//   - a Discovery checkout (its out/semantica/<run>/ folders), or one run folder itself
// The run folder is the one holding ir/ir.json. A package with several runs takes DISCOVER_RUN (the
// run's folder name), else the newest run. DISCOVER_OUT, a run folder, overrides both.
function unpack(zip) {
  const st = fs.statSync(zip);
  const dir = path.join(REPO, ".packages", `${path.basename(zip, path.extname(zip))}-${st.size}-${Math.floor(st.mtimeMs)}`);
  if (fs.existsSync(path.join(dir, ".unpacked"))) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  // bsdtar (Windows 10+, macOS) reads zip files; else unzip (Linux), else PowerShell's Expand-Archive.
  const tries = [["tar", ["-xf", zip, "-C", dir]], ["unzip", ["-q", "-o", zip, "-d", dir]]];
  if (process.platform === "win32") tries.push(["powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`]]);
  if (!tries.some(([cmd, args]) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0)) throw new Error(`could not unzip ${zip} (tried tar, unzip${process.platform === "win32" ? ", PowerShell" : ""})`);
  fs.writeFileSync(path.join(dir, ".unpacked"), zip);
  return dir;
}
const isRun = (d) => fs.existsSync(path.join(d, "ir", "ir.json"));
function findRuns(root) {
  const runs = [];
  const add = (d) => { if (isRun(d) && !runs.includes(d)) runs.push(d); };
  add(root);
  for (const sub of ["discover_output", path.join("out", "semantica"), "out", "."]) {
    const base = path.join(root, sub);
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) continue;
    for (const e of fs.readdirSync(base, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith(".")) add(path.join(base, e.name));
  }
  return runs;
}
const runTime = (d) => fs.statSync(path.join(d, fs.existsSync(path.join(d, "run_report.json")) ? "run_report.json" : path.join("ir", "ir.json"))).mtimeMs;

const PACKAGE_SETTING = setting("DISCOVER_PACKAGE");
const PACKAGE_ROOT = !PACKAGE_SETTING ? REPO
  : /\.zip$/i.test(PACKAGE_SETTING) ? unpack(path.resolve(PACKAGE_SETTING)) : path.resolve(PACKAGE_SETTING);
if (PACKAGE_SETTING && !fs.existsSync(PACKAGE_ROOT)) throw new Error(`DISCOVER_PACKAGE not found: ${PACKAGE_SETTING}`);
const RUNS = findRuns(PACKAGE_ROOT);
// A sibling Discovery checkout, for development, when the repo itself holds no run.
if (!PACKAGE_SETTING && !RUNS.length) RUNS.push(...findRuns(path.join(REPO, "..", "ascend-discovery")).filter((d) => path.basename(d) === "synpuf_1gb"));
const RUN_NAME = setting("DISCOVER_RUN");
const DISCOVER_OUT = setting("DISCOVER_OUT") ? path.resolve(setting("DISCOVER_OUT"))
  : RUN_NAME ? RUNS.find((d) => path.basename(d) === RUN_NAME) || path.join(PACKAGE_ROOT, "discover_output", RUN_NAME)
  : RUNS.slice().sort((a, b) => runTime(b) - runTime(a))[0] || path.join(PACKAGE_ROOT, "discover_output", "synpuf_1gb");
// Data built for this demo (build/*.js): the package's app/data, else its data/; a package without
// either shows Discover's own output (server.js) and `npm run rebuild-data` writes app/data there.
const isData = (d) => ["graph.json", "joins.json", "rules.json", path.join("process", "model.json")].some((f) => fs.existsSync(path.join(d, f)));
const DATA = [path.join(PACKAGE_ROOT, "app", "data"), path.join(PACKAGE_ROOT, "data")].find(isData) || path.join(PACKAGE_ROOT, "app", "data");

// The run's database sources, as Discover recorded them (run_report.json; the identity ends in /<database>#<schema>).
const RUN_REPORT = readJson(path.join(DISCOVER_OUT, "run_report.json"), null) || readJson(path.join(DISCOVER_OUT, "sources.json"), {}) || {};
const DB_SOURCES = (RUN_REPORT.sources || []).filter((s) => s.kind === "database");
const dbOfIdentity = (id) => (/\/([^/#?]+)(?:[#?].*)?$/.exec(String(id || "")) || [])[1] || null;
// Database name: SYNPUF_DB, else the one the run read, else the run's folder name.
const DB_NAME = setting("SYNPUF_DB") || DB_SOURCES.map((s) => dbOfIdentity(s.identity)).find(Boolean) || path.basename(DISCOVER_OUT);
// Discover prefixes each table with its source name ("synpuf_db__beneficiaries"); the demo uses the database's own names.
const PREFIXES = [...new Set([...DB_SOURCES.map((s) => `${s.name}__`), "synpuf_db__"])];
const stripPrefix = (s) => PREFIXES.reduce((x, p) => x.split(p).join(""), String(s));
const PACKAGE = { setting: PACKAGE_SETTING || null, root: PACKAGE_ROOT, run: DISCOVER_OUT, run_name: path.basename(DISCOVER_OUT), runs: RUNS.map((d) => path.basename(d)), data: DATA, database: DB_NAME };

function readEnv(file, keys) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const i = line.indexOf("=");
    const k = i > 0 ? line.slice(0, i).trim() : "";
    if (k && (!keys || keys.includes(k))) out[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

// Dates stay as YYYY-MM-DD strings, never shifted into the local time zone.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(20, (v) => Number(v));

const pool = new pg.Pool({
  host: DENV.DISCOVERY_DB_HOST, port: Number(DENV.DISCOVERY_DB_PORT || 5432), database: DB_NAME,
  user: DENV.DISCOVERY_DB_USER, password: DENV.DISCOVERY_DB_PASSWORD, max: 6, ssl: { rejectUnauthorized: false },
  keepAlive: true, connectionTimeoutMillis: 20000,
});
const q = async (sql, params) => (await pool.query(sql, params)).rows;

// Read-only query for the agent: a READ ONLY transaction with a statement timeout and a row cap.
async function readOnly(sql, maxRows = 200) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN TRANSACTION READ ONLY");
    await c.query("SET LOCAL statement_timeout = 8000");
    const r = await c.query(sql);
    await c.query("ROLLBACK");
    return { columns: r.fields.map((f) => f.name), rows: r.rows.slice(0, maxRows), total: r.rows.length };
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Claude on Amazon Bedrock with Discovery's settings (AWS_PROFILE, AWS_REGION, BEDROCK_OPUS_MODEL).
// AWS_PROFILE, AWS_REGION and BEDROCK_OPUS_MODEL from the repo's .env (not committed); DISCOVERY_ENV points elsewhere.
const AENV = readEnv(DISCOVERY_ENV, ["AWS_PROFILE", "AWS_REGION", "BEDROCK_OPUS_MODEL", "BEDROCK_SONNET_MODEL"]);
for (const [k, v] of Object.entries(AENV)) if (v && !process.env[k]) process.env[k] = v;
const MODEL = process.env.ASK_MODEL || process.env.BEDROCK_OPUS_MODEL || process.env.BEDROCK_SONNET_MODEL;
// AWS credentials, resolved with retries and kept until five minutes before they expire. The sign-in
// portal is reached over a network that sometimes drops the first connection; without retries one
// dropped connection fails a question in front of an audience.
let _creds = null;
async function awsCredentials() {
  if (_creds && (!_creds.expiration || _creds.expiration.getTime() - Date.now() > 5 * 60e3)) return _creds;
  const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");
  const provider = fromNodeProviderChain();
  let last;
  for (let i = 0; i < 6; i++) {
    try { _creds = await provider(); return _creds; } catch (e) { last = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw last;
}
let _claude = null;
function claude() {
  if (_claude) return _claude;
  if (!MODEL || !process.env.AWS_REGION) return null;
  const { AnthropicBedrock } = require("@anthropic-ai/bedrock-sdk");
  _claude = new AnthropicBedrock({ awsRegion: process.env.AWS_REGION, providerChainResolver: async () => awsCredentials });
  awsCredentials().catch(() => {}); // warm the cache at start-up
  return _claude;
}

// One structured answer (structured outputs: the reply is JSON that fits `schema`).
async function structured({ system, user, schema, maxTokens = 8000 }) {
  const c = claude();
  if (!c) throw new Error("Claude is not configured (AWS_PROFILE, AWS_REGION, BEDROCK_OPUS_MODEL)");
  const stream = c.messages.stream({
    model: MODEL, max_tokens: maxTokens, system,
    output_config: { format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: user }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "max_tokens") throw new Error("answer cut off at max_tokens");
  if (msg.stop_reason === "refusal") throw new Error("refused");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
}

module.exports = { awsCredentials, DISCOVERY_ENV, ROOT, REAL, DATA, DOCS, DISCOVER_OUT, PACKAGE, DB_NAME, stripPrefix, pool, q, readOnly, claude, structured, MODEL, readJson, writeJson };
