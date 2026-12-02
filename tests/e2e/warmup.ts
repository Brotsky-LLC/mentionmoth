// next dev compiles routes on first request. Load each route once in a real browser before the specs run,
// so no test spends its timeout waiting on a cold compile.
import { chromium, type FullConfig } from '@playwright/test';

export default async function warmup(config: FullConfig) {
  const { channel, launchOptions } = config.projects[0].use as any;
  const browser = await chromium.launch({ channel, ...launchOptions });
  const page = await browser.newPage();
  // Every project with its own app (the self-hosted project runs a second server).
  for (const baseURL of new Set(config.projects.map((project) => (project.use as any).baseURL ?? (config.projects[0].use as any).baseURL))) {
    for (const [path, ready] of [['/app#/', 'text=All projects'], ['/app#/settings', 'text=AI features']] as const) {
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
  }
  await browser.close();
}
