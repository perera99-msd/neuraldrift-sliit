# Zentio ERP — Cloud Deployment & Dual CI/CD Guide (`Release 3.1`)

**Team Neural Drift (SLIIT)** | **Live Production Endpoints:**  
- **Azure Container Apps (Primary):** [zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io](https://zentio-erp.lemonstone-9301a1f5.eastasia.azurecontainerapps.io/)  
- **Render Free Web Service (Secondary):** [zentio-erp.onrender.com](https://zentio-erp.onrender.com/)  
- **Docker Hub Registry:** [dimalshxperera/zentio-erp](https://hub.docker.com/r/dimalshxperera/zentio-erp)

Zentio ERP is packaged as a **single-port container** (`Dockerfile`, Port `8000`) that compiles the Next.js 15 frontend into static files (`project/web/out/`) and serves both the web UI (`/`) and the FastAPI + LangGraph multi-agent backend (`/api/*`) from one lightweight service.

---

## Architecture Overview for Free Hosting

```mermaid
flowchart LR
    DEV["GitHub Repo\n(main / develop)"] -->|Push / PR| GHA["GitHub Actions CI/CD\n(Free Tier)\n455 Tests + Next.js Build + SHA-256 Lock"]
    GHA -->|Secret-Gated POST| RENDER["Render Free Web Service\n(Docker, Port 8000)\nOR Azure for Students"]
    RENDER -->|Tier 1 Primary DB| NEON[("Neon PostgreSQL\nFree Tier (0.5 GB)")]
    RENDER -.->|Tier 2 Automatic Failover| SQLITE[("Local SQLite\n(Ephemeral Fallback)")]
    RENDER -->|10-Slot Key Chain| LLM["Free-Tier LLM APIs\n(Gemini / Groq / OpenRouter)"]
```

---

## Option 1 (Recommended): Render Free Web Service + Neon PostgreSQL

This is the fastest zero-cost path with automatic GitHub CI/CD triggers and **no paid add-ons**.

### Step 1: Provision a Free Neon PostgreSQL Database (Tier 1 DB)
1. Sign up at [neon.tech](https://neon.tech) (Free Tier: 0.5 GB storage, 190 compute hours/month, no credit card required).
2. Create a new project (e.g., `zentio-erp-prod`) in the **Singapore (`ap-southeast-1`)** region.
3. Copy the **Pooled Connection String** (`postgresql://user:password@ep-...-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`).
   - *Note:* Zentio's `project/erp/database.py` automatically normalizes `postgresql://` → `postgresql+asyncpg://` and handles TLS `sslmode` cleanly.

### Step 2: Deploy on Render Free Web Service via `render.yaml`
1. Sign up at [render.com](https://render.com) with your GitHub account.
2. Click **New +** → **Blueprint** (or **Web Service** → select your `neuraldrift-sliit` repository).
3. Render automatically detects [`render.yaml`](../render.yaml) (`plan: free`, `runtime: docker`, `healthCheckPath: /api/health`).
4. In the Render Dashboard → **Environment**, populate the secret variables (`sync: false`):
   - `JWT_SECRET`: Generate a strong 64-char hex secret locally:
     ```powershell
     python -c "import secrets; print(secrets.token_hex(32))"
     ```
   - `NEON_DATABASE_URL`: Paste your Neon pooled PostgreSQL URL from Step 1.
   - `LLM_API_KEY_1` *(optional but recommended)*: Paste your free-tier Gemini (`AIza...`), Groq (`gsk_...`), or OpenRouter (`sk-or-...`) API key. You can add up to `LLM_API_KEY_10`.
5. Click **Apply / Deploy**. Render builds the multi-stage `Dockerfile` and exposes your live HTTPS URL (e.g., `https://zentio-erp.onrender.com`).
6. Verify deployment by visiting `https://<your-service>.onrender.com/api/health`.

### Step 3: Connect GitHub Actions Free Auto-Deploy Hook
1. In Render Dashboard → your `zentio-erp` service → **Settings** → copy the **Deploy Hook URL**.
2. In your GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   - **Name:** `RENDER_DEPLOY_HOOK_URL`
   - **Secret:** Paste your Render Deploy Hook URL.
3. Now every push to `main` runs all 455 tests, the Next.js build, and the 90-case SHA-256 benchmark gate in [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml), then automatically triggers a clean Render deployment!

### Handling Render Free Tier Spin-Down Before Live Demos / Judging
- Render Free Web Services spin down after **15 minutes of inactivity** (750 free hours/month) and take ~30–60 seconds to cold-start on the first request.
- **Pre-Demo Checklist:** Open `https://<your-service>.onrender.com/api/health` **2 minutes before** your demo or judge Q&A session so the container is warm and responds in milliseconds.
- **Persistence:** Because Render's local disk is ephemeral, always keep `NEON_DATABASE_URL` configured so all sales, POs, GRNs, tenants, and RBAC changes persist permanently across restarts.

---

## Option 2: Azure for Students (Free Student Credit & Free Container Allowance)

SLIIT students can deploy Zentio ERP on Microsoft Azure with **zero credit card required**.

### Step 1: Activate Azure for Students
1. Go to [azure.microsoft.com/en-us/free/students](https://azure.microsoft.com/en-us/free/students/) and verify with your SLIIT university email (`@my.sliit.lk`).
2. You receive **$100 free credit (valid 12 months)** plus **Always-Free grants** (including Azure Container Apps free monthly grant: 180,000 vCPU-seconds & 360,000 GiB-seconds).
3. *Safety Guard:* In Azure Portal → **Cost Management + Billing** → **Budgets**, create a `$10` alert so your student credit is never accidentally drained.

### Step 2: Deploy Single-Port Container to Azure Container Apps (Free Grant)
1. Install Azure CLI (`az login`).
2. Create a Resource Group in Southeast Asia:
   ```bash
   az group create --name rg-zentio-erp --location southeastasia
   ```
3. Deploy directly from source (`Dockerfile`) using Azure Container Apps:
   ```bash
   az containerapp up \
     --name zentio-erp \
     --resource-group rg-zentio-erp \
     --location southeastasia \
     --source . \
     --ingress external \
     --target-port 8000
   ```
4. Configure environment variables securely (never hardcode in files):
   ```bash
   az containerapp update \
     --name zentio-erp \
     --resource-group rg-zentio-erp \
     --set-env-vars \
       APP_ENV=production \
       DEMO_MODE=true \
       DB_FAILOVER_ENABLED=true \
       LOGIN_EMAIL_ENABLED=false \
       JWT_SECRET="<generated-64-char-hex>" \
       NEON_DATABASE_URL="<your-neon-postgres-url>" \
       LLM_API_KEY_1="<your-free-llm-key>"
   ```
5. Scale-to-zero (`--min-replicas 0 --max-replicas 1`) keeps usage comfortably within the free monthly grant.

---

## Option 3: Why Vercel Free (Hobby) Is Frontend-Only

| Platform | Best Fit for Zentio ERP | Why |
| :--- | :--- | :--- |
| **Render Free Web Service** | **Full-Stack Single-Port (Recommended)** | Runs `Dockerfile` natively (FastAPI + LangGraph + SQLAlchemy + static Next.js export on Port 8000) with `/api/health` checks and free deploy webhooks. |
| **Azure for Students** | **Full-Stack Container / Finals Backup** | Runs the exact same single-port `Dockerfile` on Azure Container Apps with student credits and Southeast Asia low latency. |
| **Vercel Free (Hobby)** | **Static Frontend Preview Only** | Vercel Hobby excels at hosting static Next.js exports (`project/web/out/`) or lightweight serverless JS functions, but does **not** natively run long-lived Python ASGI servers, persistent LangGraph `MemorySaver` sessions, or SQLite Tier-2 failover files. If you preview the UI on Vercel, point `NEXT_PUBLIC_API_URL` at your Render or Azure backend URL. |

---

## GitHub Actions Dual CI/CD Reference

Zentio ERP automates both continuous integration and multi-cloud deployment using two workflows under `.github/workflows/`:

### 1. `.github/workflows/ci-cd.yml` (Quality Gates & Render Webhook)

| Job | Trigger | What It Verifies |
| :--- | :--- | :--- |
| `backend-test` | Push & PR (`main`, `develop`) | Python 3.11 syntax/import check + all **455 Pytest tests** (`0` failures, offline deterministic mode). |
| `frontend-build` | Push & PR (`main`, `develop`) | Node 20 `npm ci` + `npm run build` + verifies `project/web/out/index.html` static export. |
| `benchmark-lock` | After `backend-test` & `frontend-build` | Verifies locked 90-case benchmark SHA-256 across both Linux LF (`e205a1b0...`) and Windows CRLF (`56930919052bbb3328be524ca3d5fe6cc4a30c5b06207299207b6853e45dc99e`). |
| `render-deploy` | Push to `main` (or manual dispatch) | Sends a `POST` to `secrets.RENDER_DEPLOY_HOOK_URL` if configured; skips cleanly with an informational message if unset. |

### 2. `.github/workflows/deploy-azure.yml` (Docker Hub + Azure Container Apps CD)

Automatically triggers on every push to `main` (or manual dispatch):
1. Builds the multi-stage [`Dockerfile`](../Dockerfile) (`node:20-alpine` UI build + `python:3.11-slim` FastAPI server).
2. Pushes `dimalshxperera/zentio-erp:<sha>` and `dimalshxperera/zentio-erp:latest` to Docker Hub.
3. Authenticates using Microsoft Entra ID service principal (`zentio-erp-github-cd`) and updates Azure Container App `zentio-erp` in resource group `ZentioERP-RG` (`East Asia`, `0.0.0.0:8000`).

### Required Repository Secrets (GitHub Settings -> Actions)

| Secret | Workflow | Purpose |
| :--- | :--- | :--- |
| `RENDER_DEPLOY_HOOK_URL` | `ci-cd.yml` | Triggers automatic rebuild/deploy on Render Free Web Service |
| `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | `deploy-azure.yml` | Publishes tagged container images to Docker Hub |
| `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_SUBSCRIPTION_ID`, `AZURE_TENANT_ID` | `deploy-azure.yml` | Service principal credentials for `az containerapp update` |
