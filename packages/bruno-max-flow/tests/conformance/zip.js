/**
 * A ZIP archive, built in memory, for a test that needs real ZIP bytes.
 *
 * The root `.gitignore` ignores `*.zip`, so an archive on disk does not reach a checkout. The entries
 * are stored and not deflated, which is all that the fixtures' own ZIP reader (`lib/binary.js`) reads.
 */
const zlib = require('zlib');

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
/** The lowest version that reads a stored entry. */
const VERSION = 20;
/** Bit 11: the entry's name is UTF-8. */
const UTF8_NAME = 0x0800;
const STORED = 0;

/**
 * @param {Array<{ name: string, text: string }>} entries
 * @returns {Buffer}
 */
const storedZip = (entries) => {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, text } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = Buffer.from(text, 'utf8');
    const crc = zlib.crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_HEADER, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(UTF8_NAME, 6);
    local.writeUInt16LE(STORED, 8);
    // Offsets 10 and 12 are the modification time and date. They stay zero, so the bytes are the same on every run.
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_HEADER, 0);
    central.writeUInt16LE(VERSION, 4);
    central.writeUInt16LE(VERSION, 6);
    central.writeUInt16LE(UTF8_NAME, 8);
    central.writeUInt16LE(STORED, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);

    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }

  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, directory, end]);
};

module.exports = { storedZip };
