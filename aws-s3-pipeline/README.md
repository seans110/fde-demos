# Work-order CSV pipeline (AWS SAM, TypeScript, LocalStack)

Drop a CSV of work orders in an S3 bucket. A Lambda validates every row, then writes two files to a second bucket:

- the clean rows as JSON Lines
- a quality report: rows read, rows rejected, why, and example rows

```
s3://<input>/orders/file.csv
        │  s3:ObjectCreated (*.csv)
        ▼
   Lambda (Node 20, zod)
        ├─▶ s3://<output>/clean/orders/file.jsonl
        └─▶ s3://<output>/reports/orders/file.report.json
```

## Row rules

| Column | Rule |
|---|---|
| `id` | `WO-<digits>`, unique within the file (the first row with an id wins) |
| `asset_id` | `AST-<digits>` |
| `opened_date` | a real date, `YYYY-MM-DD`, not in the future (UTC) |
| `type` | `preventive`, `corrective`, `inspection` or `emergency` (case-insensitive) |
| `cost` | number, 0 or more, at most 2 decimal places |

Column order does not matter and extra columns are ignored. If the file is empty, is not parseable CSV, or lacks one of the five columns, the report says `"status": "rejected_file"` and no clean file is written.

## Layout

| Path | What it is |
|---|---|
| `template.yaml` | Buckets, function, IAM role, log group |
| `samconfig.toml` | Stack name (`work-order-pipeline`), region, deploy defaults |
| `src/schema.ts` | zod schema for one row |
| `src/validate.ts` | CSV text in, clean rows and report out. No AWS calls |
| `src/handler.ts` | S3 event handler: read, validate, write |
| `tests/validate.test.ts` | vitest tests for the validation logic |
| `samples/work_orders.csv` | 12 rows, 5 of them bad |

## Prerequisites

- Docker, Node 20 or later, and the `localstack` CLI
- `samlocal` and `awslocal`, already installed in `../.venv`

Run everything below from `aws-s3-pipeline/`. First put the tools on your `PATH` (SAM needs to find `esbuild`):

```bash
export PATH="$PWD/node_modules/.bin:$PWD/../.venv/bin:$PATH"
```

```bash
npm install
```

## Test

```bash
npm test
```

```bash
npm run typecheck
```

## Deploy to LocalStack

1. Start LocalStack and check it is up:

   ```bash
   localstack start -d
   ```

   ```bash
   curl -s http://localhost:4566/_localstack/health
   ```

   If the container exits at once with "Could not find a suitable TLS CA certificate bundle", your shell exports `REQUESTS_CA_BUNDLE` and the CLI forwards that host path into the container. Start it without the variable:

   ```bash
   env -u REQUESTS_CA_BUNDLE localstack start -d
   ```

2. Build and deploy:

   ```bash
   samlocal build
   ```

   ```bash
   samlocal deploy
   ```

   LocalStack's account id is `000000000000`, so the buckets are `work-order-pipeline-input-000000000000` and `work-order-pipeline-output-000000000000`.

3. Upload the sample:

   ```bash
   awslocal s3 cp samples/work_orders.csv s3://work-order-pipeline-input-000000000000/orders/work_orders.csv
   ```

4. Read the results (allow a few seconds on the first run):

   ```bash
   awslocal s3 ls --recursive s3://work-order-pipeline-output-000000000000/
   ```

   ```bash
   awslocal s3 cp s3://work-order-pipeline-output-000000000000/reports/orders/work_orders.report.json -
   ```

   ```bash
   awslocal s3 cp s3://work-order-pipeline-output-000000000000/clean/orders/work_orders.jsonl -
   ```

   For the sample you should see `rows_read: 12`, `rows_accepted: 7`, `rows_rejected: 5`, and five reasons: a bad date, a negative cost, an unknown type, a missing asset id and a duplicate id.

   If nothing appears, read the function's logs:

   ```bash
   awslocal logs tail /aws/lambda/work-order-pipeline-validator
   ```

## Teardown (LocalStack)

CloudFormation will not delete a bucket that has objects in it, so empty both first.

```bash
awslocal s3 rm --recursive s3://work-order-pipeline-input-000000000000
```

```bash
awslocal s3 rm --recursive s3://work-order-pipeline-output-000000000000
```

```bash
samlocal delete
```

```bash
localstack stop
```

## Deploy to real AWS

The template and code are the same. Only the endpoint and the credentials change:

- **Endpoint:** use `sam` and `aws` instead of `samlocal` and `awslocal`. The wrappers only add `--endpoint-url http://localhost:4566`.
- **Credentials:** use a real profile, for example `export AWS_PROFILE=my-profile`, and set the region you want in `samconfig.toml` or with `--region`.

```bash
sam build
```

```bash
sam deploy
```

The bucket names then end in your real 12-digit account id (`sam deploy` prints them as outputs). Use `aws s3 ...` with those names for the upload, the checks and the teardown, then `sam delete`.

The handler needs no change: the SDK reads `AWS_ENDPOINT_URL`, which LocalStack sets inside the Lambda and real AWS does not.

## IAM

The function's role allows only:

- `s3:GetObject` on objects in the input bucket
- `s3:PutObject` under `clean/` and `reports/` in the output bucket
- `logs:CreateLogStream` and `logs:PutLogEvents` on its own log group

It cannot list or delete in either bucket. One effect: if an event names a key that no longer exists, S3 answers "access denied" instead of "not found".

## Limits

- The whole file is read into memory. This suits files up to tens of megabytes; larger files need a streaming parser.
- Uploading a file with the same key again overwrites its clean file and report.
- `samlocal` and `awslocal` print a deprecation notice that points to `lstk`. They still work.
