import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, breakdown, units } from '../src/pages/aiStats.ts';
import { dateKey, midnight, DAY, fmtDur } from '../src/api.ts';

test('totals do not add cached inputs, supplemental components or the original source twice', () => {
  const rows = [
    { date: '2026-12-01', model: 'M', input: 160, output: 10, cached: 140, total: 170, recovered: 120 },
    { date: '2026-12-02', model: 'M', input: 200, output: 22, cached: 160, total: 222, recovered: 0 },
    { date: '2026-12-02', model: 'unknown', input: 0, output: 0, cached: 0, total: 88, recovered: 0 },
  ];
  const { models, total } = aggregate(rows);
  assert.equal(total.total, 480);
  assert.equal(models.length, 2);
  assert.equal(models[0].total, 392);
  assert.equal(total.cached, 300);
  assert.equal(total.recovered, 120);
  assert.equal(breakdown(total).find(([key]) => key === '无输入输出拆分')[1], 88);
  assert.equal(units(31_298_454_485, 'zh-CN'), '312.98 亿');
});

test('the selected date stays in UTC+8 including year boundaries', () => {
  assert.equal(dateKey(Date.parse('2026-12-31T15:59:59.999Z')), '2026-12-31');
  assert.equal(dateKey(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(dateKey(midnight('2027-01-01') - DAY), '2026-12-31');
  assert.equal(fmtDur(60_000, 'zh-CN'), '1 分');
});
