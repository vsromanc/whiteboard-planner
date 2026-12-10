// Plays the user in the browser during a real /whiteboard session.
// Usage: node scripts/e2e-user.mjs <port> <screenshot dir>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [port, out] = process.argv.slice(2);
const replies = [
  "mostly people clicking short links, maybe 100x more reads than writes. around 10k redirects per second at peak",
  "no, keep it simple. one region is fine for now",
  "I'd rather use postgres, we already run it",
  "how should we generate the short codes? show me the options",
  "__FINISH__", // press the Done button and confirm in modal
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
page.on("console", (m) => m.type() === "error" && console.log("PAGE:", m.text()));
for (let i = 0; i < 120; i++) {
  try { await page.goto(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
}
let shot = 0;
const t0 = Date.now();
for (const r of replies) {
  await page.waitForSelector(".status.you", { timeout: 300000 });
  await page.screenshot({ path: `${out}/turn-${++shot}.png` });
  console.log(`[${Math.round((Date.now() - t0) / 1000)}s] user: ${r}`);
  if (r === "__FINISH__") {
    await page.click("button.finish");
    await page.waitForSelector(".finish-modal", { timeout: 10000 });
    await page.click("button.finish-confirm");
    await page.waitForSelector(".donewrap", { timeout: 300000 });
    await page.screenshot({ path: `${out}/plan.png` });
    break;
  }
  await page.fill("textarea", r);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".status:not(.you)", { timeout: 30000 });
  // capture mid-turn
  await new Promise((res) => setTimeout(res, 9000));
  await page.screenshot({ path: `${out}/mid-${shot}.png` });
}
await new Promise((res) => setTimeout(res, 60000));
await page.screenshot({ path: `${out}/final.png` });
const msgs = await page.$$eval(".msg", (els) => els.map((e) => e.innerText.replace(/\n/g, ": ")));
console.log(msgs.join("\n"));
await browser.close();
