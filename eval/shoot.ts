/**
 * Re-captures the audit screenshots in eval/fixtures/shots from the running web app (light and dark,
 * five states each), named like macOS screenshots. Half record 144 DPI and half record none, like a
 * mixed folder of real screenshots. Needs Playwright with Chromium; point PLAYWRIGHT at its package
 * if it isn't installed here.
 * Usage: PLAYWRIGHT=/path/to/node_modules/@playwright/test bun eval/shoot.ts [web url]
 */
import sharp from "sharp"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { SHOTS } from "./lib"

const web = process.argv[2] ?? "http://localhost:4401"
const { chromium } = await import(process.env.PLAYWRIGHT ?? "@playwright/test")
mkdirSync(SHOTS, { recursive: true })
const browser = await chromium.launch({ headless: false, args: ["--enable-unsafe-webgpu"] })
const states = ["/", "/f/desktop-audit", "/f/desktop-audit?focus=settings-general-light", "/f/generated-icons", "/f/does-not-exist"]
let n = 0
for (const colorScheme of ["light", "dark"]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme })
  const page = await context.newPage()
  for (const path of states) {
    await page.goto(web + path)
    await page.waitForTimeout(2500)
    n++
    const name = `Screenshot 2026-11-28 at 10.${String(10 + n).padStart(2, "0")}.${String((n * 7) % 60).padStart(2, "0")}.png`
    const image = sharp(await page.screenshot())
    await (n % 2 ? image.withMetadata({ density: 144 }) : image).png().toFile(join(SHOTS, name))
    console.log(name, colorScheme, path)
  }
  await context.close()
}
await browser.close()
