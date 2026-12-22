# ASCEND Discover · Medicare claims demo (synpuf-discovery-demo)

A demo of ASCEND Discover. It shows what Discover found in one database: built for **CMS DE-SynPUF** (synthetic Medicare claims, 2008 to 2010, no real patients), and it works with any database Discover has run on. It runs at **http://127.0.0.1:8740**.

Which database it shows is set by **one line in `.env`: `DISCOVER_PACKAGE`** (see "Switch between databases").

## What you get
The figures below are for the DE-SynPUF 1 GB package. Other packages show their own counts.

| Page | What it shows |
|---|---|
| Overview | Four findings, spend by service, cost by chronic-condition count |
| Data sources | Diagram of 15 tables and 14 foreign keys, with live rows |
| Population map | Beneficiaries, cost and conditions by state, 2008 to 2010 |
| Process and what-if | 5 processes mined by Discover (from 7 object types), with replay |
| Rules | 130 rules: 109 mined by Discover, 21 checked against the data |
| Knowledge graph | 1,725 nodes: tables, conditions, DRGs, diagnoses, drugs, states, processes, rules |
| Vocabulary | 38 terms and the ontology (OWL download) |
| Ask Discover | Chat agent (Claude on Amazon Bedrock) that answers from the database and Discover's findings |

## Choose the package (required)
This repo holds the code only. Discover's output for a database, and the data built from it for this demo, ship separately as a **package zip** (for example `synpuf-discover-package.zip`). Ask the owner for one. The server will not start without a package and prints what is missing.

Set **one variable**, `DISCOVER_PACKAGE`, in `.env` (or the environment) to say which package to show:

| `DISCOVER_PACKAGE` points at | Example |
|---|---|
| A package zip. It is unzipped once into `.packages/` | `D:\packages\synpuf-1-discover-package.zip` |
| The folder a package was unzipped into | `D:\Discovery\synpuf-1-build` |
| A Discovery checkout, with runs in `out/semantica/<run>/` | `D:\Discovery\ascend-discovery` |
| One Discover run folder (the folder with `ir/ir.json`) | `D:\Discovery\ascend-discovery\out\semantica\synpuf_1` |

- **Unset:** the package unzipped into this repo's root (`app/data/` and `discover_output/<run>/`), as before.
- **Database:** the demo reads the database that the Discover run read (from the run's `run_report.json`). `SYNPUF_DB` overrides it.
- **Several runs in one package:** the newest run is shown. `DISCOVER_RUN=<run folder name>` picks another. The server prints the runs it found.
- **Check:** at start the server prints `package:`, `run:` and `database:` lines.
- **Git:** `app/data/`, `discover_output/` and `.packages/` are in `.gitignore`, so a package never gets committed.

### Switch between databases
Each database has its own package zip. To show a database, unzip its zip into a folder of its own (or leave it zipped), then put that folder or zip in `.env` and restart the server:

```
# .env (repo root): exactly one DISCOVER_PACKAGE line
DISCOVER_PACKAGE=D:\Discovery\synpuf-1-build
```

| Package zip | Database | Folder it is unzipped into | Content |
|---|---|---|---|
| `synpuf-discover-package.zip` | `synpuf_1gb` | `D:\Discovery\synpuf-discover-package` | Discover output plus hand-written demo files (glossary, labels, map, checked rules) |
| `synpuf-200mb-discover-package.zip` | `synpuf_200mb_output_1797848553360` | `D:\Discovery\synpuf-200mb-build` | Same as above, Discover run with the AI model |
| `synpuf-1-discover-package.zip` | `synpuf_1` | `D:\Discovery\synpuf-1-build` | Discover output (no AI model) plus the demo's curated vocabulary, ontology, checked rules and map |
| `synthea-2-discover-package.zip` | `synthea_2` | `D:\Discovery\synthea-2-build` | Discover output only, with its semantic layer (`semantics/`) written by the AI model and checked against the data |

- **Folder or zip:** both work. `DISCOVER_PACKAGE=D:\Discovery\synthea-2-discover-package.zip` unzips it once into `.packages/` and uses that.
- **Unzipping by hand:** extract the zip so the folder holds `discover_output/<run>/` (and `app/data/`, if the zip has it). Then point `DISCOVER_PACKAGE` at that folder.
- **A new database:** run Discover on it (see "Re-run Discover"), zip the run, and point `DISCOVER_PACKAGE` at the zip or its folder. No code change.
- **Same server:** every package's database must be on the PostgreSQL server in `DISCOVERY_DB_HOST`. The database name comes from the package.
- **Two at once:** start a second server with its own port and package, for example in PowerShell: `$env:PORT=8741; $env:DISCOVER_PACKAGE="D:\Discovery\synthea-2-build"; npm start`. A real environment variable wins over `.env`.

### What a package holds
| Folder | What is in it | Used for |
|---|---|---|
| `discover_output/<run>/` | Discover's own output: rules (`ir/`), processes (`pm4py/`), knowledge graph (`export/`), ontology, provenance, run report, and `semantics/` when the run had its semantic layer on | Required |
| `app/data/` | Data built for this demo by `app/build/`: graph and layout, checked rules, processes, ontology, glossary, labels, map | Optional |

A package without some of `app/data/` still runs. Each missing file falls back to Discover's own output, or the page part is left out:

| Missing from `app/data/` | The demo shows instead |
|---|---|
| `graph.json`, `graph_layout.json` | Discover's knowledge graph (`export/graph.jsonld`), laid out at start-up |
| `rules.json` | Discover's mined rules only |
| `joins.json` | Declared foreign keys and Discover's links, measured on the database at start-up |
| `process/model.json` | Discover's process models (`pm4py/with_dedupe.json`) |
| `process/event_log.csv` | The process maps without case replay |
| `ontology.ttl` | Discover's ontology (`ontology.ttl` in the run) |
| `glossary.json` | Vocabulary from the run's `semantics/semantics.json` when it has one: each table's description, each column's business name and description, a name and a sentence for each link, and the business terms. Each item shows Discover's confidence, and one that failed its check against the data is marked. Otherwise Discover's ontology classes (`ontology.json`), with relations only where a declared foreign key or a confirmed Discover link joins two tables |
| `labels.json`, `map.json` | Column names as activity names, no map |

A database other than DE-SynPUF shows a plain overview (tables, rows, what Discover found) instead of the Medicare findings and charts. The map needs the DE-SynPUF tables.

`npm run rebuild-data` builds `app/data/` into the package from its Discover run and the database.

## Run it
1. Install **Node 20 or newer**.
2. `npm run setup` installs the dependencies.
3. Copy `.env.example` to `.env` and fill in the database lines (next section).
4. In `.env`, set `DISCOVER_PACKAGE` to the package folder or zip (see "Switch between databases").
5. `npm start` starts the server. On Windows you can double-click `Start demo.cmd` instead.
6. Open http://127.0.0.1:8740. The first start takes about a minute while the server computes the findings.

Change the port with the `PORT` environment variable.

## Environment variables
Put them in `.env` in the repo root.

### Required: package
| Variable | Meaning |
|---|---|
| `DISCOVER_PACKAGE` | Package zip, the folder it was unzipped into, a Discovery checkout or one run folder. Decides which database the demo shows |
| `DISCOVER_RUN` | Optional. The run's folder name, only when a package holds several runs |
| `SYNPUF_DB` | Optional. Read a different database than the one the run read |

### Required: database
| Variable | Meaning |
|---|---|
| `DISCOVERY_DB_HOST` | Host of the PostgreSQL server that holds the package's database |
| `DISCOVERY_DB_PORT` | Port, default 5432 |
| `DISCOVERY_DB_USER` | Read-only user |
| `DISCOVERY_DB_PASSWORD` | That user's password |

- **Database name:** the one the package's Discover run read. Override it with `SYNPUF_DB`.
- **Access:** the demo only reads. The chat agent's queries also run in a read-only transaction with an 8-second limit and a 200-row cap.
- **Schema:** `db/schema.sql` is the 15-table schema. The repo has no data. Load the CMS files with `db/scripts/` into your own PostgreSQL if you want to run on your own copy.

### Chat agent "Ask Discover" (optional)
The agent is Claude on **Amazon Bedrock**. There is no API key. Without these settings the agent is off and the status bar says so, and every other page still works.

| Variable | Required for the agent | Meaning |
|---|---|---|
| `AWS_PROFILE` | Yes | AWS CLI profile that can call Bedrock |
| `AWS_REGION` | Yes | Region of the model, for example `us-west-2` |
| `BEDROCK_SONNET_MODEL` | One of the two | Bedrock model id or inference profile ARN |
| `BEDROCK_OPUS_MODEL` | One of the two | Same. It wins over Sonnet if both are set |
| `ASK_MODEL` | No | Overrides both. Set it as a real environment variable, not in `.env` |

Then sign in before starting the server, and again whenever the sign-in expires:
```
aws sso login --profile <AWS_PROFILE>
```
- **Check:** the server prints `Ask Discover: Claude on Amazon Bedrock (<region>)` when the agent is ready.
- **Expired sign-in:** it prints `AWS sign-in needed`. Run the command above. The server rechecks every 60 seconds, so no restart is needed.
- **Permission:** the AWS role needs `bedrock:InvokeModel` on the model you set.
- **What the agent can use:** read-only SQL on the database, Discover's rules and processes, the knowledge graph and the glossary.

## Quick start for a colleague
1. Clone this repo and run `npm run setup`.
2. Copy `.env.example` to `.env`. Get the database values from the owner. The package and the repo hold no secrets.
3. Put the package zip anywhere (unzipped or not) and add `DISCOVER_PACKAGE=<that zip or folder>` to `.env` (see "Switch between databases").
4. `npm start`, then open http://127.0.0.1:8740.
5. For the chat agent, add the Bedrock lines to `.env` and run `aws sso login`.

## Re-run Discover (about 55 minutes)
Discover itself lives in the separate ASCEND Discovery repo. This repo holds only the runner scripts and Discover's output.
1. In the Discovery repo, fill its `.env` with the same database lines and the Bedrock settings. Run `aws sso login` first.
2. Copy `discovery_runner/*.py` to a folder named `medicare-hs-discovery` next to that repo.
3. From the Discovery repo run:
   `SEMANTICA_ENABLED=true PYTHONUTF8=1 PYTHONPATH=. .venv/Scripts/python.exe ../medicare-hs-discovery/run_synpuf_1gb.py`
4. The output lands in `out/semantica/<run>/`. Point this demo at it with `DISCOVER_PACKAGE` (the run folder, or the checkout).
5. Rebuild `app/data/`: `npm run rebuild-data` (about 4 minutes, reads the database read-only).

## Where the findings come from
| Item | Source |
|---|---|
| 109 rules | Mined by Desbordante, declare4py and pm4py: `discover_output/<run>/ir/ir.json` |
| 21 checked rules | Written by hand, each with the SQL that tests it: `app/data/rules.json` |
| Processes | pm4py's model of Discover's event log, built from the database's date columns |
| Graph, vocabulary, ontology | Built from the database and Discover's output by `app/build/` |

## Known limits of the included Discover run
- It had no Bedrock access (the sign-in had expired). The choice of cases and steps came from fixed rules, with no AI wording and no extra table links. The optimization report is empty.
- A re-run with Bedrock access fills those in.
- The 7 GB event-log database and other large working files are not included.

## Layout
| Path | Contents |
|---|---|
| `app/` | Node server (`server.js`), pages (`public/`), data builders (`build/`). `app/data/` comes from the package |
| `discover_output/<run>/` | **Package, not in git.** Discover's output without the large intermediates |
| `discovery_runner/` | Scripts that run Discover on the database |
| `db/` | Schema and CMS download and load scripts |
