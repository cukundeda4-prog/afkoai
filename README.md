# Afko Bot AI

A zero-build, bilingual (Bosnian & English) voice assistant built with plain HTML, CSS, vanilla JavaScript, and Vercel serverless functions powered by Gemini.

## File Structure

- `/index.html` — Single-screen interface
- `/style.css` — Mobile-first dark glassmorphism styles
- `/app.js` — ES2017 client logic (SpeechRecognition, audio unlock, WAV playback, speechSynthesis fallback)
- `/api/chat.js` — Serverless function calling Gemini for short conversational replies
- `/api/tts.js` — Serverless function calling Gemini TTS and returning `audio/wav`
- `/README.md` — Deployment guide

## Deploy to Vercel

1. **Upload to GitHub**: Push these files to a new GitHub repository.
2. **Import into Vercel**: In the Vercel dashboard, click **Add New... > Project** and import your GitHub repository.
3. **Configure Project**:
   - **Framework Preset**: `Other`
   - **Build Command**: leave empty (no build step required)
   - **Output Directory**: leave empty / default
4. **Add Environment Variable**:
   - Go to **Project Settings > Environment Variables**.
   - Add `GEMINI_API_KEY` with your Gemini API key.
5. **Redeploy**: Trigger a redeploy (or push a commit) so the serverless functions pick up `GEMINI_API_KEY`.
