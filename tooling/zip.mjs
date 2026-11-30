import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

/** Writes `directory` as a zip without external tools. Fixed timestamps keep the archive reproducible. */
export async function writeZip(archive, directory) {
  const files = (await fs.readdir(directory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(entry => path.join(entry.parentPath, entry.name)).sort();
  const local = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(path.relative(directory, file).split(path.sep).join('/'));
    const data = await fs.readFile(file);
    const body = zlib.deflateRawSync(data, { level: 9 });
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);           // version needed
    fields.writeUInt16LE(0x0800, 2);       // UTF-8 names
    fields.writeUInt16LE(8, 4);            // deflate
    fields.writeUInt16LE(0, 6);            // time 00:00
    fields.writeUInt16LE(0x21, 8);         // date 1980-01-01
    fields.writeUInt32LE(zlib.crc32(data), 10);
    fields.writeUInt32LE(body.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(name.length, 22);
    const header = Buffer.alloc(4); header.writeUInt32LE(0x04034b50);
    local.push(header, fields, name, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);            // version made by
    fields.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.reduce((size, part) => size + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  await fs.mkdir(path.dirname(archive), { recursive: true });
  await fs.writeFile(archive, Buffer.concat([...local, ...central, end]));
  return files.length;
}
