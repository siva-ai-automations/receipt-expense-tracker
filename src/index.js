const Anthropic = require("@anthropic-ai/sdk");
const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const upload = multer({ dest: path.join(__dirname, "..", "uploads") });

// Serve the web UI
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --- Config ---
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const SHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SERVICE_ACCOUNT_KEY = process.env.GOOGLE_SERVICE_ACCOUNT_KEY || "./service-account.json";
const USE_SHEETS = SHEET_ID && fs.existsSync(SERVICE_ACCOUNT_KEY);

// In-memory store (fallback when Google Sheets not configured)
const localExpenses = [];

// --- Claude Vision: Read Receipt ---
async function readReceipt(imagePath) {
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

  const imageData = fs.readFileSync(imagePath);
  const base64Image = imageData.toString("base64");

  // Detect mime type from extension
  const ext = path.extname(imagePath).toLowerCase();
  const mimeMap = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
  const mimeType = mimeMap[ext] || "image/jpeg";

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1024,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: mimeType, data: base64Image },
          },
          {
            type: "text",
            text: `You are a receipt/bill reader. Read this image CAREFULLY and extract data.

IMPORTANT RULES:
1. READ EVERY LINE on the receipt. Do NOT summarize or generalize.
2. "items" must list ACTUAL item names you can read on the bill.
   NEVER write generic text like "Various items" or "Grocery items".
   If you can read "Paracetamol, Crocin, Bandage" — write exactly that.
   If text is blurry, write what you can read best, even partial words.
3. "category" must be based on WHAT THE SHOP ACTUALLY IS:
   - Hospital, clinic, pharmacy, medical store, lab, diagnostic → "Health"
   - Restaurant, hotel, cafe, bakery, sweets shop → "Food & Dining"
   - Supermarket, grocery, kirana, vegetables, provisions → "Groceries"
   - Petrol bunk, gas station, auto, taxi, Ola, Uber, bus, train → "Transport"
   - Electricity, water, phone, internet, gas cylinder, DTH → "Bills & Utilities"
   - Clothing, electronics, Amazon, Flipkart, mall → "Shopping"
   - Movie, gaming, park, OTT subscription → "Entertainment"
   - Anything else → "Other"
4. Look at shop name, header, logo, address — these tell you the category, NOT just the items.
5. total_amount = the FINAL amount paid (Grand Total / Bill Total / Net Payable)
6. date in YYYY-MM-DD format. Use today if not visible.

Return ONLY this JSON:
{
  "shop_name": "exact shop/business name from the bill",
  "date": "YYYY-MM-DD",
  "items": "actual item names, comma separated, as read from bill",
  "total_amount": number,
  "category": "one of the categories above"
}

No explanation. Just JSON.`,
          },
        ],
      },
    ],
  });

  const text = response.content[0].text;
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Could not parse AI response as JSON");
  return JSON.parse(jsonMatch[0]);
}

// --- Google Sheets: Add Row ---
async function addToSheet(data) {
  // Use receipt date if valid, otherwise today
  const receiptDate = data.date;
  const parsed = new Date(receiptDate);
  const isValidDate = !isNaN(parsed.getTime()) && parsed.getFullYear() >= 2020;
  const trackingDate = isValidDate ? receiptDate : new Date().toISOString().split("T")[0];

  if (!USE_SHEETS) {
    const entry = {
      date: trackingDate,
      shop_name: data.shop_name,
      items: data.items,
      total_amount: data.total_amount,
      category: data.category,
      timestamp: new Date().toISOString(),
    };
    localExpenses.push(entry);
    console.log("Stored locally (Google Sheets not configured)");
    return Object.values(entry);
  }

  const { google } = require("googleapis");
  const auth = new google.auth.GoogleAuth({
    keyFile: SERVICE_ACCOUNT_KEY,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  const sheets = google.sheets({ version: "v4", auth });

  const row = [
    trackingDate,
    data.shop_name,
    data.items,
    data.total_amount,
    data.category,
    new Date().toISOString(),
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: "Expenses!A:F",
    valueInputOption: "USER_ENTERED",
    resource: { values: [row] },
  });

  return row;
}

// --- Monthly Summary ---
async function getMonthlySummary() {
  let rows;

  if (!USE_SHEETS) {
    // Use local data
    rows = localExpenses;
  } else {
    const { google } = require("googleapis");
    const auth = new google.auth.GoogleAuth({
      keyFile: SERVICE_ACCOUNT_KEY,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const sheets = google.sheets({ version: "v4", auth });
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SHEET_ID,
      range: "Expenses!A:F",
    });
    const rawRows = res.data.values || [];
    rows = rawRows.slice(1).map((r) => ({
      date: r[0],
      shop_name: r[1],
      items: r[2],
      total_amount: parseFloat(r[3]) || 0,
      category: r[4],
    }));
  }

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const summary = { total: 0, categories: {}, count: 0, expenses: [] };

  for (const entry of rows) {
    const rowDate = new Date(entry.date);
    if (rowDate.getMonth() === currentMonth && rowDate.getFullYear() === currentYear) {
      const amt = parseFloat(entry.total_amount) || 0;
      summary.total += amt;
      summary.categories[entry.category] = (summary.categories[entry.category] || 0) + amt;
      summary.count++;
      summary.expenses.push(entry);
    }
  }

  return summary;
}

// --- All-time Summary (local only) ---
function getAllSummary() {
  const summary = { total: 0, categories: {}, count: 0 };
  for (const entry of localExpenses) {
    const amt = parseFloat(entry.total_amount) || 0;
    summary.total += amt;
    summary.categories[entry.category] = (summary.categories[entry.category] || 0) + amt;
    summary.count++;
  }
  return summary;
}

// --- API Routes ---

// Upload receipt photo
app.post("/upload", upload.single("receipt"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    console.log(`\n📸 Receipt uploaded: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)}KB)`);

    console.log("🤖 AI reading receipt...");
    const extracted = await readReceipt(req.file.path);
    console.log("📋 Extracted:", JSON.stringify(extracted, null, 2));

    console.log("📊 Adding to sheet...");
    const row = await addToSheet(extracted);
    console.log("✅ Done!\n");

    // Cleanup uploaded file
    fs.unlinkSync(req.file.path);

    res.json({
      message: "Receipt processed successfully",
      data: extracted,
      sheet_row: row,
      storage: USE_SHEETS ? "Google Sheets" : "Local (configure Google Sheets for persistent storage)",
    });
  } catch (err) {
    console.error("❌ Error:", err.message);
    // Cleanup on error too
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: err.message });
  }
});

// Get monthly summary
app.get("/summary", async (req, res) => {
  try {
    const summary = await getMonthlySummary();
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all expenses (for demo/display)
app.get("/expenses", (req, res) => {
  res.json({
    expenses: localExpenses,
    count: localExpenses.length,
    storage: USE_SHEETS ? "Google Sheets" : "Local",
  });
});

// --- WhatsApp Integration (Twilio) ---
// Twilio sends form-urlencoded data (NOT multipart), so no multer needed
app.post("/whatsapp", async (req, res) => {
  try {
    console.log("\n📱 WhatsApp webhook received");
    console.log("   Body keys:", Object.keys(req.body).join(", "));

    const from = req.body.From || "unknown";
    const numMedia = parseInt(req.body.NumMedia) || 0;
    const body = (req.body.Body || "").toLowerCase().trim();

    console.log(`   From: ${from}, Media: ${numMedia}, Text: "${body}"`);

    // Check if they asked for summary
    if (numMedia === 0 && (body === "summary" || body === "report" || body === "all")) {
      // "all" shows everything, "summary" shows current month
      const showAll = body === "all";
      const summary = showAll ? getAllSummary() : await getMonthlySummary();

      const catLines = Object.entries(summary.categories)
        .sort((a, b) => b[1] - a[1])
        .map(([cat, amt]) => `  ${cat}: ₹${amt.toLocaleString()}`)
        .join("\n");

      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const title = showAll ? "All Expenses" : `${monthNames[new Date().getMonth()]} ${new Date().getFullYear()}`;

      const summaryTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>📊 *${title} Summary*

Total: ₹${summary.total.toLocaleString()}
Receipts: ${summary.count}

${catLines || "No expenses yet"}

Commands:
📸 Photo → add expense
"summary" → this month
"all" → all expenses</Message>
</Response>`;
      res.type("text/xml").send(summaryTwiml);
      return;
    }

    // No image — send instructions
    if (numMedia === 0) {
      const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>📸 Bill/receipt photo அனுப்புங்க. AI read பண்ணி auto-ஆ expense track பண்ணும்.

Monthly summary-க்கு "summary" னு type பண்ணுங்க.</Message>
</Response>`;
      res.type("text/xml").send(twiml);
      return;
    }

    // Has image — download from Twilio using Node fetch
    const mediaUrl = req.body.MediaUrl0;
    console.log(`   Media URL: ${mediaUrl}`);

    const imagePath = path.join(__dirname, "..", "uploads", `wa_${Date.now()}.jpg`);

    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;

    // Use native fetch (Node 18+) — handles redirects automatically
    const response = await fetch(mediaUrl, {
      headers: {
        "Authorization": "Basic " + Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64"),
      },
      redirect: "follow",
    });

    if (!response.ok) {
      throw new Error(`Twilio media download failed: HTTP ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    fs.writeFileSync(imagePath, buffer);

    const fileSize = buffer.length;
    console.log(`   Downloaded: ${(fileSize / 1024).toFixed(1)}KB`);

    if (fileSize < 1000) {
      const content = buffer.toString("utf8").substring(0, 300);
      console.log(`   ⚠️ File too small. Content: ${content}`);
      fs.unlinkSync(imagePath);
      throw new Error("Failed to download image from Twilio");
    }

    // Respond to Twilio IMMEDIATELY (before processing — avoids timeout)
    const processingTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>🤖 Receipt படிக்குறேன்... ஒரு நிமிஷம்.</Message>
</Response>`;
    res.type("text/xml").send(processingTwiml);

    // Now process in background (Twilio already got its response)
    const twilio = require("twilio");
    const twilioClient = twilio(twilioSid, twilioToken);

    try {
      console.log("   🤖 AI reading receipt...");
      const extracted = await readReceipt(imagePath);
      console.log("   📋 Extracted:", JSON.stringify(extracted));

      await addToSheet(extracted);
      fs.unlinkSync(imagePath);

      // Send result as a NEW message via Twilio API
      await twilioClient.messages.create({
        from: req.body.To,  // The Twilio sandbox number
        to: from,
        body: `✅ *Receipt Processed!*

🏪 ${extracted.shop_name}
📅 ${extracted.date}
🛒 ${extracted.items}
📁 ${extracted.category}
💰 *₹${extracted.total_amount}*

Auto-ஆ expense track ஆயிருச்சு ✅

Monthly summary-க்கு "summary" னு type பண்ணுங்க.`,
      });

      console.log(`   ✅ Done & replied: ₹${extracted.total_amount} at ${extracted.shop_name}\n`);

    } catch (processErr) {
      console.error("   ❌ Processing error:", processErr.message);
      // Send error message
      await twilioClient.messages.create({
        from: req.body.To,
        to: from,
        body: "❌ Receipt read பண்ண முடியல. Clear-ஆ photo எடுத்து try பண்ணுங்க.",
      }).catch(() => {});
    }

  } catch (err) {
    console.error("❌ WhatsApp webhook error:", err.message);
    if (!res.headersSent) {
      const errorTwiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>❌ Error. Try again.</Message>
</Response>`;
      res.type("text/xml").send(errorTwiml);
    }
  }
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "running",
    version: "1.0",
    storage: USE_SHEETS ? "Google Sheets connected" : "Local mode (no Google Sheets)",
    anthropic: ANTHROPIC_API_KEY ? "configured" : "MISSING — set ANTHROPIC_API_KEY",
  });
});

// --- Start ---
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🧾 Receipt Expense Tracker`);
  console.log(`   http://localhost:${PORT}\n`);
  console.log(`   Storage:  ${USE_SHEETS ? "Google Sheets ✅" : "Local mode (set GOOGLE_SHEETS_ID for Sheets)"}`);
  console.log(`   Claude:   ${ANTHROPIC_API_KEY ? "API key set ✅" : "⚠️  Set ANTHROPIC_API_KEY"}`);
  console.log(`   WhatsApp: POST /whatsapp (set as Twilio webhook)`);
  console.log(`\n   Web UI:   http://localhost:${PORT}`);
  console.log(`   WhatsApp: Send receipt photo → auto reply with extracted data\n`);
});
