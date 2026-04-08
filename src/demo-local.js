/**
 * Demo script — test receipt reading without Google Sheets
 *
 * Usage:
 *   ANTHROPIC_API_KEY=sk-ant-xxx node src/demo-local.js path/to/receipt.jpg
 */

const Anthropic = require("@anthropic-ai/sdk");
const fs = require("fs");
const path = require("path");

async function main() {
  const imagePath = process.argv[2];

  if (!imagePath) {
    console.log("Usage: node src/demo-local.js <path-to-receipt-image>");
    console.log("Example: node src/demo-local.js demo_data/sample_receipt.jpg");
    process.exit(1);
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("Set ANTHROPIC_API_KEY environment variable first");
    console.log("Example: ANTHROPIC_API_KEY=sk-ant-xxx node src/demo-local.js receipt.jpg");
    process.exit(1);
  }

  if (!fs.existsSync(imagePath)) {
    console.log(`File not found: ${imagePath}`);
    process.exit(1);
  }

  console.log(`\n📸 Reading receipt: ${imagePath}`);
  console.log("🤖 Sending to Claude Vision...\n");

  const client = new Anthropic();
  const imageData = fs.readFileSync(imagePath);
  const base64Image = imageData.toString("base64");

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
            text: `Read this receipt/bill and extract the following in JSON format:
{
  "shop_name": "store/shop name",
  "date": "YYYY-MM-DD",
  "items": "comma separated list of items",
  "total_amount": numeric value,
  "category": "Groceries" | "Food & Dining" | "Shopping" | "Transport" | "Bills & Utilities" | "Health" | "Entertainment" | "Other"
}
Return ONLY JSON.`,
          },
        ],
      },
    ],
  });

  const text = response.content[0].text;
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  const data = JSON.parse(jsonMatch[0]);

  console.log("📋 Extracted Data:");
  console.log("─".repeat(40));
  console.log(`   Shop:     ${data.shop_name}`);
  console.log(`   Date:     ${data.date}`);
  console.log(`   Items:    ${data.items}`);
  console.log(`   Amount:   ₹${data.total_amount}`);
  console.log(`   Category: ${data.category}`);
  console.log("─".repeat(40));
  console.log("\n✅ This would be auto-added to Google Sheet\n");

  // Save result
  const resultPath = imagePath.replace(/\.[^.]+$/, "_result.json");
  fs.writeFileSync(resultPath, JSON.stringify(data, null, 2));
  console.log(`Result saved to: ${resultPath}`);
}

main().catch((err) => {
  console.error("❌ Error:", err.message);
  process.exit(1);
});
