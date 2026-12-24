// Byte codec for exported rbc27-save v1 files. No game or network dependencies.
const RBC_MB = 1024 * 1024;
const RBC_GZIP = 24 * RBC_MB, RBC_PLAIN = 96 * RBC_MB, RBC_MAP = 8 * RBC_MB;
const rbcEncoder = new TextEncoder();
const rbcDecoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
const rbcHex = Array.from({length:256}, (_,i) => i.toString(16).toUpperCase().padStart(2,'0'));
const rbcNibble = new Int8Array(128).fill(-1);
for (let i=0; i<16; i++) {
  rbcNibble[i.toString(16).charCodeAt(0)] = i;
  rbcNibble[i.toString(16).toUpperCase().charCodeAt(0)] = i;
}
function rbcGuard(ok, message='Invalid or unsupported save data.') {
  if (!ok) throw new Error(message);
}
function rbcFromHex(s) {
  rbcGuard(typeof s === 'string' && s.length >= 16 && s.length <= 2 * RBC_MAP && !(s.length % 2), 'Invalid map length.');
  if (typeof Uint8Array.fromHex === 'function') return Uint8Array.fromHex(s);
  const b = new Uint8Array(s.length / 2);
  for (let i=0; i<b.length; i++) {
    const hi = rbcNibble[s.charCodeAt(2*i)], lo = rbcNibble[s.charCodeAt(2*i+1)];
    rbcGuard(hi >= 0 && lo >= 0, 'Invalid hex digit.');
    b[i] = hi * 16 + lo;
  }
  return b;
}
export function unpack(hex) {
  const b = rbcFromHex(hex), view = new DataView(b.buffer,b.byteOffset,b.byteLength);
  let at = 0;
  function u32() {
    rbcGuard(at + 4 <= b.length, 'Truncated map header.');
    const n = view.getUint32(at,true); at += 4;
    return n;
  }
  function value() {
    const type = u32();
    if (type === 5) return undefined;
    if (type === 1) {
      const n = u32();
      rbcGuard(at+n <= b.length, 'Truncated map string.');
      const s = rbcDecoder.decode(b.subarray(at,at+n));
      at += n;
      return s;
    }
    rbcGuard(type === 0 || type === 13, 'Unsupported map value type ' + type + '.');
    rbcGuard(at + 8 <= b.length, 'Truncated map number.');
    const n = view.getFloat64(at,true); at += 8;
    rbcGuard(Number.isFinite(n), 'Invalid map number.');
    if (type === 13) {
      rbcGuard(n === 0 || n === 1, 'Invalid boolean in save.');
      return !!n;
    }
    return n;
  }
  rbcGuard(u32() === 403, 'Expected a GameMaker map.');
  const count = u32();
  rbcGuard(count <= 65536 && count*12 <= b.length - at, 'Invalid map entry count.');
  const out = {};
  for (let i=0; i<count; i++) {
    const key = value();
    rbcGuard(typeof key === 'string' && !Object.hasOwn(out,key), 'Invalid or duplicate map key.');
    Object.defineProperty(out,key,{value:value(),enumerable:true,writable:true,configurable:true});
  }
  rbcGuard(at === b.length, 'Unexpected data at end of map.');
  return out;
}
export function pack(obj) {
  rbcGuard(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    [Object.prototype,null].includes(Object.getPrototypeOf(obj)), 'Expected a map object.');
  const keys = Object.keys(obj), parts = [];
  let size = 8;
  rbcGuard(keys.length <= 65536, 'Too many map entries.');
  function add(v) {
    if (typeof v === 'string') {
      rbcGuard(v.length <= RBC_MAP, 'Map string is too long.');
      const b = rbcEncoder.encode(v);
      size += 8 + b.length;
      parts.push(b);
    } else {
      rbcGuard(v === undefined || typeof v === 'boolean' || Number.isFinite(v), 'Unsupported map value.');
      parts.push(v);
      size += v === undefined ? 4 : 12;
    }
    rbcGuard(size <= RBC_MAP, 'Map is too large.');
  }
  for (const key of keys) { add(key); add(obj[key]); }
  const b = new Uint8Array(size), view = new DataView(b.buffer);
  let at = 0;
  function u32(v) { view.setUint32(at,v,true); at += 4; }
  u32(403); u32(keys.length);
  for (const part of parts) {
    if (part === undefined) u32(5);
    else if (part instanceof Uint8Array) {
      u32(1); u32(part.length); b.set(part,at); at += part.length;
    } else {
      u32(typeof part === 'boolean' ? 13 : 0);
      view.setFloat64(at,Number(part),true); at += 8;
    }
  }
  if (typeof b.toHex === 'function') return b.toHex().toUpperCase();
  const chunks = [];
  for (let i=0; i<size; i += 8192) {
    let chunk = '';
    for (let j=i; j<Math.min(i+8192,size); j++) chunk += rbcHex[b[j]];
    chunks.push(chunk);
  }
  return chunks.join('');
}
async function rbcStream(bytes, compress) {
  const limit = compress ? RBC_GZIP : RBC_PLAIN;
  const transform = compress ? new CompressionStream('gzip') : new DecompressionStream('gzip');
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error('Save file exceeds size limit.');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const b of chunks) { result.set(b,offset); offset += b.byteLength; }
  return result;
}
function rbcCheckMeta(meta) {
  rbcGuard(meta?.format === 'rbc27-save' && meta.version === 1, 'Select an exported .rbc save (version 1).');
  for (const key of ['year','week','teamId']) {
    rbcGuard(Number.isSafeInteger(meta[key]) && meta[key] >= 0, 'Invalid save metadata for ' + key + '.');
  }
  rbcGuard(typeof meta.team === 'string' && meta.team.length <= 256, 'Invalid save team.');
}
export async function readSave(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  rbcGuard(bytes instanceof Uint8Array && bytes.length <= RBC_GZIP && bytes[0] === 31 && bytes[1] === 139,
    'Select a valid compressed .rbc save under 24 MB.');
  const {ini,...meta} = JSON.parse(rbcDecoder.decode(await rbcStream(bytes,false)));
  return parseInitialINI(ini,meta)
}
export function parseInitialINI(ini,meta){
  rbcCheckMeta(meta);
  rbcGuard(typeof ini === 'string' && /^\[savegame\]\r?\n/.test(ini), 'Missing savegame section.');
  const fields = Object.create(null), layout = [];
  let start = 0;
  while (start < ini.length) {
    rbcGuard(layout.length < 100000, 'Too many lines in save.');
    const next = ini.indexOf('\n',start);
    const end = next === -1 ? ini.length : next;
    const cr = next !== -1 && ini[end-1] === '\r';
    const line = ini.slice(start,cr ? end-1 : end);
    const eol = next === -1 ? '' : cr ? '\r\n' : '\n';
    start = end + 1;
    if (!layout.length || !line || /^[;#]/.test(line)) { layout.push({line,eol}); continue; }
    const sep = line.indexOf('='), key = line.slice(0,sep), first = line[sep+1];
    rbcGuard(sep > 0 && sep <= 512 && !Object.hasOwn(fields,key), 'Invalid or duplicate field in save.');
    // Some in-season fields are raw JSON when the text contains both quote styles.
    const quote = first === '"' || first === "'" ? first : '';
    if (quote) rbcGuard(line.length >= sep+3 && line.endsWith(quote), 'Invalid quoting for ' + key + '.');
    fields[key] = quote ? line.slice(sep+2,-1) : line.slice(sep+1);
    layout.push({key,quote,eol});
  }
  rbcGuard(Object.hasOwn(fields,'year') && Object.hasOwn(fields,'week') && Object.hasOwn(fields,'myteam_id'), 'Incomplete dynasty save.');
  return {meta,fields,layout};
}
export function initialINI(doc) {
  const {meta,fields,layout} = doc;
  rbcCheckMeta(meta);
  rbcGuard(Array.isArray(layout) && fields && layout[0]?.line === '[savegame]', 'Expected the original save layout.');
  const lines = [], seen = new Set();
  let length = 0;
  function add(key,quote,eol) {
    const v = fields[key];
    rbcGuard(typeof v === 'string' && !/[\r\n\0]/.test(v), 'Invalid text for field ' + key + '.');
    // Keep the source field's delimiter unless an edit would close it prematurely.
    // Exports use raw JSON when a value contains both apostrophes and double quotes.
    if ((quote && v.includes(quote)) || (!quote && /^['"]/.test(v))) {
      quote = !v.includes('"') ? '"' : !v.includes("'") ? "'" : '';
      rbcGuard(quote || !/^['"]/.test(v), 'Cannot safely quote field ' + key + '.');
    }
    length += key.length + v.length + 3 + eol.length;
    rbcGuard(length <= RBC_PLAIN, 'Save file exceeds size limit.');
    lines.push(key+'='+quote+v+quote+eol);
    seen.add(key);
  }
  for (const {line,key,quote,eol} of layout) {
    if (line !== undefined) lines.push(line+eol);
    else if (Object.hasOwn(fields,key)) add(key,quote,eol);
  }
  for (const key of Object.keys(fields)) if (!seen.has(key)) {
    rbcGuard(/^[A-Za-z_][A-Za-z_0-9]{0,511}$/.test(key), 'Invalid new field name.');
    if (!lines.at(-1).endsWith('\n')) lines.push(layout[0].eol);
    add(key,typeof fields[key] === 'string' && fields[key].includes('"') ? "'" : '"',layout[0].eol);
  }
  return lines.join('');
}

export async function writeSave(doc) {
  const plain=rbcEncoder.encode(JSON.stringify({...doc.meta,ini:initialINI(doc)}));
  rbcGuard(plain.length<=RBC_PLAIN,'Save file exceeds size limit.');
  return rbcStream(plain,true);
}
