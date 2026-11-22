# LINE Cron Answer Sync

## GAS direct Supabase sync

The LINE bot writes directly to Supabase REST API from GAS. The Vercel `/api/line-ingest` endpoint has been removed. Configure `SUPABASE_SECRET_KEY` in GAS Script Properties only; never place it in source, spreadsheet cells, or logs. See the `oogiriLineBot` README for setup and preflight steps.

## GAS processing and configuration

Full trigger list lives in the **oogiriLineBot README**. Summary:

1. Script Properties include `SUPABASE_SECRET_KEY`; `TSUKKOMI_GROUP_SHEET` is optional and falls back to `LINE_USERID`.

2. Time-driven triggers to schedule:
   - `cronSyncTextTopicsToTsukkomi` — every few minutes (answer sync)
   - `linePush` / `linePushImage` — when you want scheduled odai delivery
  - `cronRebuildUnusedImageSheet` — monthly (refresh「画像」by querying Supabase directly)

## Sync behaviour

- **Text and image** topics are processed. If the current odai is an `http(s)` URL, the payload uses `topic.kind: "image"` with `image` set to that URL (must be this project's Storage public URL).
- The script reads the designated group sheet (typically the LINE group ID, e.g. `Cb27b7a04b848b9e42bdcd2b21ba3313c`) from the bottom, collecting rows whose topic column matches the current odai stored in `H2`. It slices out rows that were already synced by remembering the most recent `回答ID` in `TSUKKOMI_LAST_SYNC_ANSWER_ID`.
- Each answer requires non-empty `回答`(B列), `回答者ID`(C列), and `回答ID`(G列). Rows missing these fields are skipped.
- In GAS, topic rows are created on demand (matching by title with `image IS NULL`). Profiles are looked up by `line_id`; new entries are created when necessary and their display names are updated when they change.
- Duplicate detection uses a `(profile_id, normalized text)` pair to keep the ingestion idempotent. Re-running the trigger with the same data is safe.

## Related

- Image upload / unused URLs: [image-upload.md](./image-upload.md)
- Image topics: `topic.kind: "image"` with `image` (Storage public URL) → `topics.image`. There is no `source_image` column.
- GAS triggers: `oogiriLineBot` README

