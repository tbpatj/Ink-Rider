import fs from 'fs';
const { T: all } = JSON.parse(fs.readFileSync('full.json'));
const T = [...all.filter((s) => s[4] !== 's'), ...all.filter((s) => s[4] === 's')]; // track first, in course order
const lines = {};
T.forEach((s, i) => { const id = 'L' + i.toString(36); lines[id] = { id, from: { x: s[0], y: s[1] }, to: { x: s[2], y: s[3] } }; if (s[4] !== 'n') lines[id].type = s[4]; });
const text = JSON.stringify({ chunks: { 0: lines } });
fs.mkdirSync('/Users/timothyluebke/Documents/Development/Personal/games/ink-rider-maps', { recursive: true });
fs.writeFileSync('/Users/timothyluebke/Documents/Development/Personal/games/ink-rider-maps/summit-to-sky.json', text);
console.log('lines', T.length, 'bytes', text.length);
