/**
 * One-off discovery: login, open member-list, log JSON API responses.
 * Run: node scripts/discover-member-list-api.js
 * Credentials via env CHURCH_USER / CHURCH_PASS (never commit).
 */
const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs');

const LCR_ORIGIN = 'https://lcr.churchofjesuschrist.org';
const MEMBER_LIST_URL = `${LCR_ORIGIN}/mlt/records/member-list?lang=eng`;
const MEMBER_LOOKUP_BASE = 'https://mltp-api.churchofjesuschrist.org/api/member-lookup?term=';

const puppeteerConfig = {
    headless: false,
    args: ['--no-sandbox', '--disable-gpu'],
};
if (process.platform === 'win32') {
    puppeteerConfig.executablePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
}

async function main() {
    const user = process.env.CHURCH_USER;
    const pass = process.env.CHURCH_PASS;
    if (!user || !pass) {
        console.error('Set CHURCH_USER and CHURCH_PASS');
        process.exit(1);
    }

    const browser = await puppeteer.launch(puppeteerConfig);
    const page = await browser.newPage();

    const captured = [];

    page.on('response', async (response) => {
        const url = response.url();
        const ct = response.headers()['content-type'] || '';
        const interesting =
            url.includes('churchofjesuschrist') &&
            (url.includes('api') ||
                url.includes('mlt') ||
                url.includes('member') ||
                url.includes('_rsc') ||
                ct.includes('json'));
        if (!interesting) return;
        try {
            const status = response.status();
            let bodyPreview = null;
            let keys = null;
            if (ct.includes('json') || url.includes('api')) {
                const text = await response.text();
                bodyPreview = text.slice(0, 8000);
                try {
                    const j = JSON.parse(text);
                    keys = j && typeof j === 'object' ? Object.keys(j) : null;
                    if (Array.isArray(j) && j[0]) {
                        keys = ['[array]', 'sampleKeys:', ...Object.keys(j[0] || {})];
                    }
                } catch {
                    /* not json */
                }
            }
            captured.push({ url, status, contentType: ct, keys, bodyPreview });
        } catch (e) {
            captured.push({ url, error: String(e) });
        }
    });

    // Login (same as church_data_fetch)
    await page.goto(LCR_ORIGIN, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('input[name="username"]');
    await page.type('input[name="username"]', user);
    await page.click('button[id="button-primary"]');
    await page.waitForSelector('input[type="password"]');
    await page.type('input[type="password"]', pass);
    await page.click('button[id="button-primary"]');
    await page.waitForSelector('input[type=search]', { timeout: 60000 });

    await page.goto(`${LCR_ORIGIN}/mlt/`, { waitUntil: 'networkidle2', timeout: 120000 });

    // Probe common API paths from page context
    const probeResults = await page.evaluate(async (memberListPath) => {
        const bases = [
            'https://mltp-api.churchofjesuschrist.org/api/',
            'https://lcr-api.churchofjesuschrist.org/',
            'https://lcr-api-2.churchofjesuschrist.org/',
        ];
        const paths = [
            'member-list',
            'members',
            'records/member-list',
            'mlt/member-list',
            'member-list?lang=eng',
        ];
        const out = [];
        for (const base of bases) {
            for (const p of paths) {
                const url = base + p;
                try {
                    const r = await fetch(url, { credentials: 'include' });
                    const ct = r.headers.get('content-type') || '';
                    let snippet = '';
                    if (r.ok && ct.includes('json')) {
                        snippet = (await r.text()).slice(0, 2000);
                    }
                    out.push({ url, status: r.status, ct, snippet });
                } catch (e) {
                    out.push({ url, error: String(e) });
                }
            }
        }
        // Same-origin relative
        try {
            const r = await fetch('/mlt/api/member-list?lang=eng', { credentials: 'include' });
            out.push({
                url: '/mlt/api/member-list?lang=eng',
                status: r.status,
                ct: r.headers.get('content-type'),
                snippet: (await r.text()).slice(0, 2000),
            });
        } catch (e) {
            out.push({ url: '/mlt/api/member-list', error: String(e) });
        }
        return out;
    }, MEMBER_LIST_URL);

    console.log('\n=== PROBE RESULTS ===');
    for (const p of probeResults) {
        console.log(JSON.stringify(p, null, 0).slice(0, 2500));
        console.log('---');
    }

    captured.length = 0;
    await page.goto(MEMBER_LIST_URL, { waitUntil: 'networkidle2', timeout: 180000 });
    await new Promise((r) => setTimeout(r, 5000));

    console.log('\n=== CAPTURED ON member-list NAV (count:', captured.length, ') ===');
    for (const c of captured) {
        console.log('URL:', c.url);
        console.log('status:', c.status, 'ct:', c.contentType);
        if (c.keys) console.log('keys:', c.keys.slice(0, 40));
        if (c.bodyPreview) {
            console.log('body:', c.bodyPreview.slice(0, 3000));
        }
        console.log('---');
    }

    // Sample member-lookup for field compare
    const lookupSample = await page.evaluate(async (base) => {
        const r = await fetch(`${base}a`, { credentials: 'include' });
        const data = await r.json();
        const first = data.memberResults?.[0];
        return first ? { keys: Object.keys(first), sample: first } : data;
    }, MEMBER_LOOKUP_BASE);

    const outDir = path.join(__dirname, 'discover-output');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
        path.join(outDir, 'capture.json'),
        JSON.stringify({ probeResults, captured, lookupSampleKeys: lookupSample?.keys }, null, 2)
    );
    if (lookupSample?.sample) {
        fs.writeFileSync(path.join(outDir, 'lookup-sample.json'), JSON.stringify(lookupSample.sample, null, 2));
    }

    await browser.close();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
