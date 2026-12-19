import fs from 'fs';
import { decorate } from './deco.mjs';
const { T, I } = JSON.parse(fs.readFileSync('track.json'));
const D = decorate(T, I);
fs.writeFileSync('full.json', JSON.stringify({ T: [...D, ...T], I }));
console.log('track', T.length, 'scenery', D.length, 'total', T.length + D.length);
