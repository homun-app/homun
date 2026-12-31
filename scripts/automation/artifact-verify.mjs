// artifact-verify.mjs — offline artifact format smoke check (Node 24, stdlib only)
const CHECKS = {
  'darwin-arm64': (b) => { // Mach-O 64-bit LE, ARM64, MH_DYLIB(6) | MH_BUNDLE(8)
    need(b.length >= 32, 'Mach-O: truncated header');
    need(b.readUInt32LE(0) === 0xfeedfacf, 'Mach-O: bad magic');
    need(b.readUInt32LE(4) === 0x0100000c, 'Mach-O: not arm64');
    need([6, 8].includes(b.readUInt32LE(12)), 'Mach-O: not dylib/bundle');
  },
  'win32-x64-msvc': (b) => { // PE32+ x64 DLL
    need(b.length >= 64, 'PE: truncated DOS header');
    need(b.readUInt16LE(0) === 0x5a4d, 'PE: bad DOS magic');
    const off = b.readUInt32LE(0x3c);
    need(off >= 64 && off + 26 <= b.length, 'PE: e_lfanew out of bounds');
    need(b.readUInt32LE(off) === 0x4550, 'PE: bad signature');
    need(b.readUInt16LE(off + 4) === 0x8664, 'PE: not x64');
    need(b.readUInt16LE(off + 22) & 0x2000, 'PE: not a DLL');
    const size = b.readUInt16LE(off + 20);
    need(size >= 112 && off + 24 + size <= b.length, 'PE: truncated optional header');
    need(b.readUInt16LE(off + 24) === 0x20b, 'PE: not PE32+');
  },
  'linux-x64-gnu': (b) => { // ELF64 LE x86-64 ET_DYN
    need(b.length >= 64, 'ELF: truncated header');
    need(b.readUInt32LE(0) === 0x464c457f, 'ELF: bad magic');
    need(b[4] === 2 && b[5] === 1, 'ELF: not ELF64 little-endian');
    need(b.readUInt16LE(16) === 3, 'ELF: not ET_DYN');
    need(b.readUInt16LE(18) === 0x3e, 'ELF: not x86-64');
  },
};

function need(ok, msg) { if (!ok) throw new Error(msg); }

export function verifyBinary(bytes, target) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError('bytes must be a Buffer');
  const check = typeof target === 'string' && Object.hasOwn(CHECKS, target) ? CHECKS[target] : null;
  if (!check) throw new Error(`unknown target: ${target}`);
  check(bytes);
  return true;
}
