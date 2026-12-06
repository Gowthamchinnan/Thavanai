# Local Development & Startup Guide — Siva Thul Finance

**Last Updated:** December 6, 2026  
**Prerequisites:** Node.js `22+`, npm, Git, and Neon / PostgreSQL access configured in private `.env`.

---

## 1. Initial Setup (One-Time Per Machine)

1. **Install dependencies:**
   ```powershell
   npm install
   ```
   *(Automatically runs `prisma generate` for both tenant `@prisma/client` and control `@prisma/control-client` via `postinstall`.)*

2. **Verify `.env` (private, git-ignored):**
   - Point all five local schema-isolated URLs to your dedicated `thavanai Try Demo` Neon project (never production client databases):
     - `DEMO_DATABASE_URL` (`?schema=public&sslmode=require`)
     - `CONTROL_DATABASE_URL` (`?schema=dev_control&sslmode=require`)
     - `DATABASE_URL` (`?schema=dev_app&sslmode=require`)
     - `TEST_DATABASE_URL` (`?schema=dev_test&sslmode=require`)
     - `E2E_DATABASE_URL` (`?schema=dev_e2e&sslmode=require`)
   - Ensure `AUTH_SECRET`, `CLIENT_DB_ENCRYPTION_KEY`, `CONTROL_FINGERPRINT_KEY`, `CRON_SECRET`, `NEXTAUTH_URL="http://localhost:3000"`, and `AUTH_TRUST_HOST="true"` are configured.

3. **Generate both Prisma Clients explicitly (when schemas change or fresh clone):**
   ```powershell
   npm run db:generate
   ```
   *(Runs `prisma generate` for tenant schema and `prisma generate --config=prisma/control.config.ts` for Control DB; does NOT touch any database.)*

4. **Apply migrations (only on isolated dev schemas):**
   > **WARNING:** Never run migrations or seeds against `SIVA_Client 1`, `Maha Client 2`, or Demo `public`. Always use dedicated `--config=prisma/control.config.ts` scripts for `dev_control`.
   ```powershell
   npm run db:control:deploy
   npm run platform:setup -- --local-dev
   npm run db:deploy
   ```

---

## 2. Starting & Stopping the Application Locally

### Start Development Server
```powershell
npm run dev
```
Open **http://localhost:3000** in your browser (automatically redirects `/` -> `/dashboard`, and if unauthenticated redirects to `/login`).

### Start Production Build Locally (Recommended for Verification & Performance)
```powershell
npm run build
npm run start
```
Open **http://localhost:3000** in your browser. Log in as Platform Admin (`gowtham@admin` / local dev password configured via `platform:setup -- --local-dev`) to access `/platform-admin`.

### Stop the Server
Press **`Ctrl + C`** in the terminal running Next.js.

---

## 3. All Verified Package Scripts (`package.json`)

| Command | Purpose | Connects to Database? |
| :--- | :--- | :--- |
| `npm run dev` | Starts Next.js development server (`http://localhost:3000`) | Yes (`CONTROL_DATABASE_URL`, `DATABASE_URL`, `DEMO_DATABASE_URL`) |
| `npm run db:generate` | Generates tenant `@prisma/client` and control `@prisma/control-client` (`--config=prisma/control.config.ts`) | No |
| `npm run db:control:generate` | Generates Control DB `@prisma/control-client` only | No |
| `npm run db:control:deploy` | Deploys `prisma/control-migrations` to `CONTROL_DATABASE_URL` (`dev_control`) | Yes (`CONTROL_DATABASE_URL` only) |
| `npm run db:control:status` | Checks migration status for `CONTROL_DATABASE_URL` | Yes (`CONTROL_DATABASE_URL` only) |
| `npm run platform:setup -- --local-dev` | Ensures local Platform Admin account exists in `CONTROL_DATABASE_URL` | Yes (`CONTROL_DATABASE_URL` only) |
| `npm run db:deploy` | Deploys tenant `prisma/migrations` to `DATABASE_URL` (`dev_app`) | Yes (`DATABASE_URL` only) |
| `npm run typecheck` | Runs `tsc --noEmit` static TypeScript validation | No |
| `npm run lint` | Runs `eslint .` code quality/lint checks | No |
| `npm run test:unit` | Runs Vitest unit & security tests (`23` files, `141` tests, mocked DB) | **No (safe mocked DB)** |
| `npm run test:integration` | Runs DB integration suite (`tests/integration/lifecycle.test.ts`, `8` tests) | Yes — **requires `TEST_DATABASE_URL` (`dev_test` / `*_test`)** |
| `npm run test:e2e` | Builds isolated `.next-e2e` and runs Playwright browser suite (`2` tests) | Yes — **requires `E2E_DATABASE_URL` (`dev_e2e` / `*_e2e`)** |
| `npm run build` | Runs `db:generate` + compiles production Next.js bundle | **No** (`NEXT_PHASE=phase-production-build`) |
| `npm run start` | Serves the compiled production `.next` build (`http://localhost:3000`) | Yes |
| `npm run admin:setup` | Creates/resets an `Admin` row in single-tenant `DATABASE_URL` | Yes (`DATABASE_URL` only) |

---

## 4. Testing Demo Mode & Checking Failures

1. With `DEMO_DATABASE_URL` configured in `.env` (separate from `DATABASE_URL`), open `http://localhost:3000/login` and click **Try Demo**.
2. A temporary schema (`demo_<hex>`) is provisioned in `DEMO_DATABASE_URL` and you enter the isolated workspace displaying the amber **DEMO MODE** banner (`Exit Demo`).
3. Clicking **Exit Demo** destroys **only your** demo schema and returns to `/login`.
4. **What happens if Demo DB is unavailable or expires:** Requests fail closed cleanly (`DemoUnavailableError` -> redirect to `/login?error=demo_unavailable`) and **never** fall back to `DATABASE_URL`.
5. **If `DEMO_DATABASE_URL` is blank:** Regular admin login continues working cleanly using `DATABASE_URL`; clicking **Try Demo** displays `"Demo database is not configured. Please add DEMO_DATABASE_URL in environment settings and redeploy."` cleanly without touching Production.

---

## 5. Isolated Test Databases (`test:integration` & `test:e2e`)

`tests/integration/lifecycle.test.ts` and `tests/e2e/global-setup.ts` refuse to run against `public`, `DATABASE_URL`, `CONTROL_DATABASE_URL`, or `DEMO_DATABASE_URL`. In local Neon mode (`thavanai Try Demo`), `TEST_DATABASE_URL` targets `?schema=dev_test` and `E2E_DATABASE_URL` targets `?schema=dev_e2e`.

- `tests/e2e/global-setup.ts` sets `PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK="true"` for Neon PgBouncer migration compatibility.
- `playwright.config.ts` overrides `CONTROL_DATABASE_URL: ""` inside its test web server environment so E2E tests always exercise tenant auth cleanly in `.next-e2e`.

Run the suites cleanly:
```powershell
npm run test:integration
npm run test:e2e
```

---

## 6. Common Startup Issues

- **Login shows `"Database connection is waking up"`:** Check `DATABASE_URL` in `.env`. On a fresh Neon branch waking from scale-to-zero, wait 2–3 seconds and retry.
- **Port `3000` already in use:** Stop the older Node process or run `npx next dev -p 3001` (update `NEXTAUTH_URL="http://localhost:3001"` if testing Auth redirects).
- **Windows `EPERM: operation not permitted, mkdir .next\...` during `npm run build`:** Close any running `npm run dev` / antivirus lock on `.next` and retry `npm run build`.
