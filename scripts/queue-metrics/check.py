"""Cross-check durable state and emitted events from six disposable processes."""
import json
import os
import sqlite3
from pathlib import Path

root = Path(os.environ['HOMUN_BUILD_ROOT']) / 'queue-case'
if not __debug__:
    raise RuntimeError('Assertions required')
audit = [json.loads((root / f'{i}.json').read_text()) for i in range(1, 7)]
due = dict(json.loads((root / 'due.json').read_text()))
db = sqlite3.connect((root / 'sandbot.db').as_uri() + '?mode=ro', uri=True)
db.execute('pragma temp_store=memory')


def rows(sql, *args):
    return db.execute(sql, args).fetchall()


def counts(ids, events):
    deliveries = sum(event in ids for event in events)
    return deliveries, max(0, deliveries - 1)


assert rows('pragma integrity_check') == [('ok',)]
assert not rows('pragma foreign_key_check')
for table, size in [('jobs', 2), ('routines', 2), ('routine_runs', 2), ('model_usage', 2),
                    ('outbox', 0), ('routine_waiting', 0)]:
    assert rows('select count(*) from ' + table) == [(size,)]
visible = [len(a['signals']) for a in audit]
hidden = [len(a['hidden']) for a in audit]
print('held events', hidden, 'visible events', visible, flush=True)
assert visible == [0, 0, 0, 0, 1, 1]
assert all(set(a['hidden']) <= set(a['held']) for a in audit)
events = [event for a in audit for event in a['signals']]
report = []
for rid, who, name in rows('select id,agent_id,title from routines order by title'):
    [(job, status, attempts, run)] = rows("""
        select id,status,attempts,json_extract(payload_json,'$.routineRunId')
        from jobs where agent_id=? and kind='routine-run'
        and json_extract(payload_json,'$.routineId')=?""", who, rid)
    assert status == 'done' and attempts == 2
    history = [j[1:] for a in audit for j in a['jobs'] if j[0] == job]
    assert history == [['leased', 1]] + [['done', 2]] * (5 if name == 'A' else 3)
    [(start, end, outcome)] = rows("""
        select started_at,ended_at,outcome from routine_runs
        where id=? and routine_id=? and agent_id=?""", run, rid, who)
    assert outcome == 'ok'
    assert rows('select count(*) from model_usage where agent_id=?', who) == [(1,)]
    assert sum(a['calls'].count(name) for a in audit) == 1
    [(entry, content, held)] = rows("""
        select id,content,json_extract(meta,'$.held') from entries
        where agent_id=? and kind='send-message'""", who)
    assert not held and content == 'Delivery ' + name
    assert entry in audit[1 if name == 'A' else 3]['held']
    assert entry in audit[3]['held']
    assert (entry in audit[4]['held']) == (entry in audit[5]['signals'])
    deliveries, duplicates = counts([entry], events)
    report.append(dict(job=job, dueUtcMs=due[rid], startUtcMs=start, endUtcMs=end,
                       startDelayMs=start-due[rid], executionMs=end-start,
                       attempts=attempts, outcome=outcome, deliveries=deliveries,
                       duplicates=duplicates))
db.close()
assert [(r['dueUtcMs'], r['startDelayMs'], r['executionMs']) for r in report] == [
    (1797829200000, 10000, 1200), (1797829260000, 30000, 3400)]
assert all((r['deliveries'], r['duplicates']) == (1, 0) for r in report)
# Same total, different attribution. Also reject distinct entries for one job.
assert [counts([i], [1, 1]) for i in (1, 2)] == [(2, 1), (0, 0)]
assert counts([1, 3], [1, 3]) == (2, 1)
print(json.dumps(report, indent=2))
