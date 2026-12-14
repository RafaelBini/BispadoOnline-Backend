/**
 * Deep discovery: wait for mltp-api traffic after member-list load.
 */
const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');

const LCR_ORIGIN = 'https://lcr.churchofjesuschrist.org';
const MEMBER_LIST_URL = `${LCR_ORIGIN}/mlt/records/member-list?lang=eng`;
const MLTP_API = 'https://mltp-api.churchofjesuschrist.org';

const puppeteerConfig = {
    headless: false,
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
    if (!user || !pass) process.exit(1);

    const browser = await puppeteer.launch(puppeteerConfig);
    const page = await browser.newPage();
    const client = await page.createCDPSession();
    await client.send('Network.enable');

    const apiLog = [];
    client.on('Network.responseReceived', (evt) => {
        const url = evt.response.url;
        if (url.includes('mltp-api') || url.includes('member') && url.includes('api')) {
            apiLog.push({ phase: 'received', url, status: evt.response.status, mime: evt.response.mimeType });
        }
    });

    await login(page, user, pass);
    await page.goto(`${LCR_ORIGIN}/mlt/`, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const responsePromise = page.waitForResponse(
        (r) => r.url().includes('mltp-api') && r.status() === 200 && (r.headers()['content-type'] || '').includes('json'),
        { timeout: 120000 }
    ).catch(() => null);

    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await responsePromise;
    await new Promise((r) => setTimeout(r, 15000));

    // Collect all mltp-api URLs from performance entries + log
    const perfUrls = await page.evaluate(() => {
        return performance.getEntriesByType('resource')
            .map((e) => e.name)
            .filter((u) => u.includes('mltp-api') || u.includes('member-list'));
    });

    const probePaths = [
        '/api/member-list',
        '/api/members/list',
        '/api/records/members',
        '/api/unit/members',
        '/api/membership/members',
        '/api/member-list/export',
        '/api/member-lookup?term=a',
        '/api/member?uuid=test',
    ];

    const probes = await page.evaluate(async (base, paths) => {
        const results = [];
        for (const p of paths) {
            const url = base + p;
            try {
                const r = await fetch(url, { credentials: 'include' });
                const ct = r.headers.get('content-type') || '';
                let json = null;
                if (ct.includes('json')) {
                    const text = await r.text();
                    try {
                        json = JSON.parse(text);
                    } catch {
                        json = { raw: text.slice(0, 500) };
                    }
                }
                results.push({ url, status: r.status, ct, jsonKeys: json && typeof json === 'object' ? Object.keys(json) : null, jsonSample: json });
            } catch (e) {
                results.push({ url, error: String(e) });
            }
        }
        return results;
    }, MLTP_API, probePaths);

    // Scrape visible table / embedded data from DOM
    const domHints = await page.evaluate(() => {
        const text = document.body?.innerText?.slice(0, 3000) || '';
        const scripts = Array.from(document.querySelectorAll('script'))
            .map((s) => s.textContent || '')
            .filter((t) => t.includes('birth') || t.includes('memberList') || t.includes('mltp-api'))
            .map((t) => t.slice(0, 500));
        return { textSample: text, scriptHints: scripts.length, scripts: scripts.slice(0, 3) };
    });

    const out = { apiLog, perfUrls, probes, domHints };
    const outPath = path.join(__dirname, 'discover-output', 'deep-capture.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

    console.log('apiLog', apiLog.length);
    for (const e of apiLog) console.log(e);
    console.log('\nperfUrls mltp/member-list:');
    perfUrls.forEach((u) => console.log(u));
    console.log('\nprobes:');
    for (const p of probes) {
        console.log(p.url, p.status, p.ct, p.jsonKeys);
        if (p.jsonSample?.memberResults?.[0]) {
            console.log('memberResults[0] keys', Object.keys(p.jsonSample.memberResults[0]));
        }
        if (Array.isArray(p.jsonSample) && p.jsonSample[0]) {
            console.log('array[0] keys', Object.keys(p.jsonSample[0]));
        }
    }
    console.log('\ndom text head:', domHints.textSample.slice(0, 800));

    await browser.close();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
