// The Node binary a single-file backend is made from (Node's single executable applications).
// It must be a standalone, official build: Homebrew's node is a small launcher around libnode.dylib
// and other Homebrew libraries, so a copy of it neither runs on another Mac nor carries the SEA fuse.
// Order: CLAUDEOS_SEA_NODE, the running node if it is usable, else the official build of the same
// version from nodejs.org, kept in .devdata/sea-node and checked against Node's SHASUMS256.txt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const hasFuse = file => { try { return fs.readFileSync(file).includes(FUSE); } catch { return false; } };

export async function seaNode(root) {
  if (process.env.CLAUDEOS_SEA_NODE) {
    if (!hasFuse(process.env.CLAUDEOS_SEA_NODE)) throw new Error(`${process.env.CLAUDEOS_SEA_NODE} is not a Node build with single-executable support.`);
    return process.env.CLAUDEOS_SEA_NODE;
  }
  if (hasFuse(process.execPath)) return process.execPath;
  if (process.platform !== 'darwin' && process.platform !== 'linux') throw new Error('This Node cannot make a single executable; set CLAUDEOS_SEA_NODE to an official Node build.');
  const version = process.version, arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const name = `node-${version}-${process.platform}-${arch}`;
  const dir = path.join(root, '.devdata', 'sea-node');
  const bin = path.join(dir, name, 'bin', 'node');
  if (hasFuse(bin)) return bin;
  fs.mkdirSync(dir, { recursive: true });
  const base = `https://nodejs.org/dist/${version}/`;
  console.log(`Downloading the official ${name} from ${base} (this Node can't make a single executable)…`);
  const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const sums = (await get(`${base}SHASUMS256.txt`)).toString('utf8');
  const tar = `${name}.tar.gz`;
  const want = sums.split('\n').find(l => l.trim().endsWith(`  ${tar}`))?.split(/\s+/)[0];
  if (!want) throw new Error(`${tar} is not listed in Node's SHASUMS256.txt`);
  const data = await get(base + tar);
  const got = crypto.createHash('sha256').update(data).digest('hex');
  if (got !== want) throw new Error(`${tar} failed its checksum (${got} ≠ ${want})`);
  const file = path.join(dir, tar);
  fs.writeFileSync(file, data);
  execFileSync('tar', ['-xzf', file, '-C', dir, `${name}/bin/node`, `${name}/LICENSE`]);
  fs.rmSync(file, { force: true });
  if (!hasFuse(bin)) throw new Error(`${bin} has no single-executable support`);
  return bin;
}
