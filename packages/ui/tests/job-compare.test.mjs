import test from 'node:test'
import assert from 'node:assert/strict'
import { selectedJobIds, alignComparedJobs } from '../src/common/job-compare.mjs'
import { formatJobSalary } from '../src/common/job-salary-display.mjs'

test('comparison uses distinct job identities instead of favourite or task row IDs', () => {
  const rows = [
    { id: 1, encryptJobId: 'job-a', folderId: 7 },
    { id: 2, encryptJobId: 'job-a', folderId: 8 },
    { id: 3, encryptJobId: 'job-b', folderId: 7 }
  ]
  assert.deepEqual(selectedJobIds(rows), ['job-a', 'job-b'])
  assert.throws(() => selectedJobIds(rows.slice(0, 2)), /至少两个不同岗位/)
  assert.throws(() => selectedJobIds([...rows, { id: 4 }]), /岗位信息不完整/)
  assert.equal(selectedJobIds(Array.from({ length: 4 }, (_, i) => ({ encryptJobId: `job-${i}` }))).length, 4)
  assert.throws(() => selectedJobIds(Array.from({ length: 5 }, (_, i) => ({ encryptJobId: `job-${i}` }))), /最多对比四个/)
})

test('fresh comparison rows preserve selected order and leave removed jobs empty', () => {
  const ids = ['job-a', 'job-b', 'job-c']
  const rows = [{ encryptJobId: 'job-c', jobName: '丙' }, { encryptJobId: 'job-a', jobName: '甲' }]
  assert.deepEqual(alignComparedJobs(ids, rows), [rows[1], null, rows[0]])
  assert.throws(() => alignComparedJobs(ids, [...rows, rows[0]]), /结果不一致/)
  assert.throws(() => alignComparedJobs(ids, [{ encryptJobId: 'unselected' }]), /结果不一致/)
  assert.throws(() => alignComparedJobs(ids, null), /结果无效/)
})

test('salary display preserves original periods and never invents a monthly salary', () => {
  assert.equal(formatJobSalary({ salaryDesc: ' 200-250元/天 ', salaryLow: null, salaryHigh: null }), '200-250元/天')
  assert.equal(formatJobSalary({ salaryDesc: '25-30元/时', salaryLow: null, salaryHigh: null }), '25-30元/时')
  assert.equal(formatJobSalary({ salaryDesc: '面议', salaryLow: 5, salaryHigh: 10 }), '面议')
  assert.equal(formatJobSalary({ salaryUnit: 'day', salaryAmountLow: 200, salaryAmountHigh: 250 }), '200-250元/天')
  assert.equal(formatJobSalary({ salaryUnit: 'hour', salaryAmountLow: 30, salaryAmountHigh: 30 }), '30元/时')
  assert.equal(formatJobSalary({ salaryUnit: 'year', salaryAmountLow: 100000, salaryAmountHigh: 150000 }), '100000-150000元/年')
  assert.equal(formatJobSalary({ salaryLow: 8, salaryHigh: 15, salaryMonth: 13 }), '8-15k * 13薪')
  assert.equal(formatJobSalary({ salaryLow: 8 }), '8k起')
  assert.equal(formatJobSalary({ salaryHigh: 15 }), '最高15k')
  assert.equal(formatJobSalary({ salaryUnit: 'hour', salaryLow: 8, salaryHigh: 15 }), '')
  assert.equal(formatJobSalary({ salaryLow: null, salaryHigh: null }), '')
})
