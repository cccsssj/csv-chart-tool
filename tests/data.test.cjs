const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../data.js');

const wide = '月份,产品 A,产品 B\n1 月,120,90\n2 月,150,110\n3 月,135,140';
const long = '月份,产品,销量\n1 月,产品 A,120\n1 月,产品 B,90\n2 月,产品 A,150\n2 月,产品 B,110\n3 月,产品 A,135\n3 月,产品 B,140';

function prepare(text, header) {
  return data.createTable(data.parseCSV(text), header);
}

test('recognizes a wide table and preserves its labels and values', () => {
  const table = prepare(wide);
  const mapping = data.inferMapping(table);
  assert.equal(table.hasHeader, true);
  assert.deepEqual([mapping.x, mapping.values, mapping.group], [0, [1, 2], null]);
  const chart = data.buildChartData(table, mapping);
  assert.deepEqual(chart.categories, ['1 月', '2 月', '3 月']);
  assert.deepEqual(chart.series.map(s => [s.name, s.values]), [
    ['产品 A', [120, 150, 135]], ['产品 B', [90, 110, 140]]
  ]);
});

test('recognizes a long table and produces the same chart as a wide table', () => {
  const table = prepare(long);
  const mapping = data.inferMapping(table);
  assert.equal(mapping.format, 'long');
  assert.equal(mapping.group, 1);
  const chart = data.buildChartData(table, mapping);
  const wideTable = prepare(wide);
  const reference = data.buildChartData(wideTable, data.inferMapping(wideTable));
  assert.deepEqual(chart.categories, reference.categories);
  assert.deepEqual(chart.series.map(s => [s.name, s.values]), reference.series.map(s => [s.name, s.values]));
});

test('retains the first record of headerless numeric and date CSV', () => {
  for (const text of ['2024,12\n2025,16', '2024-01-01,12\n2024-02-01,16']) {
    const table = prepare(text);
    assert.equal(table.hasHeader, false);
    assert.equal(table.rows.length, 2);
    assert.deepEqual(data.inferMapping(table).values, [1]);
  }
});

test('allows manual header override and assigns unique column names', () => {
  assert.equal(prepare(wide, false).rows.length, 4);
  assert.deepEqual(prepare('日期,,值,值,值 (2)\n一,1,2,3,4', true).columns.map(c => c.name),
    ['日期', '第 2 列', '值', '值 (2)', '值 (2) (2)']);
});

test('parses BOM, quoted commas, escaped quotes and quoted newlines', () => {
  const table = prepare('\uFEFF分类,数值\r\n"A,B",1\r\n"C""D",2\r\n"E\nF",3\r\n\r\n');
  assert.deepEqual(table.rows.map(r => r.cells[0]), ['A,B', 'C"D', 'E\nF']);
});

test('reports malformed records and unclosed quotes', () => {
  assert.throws(() => data.parseCSV('a,b\n1,2,3'), /字段|列数/);
  assert.throws(() => data.parseCSV('a,b\n"broken,2'), /引号/);
  assert.throws(() => data.parseCSV('  \n'), /空/);
});

test('requires explicit aggregation and keeps null separate from zero', () => {
  const table = prepare('月份,产品,值\n一,A,120\n一,A,30\n二,A,\n三,A,0');
  const mapping = {x: 0, values: [2], group: 1};
  assert.equal(data.buildChartData(table, mapping).duplicateCount, 1);
  assert.equal(data.buildChartData(table, mapping).blocked, true);
  assert.deepEqual(data.buildChartData(table, mapping, 'sum').series[0].values, [150, null, 0]);
  assert.deepEqual(data.buildChartData(table, mapping, 'mean').series[0].values, [75, null, 0]);
});

test('fills sparse long tables and supports manually chosen numeric grouping', () => {
  const table = prepare('月份,编号,值\n一,01,10\n二,02,20');
  const chart = data.buildChartData(table, {x: 0, values: [2], group: 1});
  assert.deepEqual(chart.series.map(s => [s.name, s.values]), [['01', [10, null]], ['02', [null, 20]]]);
});

test('supports multiple metrics within a group without ambiguous series keys', () => {
  const table = prepare('月份,产品,销量,退货量\n一,A,12,2\n一,B,9,1');
  const chart = data.buildChartData(table, {x: 0, group: 1, values: [2, 3]});
  assert.deepEqual(chart.series.map(s => [s.name, s.values]), [
    ['A · 销量', [12]], ['A · 退货量', [2]], ['B · 销量', [9]], ['B · 退货量', [1]]
  ]);
});

test('requires consent to skip rows with missing category or group', () => {
  const table = prepare('月份,产品,销量\n一,A,10\n,A,20\n二,,30');
  const mapping = {x: 0, group: 1, values: [2]};
  assert.equal(data.buildChartData(table, mapping).blocked, true);
  const chart = data.buildChartData(table, mapping, '', true);
  assert.equal(chart.blocked, false);
  assert.equal(chart.missingRows.length, 2);
  assert.deepEqual(chart.series[0].values, [10]);
});

test('rejects invalid and overlapping manual column choices', () => {
  const table = prepare(wide);
  assert.throws(() => data.buildChartData(table, {x: 0, group: null, values: []}), /数据列/);
  assert.throws(() => data.buildChartData(table, {x: 0, group: null, values: [0]}), /重复|横轴/);
});

test('keeps a text notes column out of automatic grouping and flags ambiguity', () => {
  const table = prepare('类别,A,B,备注\n甲,1,2,促销\n乙,3,4,原价');
  const mapping = data.inferMapping(table);
  assert.equal(mapping.group, null);
  assert.equal(mapping.format, 'wide');
  assert.ok(mapping.warnings.length > 0);
  const chart = data.buildChartData(table, mapping);
  assert.equal(chart.series.length, 2);
});

test('recognizes numeric year headers without turning them into observations', () => {
  const table = prepare('产品,2024,2025\n甲,1,2\n乙,3,4');
  assert.equal(table.hasHeader, true);
  const mapping = data.inferMapping(table);
  const chart = data.buildChartData(table, mapping);
  assert.deepEqual(chart.categories, ['甲', '乙']);
  assert.deepEqual(chart.series.map(s => s.values), [[1, 3], [2, 4]]);
});

test('requires a group when the user explicitly selects long format', () => {
  const table = prepare(wide);
  const mapping = data.inferMapping(table, 'long');
  assert.throws(() => data.buildChartData(table, mapping), /分组列/);
});
