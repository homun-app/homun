import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './windows-qwen-cases.mjs'
for (const [i, task] of cases.entries()) {
  const valid = ['AB-781 15/06','B4','R42'][i]
  const wrong = ['FT-102 12/06','M7','A13'][i]
  test(task.id + ' checks the correct answer and rejects unrelated text', () => {
    assert.ok(task.check(valid))
    assert.ok(task.check('**'+valid+'**.'))
    for (const bad of [null, '', wrong, valid+' '+wrong, task.prompt]) assert.equal(task.check(bad), false)
  })
}
