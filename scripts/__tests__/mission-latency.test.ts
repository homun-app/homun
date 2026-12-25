import { expect, it } from 'vitest'
import { missionLatency } from '../lib/mission-latency.mjs'

const row = (state: string, root = 1, version = 2, result: string | null = 'correct') => ({
  createdAt: root === 1 ? 100 : 250,
  mission:{ root, previous:root === 1 ? null : 1, version, result, state }
})
const observer = () => missionLatency((text: string) => text === 'correct')

it('times a recovered draft at observation and closes only its accepted version', () => {
  const { observe } = observer()
  expect(observe(row('incomplete',1,0,null),110).validMs).toBeNull()
  expect(observe(row('review'),170).validMs).toBe(70)
  const receipt = {root:1,version:2,at:205}
  for (const change of [{root:3},{version:4},{at:140},{at:260}]) {
    expect(observe(row('accepted'),210,{...receipt,...change}).closedMs).toBeNull()
  }
  expect(observe(row('accepted'),240,receipt).closedMs).toBe(105)
  expect(observe(row('review',1,3),245).closedMs).toBeNull()
})

it('preserves the original start across corrections and separates review from correctness', () => {
  const { observe } = observer()
  expect(observe(row('review',1,2,'wrong'),135)).toMatchObject({reviewMs:35,validMs:null})
  expect(observe(row('review',3,4),310)).toMatchObject({firstResponseMs:35,validMs:210,validVersion:4})
  expect(observe(row('accepted',3,4),402,{root:3,version:4,at:400}).closedMs).toBe(300)
  expect(() => observe(row('review',5,6),500)).toThrow('Unrelated revision')
})

it('leaves interrupted, cancelled and inconsistent samples without a completion time', () => {
  for (const state of ['working','paused','cancelled']) {
    expect(observer().observe(row(state,1,0,null),200)).toMatchObject({validMs:null,closedMs:null})
  }
  expect(observer().observe(row('review'),99)).toMatchObject({state:'invalid-clock',validMs:null,closedMs:null})
  expect(() => observer().observe(row('review',3),300)).toThrow('Missing family start')
})
