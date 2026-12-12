import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { chromium } = createRequire(join(process.cwd(), "noop.js"))(
  "playwright"
);

const url = process.argv[2] ?? "http://localhost:5173/";

const view = 1000;

const viewport = { height: 900, width: 1440 };

const size = Math.min(viewport.width * 0.46, viewport.height * 0.92);

const clip = {
  height: size,
  width: size,
  x: viewport.width * 0.74 - size / 2,
  y: viewport.height * 0.5 - size / 2,
};

const dir = mkdtempSync(join(tmpdir(), "skier-poster-"));

const png = join(dir, "skier.png");

const out = join(import.meta.dirname, "..", "public", "skier.webp");

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--enable-unsafe-swiftshader"],
});

const page = await browser.newPage({ deviceScaleFactor: 2, viewport });

await page.goto(url, { waitUntil: "networkidle" });

await page.waitForFunction(() =>
  document.querySelector("ski-rider")?.matches(":state(running)")
);

await page.addStyleTag({
  content:
    "html, body { background: transparent !important; } body * { visibility: hidden !important; } ski-rider { visibility: visible !important; }",
});

await page
  .locator("ski-rider canvas.stage")
  .first()
  .evaluate((terrain) => {
    terrain.style.display = "none";
  });

await page.waitForTimeout(500);

await page.screenshot({ clip, omitBackground: true, path: png });

await browser.close();

execFileSync("cwebp", [
  "-quiet",
  "-q",
  "88",
  "-alpha_q",
  "100",
  "-resize",
  String(view),
  String(view),
  png,
  "-o",
  out,
]);

rmSync(dir, { force: true, recursive: true });

process.stdout.write(`public/skier.webp: ${view}×${view} from ${url}\n`);
