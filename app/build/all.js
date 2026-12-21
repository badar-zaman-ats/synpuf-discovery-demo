// Rebuilds every data file the demo reads, in dependency order. Run after Discover is re-run:
//
//   node build/all.js [step ...]      (steps: rules joins processes labels graph ontology glossary layout)
//
// Reads the live database (read-only) and Discover's output (DISCOVER_OUT); writes app/data/.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { DATA } = require("../common");

const STEPS = ["rules", "joins", "processes", "labels", "graph", "ontology", "glossary", "layout"];
const want = process.argv.slice(2).length ? process.argv.slice(2) : STEPS;
const docs = path.join(DATA, "documents.json");
if (!fs.existsSync(docs)) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(docs, JSON.stringify({ docs: [] })); } // this demo has no documents
for (const s of STEPS.filter((x) => want.includes(x))) {
  console.log(`\n=== ${s}`);
  const r = spawnSync(process.execPath, [path.join(__dirname, `${s}.js`)], { stdio: "inherit" });
  if (r.status !== 0) { console.error(`${s} failed`); process.exit(r.status || 1); }
}
