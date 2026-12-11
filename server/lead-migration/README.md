# Lead migration

Bulk import of purchased contact databases (xlsx or csv) into `contact_pool`, separate from the app's own migrations.

    npm run leads:migrate
    npm run leads:import -- drive:FILE_ID
    npm run leads:import -- path/to/file.xlsx --limit 100000

Flags: `--limit N`, `--batch N`, `--country US`, `--force` (re-run a finished file).

- Own migration history table (`knex_lead_migrations`), so `npm run migrate` is unaffected.
- Files already marked done in `contact_import_files` are skipped; rows already in the pool are skipped by `dedupe_key` (email, else a hash of company, name and phone).
- Columns are matched by header name, so column order can differ between files.
- Drive files download to a temp folder and are deleted after each import.
