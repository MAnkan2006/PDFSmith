# PageSmith

Privacy-first PDF toolkit by **ManTools' Pvt. Ltd.**, built with React, Vite, Tailwind CSS, `pdf-lib`, `pdfjs-dist`, and a lightweight Express backend for Ghostscript (`compress`) and `qpdf` (`protect` / `unlock`).

## Architecture

- **Browser-first processing:** Merge, Split, Organize, Images to PDF, PDF to Images, Watermark, Page Numbers, Crop, Annotate, Sign, Redact, OCR, Compare, and Edit Metadata run locally in the browser. Files never leave the user's device.
- **Server-only operations:** Compress (`gs` with `-dSAFER`), Protect (`qpdf`), and Unlock (`qpdf`) upload to temporary isolated storage (`os.tmpdir()/pdfforge`) and delete files immediately after streaming the result.
- **No database in v1.**

## Local Setup

### Prerequisites
- Node.js 20+
- Optional for server tools (`compress`, `protect`, `unlock`): `gs` (Ghostscript) and `qpdf` installed on your `PATH`, or run the backend via `server/Dockerfile`.

### 1. Install dependencies
```bash
npm --prefix client install
npm --prefix server install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` if you want custom values:
- `client/.env`:
  - `VITE_API_URL` — Leave empty in development (uses Vite `/api` proxy). Set to your deployed backend origin (e.g. `https://pdfforge-server.onrender.com`) in production.
- `server/.env`:
  - `PORT` — Server port (default `5000`).
  - `CLIENT_URL` — Allowed CORS origin (default `http://localhost:5173`).

### 3. Run dev servers
```bash
npm --prefix server run dev
npm --prefix client run dev
```
Open `http://localhost:5173/`.

## Adding a New Tool

1. Register the tool in `client/src/tools.config.js`:
   ```js
   { id: 'mytool', path: '/my-tool', name: 'My Tool', desc: 'Short summary', category: 'edit', accent: '#1E88E5' }
   ```
2. Create `client/src/tools/MytoolTool.jsx` (PascalCase of `id` + `Tool.jsx`) exporting a default functional React component.
3. `ToolPage.jsx` automatically lazy-loads and code-splits the tool via `import.meta.glob('../tools/*Tool.jsx')`.
4. Run `node client/scripts/generate-sitemap.mjs` to refresh `client/public/sitemap.xml`.

## Deployment

- **Client (Vercel):** Deploy `client/` using `client/vercel.json` for SPA fallback routing and set `VITE_API_URL`.
- **Server (Render):** Deploy `server/` as a Docker web service using `server/render.yaml` and `server/Dockerfile`, and set `CLIENT_URL` to your Vercel domain.
