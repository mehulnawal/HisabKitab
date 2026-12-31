import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type), size = Buffer.alloc(4), crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
function distance(x, y, [a, b, c, d]) {
  const t = Math.max(0, Math.min(1, ((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));
  return Math.hypot(x-a-t*(c-a), y-b-t*(d-b));
}
const lines = [[43,37,85,37],[43,50,85,50],[48,37,65,41],[65,41,70,52],[70,52,64,62],[64,62,44,65],[44,65,79,94]];
for (const size of [192, 512]) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const px = x*128/size, py = y*128/size;
    const d = Math.min(...lines.map(l => distance(px, py, l)));
    const alpha = Math.max(0, Math.min(1, (3.5-d)*size/128 + .5));
    const offset = y*(size*3+1)+1+x*3;
    [37,99,235].forEach((v,i) => raw[offset+i] = Math.round(v*(1-alpha)+255*alpha));
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size,0); ihdr.writeUInt32BE(size,4); ihdr[8]=8; ihdr[9]=2;
  writeFileSync(`public/icon-${size}.png`, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',ihdr), chunk('IDAT',deflateSync(raw)), chunk('IEND',Buffer.alloc(0))]));
}
