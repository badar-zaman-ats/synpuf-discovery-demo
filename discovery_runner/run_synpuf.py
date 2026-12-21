"""Run ASCEND Discovery (the Semantica project pipeline) on the RDS database `synpuf`, alone.

    cd d:/Discovery/ascend-discovery
    SEMANTICA_ENABLED=true PYTHONUTF8=1 PYTHONPATH=. .venv/Scripts/python.exe ../medicare-hs-discovery/run_synpuf.py
    # add --reuse-ingest to keep the tables copied by the last run (when its copy finished)
    # add --resume after an interrupted copy: finished tables are kept, the rest are copied

One source, one dataset ("synpuf"): CMS DE-SynPUF in 15 normalized tables (schema public,
38.4M rows, 14 foreign keys). The URL is built from .env, so no password is on the command line.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from urllib.parse import quote

import discovery.shared.config  # noqa: F401 -- loads .env
from discovery.pipeline.semantica_common import print_semantica_report
from discovery.pipeline.semantica_project import OUT_ROOT, parse_source, run_project


# --resume: table-level resume of an interrupted copy. Discovery's own --reuse-ingest keeps a
# source only when its whole copy finished; after a failure mid-source it copies every table
# again. The copy goes to <out>/source.duckdb on local disk and finished tables stay there, so on
# --resume a table already in that file with the same row count as the source is skipped, and
# only the rest are copied (a table cut off mid-copy has fewer rows and is copied again: ingest
# drops and rewrites it). Ingest writes the keys of all tables at its end, so a failed copy loses
# the keys of finished tables: they are rebuilt for skipped tables with the same key_rows call.
# Limit: "same row count" is the completeness test, so a source table edited in place between
# runs without a change in count is not copied again.
_RESUME: dict = {}


def _enable_resume() -> None:
    import duckdb
    import discovery.ingest.semantica.structured as structured
    from semantica.ingest.db_ingestor import DataExporter
    from sqlalchemy import create_engine, inspect, text

    from discovery.shared.duckdb_dialect import KEYS_DDL, KEYS_TABLE, key_rows

    original_export = DataExporter.export_schema
    original_ingest = structured.ingest

    def q(name: str) -> str:
        return '"' + name.replace('"', '""') + '"'

    def export_schema(self, engine, *args, **kwargs):
        out = original_export(self, engine, *args, **kwargs)
        ctx = _RESUME.get("ctx")
        if not ctx or not Path(ctx["duck"]).exists():
            return out
        schema, prefix = kwargs.get("schema"), ctx["prefix"]
        con = duckdb.connect(ctx["duck"], read_only=True)
        try:
            have = {
                r[0]: con.execute(f"SELECT COUNT(*) FROM {q(r[0])}").fetchone()[0]
                for r in con.execute(
                    "SELECT table_name FROM duckdb_tables() WHERE schema_name = 'main'"
                ).fetchall()
            }
        finally:
            con.close()
        keep, skipped = [], []
        with engine.connect() as conn:
            for info in out.get("tables", []):
                name = prefix + info["name"]
                if name in have:
                    qualified = (f'"{schema}".' if schema else "") + q(info["name"])
                    src = conn.execute(text(f"SELECT COUNT(*) FROM {qualified}")).scalar()
                    if src == have[name]:
                        skipped.append({"info": info, "rows": src})
                        print(f"  resume: {name} complete ({src:,} rows), kept", flush=True)
                        continue
                    print(f"  resume: {name} has {have[name]:,} of {src:,} rows, copied again", flush=True)
                keep.append(info)
        out["tables"] = keep
        ctx["skipped"] = skipped
        return out

    def ingest(source_url, out_dir, *args, **kwargs):
        duck = kwargs.get("duck_path")
        _RESUME["ctx"] = {"duck": str(duck), "prefix": kwargs.get("table_prefix", ""), "skipped": []}
        try:
            report = original_ingest(source_url, out_dir, *args, **kwargs)
            skipped = _RESUME["ctx"]["skipped"]
        finally:
            _RESUME.pop("ctx", None)
        if not skipped:
            return report
        prefix, schema = kwargs.get("table_prefix", ""), kwargs.get("schema")
        engine = create_engine(source_url)
        try:
            insp = inspect(engine)
            keys = []
            for s in skipped:
                src = s["info"]["name"]
                fks = insp.get_foreign_keys(src, schema=schema)
                uniques = [u["column_names"] for u in insp.get_unique_constraints(src, schema=schema)]
                keys += key_rows(
                    prefix + src,
                    s["info"]["primary_keys"] or [],
                    uniques,
                    [
                        {
                            "child_columns": f["constrained_columns"],
                            "parent_table": prefix + f["referred_table"],
                            "parent_columns": f["referred_columns"],
                        }
                        for f in fks
                    ],
                )
        finally:
            engine.dispose()
        con = duckdb.connect(str(duck))
        try:
            con.execute(KEYS_DDL)
            for s in skipped:
                con.execute(f"DELETE FROM {KEYS_TABLE} WHERE table_name = ?", [prefix + s["info"]["name"]])
            if keys:
                con.executemany(f"INSERT INTO {KEYS_TABLE} VALUES (?, ?, ?, ?, ?, ?)", keys)
        finally:
            con.close()
        for s in skipped:
            report["tables"][prefix + s["info"]["name"]] = {
                "rows": s["rows"],
                "source_rows": s["rows"],
                "rows_match": True,
                "resumed": True,
            }
        report["rows"] = sum(t["rows"] for t in report["tables"].values())
        report["resumed_tables"] = len(skipped)
        (Path(out_dir) / "ingest_report.json").write_text(
            json.dumps(report, indent=2, default=str), encoding="utf-8"
        )
        return report

    DataExporter.export_schema = export_schema
    structured.ingest = ingest


def pg(db: str) -> str:
    e = os.environ
    return (
        f"postgresql+psycopg2://{quote(e['DISCOVERY_DB_USER'], safe='')}:"
        f"{quote(e['DISCOVERY_DB_PASSWORD'], safe='')}@{e['DISCOVERY_DB_HOST']}:"
        f"{e.get('DISCOVERY_DB_PORT', '5432')}/{db}?sslmode=require"
        # TCP keepalives: two long table copies were cut ("server closed the connection",
        # "SSL connection has been closed") while one connection streamed millions of rows
        "&keepalives=1&keepalives_idle=30&keepalives_interval=10&keepalives_count=6"
    )


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    name = args[0] if args else "synpuf"
    if "--resume" in sys.argv:
        _enable_resume()
    sources = [parse_source(f"synpuf_db={pg('synpuf')}", schema="public")]
    for s in sources:
        print(f"source:   {s.name:18s} {s.kind:9s} {s.identity}", flush=True)
    report = run_project(
        name,
        sources,
        out_root=OUT_ROOT,
        reuse_ingest="--reuse-ingest" in sys.argv,
        skip_mining="--skip-mining" in sys.argv,
        log=lambda line: print(line, flush=True),
        on_trace=lambda url: print(f"trace:    {url}", flush=True),
    )
    print_semantica_report(report, OUT_ROOT / name)
    return 1 if "failed_at" in report else 0


if __name__ == "__main__":
    sys.exit(main())
