// node look.js    (needs Playwright, which is not part of the tool)
// Opens the finished program in a real browser, clicks the example and saves pictures in shots/.
// Fails on an error in the program, a refused connection or a page that is wider than the screen.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
(async () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const browser = await chromium.launch(), problems = [];
  await Promise.all([['nl-NL', 'light', 1280, 900], ['en-GB', 'dark', 1280, 900], ['nl-NL', 'dark', 390, 844], ['en-GB', 'light', 390, 844]].map(async ([locale, colorScheme, width, height]) => {
    const name = `${locale.slice(0, 2)}-${colorScheme}-${width}`;
    const context = await browser.newContext({ locale, colorScheme, viewport: { width, height }, deviceScaleFactor: 1 });
    await context.route(/^https?:/, (r) => r.abort()); // no real requests during a test
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
    await page.goto(`file://${__dirname}/dist/${TOOL.file}`);
    const shot = async (part, fullPage = true) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) problems.push(`${name} ${part}: ${over} px too wide`);
      await page.screenshot({ path: `${__dirname}/shots/${name}-${part}.png`, fullPage });
    };
    await page.waitForTimeout(1800);
    await shot('start', false);
    await page.click('#example');
    await shot('example');
    await page.click('#sketchToggle'); await page.click('#molExample'); await page.waitForSelector('#predH tr'); await page.click('#putH'); await page.waitForTimeout(900);
    await shot('sketch');
    await page.click('#help');
    await shot('help', false);
    await context.close();
  }));
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'No problems. Now look at the pictures in shots/.');
  process.exitCode = problems.length ? 1 : 0;
})();
