// next dev compiles routes on first request. Load each route once in a real browser before the specs run,
// so no test spends its timeout waiting on a cold compile.
import { chromium, type FullConfig } from '@playwright/test';

export default async function warmup(config: FullConfig) {
  const { baseURL, channel, launchOptions } = config.projects[0].use as any;
  const browser = await chromium.launch({ channel, ...launchOptions });
  const page = await browser.newPage();
  for (const [path, ready] of [['/', 'h1'], ['/app#/', 'text=All projects'], ['/app#/settings', 'text=AI features']] as const) {
    for (let attempt = 1; ; attempt++) {
      try {
        await page.goto(`${baseURL}${path}`, { timeout: 240_000 });
        await page.locator(ready).first().waitFor({ timeout: 120_000 });
        break;
      } catch (e) {
        if (attempt >= 4) throw e; // a first compile can abort the navigation; try again
      }
    }
  }
  await browser.close();
}
