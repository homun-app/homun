// artifact-verify.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyBinary } from './artifact-verify.mjs';

const macho = (type = 6) => {
  const b = Buffer.alloc(32);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(0x0100000c, 4);
  b.writeUInt32LE(type, 12);
  return b;
};

const pe = () => {
  const b = Buffer.alloc(0x100);
  b.writeUInt16LE(0x5a4d, 0);
  b.writeUInt32LE(0x40, 0x3c);
  b.writeUInt32LE(0x4550, 0x40);
  b.writeUInt16LE(0x8664, 0x44);
  b.writeUInt16LE(112, 0x54);
  b.writeUInt16LE(0x2000, 0x56);
  b.writeUInt16LE(0x20b, 0x58);
  return b;
};

const elf = () => {
  const b = Buffer.alloc(64);
  b.writeUInt32LE(0x464c457f, 0);
  b[4] = 2; b[5] = 1;
  b.writeUInt16LE(3, 16);
  b.writeUInt16LE(0x3e, 18);
  return b;
};

test('accepts each valid target', () => {
  assert.equal(verifyBinary(macho(), 'darwin-arm64'), true);
  assert.equal(verifyBinary(macho(8), 'darwin-arm64'), true);
  assert.equal(verifyBinary(pe(), 'win32-x64-msvc'), true);
  assert.equal(verifyBinary(elf(), 'linux-x64-gnu'), true);
});

test('rejects format/target mismatch', () => {
  assert.throws(() => verifyBinary(macho(2), 'darwin-arm64')); // MH_EXECUTE
  assert.throws(() => verifyBinary(macho(), 'linux-x64-gnu'));
  assert.throws(() => verifyBinary(elf(), 'win32-x64-msvc'));
  assert.throws(() => verifyBinary(pe(), 'darwin-arm64'));
});

test('rejects truncation and bad pointers', () => {
  assert.throws(() => verifyBinary(macho().subarray(0, 31), 'darwin-arm64'));
  assert.throws(() => verifyBinary(elf().subarray(0, 19), 'linux-x64-gnu'));
  assert.throws(() => verifyBinary(pe().subarray(0, 100), "win32-x64-msvc"));
  const bad = pe(); bad.writeUInt32LE(0xffff00, 0x3c);
  assert.throws(() => verifyBinary(bad, 'win32-x64-msvc'));
});

test('rejects unknown target and non-Buffer input', () => {
  assert.throws(() => verifyBinary(macho(), 'linux-arm64'), /unknown target/);
  assert.throws(() => verifyBinary(new Uint8Array(32), 'darwin-arm64'), TypeError);
});
