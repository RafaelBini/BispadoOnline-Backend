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

    await page.evaluateOnNewDocument(() => {
        window.__fetchLog = [];
        const orig = window.fetch;
        window.fetch = async (...args) => {
            const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
            window.__fetchLog.push({ url, method: args[1]?.method || 'GET' });
            return orig(...args);
        };
    });

    const client = await page.createCDPSession();
    await client.send('Network.enable');
    const xhrLog = [];
    client.on('Network.responseReceived', (evt) => {
        const url = evt.response.url;
        if (
            url.includes('member') ||
            url.includes('directory') ||
            url.includes('individual') ||
            url.includes('mltp-api') ||
            url.includes('_rsc') ||
            url.includes('text/x-component')
        ) {
            xhrLog.push({
                url,
                status: evt.response.status,
                mime: evt.response.mimeType,
                type: evt.type,
            });
        }
    });

    await login(page, user, pass);
    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => document.body?.innerText?.includes('Birth Date'), { timeout: 120000 });
    await new Promise((r) => setTimeout(r, 3000));

    const fetchLog = await page.evaluate(() => window.__fetchLog || []);
    console.log('fetch log count', fetchLog.length);
    fetchLog.forEach((f) => console.log(f.method, f.url));

    console.log('\nCDP filtered', xhrLog.length);
    xhrLog.forEach((x) => console.log(x.status, x.mime, x.url.slice(0, 120)));

    await browser.close();
}

main().catch(console.error);
