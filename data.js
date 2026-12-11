(function (root) {
  'use strict';
  const Papa =
    typeof module === 'object' && module.exports ? require('./vendor/papaparse.min.js') : root.Papa;

  function numberValue(value) {
    const text = String(value ?? '').trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  function isDate(value) {
    const text = String(value).trim();
    return (
      /^(?:19|20|21)\d{2}$/.test(text) ||
      /^\d{4}[-/年]\d{1,2}(?:[-/月]\d{1,2}日?)?(?:[ T].*)?$/.test(text) ||
      /^\d{1,2}\s*月$/.test(text)
    );
  }

  function parseCSV(text) {
    const parsed = Papa.parse(String(text).replace(/^\uFEFF/, ''), { skipEmptyLines: false });
    const errors = parsed.errors.filter((error) => error.code !== 'UndetectableDelimiter');
    if (errors.length) {
      const error = errors[0];
      throw new Error(`第 ${(error.row ?? 0) + 1} 条记录的引号格式有误，请检查闭合引号及转义。`);
    }
    const records = parsed.data
      .map((cells, index) => ({
        cells: cells.map((value) => String(value).trim()),
        record: index + 1,
      }))
      .filter((row) => row.cells.some((value) => value !== ''));
    if (!records.length) throw new Error('文件为空，请选择包含数据的 CSV。');
    const width = records[0].cells.length;
    const malformed = records.find((row) => row.cells.length !== width);
    if (malformed)
      throw new Error(
        `第 ${malformed.record} 条记录有 ${malformed.cells.length} 个字段，预期 ${width} 个字段。请检查分隔符或引号。`,
      );
    if (width < 2) throw new Error('至少需要两列数据，请检查 CSV 的分隔符。');
    return { records, delimiter: parsed.meta.delimiter };
  }

  function detectHeader(records) {
    const first = records[0].cells;
    const later = records.slice(1, 51);
    const typedFirst = first.some((value) => numberValue(value) !== null || isDate(value));
    const headerName =
      /^(?:日期|时间|月份|年月|年份|季度|类别|分类|产品|商品|名称|地区|部门|编号|序号|id|date|time|month|year|category|product|name|region|group)$/i;
    if (typedFirst && first.some((value) => headerName.test(value))) {
      return { value: true, uncertain: true };
    }
    const transitions = first.some((value, index) => {
      if (numberValue(value) !== null || isDate(value) || !value) return false;
      return later.some(
        (row) => numberValue(row.cells[index]) !== null || isDate(row.cells[index]),
      );
    });
    if (transitions && !typedFirst) return { value: true, uncertain: false };
    if (typedFirst) return { value: false, uncertain: transitions };
    return { value: true, uncertain: true };
  }

  function createTable(parsed, header) {
    const detection = detectHeader(parsed.records);
    const hasHeader = header === undefined ? detection.value : header;
    const rows = parsed.records.slice(hasHeader ? 1 : 0);
    const usedNames = new Set();
    const columns = parsed.records[0].cells.map((value, index) => {
      const base = hasHeader && value ? value : `第 ${index + 1} 列`;
      let name = base;
      let suffix = 2;
      while (usedNames.has(name)) name = `${base} (${suffix++})`;
      usedNames.add(name);
      const values = rows.map((row) => row.cells[index]).filter((value) => value !== '');
      const numericCount = values.filter((value) => numberValue(value) !== null).length;
      return {
        index,
        name,
        numeric: values.length > 0 && numericCount / values.length >= 0.5,
        numericCount,
        date: values.length > 0 && values.filter(isDate).length / values.length > 0.8,
        unique: new Set(values).size,
      };
    });
    return {
      columns,
      rows,
      hasHeader,
      headerUncertain: header === undefined && detection.uncertain,
    };
  }

  function inferMapping(table, format = 'auto') {
    const columns = table.columns;
    const temporal = /日期|时间|月份|年月|季度|年份|date|time|month|year|quarter/i;
    const identifier = /编号|序号|代码|(?:^|[_\s])id(?:$|[_\s])/i;
    const xColumn =
      columns.find((column) => temporal.test(column.name)) ||
      columns.find((column) => column.date) ||
      columns.find((column) => !column.numeric) ||
      columns[0];
    const candidates = columns.filter((column) => column.index !== xColumn.index);
    const groups = candidates.filter((column) => !column.numeric || identifier.test(column.name));
    let group = null;
    if (format === 'long' && groups.length) group = groups[0].index;
    if (format === 'auto') {
      const groupName =
        /产品|商品|类别|分类|地区|部门|分组|品牌|series|group|category|product|region/i;
      const repeatedGroup = groups.find(
        (column) =>
          column.unique < table.rows.length &&
          (xColumn.unique < table.rows.length || groupName.test(column.name)),
      );
      if (repeatedGroup) group = repeatedGroup.index;
    }
    let values = candidates
      .filter((column) => column.index !== group && column.numeric && !identifier.test(column.name))
      .map((column) => column.index);
    if (!values.length)
      values = candidates
        .filter((column) => column.index !== group && column.numeric)
        .map((column) => column.index);
    const resolvedFormat = format === 'auto' ? (group === null ? 'wide' : 'long') : format;
    const warnings = [];
    if (table.headerUncertain) warnings.push('表头判断存在歧义，请核对“首行为表头”设置。');
    if (groups.length > 1) warnings.push('有多个分类列，请确认横轴和分组列。');
    if (format === 'auto' && groups.length && group === null)
      warnings.push('存在额外的分类或备注列，暂按宽表展示，请确认是否需要分组。');
    if (resolvedFormat === 'long' && group === null) warnings.push('请为长表手动选择分组列。');
    if (!values.length) warnings.push('未识别到数值列，请手动选择数据列并检查内容。');
    return { x: xColumn.index, group, values, format: resolvedFormat, warnings };
  }

  function aggregate(numbers, method) {
    if (!numbers.length) return null;
    if (method === 'min') return numbers.reduce((a, b) => Math.min(a, b));
    if (method === 'max') return numbers.reduce((a, b) => Math.max(a, b));
    const sum = numbers.reduce((total, value) => total + value, 0);
    return method === 'mean' ? sum / numbers.length : sum;
  }

  function buildChartData(table, mapping, aggregation = '', skipMissing = false) {
    const { x, group, values } = mapping;
    if (mapping.format === 'long' && group === null)
      throw new Error('已选择长表，请选择分组列后绘图。');
    const selected = [x, ...values];
    if (group !== null) selected.push(group);
    if (!values.length) throw new Error('请选择至少一个数据列。');
    if (new Set(selected).size !== selected.length)
      throw new Error('横轴、数据列和分组列不能重复，请调整映射。');
    if (selected.some((index) => !Number.isInteger(index) || !table.columns[index]))
      throw new Error('所选列已失效，请重新选择。');
    const categories = [];
    const categorySet = new Set();
    const seriesMap = new Map();
    const missingRows = [];
    const invalidCells = [];
    let duplicateCount = 0;
    for (const row of table.rows) {
      const category = row.cells[x];
      const groupValue = group === null ? '' : row.cells[group];
      if (!category || (group !== null && !groupValue)) {
        missingRows.push(row.record);
        continue;
      }
      if (!categorySet.has(category)) {
        categories.push(category);
        categorySet.add(category);
      }
      for (const index of values) {
        const id = JSON.stringify([group, groupValue, index]);
        if (!seriesMap.has(id)) {
          let name = table.columns[index].name;
          if (group !== null) name = values.length === 1 ? groupValue : `${groupValue} · ${name}`;
          seriesMap.set(id, { id, name, cells: new Map() });
        }
        const series = seriesMap.get(id);
        if (series.cells.has(category)) duplicateCount++;
        else series.cells.set(category, []);
        const number = numberValue(row.cells[index]);
        if (number === null)
          invalidCells.push({ record: row.record, column: table.columns[index].name });
        else series.cells.get(category).push(number);
      }
    }
    const series = Array.from(seriesMap.values(), (item) => ({
      id: item.id,
      name: item.name,
      values: categories.map((category) => {
        const numbers = item.cells.get(category) || [];
        if (duplicateCount && !aggregation) return numbers.length === 1 ? numbers[0] : null;
        return aggregate(numbers, aggregation || 'sum');
      }),
    }));
    return {
      categories,
      series,
      duplicateCount,
      missingRows,
      invalidCells,
      blocked: (duplicateCount > 0 && !aggregation) || (missingRows.length > 0 && !skipMissing),
    };
  }

  const api = { numberValue, parseCSV, createTable, inferMapping, buildChartData };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CSVData = api;
})(typeof globalThis === 'object' ? globalThis : this);
