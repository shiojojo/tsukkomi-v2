# Image Upload

Storage public URLs are the source of truth for LINE image odai (not Google Drive).

## Local CLI (only catalog upload path)

Drop photos into **`local-images/inbox/`** with any filenames, then:

```bash
# .env.local needs VITE_SUPABASE_URL + SUPABASE_SECRET_KEY
pnpm upload:images
pnpm upload:images -- --dry-run
```

- Always output **JPEG** via macOS **`sips`**: max edge **800px**, quality **75** (no npm image packages / no `allowBuilds` for sharp)
- Moves each inbox file to **`local-images/done/<hash>.jpg`** (same name as the Storage object)
- Stdout: one `publicUrl` per line (paste into sheet「画像」B, or GAS `appendImagePublicUrl`)
- Stderr: progress / summary
- Optional paths: `pnpm upload:images -- ./other.png`
- Input: `jpg/png/gif/heic` (non-recursive). WebP is not supported by sips — convert first if needed.
- **macOS only** (supply-chain: avoid native npm postinstall for image processing)

There is **no** server `/api/upload-image`. Catalog writes go through this CLI.

## Relationship to LINE answer sync

| Step | What |
|------|------|
| Add image to pool | `pnpm upload:images` → Storage → `publicUrl` |
| LINE shows odai | Sheet「画像」uses that `publicUrl` |
| Answers sync | GAS sends the image topic's existing Storage public URL directly to Supabase; no re-upload |

## Env for CLI

- CLI: `VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`; optional `STORAGE_BUCKET` / `STORAGE_FOLDER`

## Unused image list

GAS lists Storage objects and used `topics.image` rows directly from Supabase, then compares filename stems (hashes). No Vercel API or Edge Function is involved.

LINE bot (`oogiriLineBot`):

- Daily 「写真」 / `linePushImage`: random from spreadsheet「画像」only (no API).
- Monthly (or manual): `cronRebuildUnusedImageSheet` / `rebuildUnusedImageSheet` directly queries Supabase and replaces「画像」with unused URLs. If fetching fails, the sheet is left unchanged.

See the bot README for which GAS functions to put on triggers.
