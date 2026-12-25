import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { chatLengthExpression, enableChatProtection, openChatText, openChatMeta, openJobPayload } from '../chat-protection';

const TEXT = 'ciao ånd 再见\nsecond line\ttabbed';
const META = JSON.stringify({ taskId: 'task-1', note: 'ùnïcode\nmeta' });
const PAYLOAD = JSON.stringify({ entryId: 1, text: TEXT });
const get = (db: DatabaseSync, sql: string, ...p: (string | number)[]) =>
  db.prepare(sql).get(...p) as Record<string, unknown>;

describe('chat protection (synthetic)', () => {
  it('migrates pre-existing and future rows transparently and stays readable', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE entries(id INTEGER PRIMARY KEY,agent_id TEXT,content TEXT,meta TEXT,kind TEXT);
      CREATE TABLE group_messages(id INTEGER PRIMARY KEY,group_id INTEGER,text TEXT);
      CREATE TABLE jobs(id INTEGER PRIMARY KEY,agent_id TEXT,payload_json TEXT,kind TEXT);`);
    const insE = db.prepare(`INSERT INTO entries(agent_id,content,meta,kind) VALUES (?,?,?,?)`);
    const insG = db.prepare(`INSERT INTO group_messages(group_id,text) VALUES (?,?)`);
    const insJ = db.prepare(`INSERT INTO jobs(agent_id,payload_json,kind) VALUES (?,?,?)`);
    insE.run('agent-1', TEXT, META, 'user'); insG.run(7, TEXT); insJ.run('agent-1', PAYLOAD, 'user-message');
    enableChatProtection(db, randomBytes(32), JSON.stringify({ v: 1 }));
    const e1 = get(db, `SELECT content,meta FROM entries WHERE id=1`);
    const g1 = get(db, `SELECT text FROM group_messages WHERE id=1`);
    const j1 = get(db, `SELECT payload_json FROM jobs WHERE id=1`);
    for (const raw of [e1.content, e1.meta, g1.text, j1.payload_json].map(v => typeof v === 'string' ? v : Buffer.from(v as Uint8Array).toString())) { expect(raw.length).toBeGreaterThan(0); expect(raw).not.toContain('ciao ånd'); expect(raw).not.toContain('ùnïcode'); }
    insE.run('agent-1', TEXT, META, 'user'); insG.run(7, TEXT); insJ.run('agent-1', PAYLOAD, 'user-message');
    const e2 = get(db, `SELECT content,meta FROM entries WHERE id=2`);
    const g2 = get(db, `SELECT text FROM group_messages WHERE id=2`);
    const j2 = get(db, `SELECT payload_json FROM jobs WHERE id=2`);
    for (const raw of [e2.content, e2.meta, g2.text, j2.payload_json].map(v => typeof v === 'string' ? v : Buffer.from(v as Uint8Array).toString())) { expect(raw.length).toBeGreaterThan(0); expect(raw).not.toContain('ciao ånd'); expect(raw).not.toContain('ùnïcode'); }
    expect(openChatText(db, 'entries', 'agent-1', 1, e1.content)).toBe(TEXT);
    expect(openChatText(db, 'entries', 'agent-1', 2, e2.content)).toBe(TEXT);
    expect(openChatText(db, 'group_messages', 7, 1, g1.text)).toBe(TEXT);
    expect(openChatText(db, 'group_messages', 7, 2, g2.text)).toBe(TEXT);
    expect(openChatMeta(db, 'agent-1', 1, e1.meta as string)).toBe(META);
    expect(openChatMeta(db, 'agent-1', 2, e2.meta as string)).toBe(META);
    expect(JSON.parse(openChatMeta(db, 'agent-1', 1, e1.meta as string)).taskId).toBe('task-1');
    expect(openJobPayload(db, 'agent-1', 1, j1.payload_json as string)).toEqual({ entryId: 1, text: TEXT });
    expect(openJobPayload(db, 'agent-1', 2, j2.payload_json as string)).toEqual({ entryId: 1, text: TEXT });
    db.prepare(`UPDATE entries SET meta=json_set(meta,'$.missionPostId','mp-9') WHERE id=1`).run();
    db.prepare(`UPDATE jobs SET payload_json=json_set(payload_json,'$.entryId',2) WHERE id=1`).run();
    const meta = JSON.parse(openChatMeta(db, 'agent-1', 1, get(db, `SELECT meta FROM entries WHERE id=1`).meta as string));
    expect(meta.taskId).toBe('task-1');
    expect(meta.missionPostId).toBe('mp-9');
    expect(openJobPayload(db, 'agent-1', 1, get(db, `SELECT payload_json FROM jobs WHERE id=1`).payload_json as string)).toEqual({ entryId: 2, text: TEXT });
    db.prepare('UPDATE entries SET content=? WHERE id=2').run('É📗'.repeat(1024))
    expect(get(db, `SELECT ${chatLengthExpression(db)} n FROM entries WHERE id=2`).n).toBe(2048)
    db.close();
  });
});
