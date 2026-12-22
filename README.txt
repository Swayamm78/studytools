STUDYTOOLS AI — STATIC VERCEL BUILD

FILES (all in the repository root; no folders required)
- index.html
- styles.css
- app.js

DEPLOY TO VERCEL
1. In the GitHub repository connected to Vercel, remove the old Next.js project files and directories, including:
   - app/ or pages/
   - package.json
   - package-lock.json (if present)
   - next.config.ts / next.config.js
   - tsconfig.json
   - next-env.d.ts
   - public/ (if it is only from the old project and is empty)
2. Upload index.html, styles.css and app.js directly into the repository root.
3. In Vercel → Project → Settings → Build and Deployment:
   - Framework Preset: Other
   - Root Directory: ./
   - Build Command: Override enabled, leave EMPTY
   - Output Directory: leave default (root, shown as . if asked)
   - Install Command: leave empty/default; there is no package.json or dependency installation needed.
4. Save, then redeploy the latest commit (or push a new commit to GitHub).

WHY THIS VERSION FIXES THE ERROR
This is a plain HTML/CSS/JavaScript website. It has no Next.js dependency and no app/ or pages/ folder requirement. Vercel serves index.html directly from the repository root when the Framework Preset is Other and the build step is skipped.

CURRENT FUNCTIONALITY
- Responsive study dashboard and navigation
- Text-to-structured-notes utility (local browser processing, not a live AI model)
- Flashcard deck creation and review
- Multiple-choice practice quiz using the answer key the student provides
- Study planner with completion tracking
- Local browser library and dark mode

NOT YET CONNECTED
- OpenAI/Gemini API, PDF extraction, YouTube transcription, audio transcription, cloud accounts, Supabase, payments, or cloud synchronization.

All saved material remains in the current browser via localStorage. Do not enter sensitive or confidential material into this demo.
