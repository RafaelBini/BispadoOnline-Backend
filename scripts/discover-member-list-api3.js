/**
 * Find mltp-api paths in CDN JS + scrape member-list table rows.
 */
const puppeteer = require('puppeteer');
const https = require('https');

const LCR_ORIGIN = 'https://lcr.churchofjesuschrist.org';
const MEMBER_LIST_URL = `${LCR_ORIGIN}/mlt/records/member-list?lang=eng`;

const puppeteerConfig = {
    headless: false,
    args: ['--no-sandbox', '--disable-gpu'],
};
if (process.platform === 'win32') {
    puppeteerConfig.executablePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
}

function fetchText(url) {
    return new Promise((resolve, reject) => {
        https.get(url, (res) => {
            let d = '';
            res.on('data', (c) => (d += c));
            res.on('end', () => resolve(d));
        }).on('error', reject);
    });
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

    const mainJs = await fetchText('https://mltp-cdn.churchofjesuschrist.org/main.js');
    const apiMatches = [...new Set(mainJs.match(/\/api\/[a-zA-Z0-9_\-/?=&.]+/g) || [])].sort();
    console.log('CDN /api paths (' + apiMatches.length + '):');
    apiMatches.slice(0, 80).forEach((m) => console.log(m));

    const browser = await puppeteer.launch(puppeteerConfig);
    const page = await browser.newPage();
    const client = await page.createCDPSession();
    await client.send('Network.enable');

    const jsonResponses = [];
    client.on('Network.responseReceived', async (evt) => {
        const url = evt.response.url;
        const mime = evt.response.mimeType || '';
        if (!url.includes('churchofjesuschrist') || !mime.includes('json')) return;
        if (url.includes('platform') || url.includes('banner') || url.includes('manifest')) return;
        try {
            const { body, base64Encoded } = await client.send('Network.getResponseBody', {
                requestId: evt.requestId,
            });
            const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
            jsonResponses.push({ url, status: evt.response.status, len: text.length, head: text.slice(0, 400) });
        } catch {
            /* body not available */
        }
    });

    await login(page, user, pass);
    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(
        () => document.body?.innerText?.includes('Birth'),
        { timeout: 120000 }
    );
    await new Promise((r) => setTimeout(r, 8000));

    const tableSample = await page.evaluate(() => {
        const rows = [];
        for (const tr of document.querySelectorAll('tr')) {
            const cells = [...tr.querySelectorAll('td, th')].map((c) => c.textContent?.trim());
            if (cells.length) rows.push(cells);
            if (rows.length >= 8) break;
        }
        const iframes = [...document.querySelectorAll('iframe')].map((f) => f.src);
        return { rows, iframes, rowCount: document.querySelectorAll('tr').length };
    });

    console.log('\nJSON responses (non-platform):');
    for (const j of jsonResponses) {
        console.log(j.url, j.status, j.len);
        console.log(j.head);
        console.log('---');
    }

    console.log('\nTable sample:', JSON.stringify(tableSample, null, 2));

    // Probe every CDN api path
    const probes = await page.evaluate(async (paths, base) => {
        const out = [];
        for (const p of paths) {
            if (!p.includes('member') && !p.includes('lookup') && !p.includes('directory') && !p.includes('record')) continue;
            const url = p.startsWith('http') ? p : base + p.replace(/^\//, '');
            try {
                const r = await fetch(url.split('?')[0] + (p.includes('?') ? p.slice(p.indexOf('?')) : ''), {
                    credentials: 'include',
                });
                const ct = r.headers.get('content-type') || '';
                let keys = null;
                if (ct.includes('json') && r.ok) {
                    const j = await r.json();
                    keys = Object.keys(j);
                    if (j.memberResults?.[0]) keys.push('sample:' + Object.keys(j.memberResults[0]).join(','));
                }
                out.push({ p, status: r.status, keys });
            } catch (e) {
                out.push({ p, error: String(e) });
            }
        }
        return out;
    }, apiMatches.filter((p) => /member|lookup|directory|list|record/i.test(p)), 'https://mltp-api.churchofjesuschrist.org/');

    console.log('\nMember-related CDN path probes:');
    for (const p of probes) console.log(JSON.stringify(p));

    await browser.close();
}

main().catch(console.error);
