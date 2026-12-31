# Gut & Nutrition Tracker (Standalone Local-First PWA)

A private, installable, offline-first Progressive Web App for tracking daily nutrition (fiber, sugar, carbs, calories, protein, fat), water intake, bowel movements (Bristol Stool Scale 1–7), medications/supplements, gut symptoms, and weight.

**Live Cloudflare Workers Domain (Encrypted Sync + PWA):**
https://health.littlebithoney.com

**GitHub Pages Mirror (Local-Only):**
https://ghaydu09-oss.github.io/gut-nutrition-tracker/

## Key Features
- **100% Local-First & $0 to Run:** All health logs stay strictly on-device in IndexedDB (`Dexie.js`). No backend server or sign-in required.
- **Today Dashboard:** Daily summary rings for Fiber, Sugar, Carbs, and Water, quick-add water (`+8/+12/+16 oz` + undo), compact Weight card, daily/as-needed meds checklist, and editable timeline.
- **4 Food Input Methods → Shared Editable Review Card:**
  - Barcode scanner (`html5-qrcode` + free Open Food Facts API)
  - Offline Nutrition Facts OCR (`tesseract.js`)
  - Optional Multi-Provider BYOK AI Meal Photo (OpenRouter, Groq, Google Gemini, or Custom OpenAI-Compatible)
  - Saved **My Meals** & fast Manual Entry
- **Gut & Symptom Checker:** Visual Bristol 1–7 selector, symptom chips, time since last BM, data-grounded 7-day personalized insights, interactive symptom checker, and red-flag safety checks.
- **Weight Tracking & Import:** Import from **Renpho CSV**, **Apple Health (`export.xml`)** (2 MB chunked local streaming), or **1-Tap Apple Shortcut** (`/?weights=YYYY-MM-DD:145.2`).
- **Trends & Doctor Reports:** 7d/14d fiber & water vs. Bristol BM correlation chart, weight trend chart, printable **Doctor Summary PDF** (`jspdf`), and raw **CSV** export.

## Privacy & Disclaimer
- Your bowel logs, medications, weight, and food history never leave your device unless you explicitly export a backup or report.
- If you enable optional BYOK AI Photo Estimation, only the compressed meal photo and optional note are sent directly to your selected provider using your own key stored in `localStorage`.
- *For personal tracking and informational purposes only. Not medical advice.*

## Deploy to Cloudflare Workers (`health.littlebithoney.com`)
`wrangler.jsonc` is already configured with the `health.littlebithoney.com` custom domain route and the `SYNC_VAULT` KV namespace.

```bash
# 1. Sign in to Cloudflare once
npx wrangler login

# 2. Build & deploy (automatically creates DNS + SSL for health.littlebithoney.com)
npm run cf:deploy
```

Optionally put `health.littlebithoney.com` behind **Cloudflare Access** (free up to 50 users) for an extra email-code login gate.

## Local Development
```bash
npm install
npm run dev
```

To build for production or GitHub Pages:
```bash
npm run build
GITHUB_PAGES=true npm run build
```
