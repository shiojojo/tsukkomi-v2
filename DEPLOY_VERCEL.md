# Vercel Deployment

This project deploys a React Router v7 SSR build to Vercel.

## Build Settings

The repository includes `vercel.json`.

- Install command: `corepack enable && corepack prepare pnpm@10.29.3 --activate && pnpm install --frozen-lockfile`
- Build command: `pnpm run build`
- Output directory: `build/client`
- Node.js: `22.x`

`package.json` pins:

```json
"packageManager": "pnpm@10.29.3",
"engines": {
  "node": "22.x",
  "pnpm": ">=10.26.0 <11"
}
```

## Environment Variables

Set these in Vercel Project Settings for each target environment that runs the app.

```text
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_PUBLIC_KEY=<your-publishable-or-anon-key>
SUPABASE_SECRET_KEY=<your-service-role-key>
```

Optional:

```text
STORAGE_BUCKET=images
STORAGE_FOLDER=line-sync
```

LINE bot synchronization and unused-image listing run from GAS directly against Supabase; Vercel does not expose those endpoints. Catalog uploads use local `pnpm upload:images` (see `docs/image-upload.md`).

Important:

- Do not create `VITE_SUPABASE_SECRET_KEY`.
- Any `VITE_` variable can be bundled into client code.
- `SUPABASE_SECRET_KEY` is required by server-side app loaders and must remain server-only while the Vercel-hosted web app is deployed.

## Dependency Security

pnpm security hardening is configured in `pnpm-workspace.yaml`.

- `minimumReleaseAge: 10080`
- `blockExoticSubdeps: true`
- `trustPolicy: no-downgrade`
- `allowBuilds` currently allows only reviewed build-script dependencies.
- `dangerouslyAllowAllBuilds: false`
- `strictDepBuilds: true`

If install fails because a package wants to run a build script, review it locally with:

```bash
pnpm approve-builds
```

Only add reviewed packages to `allowBuilds`. Do not bypass this with `dangerouslyAllowAllBuilds: true`.

## Troubleshooting

- If `/topics` works but `/answers` or `/answers/favorites` fails, check `SUPABASE_SECRET_KEY` in the Vercel runtime environment.
- If `/answers` loads but filters such as `minScore`, `author`, or `sortBy` do not apply only in production, verify the production SSR build. The answers loader should statically import `createListLoader`, and `createListLoader` should call `parseAnswersFilterParams` directly for answers routes.
- If build logs mention Node `24.x`, check that `package.json` still says `"node": "22.x"`.
- If install logs do not mention pnpm `10.29.3`, check `packageManager` and `ENABLE_EXPERIMENTAL_COREPACK` if your Vercel project requires it.
- Local catalog upload (`pnpm upload:images`) uses macOS `sips` — no `sharp` in this repo.

Useful production data check:

```bash
curl -L 'https://<deployment>/answers.data?author=&sortBy=newest&q=&minScore=1&fromDate=&toDate='
```

The response should include `minScore` and should not return unfiltered answer totals.
