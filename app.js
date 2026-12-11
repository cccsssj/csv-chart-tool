/* global CSVData, echarts */
(function () {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const colors = [
    '#5968e9',
    '#26a998',
    '#ef9b4c',
    '#b46ed1',
    '#df6583',
    '#4b9bcf',
    '#8a9e42',
    '#947262',
  ];
  const samples = {
    wide: '月份,产品 A,产品 B\n1 月,120,90\n2 月,150,110\n3 月,135,140\n4 月,180,125\n5 月,165,170\n6 月,210,185',
    long: '月份,产品,销量\n1 月,产品 A,120\n1 月,产品 B,90\n2 月,产品 A,150\n2 月,产品 B,110\n3 月,产品 A,135\n3 月,产品 B,140\n4 月,产品 A,180\n4 月,产品 B,125\n5 月,产品 A,165\n5 月,产品 B,170\n6 月,产品 A,210\n6 月,产品 B,185',
  };
  const state = {
    parsed: null,
    table: null,
    mapping: null,
    format: 'auto',
    type: 'line',
    aggregation: '',
    skipMissing: false,
    manual: false,
    sample: null,
    labels: new Map(),
    colors: new Map(),
    legend: {},
    loadVersion: 0,
  };
  const chart = echarts.init(byId('chart'));
  const resizeObserver = new ResizeObserver(() => chart.resize());
  resizeObserver.observe(byId('chart'));
  chart.on('legendselectchanged', (event) => {
    state.legend = event.selected;
  });

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function fillSelect(select, excluded, emptyOption) {
    select.replaceChildren();
    if (emptyOption) select.add(new Option(emptyOption, ''));
    for (const column of state.table.columns) {
      if (!excluded.includes(column.index))
        select.add(new Option(column.name, String(column.index)));
    }
  }

  function resetAggregation() {
    state.aggregation = '';
    state.skipMissing = false;
    byId('aggregation').value = '';
    byId('skip-missing').checked = false;
  }

  function resetPresentation() {
    resetAggregation();
    byId('x-title').value = '';
    byId('y-title').value = '';
  }

  function loadText(text, filename, sample = null) {
    byId('file-error').hidden = true;
    try {
      state.parsed = CSVData.parseCSV(text);
      state.table = CSVData.createTable(state.parsed);
      state.format = 'auto';
      state.mapping = CSVData.inferMapping(state.table);
      state.manual = false;
      state.sample = sample;
      state.labels.clear();
      state.colors.clear();
      state.legend = {};
      resetPresentation();
      byId('filename').textContent = filename;
      byId('file-meta').textContent =
        `${state.table.rows.length} 条数据 · ${state.table.columns.length} 列${sample ? ' · 示例文件' : ''}`;
      renderMapping();
      render();
    } catch (error) {
      showFileError(error.message, filename);
    }
  }

  function showFileError(message, filename) {
    state.parsed = null;
    state.table = null;
    state.mapping = null;
    state.sample = null;
    byId('filename').textContent = filename;
    byId('file-meta').textContent = '导入失败';
    byId('file-error').textContent = message;
    byId('file-error').hidden = false;
    byId('detection').textContent = '请重新导入 CSV';
    byId('value-columns').replaceChildren();
    byId('x-column').replaceChildren();
    byId('group-column').replaceChildren();
    byId('data-preview').querySelector('thead').replaceChildren();
    byId('data-preview').querySelector('tbody').replaceChildren();
    byId('series-labels').replaceChildren();
    byId('notices').hidden = true;
    byId('aggregation-field').hidden = true;
    byId('skip-missing-field').hidden = true;
    byId('preview-count').textContent = '';
    byId('chart-summary').textContent = '';
    byId('mapping-summary').textContent = '';
    showEmpty('请修正文件后重新导入。');
    updateSampleButtons();
  }

  async function loadFile(file) {
    if (!file) return;
    const version = ++state.loadVersion;
    byId('choose-file').textContent = '正在读取…';
    try {
      const text = await file.text();
      if (version !== state.loadVersion) return;
      if (text.includes('\uFFFD'))
        throw new Error('文件编码可能不是 UTF-8，请另存为 CSV UTF-8 后重试。');
      loadText(text, file.name);
    } catch (error) {
      if (version === state.loadVersion) showFileError(error.message, file.name);
    } finally {
      if (version === state.loadVersion) byId('choose-file').textContent = '选择 CSV 文件';
    }
  }

  function updateSampleButtons() {
    for (const type of ['wide', 'long'])
      byId(`sample-${type}`).classList.toggle('active', state.sample === type);
  }

  function renderMapping() {
    if (!state.table) return;
    const { mapping, table } = state;
    byId('has-header').checked = table.hasHeader;
    byId('format').value = state.format;
    fillSelect(byId('x-column'), []);
    byId('x-column').value = String(mapping.x);
    fillSelect(byId('group-column'), [mapping.x], '不分组 · 每个数据列一个系列');
    byId('group-column').value = mapping.group === null ? '' : String(mapping.group);
    byId('value-columns').replaceChildren();
    for (const column of table.columns) {
      if (column.index === mapping.x || column.index === mapping.group) continue;
      const label = element('label', undefined, 'value-choice');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(column.index);
      input.checked = mapping.values.includes(column.index);
      input.addEventListener('change', () => {
        mapping.values = Array.from(
          byId('value-columns').querySelectorAll('input:checked'),
          (item) => Number(item.value),
        );
        markManual();
        render();
      });
      label.append(
        input,
        element('span', column.name),
        element('small', column.numeric ? '数值' : '文本'),
      );
      byId('value-columns').append(label);
    }
    updateSampleButtons();
  }

  function markManual() {
    state.manual = true;
    state.mapping.warnings = [];
    resetAggregation();
  }

  function showEmpty(message) {
    chart.clear();
    byId('chart-empty').textContent = message;
    byId('chart-empty').hidden = false;
  }

  function renderPreview() {
    const table = byId('data-preview');
    const head = element('tr');
    head.append(element('th', '记录', 'row-index'));
    for (const column of state.table.columns) {
      const cell = element('th', column.name);
      let role = '';
      if (column.index === state.mapping.x) role = '横轴';
      else if (column.index === state.mapping.group) role = '分组';
      else if (state.mapping.values.includes(column.index)) role = '数据';
      if (role) cell.append(element('span', role, 'column-role'));
      head.append(cell);
    }
    table.querySelector('thead').replaceChildren(head);
    const body = table.querySelector('tbody');
    body.replaceChildren();
    for (const row of state.table.rows.slice(0, 30)) {
      const tr = element('tr');
      tr.append(element('td', String(row.record), 'row-index'));
      for (const value of row.cells) tr.append(element('td', value || '—'));
      body.append(tr);
    }
    const count = state.table.rows.length;
    byId('preview-count').textContent =
      count > 30
        ? `显示前 30 条，共 ${count} 条`
        : `${count} 条数据 · ${state.table.columns.length} 列`;
  }

  function seriesColor(id) {
    if (!state.colors.has(id)) state.colors.set(id, colors[state.colors.size % colors.length]);
    return state.colors.get(id);
  }

  function renderSeriesNames(series) {
    const parent = byId('series-labels');
    parent.replaceChildren();
    if (series.length) parent.append(element('p', '图例名称', 'series-heading'));
    for (const item of series) {
      const label = element('label', undefined, 'series-name');
      const swatch = element('span', undefined, 'series-swatch');
      swatch.style.background = seriesColor(item.id);
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = item.name;
      input.value = state.labels.get(item.id) || '';
      input.setAttribute('aria-label', `${item.name}的图例名称`);
      input.addEventListener('input', () => {
        state.labels.set(item.id, input.value.trim());
      });
      input.addEventListener('change', render);
      label.append(swatch, input);
      parent.append(label);
    }
  }

  function render() {
    if (!state.table) return;
    const { table, mapping } = state;
    byId('detection').textContent =
      `${state.manual ? '手动设置' : '自动识别'} · ${mapping.format === 'long' ? '长表' : '宽表'} · ${table.hasHeader ? '首行为表头' : '无表头'}`;
    byId('file-meta').textContent =
      `${table.rows.length} 条数据 · ${table.columns.length} 列${state.sample ? ' · 示例文件' : ''}`;
    renderPreview();
    const notices = [...(mapping.warnings || [])];
    let result;
    try {
      result = CSVData.buildChartData(table, mapping, state.aggregation, state.skipMissing);
    } catch (error) {
      notices.push(error.message);
      byId('aggregation-field').hidden = true;
      byId('skip-missing-field').hidden = true;
      byId('chart-summary').textContent = '请完成数据映射';
      byId('mapping-summary').textContent = '';
      renderSeriesNames([]);
      showEmpty(error.message);
      renderNotices(notices);
      return;
    }
    byId('aggregation-field').hidden = !result.duplicateCount;
    byId('skip-missing-field').hidden = !result.missingRows.length;
    if (result.duplicateCount)
      notices.push(
        `发现 ${result.duplicateCount} 个重复数据位置。${state.aggregation ? '已按选择的方式汇总。' : '请在左侧选择汇总方式后绘图。'}`,
      );
    if (result.missingRows.length)
      notices.push(
        `第 ${result.missingRows.slice(0, 8).join('、')}${result.missingRows.length > 8 ? ' 等' : ''} 条记录的横轴或分组为空。${state.skipMissing ? '已按确认跳过。' : '请调整映射或勾选跳过这些记录。'}`,
      );
    if (result.invalidCells.length) {
      const affected = result.invalidCells
        .slice(0, 5)
        .map((cell) => `第 ${cell.record} 条「${cell.column}」`)
        .join('、');
      notices.push(
        `${result.invalidCells.length} 个数值为空或无法解析，已保留为缺失。例如${affected}。`,
      );
    }
    const xTitle = byId('x-title').value.trim() || table.columns[mapping.x].name;
    const yTitle =
      byId('y-title').value.trim() ||
      (mapping.values.length === 1 ? table.columns[mapping.values[0]].name : '数值');
    byId('x-title').placeholder = table.columns[mapping.x].name;
    byId('y-title').placeholder =
      mapping.values.length === 1 ? table.columns[mapping.values[0]].name : '数值';
    byId('chart-summary').textContent =
      `${result.categories.length} 个横轴类别 · ${result.series.length} 个数据系列`;
    byId('mapping-summary').textContent = `横轴 ${xTitle} / 纵轴 ${yTitle}`;
    renderSeriesNames(result.series);
    renderNotices(notices);
    if (result.blocked) {
      showEmpty('请先处理数据提示，再查看图表。');
      return;
    }
    if (
      !result.categories.length ||
      !result.series.some((item) => item.values.some((value) => value !== null))
    ) {
      showEmpty('当前选择没有可绘制的数值，请检查数据列。');
      return;
    }
    byId('chart-empty').hidden = true;
    const usedNames = new Set();
    const series = result.series.map((item) => {
      const base = state.labels.get(item.id) || item.name;
      let name = base;
      let suffix = 2;
      while (usedNames.has(name)) name = `${base} (${suffix++})`;
      usedNames.add(name);
      return {
        id: item.id,
        name,
        type: state.type,
        data: item.values,
        itemStyle: { color: seriesColor(item.id) },
        lineStyle: { width: 3 },
        symbol: 'circle',
        symbolSize: 7,
        showSymbol: true,
        connectNulls: false,
        barMaxWidth: 40,
        label: {
          show: byId('show-values').checked,
          position: 'top',
          color: '#5d6880',
          fontSize: 12,
        },
        emphasis: { focus: 'series' },
      };
    });
    chart.setOption(
      {
        animation: false,
        textStyle: { fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif' },
        aria: { enabled: true },
        tooltip: {
          trigger: 'axis',
          renderMode: 'richText',
          confine: true,
          axisPointer: { type: state.type === 'bar' ? 'shadow' : 'line' },
        },
        legend: {
          type: 'scroll',
          top: 0,
          left: 0,
          right: 0,
          itemGap: 24,
          itemWidth: 14,
          itemHeight: 9,
          textStyle: { color: '#5b6980', fontSize: 13 },
          selected: state.legend,
        },
        grid: { top: 66, right: 18, bottom: 56, left: 16, containLabel: true },
        xAxis: {
          type: 'category',
          data: result.categories,
          name: xTitle,
          nameLocation: 'middle',
          nameGap: 36,
          nameTextStyle: { color: '#6b7890' },
          axisTick: { show: false },
          axisLine: { lineStyle: { color: '#dfe5ef' } },
          axisLabel: { color: '#748196', margin: 14, hideOverlap: true },
        },
        yAxis: {
          type: 'value',
          name: yTitle,
          nameGap: 22,
          nameTextStyle: { color: '#6b7890', align: 'left' },
          splitLine: { lineStyle: { color: '#edf0f5', type: 'dashed' } },
          axisLabel: { color: '#748196' },
        },
        series,
      },
      { notMerge: true },
    );
  }

  function renderNotices(messages) {
    byId('notices').replaceChildren(...messages.map((message) => element('p', message)));
    byId('notices').hidden = messages.length === 0;
  }

  byId('choose-file').addEventListener('click', () => byId('file-input').click());
  byId('file-input').addEventListener('change', (event) => {
    loadFile(event.target.files[0]);
    event.target.value = '';
  });
  byId('drop-zone').addEventListener('dragover', (event) => {
    event.preventDefault();
    byId('drop-zone').classList.add('dragging');
  });
  byId('drop-zone').addEventListener('dragleave', () =>
    byId('drop-zone').classList.remove('dragging'),
  );
  byId('drop-zone').addEventListener('drop', (event) => {
    event.preventDefault();
    byId('drop-zone').classList.remove('dragging');
    loadFile(event.dataTransfer.files[0]);
  });
  for (const type of ['wide', 'long'])
    byId(`sample-${type}`).addEventListener('click', () => {
      state.loadVersion++;
      byId('choose-file').textContent = '选择 CSV 文件';
      loadText(samples[type], `${type}.csv`, type);
    });
  byId('has-header').addEventListener('change', (event) => {
    if (!state.parsed) return;
    state.table = CSVData.createTable(state.parsed, event.target.checked);
    state.mapping = CSVData.inferMapping(state.table, state.format);
    state.labels.clear();
    markManual();
    renderMapping();
    render();
  });
  byId('format').addEventListener('change', (event) => {
    if (!state.table) return;
    state.format = event.target.value;
    state.mapping = CSVData.inferMapping(state.table, state.format);
    markManual();
    renderMapping();
    render();
  });
  byId('x-column').addEventListener('change', (event) => {
    if (!state.mapping) return;
    state.mapping.x = Number(event.target.value);
    if (state.mapping.group === state.mapping.x) state.mapping.group = null;
    state.mapping.values = state.mapping.values.filter((index) => index !== state.mapping.x);
    markManual();
    renderMapping();
    render();
  });
  byId('group-column').addEventListener('change', (event) => {
    if (!state.mapping) return;
    state.mapping.group = event.target.value === '' ? null : Number(event.target.value);
    state.mapping.values = state.mapping.values.filter((index) => index !== state.mapping.group);
    state.format = state.mapping.group === null ? 'wide' : 'long';
    state.mapping.format = state.format;
    markManual();
    renderMapping();
    render();
  });
  byId('reset-mapping').addEventListener('click', () => {
    if (!state.parsed) return;
    state.table = CSVData.createTable(state.parsed);
    state.mapping = CSVData.inferMapping(state.table);
    state.format = 'auto';
    state.manual = false;
    resetPresentation();
    renderMapping();
    render();
  });
  byId('aggregation').addEventListener('change', (event) => {
    state.aggregation = event.target.value;
    render();
  });
  byId('skip-missing').addEventListener('change', (event) => {
    state.skipMissing = event.target.checked;
    render();
  });
  for (const type of ['line', 'bar'])
    byId(`type-${type}`).addEventListener('click', () => {
      state.type = type;
      byId('type-line').setAttribute('aria-pressed', String(type === 'line'));
      byId('type-bar').setAttribute('aria-pressed', String(type === 'bar'));
      render();
    });
  for (const id of ['x-title', 'y-title', 'show-values'])
    byId(id).addEventListener('change', render);
  loadText(samples.wide, 'wide.csv', 'wide');
})();
