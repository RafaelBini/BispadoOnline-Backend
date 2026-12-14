const getMembersData = require('../church_data_fetch');

async function main() {
    const user = process.env.CHURCH_USER;
    const pass = process.env.CHURCH_PASS;
    if (!user || !pass) {
        console.error('Set CHURCH_USER and CHURCH_PASS');
        process.exit(1);
    }

    const members = await getMembersData(user, pass);
    const withBirth = members.filter((m) => m.birth && String(m.birth).trim() !== '');
    console.log('total members:', members.length);
    console.log('with birth:', withBirth.length);
    console.log('sample with birth:', withBirth.slice(0, 5));
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
