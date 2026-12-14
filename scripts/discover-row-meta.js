const puppeteer = require('puppeteer');
const LCR_ORIGIN = 'https://lcr.churchofjesuschrist.org';
const MEMBER_LIST_URL = `${LCR_ORIGIN}/mlt/records/member-list?lang=eng`;

const puppeteerConfig = {
    headless: false,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-gpu'],
};
if (process.platform === 'win32') {
    puppeteerConfig.executablePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
}

async function login(page, user, pass) {
    await page.goto(LCR_ORIGIN, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('input[name="username"]');
    await page.type('input[name="username"]', user);
    await page.click('button[id="button-primary"]');
    await page.waitForSelector('input[type="password"]');
    await page.type('input[type="password"]', pass);
    await page.click('button[id="button-primary"]');
    await page.waitForSelector('input[type=search]', { timeout: 60000 });
}

async function main() {
    const user = process.env.CHURCH_USER;
    const pass = process.env.CHURCH_PASS;
    const browser = await puppeteer.launch(puppeteerConfig);
    const page = await browser.newPage();
    await login(page, user, pass);
    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => document.body?.innerText?.includes('Birth Date'), { timeout: 120000 });
    await new Promise((r) => setTimeout(r, 5000));

    const meta = await page.evaluate(() => {
        const rows = [];
        for (const tr of document.querySelectorAll('tr')) {
            const link = tr.querySelector('a[href]');
            const tds = [...tr.querySelectorAll('td')].map((td) => ({
                text: td.textContent?.trim(),
                html: td.innerHTML?.slice(0, 200),
            }));
            if (!tds.length) continue;
            rows.push({
                href: link?.getAttribute('href') || null,
                dataAttrs: link ? { ...link.dataset } : {},
                tds,
            });
            if (rows.length >= 5) break;
        }
        const allLinks = [...document.querySelectorAll('a[href*="uuid"], a[href*="member"]')]
            .slice(0, 10)
            .map((a) => a.href);
        return { rows, allLinks, trCount: document.querySelectorAll('tr').length };
    });
    console.log(JSON.stringify(meta, null, 2));
    await browser.close();
}

main().catch(console.error);
