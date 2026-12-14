/**
 * Intercept mltp-api iframe network + scrape iframe table.
 */
const puppeteer = require('puppeteer');

const LCR_ORIGIN = 'https://lcr.churchofjesuschrist.org';
const MEMBER_LIST_URL = `${LCR_ORIGIN}/mlt/records/member-list?lang=eng`;
const MLTP_ORIGIN = 'https://mltp-api.churchofjesuschrist.org';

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
    await client.send('Target.setAutoAttach', { autoAttach: true, flatten: true, waitForDebuggerOnStart: false });

    const hits = [];
    const attachNetwork = (cdp) => {
        cdp.on('Network.responseReceived', async (evt) => {
            const url = evt.response.url;
            if (!url.includes('mltp-api') || evt.response.status !== 200) return;
            const mime = evt.response.mimeType || '';
            if (!mime.includes('json') && !url.includes('/api/')) return;
            try {
                const { body, base64Encoded } = await cdp.send('Network.getResponseBody', {
                    requestId: evt.requestId,
                });
                const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
                hits.push({ url, mime, len: text.length, preview: text.slice(0, 600) });
            } catch {
                /* */
            }
        });
    };
    attachNetwork(client);

    client.on('Target.attachedToTarget', async (event) => {
        try {
            const sess = await page.browser().newPage(); // wrong - use session from event
        } catch {
            /* */
        }
    });

    await login(page, user, pass);
    await page.goto(MEMBER_LIST_URL, { waitUntil: 'domcontentloaded', timeout: 120000 });

    await page.waitForFunction(
        () => [...document.querySelectorAll('iframe')].some((f) => f.src.includes('mltp-api')),
        { timeout: 120000 }
    );
    await new Promise((r) => setTimeout(r, 12000));

    const frames = page.frames();
    const mltpFrame = frames.find((f) => f.url().startsWith(MLTP_ORIGIN));
    console.log('frames:', frames.map((f) => f.url()).filter((u) => u && !u.startsWith('about:')).slice(0, 10));
    console.log('mltp frame url:', mltpFrame?.url());

    let scraped = [];
    if (mltpFrame) {
        scraped = await mltpFrame.evaluate(() => {
            const rows = [];
            for (const tr of document.querySelectorAll('tr')) {
                const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim() || '');
                if (tds.length >= 4) rows.push(tds);
            }
            return { rowCount: rows.length, sample: rows.slice(0, 5) };
        });
    }

    // Probe iframe fetch for common endpoints
    let iframeProbes = [];
    if (mltpFrame) {
        iframeProbes = await mltpFrame.evaluate(async (origin) => {
            const paths = [
                '/api/member-directory',
                '/api/member-directory/members',
                '/api/directory/members',
                '/api/ward/members',
                '/api/members',
                '/api/v1/members',
                '/api/member-list',
                '/api/individuals',
                '/api/roster',
                '/api/member-roster',
            ];
            const out = [];
            for (const p of paths) {
                try {
                    const r = await fetch(origin + p, { credentials: 'include' });
                    const ct = r.headers.get('content-type') || '';
                    let info = { p, status: r.status, ct };
                    if (r.ok && ct.includes('json')) {
                        const j = await r.json();
                        info.keys = Object.keys(j);
                        if (Array.isArray(j) && j[0]) info.sampleKeys = Object.keys(j[0]);
                    }
                    out.push(info);
                } catch (e) {
                    out.push({ p, error: String(e) });
                }
            }
            return out;
        }, MLTP_ORIGIN);
    }

    console.log('\niframe scrape:', JSON.stringify(scraped, null, 2));
    console.log('\niframe probes:', JSON.stringify(iframeProbes, null, 2));
    console.log('\nCDP hits:', hits.length);
    hits.forEach((h) => console.log(h.url, h.mime, h.len, h.preview.slice(0, 200)));

    await browser.close();
}

main().catch(console.error);
