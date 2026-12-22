// Joins between tables, with their coverage measured on the live database.
//
//   node build/joins.js     -> data/joins.json
//
// origin "declared": a foreign key the database declares (read from pg_constraint).
// origin "discover": a link in Discover's structure.json that the database does not declare; Discover
//   marked these "candidate" (value containment only), so status says so.
// Coverage = rows of the child column (not null) whose value exists in the parent column.
// server.js calls buildJoins() when the package has no joins.json.
const path = require("path");
const { DATA, DISCOVER_OUT, q, pool, readJson, writeJson, stripPrefix } = require("../common");

async function buildJoins() {
  const types = new Map((await q(`select table_name || '.' || column_name k, data_type t from information_schema.columns
    where table_schema = 'public'`)).map((r) => [r.k, r.t]));
  async function coverage(ct, cc, pt, pc) {
    const notNull = cc.map((c) => `c."${c}" is not null`).join(" and ");
    // A candidate link can join columns of different types (a text code to a number): those are
    // compared as text. Same-typed columns are compared as they are, so the indexes are used.
    const same = (i) => types.get(`${pt}.${pc[i]}`) === types.get(`${ct}.${cc[i]}`);
    const on = cc.map((c, i) => (same(i) ? `p."${pc[i]}" = c."${c}"` : `p."${pc[i]}"::text = c."${c}"::text`)).join(" and ");
    const [r] = await q(`select count(*)::bigint n, count(*) filter (where exists (select 1 from "${pt}" p where ${on}))::bigint hit from "${ct}" c where ${notNull}`);
    const ref = (t, cols) => `${t}.${cols.length > 1 ? `(${cols.join(", ")})` : cols[0]}`;
    return { from: ref(ct, cc), to: ref(pt, pc), rows: r.n, matched: r.hit, coverage: r.n ? r.hit / r.n : 0 };
  }
  const fks = await q(`select c.conrelid::regclass::text t, c.confrelid::regclass::text pt,
      (select array_agg(a.attname::text order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) cols,
      (select array_agg(a.attname::text order by k.ord) from unnest(c.confkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum) pcols
    from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace order by 1, 3`);
  const joins = [];
  for (const f of fks) joins.push({ ...(await coverage(f.t, f.cols, f.pt, f.pcols)), origin: "declared", reason: "Foreign key declared in the database." });
  const have = new Set(joins.map((j) => `${j.from}>${j.to}`));
  const links = (readJson(path.join(DISCOVER_OUT, "structure", "structure.json"), {}).links) || [];
  for (const l of links) {
    const m = await coverage(stripPrefix(l.child_table), l.child_columns, stripPrefix(l.parent_table), l.parent_columns);
    if (have.has(`${m.from}>${m.to}`)) continue;
    joins.push({ ...m, origin: "discover", status: l.status, evidence: l.evidence,
      reason: `Found by Discover as a ${l.status} link (${l.evidence}, coverage ${l.coverage}).` });
  }
  return joins;
}

if (require.main === module) {
  (async () => {
    const joins = await buildJoins();
    writeJson(path.join(DATA, "joins.json"), joins);
    for (const j of joins) console.log(`${j.origin.padEnd(8)} ${j.from} -> ${j.to}  ${j.matched}/${j.rows} (${(j.coverage * 100).toFixed(2)}%)`);
    console.log(`joins: ${joins.filter((j) => j.origin === "declared").length} declared, ${joins.filter((j) => j.origin === "discover").length} from Discover`);
    await pool.end();
  })().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { buildJoins };
