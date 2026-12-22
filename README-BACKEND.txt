STUDYTOOLS AI — FRONTEND + BACKEND (FLAT FILE LAYOUT)

FILES (all files live in the repository root; no app/ or api/ folder is required):
- index.html, styles.css, app.js: browser frontend
- api-config.js: frontend backend URL setting
- server.js: Node.js backend and static-file server
- package.json: Node start script
- .env.example: environment variable template
- .gitignore: keeps secrets and node_modules out of Git

BACKEND FEATURES
- GET /api/health — confirms service status and whether AI credentials are configured
- POST /api/notes — generate source-grounded study notes
- POST /api/flashcards — generate flashcards from pasted study material
- POST /api/quiz — generate multiple-choice practice questions
- POST /api/ask — academic Q&A with optional source context
- Server-side OpenAI Responses API integration; API key never reaches the browser
- Request size validation, per-IP in-memory rate limiting, CORS allowlist, and bounded AI request timeouts

DEPLOY FRONTEND ON VERCEL
1. Keep the plain files in the repository root.
2. Vercel Framework Preset: Other. Root Directory: ./
3. Build Command: override and leave blank. Install Command: blank/default.
4. Output Directory: . (or the root/default static output, depending on the Vercel UI).

DEPLOY BACKEND ON RENDER
1. In Render, create a new Web Service and connect the same GitHub repository.
2. Runtime: Node. Root Directory: leave blank (repository root).
3. Build Command: npm install
4. Start Command: npm start
5. Add environment variables in Render: OPENAI_API_KEY (secret), OPENAI_MODEL (default gpt-6-luna), FRONTEND_ORIGIN (your exact Vercel site origin, e.g. https://studytools.in), RATE_LIMIT_MAX=25. PORT is supplied by Render automatically.
6. Deploy. Open https://YOUR-RENDER-SERVICE.onrender.com/api/health. It should return ok:true and aiConfigured:true.
7. Edit api-config.js in GitHub and set: window.STUDYTOOLS_API_BASE = "https://YOUR-RENDER-SERVICE.onrender.com";
8. Commit and push. Vercel will redeploy the frontend.

LOCAL TEST
- Install Node.js 20 or newer.
- Copy .env.example to .env and insert your OpenAI API key.
- Run: npm start
- Open: http://localhost:3000
- Health: http://localhost:3000/api/health

SECURITY / LIMITATIONS
- Never commit .env and never put OPENAI_API_KEY in api-config.js, app.js, or index.html.
- Set FRONTEND_ORIGIN to the exact production frontend origin.
- This starter has per-process in-memory rate limiting, but does not yet include user authentication, billing, per-user quotas, durable database storage, file uploads, PDF parsing, or YouTube/audio transcription. Do not treat it as a fully hardened public SaaS backend until authentication, abuse controls, and persistent usage accounting are added.
- AI provider usage may incur charges on your provider account. Check API pricing and usage limits.
