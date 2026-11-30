# Kanjavu Sugunan

A mobile-friendly liquid-glass chatbot using GitHub Pages and a Cloudflare Worker secure proxy for Gemini.

## Publish the website
1. Open Settings → Pages in this repository.
2. Choose Deploy from a branch.
3. Select branch main and folder /public, then Save.
4. Wait for your GitHub Pages URL.

## Deploy the AI backend
1. In Cloudflare, open Workers & Pages and create a Worker named kanjavu-sugunan-api.
2. Replace the starter code with the full contents of worker/worker.js, then Deploy.
3. In Worker settings → Variables and Secrets, add a secret named GEMINI_API_KEY and paste your Gemini API key as its value.
4. Save/deploy and copy the Worker URL.

Never put your Gemini API key in this repository or in index.html. Keep it only as a Cloudflare Worker secret.

## Connect website and Worker
1. Edit public/index.html in GitHub.
2. Find PASTE_YOUR_CLOUDFLARE_WORKER_URL_HERE and replace it with your Worker URL, keeping the quotation marks.
3. Commit the change.

## Notes
- The latest 40 messages are stored in this browser on this device only; this is not permanent cross-device memory.
- CORS is open for easy setup. For a public production site, restrict it to your exact GitHub Pages origin.
- Gemini free quotas and pricing can change. Check current terms; free use is not guaranteed forever.