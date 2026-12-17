# FDE demos: dbt, TypeScript, AWS

Three small, self-contained demos of work a forward deployed engineer does in a customer's environment: model messy data, call an outside API safely, and stand up a cloud pipeline. Each runs on a laptop with no paid account, uses made-up data, and has its own README with full steps.

| Demo | Stack | One line |
|---|---|---|
| [dbt-readiness](dbt-readiness/) | dbt, DuckDB | Rank medical practices by how ready they look to buy |
| [ts-rain-alerts](ts-rain-alerts/) | TypeScript, zod, Open-Meteo | Flag zones forecast to get more rain than they can handle |
| [aws-s3-pipeline](aws-s3-pipeline/) | AWS SAM, Lambda, S3, LocalStack | Validate CSVs as they land in S3 and report on their quality |

## [dbt-readiness](dbt-readiness/)

A dbt project that turns 5,000 synthetic medical practices, about 25,500 buying signals and a CRM export with duplicate accounts into a ranked call list: one row per non-customer practice with a 0-100 score, a Hot / Warm / Cold tier and the top three reasons in plain English. The stack is dbt on DuckDB, with staging, intermediate and mart layers, 29 tests, and every weight and threshold held as a `var`. To run it, activate the repo's virtualenv, `cd dbt-readiness`, then `dbt seed && dbt run && dbt test`. It matters for a forward deployed team because the first weeks with a customer usually go to exactly this: their records are duplicated and inconsistently spelled, and the scoring rules change in every meeting. Here the dedupe and matching are tested, the rules change without SQL edits, and moving to Snowflake is a profile change (written to be portable, but only run on DuckDB so far).

## [ts-rain-alerts](ts-rain-alerts/)

A command-line tool that reads a list of zones with overflow thresholds, pulls the next 48 hours of rain forecast for each from the free Open-Meteo API, prints a table, and writes `alerts.json` listing the zones over threshold, each with a plain-English reason. The stack is TypeScript on Node 20, zod to validate the config and every API response, retries with exponential backoff, and vitest. To run it, `cd ts-rain-alerts`, `npm install`, then `npm start` (or `npm start -- --dry-run` to use a saved sample with no network). It matters for a forward deployed team because most field integrations depend on an API the team does not control. This one shows the habits that make such a tool safe to hand to operations: reject a malformed or wrong-unit response instead of trusting it, never report a zone it could not check as safe, and exit non-zero so a scheduler notices.

## [aws-s3-pipeline](aws-s3-pipeline/)

An event-driven pipeline: when a work-order CSV lands in an input S3 bucket, a Lambda validates each row, writes the clean rows as JSON Lines to an output bucket, and writes a quality report with rows read, rows rejected, the reasons and example rows. The stack is AWS SAM, a Node 20 Lambda in TypeScript, zod, S3, a least-privilege IAM role and vitest, deployed to LocalStack. To run it, `cd aws-s3-pipeline`, `npm install`, start LocalStack, then `samlocal build` and `samlocal deploy` and upload `samples/work_orders.csv` with `awslocal`; the folder's README has the exact commands and the teardown. It matters for a forward deployed team because customer files arrive dirty, and the useful answer is a report the customer can act on, not a failed job. The whole thing can be built and shown on a laptop, then deployed to the customer's AWS account with the same template by changing only the endpoint and credentials.

## Setup

The Python tools (`dbt-duckdb`, `samlocal`, `awslocal`) live in a virtualenv at `.venv/` in the repo root, which is git-ignored. The two TypeScript demos need Node 20 or later, and the AWS demo also needs Docker and the `localstack` CLI.
