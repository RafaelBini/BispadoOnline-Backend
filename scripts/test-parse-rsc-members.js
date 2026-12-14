const fs = require('fs');
const path = require('path');

const text = fs.readFileSync(
    path.join(__dirname, 'discover-output', 'rsc-member-list.txt'),
    'utf8'
);

const match = text.match(/:\{"members":\[/);
if (!match || match.index === undefined) {
    console.log('no members marker');
    process.exit(1);
}

const start = match.index + 1;

let depth = 0;
let end = start;
for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') {
        depth--;
        if (depth === 0) {
            end = i + 1;
            break;
        }
    }
}

const jsonStr = text.slice(start, end);
const data = JSON.parse(jsonStr);
console.log('member count', data.members.length);
console.log('sample keys', Object.keys(data.members[0]));
console.log('sample', {
    uuid: data.members[0].uuid,
    birth: data.members[0].birthDateSort,
    phone: data.members[0].phone,
    email: data.members[0].email,
});
