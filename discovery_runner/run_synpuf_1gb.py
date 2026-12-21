"""Run ASCEND Discovery on the RDS database `synpuf_1gb` (same 15-table DE-SynPUF schema as `synpuf`).

    cd d:/Discovery/ascend-discovery
    SEMANTICA_ENABLED=true PYTHONUTF8=1 PYTHONPATH=. .venv/Scripts/python.exe ../medicare-hs-discovery/run_synpuf_1gb.py [name] [--resume] [--reuse-ingest]

Same pipeline and connection as run_synpuf.py; only the database name differs. The default output
name is "synpuf_1gb", so the output of the `synpuf` run is not overwritten.
"""
import sys

import run_synpuf as base

_pg = base.pg
base.pg = lambda db: _pg("synpuf_1gb")

if __name__ == "__main__":
    if not [a for a in sys.argv[1:] if not a.startswith("--")]:
        sys.argv.insert(1, "synpuf_1gb")
    sys.exit(base.main())
