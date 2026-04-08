# Receipt Expense Tracker 🧾

> Send a photo of any bill on WhatsApp → AI reads it → Auto-tracks in Google Sheet

Built in Tamil Nadu 🇮🇳 to solve a real problem: **"Where did my money go this month?"**

---

## What It Does

```
📸 Take photo of any receipt
📱 Send via WhatsApp (or upload on web)
🤖 Claude AI reads it — shop, items, amount, category
📊 Auto-adds to Google Sheet
📈 Type "summary" → get monthly breakdown
```

No typing. No app. No tracking pain.

---

## Demo

```
You: [photo of grocery bill]
Bot: ✅ Receipt Processed!
     🏪 SSS Shanthi Store
     📅 2026-04-08
     🛒 Elaichi, Jeera, Besan Flour
     📁 Groceries
     💰 ₹650
```

---

## Tech Stack

- **Node.js** + Express
- **Claude Vision API** (Anthropic) — reads receipts
- **Google Sheets API** — stores data
- **Twilio WhatsApp** (sandbox / Business API) — messaging interface
- **Multer** — handles photo uploads

---

## Setup

### 1. Clone & Install

```bash
git clone https://github.com/YOUR_USERNAME/receipt-expense-tracker.git
cd receipt-expense-tracker
npm install
```

### 2. Get API Keys

- **Anthropic API key** → [console.anthropic.com](https://console.anthropic.com)
- **Twilio account + WhatsApp sandbox** → [twilio.com](https://twilio.com)
- **Google Cloud service account** → [console.cloud.google.com](https://console.cloud.google.com)
  - Enable Google Sheets API
  - Create service account
  - Download JSON key
  - Save as `service-account.json` in project root

### 3. Create Google Sheet

- Create a new Google Sheet
- Name first tab: `Expenses`
- Headers in Row 1: `Date | Shop | Items | Amount | Category | Timestamp`
- Share the sheet with your service account email (Editor access)
- Copy the Sheet ID from URL

### 4. Environment Variables

Copy `.env.example` to `.env` and fill in:

```bash
ANTHROPIC_API_KEY=sk-ant-xxxxx
GOOGLE_SHEETS_ID=your-sheet-id
GOOGLE_SERVICE_ACCOUNT_KEY=./service-account.json
TWILIO_ACCOUNT_SID=ACxxxxx
TWILIO_AUTH_TOKEN=xxxxx
PORT=3000
```

### 5. Run

```bash
npm start
```

You'll see:
```
🧾 Receipt Expense Tracker
   http://localhost:3000
```

---

## Connect WhatsApp (Twilio Sandbox)

1. Sign up at [twilio.com](https://twilio.com) (free trial)
2. Activate WhatsApp Sandbox
3. Send `join <sandbox-code>` from your WhatsApp to the Twilio number
4. Run [ngrok](https://ngrok.com) to expose your local server: `ngrok http 3000`
5. In Twilio Console → Sandbox Settings → set "When a message comes in":
   `https://your-ngrok-url.ngrok.io/whatsapp`
6. Send a receipt photo from WhatsApp to the Twilio number → magic happens

---

## API Routes

```
POST  /whatsapp        Twilio webhook (incoming WhatsApp messages)
POST  /upload          Web upload (form-data: receipt)
GET   /summary         Current month expense summary (JSON)
GET   /api/health      Health check
GET   /                Web UI for uploads
```

---

## Web UI

Open `http://localhost:3000` to use the dark-mode web upload interface.
Upload a receipt → see extracted data → check Google Sheet.

---

## How It Works

1. User sends bill photo via WhatsApp
2. Twilio webhook → server receives the message
3. Server downloads the image from Twilio (with auth)
4. Claude Vision API reads the image → extracts shop, date, items, amount, category
5. Server adds a row to Google Sheet
6. Server replies via Twilio with the extracted data
7. User can type "summary" → server calculates monthly totals → sends report

---

## Roadmap

- [ ] Multi-user support (Google login + auto-create sheet per user)
- [ ] Monthly auto-report (cron job → WhatsApp summary on 1st of each month)
- [ ] PDF export for CA filing
- [ ] Multi-currency support
- [ ] Custom categories per user
- [ ] Pie chart in summary

---

## Contributing

Contributions welcome! Found a bug or want a feature? Open an issue.

---

## License

MIT — use it freely. If you build something with it, tag me on Instagram: [@selvaraj.sivasankar](https://instagram.com/selvaraj.sivasankar)

---

## Built By

[Selvaraj Sivasankar](https://instagram.com/selvaraj.sivasankar) — Fullstack dev from Tamil Nadu, building AI tools in public.

Follow on Instagram for more "I built this" reels in Tamil 🚀
