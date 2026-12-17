# dbt-readiness

A dbt project that turns a list of medical practices and a pile of buying signals into a ranked call list: which practices look ready to buy, and why.

It runs locally on DuckDB with no account or credentials. All data is synthetic.

## What it does

Three seed files go in:

| Seed | Rows | What it is |
| --- | --- | --- |
| `practices` | 5,040 (5,000 practices) | Independent US medical practices: specialty, state, providers, EHR vendor, website. Includes repeated ids and messy formatting. |
| `signals` | ~25,500 | Job postings, new locations, reviews mentioning wait times or billing, and EHR contract end dates, each with a date. |
| `crm_accounts` | 910 | CRM export. Some practices are already customers, and some are entered twice with different spellings of name and address. |

Three layers come out:

| Layer | Models | Job |
| --- | --- | --- |
| Staging | `stg_practices`, `stg_signals`, `stg_crm_accounts` | Trim, type, lower/upper-case, drop repeated rows, build match keys. |
| Intermediate | `int_crm_accounts_deduped`, `int_practice_crm_match`, `int_practice_recent_signals` | Merge duplicate CRM accounts, match practices to the CRM, count signals in the last 90 days. |
| Marts | `practice_readiness` | One row per non-customer practice: score (0-100), tier (Hot / Warm / Cold), top 3 reasons in plain English. |

How the pieces work:

- **Dedupe.** CRM accounts with the same normalised name, address and zip are one organisation ("Oak Clinic, LLC" at "12 Oak St." is "Oak Clinic" at "12 Oak Street"). If any copy is a customer, the organisation is a customer.
- **Matching.** A practice matches a CRM organisation on website domain, or failing that on name + address + zip.
- **Signals.** Job postings, new locations and reviews count if seen in the last 90 days. An EHR contract counts if it ends in the next 180 days.
- **Score.** Each signal earns points, capped per type, then rescaled to 0-100. Current customers are excluded.

Weights, caps, windows and tier thresholds are all `vars` in [dbt_project.yml](dbt_project.yml). Change one and re-run, no SQL edits:

```bash
dbt run --vars '{tier_thresholds: {hot: 50, warm: 30}}'
```

The seeds are anchored to 2026-12-17, so `as_of_date` defaults to that date and results are reproducible. Set it to `null` to score as of today (with these seeds, the 90-day window will then be empty).

### Tests

29 tests: `unique` and `not_null` on every key, `accepted_values` on tier, signal type, CRM status and match method, `relationships` from signals and the mart back to practices, and one custom test, [tests/assert_no_current_customers_in_mart.sql](tests/assert_no_current_customers_in_mart.sql), which checks the mart against the staged CRM directly so a bug in the dedupe or match models cannot hide a customer.

## How to run

From the repo root, with the virtualenv that has `dbt-duckdb` installed:

```bash
source .venv/bin/activate
cd dbt-readiness
dbt seed && dbt run && dbt test
```

`profiles.yml` lives in this folder, so dbt finds it without any setup. The database is written to `readiness.duckdb` here (git-ignored).

Look at the result:

```bash
python -c "import duckdb; duckdb.connect('readiness.duckdb').sql('select practice_name, state, readiness_score, tier, top_reasons from practice_readiness order by readiness_score desc limit 10').show(max_width=250)"
```

Browse the docs and lineage graph:

```bash
dbt docs generate && dbt docs serve
```

Regenerate the seed CSVs (deterministic, fixed random seed):

```bash
python scripts/generate_seeds.py
```

## Moving to Snowflake

Install `dbt-snowflake` and replace the output in `profiles.yml`. Nothing else changes: the models use dbt's cross-database macros, and the one function that differs between engines (`regexp_replace`) is behind a dispatched macro.

```yaml
dbt_readiness:
  target: prod
  outputs:
    prod:
      type: snowflake
      account: "{{ env_var('SNOWFLAKE_ACCOUNT') }}"
      user: "{{ env_var('SNOWFLAKE_USER') }}"
      password: "{{ env_var('SNOWFLAKE_PASSWORD') }}"
      role: TRANSFORMER
      warehouse: TRANSFORMING
      database: ANALYTICS
      schema: READINESS
      threads: 8
```

This project has only been run on DuckDB. The SQL was written to be portable, but it has not been executed against Snowflake.
