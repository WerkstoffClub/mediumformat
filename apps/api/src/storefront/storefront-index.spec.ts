import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Logger } from '@nestjs/common';
import { FALLBACK_INDEX, StorefrontIndex } from './storefront-index';

describe('StorefrontIndex', () => {
  let dir: string;
  let file: string;
  const OLD = process.env.STOREFRONT_INDEX_PATH;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfi-'));
    file = path.join(dir, 'index.html');
    process.env.STOREFRONT_INDEX_PATH = file;
  });
  afterEach(() => {
    if (OLD === undefined) delete process.env.STOREFRONT_INDEX_PATH;
    else process.env.STOREFRONT_INDEX_PATH = OLD;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves the cached copy while mtime and size are unchanged', () => {
    const t = 1_700_000_000; // whole seconds: exact on every filesystem
    fs.writeFileSync(file, 'aaa');
    fs.utimesSync(file, t, t);
    const idx = new StorefrontIndex();
    expect(idx.read()).toBe('aaa');
    fs.writeFileSync(file, 'bbb'); // same size
    fs.utimesSync(file, t, t); // same mtime -> cache must hold
    expect(idx.read()).toBe('aaa');
  });

  it('re-reads after mtime or size changes', () => {
    fs.writeFileSync(file, 'aaa');
    const idx = new StorefrontIndex();
    expect(idx.read()).toBe('aaa');
    fs.writeFileSync(file, 'bbbb'); // size change
    expect(idx.read()).toBe('bbbb');
    fs.writeFileSync(file, 'cccc'); // same size, new mtime
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(file, t, t);
    expect(idx.read()).toBe('cccc');
  });

  it('returns the fallback for a missing path and warns once', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const idx = new StorefrontIndex();
    expect(idx.read()).toBe(FALLBACK_INDEX);
    expect(idx.read()).toBe(FALLBACK_INDEX);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
