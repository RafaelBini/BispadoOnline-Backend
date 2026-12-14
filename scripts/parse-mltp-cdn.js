const https = require('https');
https.get('https://mltp-cdn.churchofjesuschrist.org/main.js', (r) => {
    let d = '';
    r.on('data', (c) => (d += c));
    r.on('end', () => {
        const api = [...d.matchAll(/["']([^"']*\/api\/[^"']+)["']/g)].map((x) => x[1]);
        console.log('api strings', [...new Set(api)].sort().join('\n'));
        const idx = d.indexOf('member-lookup');
        console.log('context member-lookup', d.slice(Math.max(0, idx - 200), idx + 400));
        for (const term of ['member-list', 'memberDirectory', 'birthDate', 'MemberList']) {
            let i = 0;
            let n = 0;
            while ((i = d.indexOf(term, i)) !== -1 && n < 3) {
                console.log('\n---', term, '---\n', d.slice(i - 80, i + 120));
                i++;
                n++;
            }
        }
    });
});
