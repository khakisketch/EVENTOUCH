'use strict';

// Portable browser launcher for the product audits.
//
// The repo does not pin a Playwright version, so this prefers a Playwright
// already installed on the machine (matching its cached browsers) and falls
// back to the project's own dependency. A CHROMIUM_EXECUTABLE override is
// honored for machines whose browser layout differs; no absolute user path
// is hardcoded here.

function loadPlaywright() {
  for (const candidate of ['playwright']) {
    try {
      const mod = require(candidate);
      if (mod && mod.chromium) return mod;
    } catch (err) { /* try the next location */ }
  }
  throw new Error('playwright is required to run the product audits (npm ci, then npx playwright install --with-deps chromium)');
}

function launchOptions() {
  const executablePath = String(process.env.CHROMIUM_EXECUTABLE || '').trim();
  if (executablePath) return { executablePath };
  return {};
}

// The console asks for changes every second. A check that intercepts those requests can end while one is still being
// answered; the handler then throws after the check has passed and fails it now and then. Closing lets go of them first.
function letGoOnClose(target, contexts) {
  const close = target.close.bind(target);
  target.close = async (...args) => {
    const routed = contexts().flatMap((context) => [context, ...context.pages()]);
    await Promise.all(routed.map((one) => one.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})));
    return close(...args);
  };
  return target;
}

async function launchBrowser() {
  const { chromium } = loadPlaywright();
  const browser = letGoOnClose(await chromium.launch(launchOptions()), () => browser.contexts());
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    return letGoOnClose(context, () => [context]);
  };
  return browser;
}

module.exports = { loadPlaywright, launchOptions, launchBrowser };
