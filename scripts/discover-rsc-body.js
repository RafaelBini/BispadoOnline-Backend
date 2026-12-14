const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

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

    let largest = null;
    page.on('response', async (response) => {
        const url = response.url();
        if (!url.includes('/mlt/records/member-list')) return;
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('component') && !ct.includes('json')) return;
        try {
            const text = await response.text();
            if (!largest || text.length > largest.len) {
                largest = { url, ct, len: text.length, text };
            }
        } catch {
            /* */
        }
    });

    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => document.body?.innerText?.includes('Birth Date'), { timeout: 120000 });
    await new Promise((r) => setTimeout(r, 5000));

    if (largest?.text?.includes('birthDateSort')) {
        const out = path.join(__dirname, 'discover-output', 'rsc-member-list.txt');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, largest.text);
        console.log('saved largest rsc body', largest.len);
        const sample = largest.text.match(
            /"uuid":"[0-9a-f-]{36}"[\s\S]{0,800}?"birthDateSort":"\d{4}-\d{2}-\d{2}"/
        );
        console.log('sample record:', sample?.[0]?.slice(0, 500));
    }
    console.log('largest', largest ? { len: largest.len, ct: largest.ct } : null);
    await browser.close();
}

main().catch(console.error);
