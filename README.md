# ASCEND Discover · Medicare claims demo (synpuf-discovery-demo)

A demo of ASCEND Discover on **CMS DE-SynPUF**, synthetic Medicare claims for 2008 to 2010. No real patients. It runs at **http://127.0.0.1:8740**.

## What you get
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

## Place the package (required)
This repo holds the code only. The built data and Discover's output ship separately as **`synpuf-discover-package.zip`**. Ask the owner for it. The server will not start without it and prints what is missing.

| Package folder | What is in it | Used for |
|---|---|---|
| `app/data/` | Knowledge graph and layout, rules, processes, ontology, glossary, labels, map | Every page |
| `discover_output/synpuf_1gb/` | Discover's own output: rules (`ir/`), ontology, provenance, vectors, run report | Rules, process facts, the chat agent |

Unzip it into the **repo root**, so the folders land here:
```
synpuf-discovery-demo/            <- this repo (repo root)
|-- app/
|   |-- data/                     <- from the package
|   |-- server.js ...
|-- discover_output/
|   |-- synpuf_1gb/               <- from the package
|-- package.json
|-- .env                          <- you create this (next section)
```
- **Windows (PowerShell), from the repo root:** `Expand-Archive -Path <path-to>\synpuf-discover-package.zip -DestinationPath . -Force`
- **Mac and Linux, from the repo root:** `unzip -o <path-to>/synpuf-discover-package.zip`
- **Check:** `app/data/graph.json` and `discover_output/synpuf_1gb/ir/ir.json` must exist.
- **Git:** both folders are in `.gitignore`, so the package never gets committed.
- **Different location:** set `DISCOVER_OUT` to point at another `synpuf_1gb` output folder.
- **No package?** Re-run Discover (last section), then `npm run rebuild-data` creates `app/data/`.

## Run it
1. Install **Node 20 or newer**.
2. `npm run setup` installs the dependencies.
3. Place the package (above).
4. Copy `.env.example` to `.env` and fill in the database lines (next section).
5. `npm start` starts the server. On Windows you can double-click `Start demo.cmd` instead.
6. Open http://127.0.0.1:8740. The first start takes about a minute while the server computes the findings.

Change the port with the `PORT` environment variable.

## Environment variables
Put them in `.env` in the repo root.

### Required: database
| Variable | Meaning |
|---|---|
| `DISCOVERY_DB_HOST` | Host of the PostgreSQL server that holds `synpuf_1gb` |
| `DISCOVERY_DB_PORT` | Port, default 5432 |
| `DISCOVERY_DB_USER` | Read-only user |
| `DISCOVERY_DB_PASSWORD` | That user's password |

- **Database name:** it is `synpuf_1gb`. Override it with the `SYNPUF_DB` environment variable.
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
2. Unzip `synpuf-discover-package.zip` into the repo root (see "Place the package").
3. Copy `.env.example` to `.env`. Get the database values from the owner. The package and the repo hold no secrets.
4. `npm start`, then open http://127.0.0.1:8740.
5. For the chat agent, add the Bedrock lines to `.env` and run `aws sso login`.

## Re-run Discover (about 55 minutes)
Discover itself lives in the separate ASCEND Discovery repo. This repo holds only the runner scripts and Discover's output.
1. In the Discovery repo, fill its `.env` with the same database lines and the Bedrock settings. Run `aws sso login` first.
2. Copy `discovery_runner/*.py` to a folder named `medicare-hs-discovery` next to that repo.
3. From the Discovery repo run:
   `SEMANTICA_ENABLED=true PYTHONUTF8=1 PYTHONPATH=. .venv/Scripts/python.exe ../medicare-hs-discovery/run_synpuf_1gb.py`
4. The output lands in `out/semantica/synpuf_1gb/`. Point this demo at it with the `DISCOVER_OUT` environment variable.
5. Rebuild `app/data/`: `npm run rebuild-data` (about 4 minutes, reads the database read-only).

## Where the findings come from
| Item | Source |
|---|---|
| 109 rules | Mined by Desbordante, declare4py and pm4py: `discover_output/synpuf_1gb/ir/ir.json` |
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
| `discover_output/synpuf_1gb/` | **Package, not in git.** Discover's output without the large intermediates |
| `discovery_runner/` | Scripts that run Discover on the database |
| `db/` | Schema and CMS download and load scripts |
