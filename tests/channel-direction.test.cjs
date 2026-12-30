const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const d3 = require('../js/d3.v7.js');

const root = path.resolve(__dirname, '..');
const context = vm.createContext({
    window: {},
    d3: { ...d3, csv: async (file, parse) => d3.csvParse(
        fs.readFileSync(path.resolve(root, file), 'utf8').replace(/^\uFEFF/, ''), parse
    ) },
    console: { log() {}, warn() {} },
    fetch: async url => {
        const file = path.resolve(root, url);
        return { ok: fs.existsSync(file), text: async () => fs.readFileSync(file, 'utf8') };
    }
});
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/CellLocation.js'), 'utf8')
    .replace('export class CellLocation', 'class CellLocation')
    .replace('export const cellLocation', 'globalThis.cellLocation'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/LineageChart.js'), 'utf8')
    .replace(/^import[^\n]*\n/, '')
    .replace('export class LineageChart', 'globalThis.LineageChart = class LineageChart'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/ChannelView.js'), 'utf8')
    .replace(/^import[^\n]*\n/, '')
    .replace('export class ChannelView', 'globalThis.ChannelView = class ChannelView'), context);

function readRows(cell, suffix = '') {
    const file = path.join(root, 'js/components/pathSelection/Every_cell_info_withKJL4', cell, `${cell}${suffix}.csv`);
    return d3.csvParse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

test('each L4 neighborhood matches the individual export with targets excluded', async () => {
    const names = d3.csvParse(fs.readFileSync(path.join(root,
        'js/components/KJ/embedding_level4_names_only.csv'), 'utf8').replace(/^\uFEFF/, ''));
    assert.equal(names.length, 32);
    for (const { embedding_name: name } of names) {
        const data = await context.cellLocation.getNeighborhood([name]);
        const rows = readRows(name);
        assert.equal(data.targetCount, +rows.find(r => r.cluster_id === 'target').cell_num);
        assert.deepEqual(Object.fromEntries(data.rows.map(r => [r.cell_type, r.cell_num])),
            Object.fromEntries(rows.filter(r => r.cluster_id !== 'target').map(r => [r.cell_type, +r.cell_num])), name);
    }
});

test('merged glyph and channel normalization count overlapping neighborhoods once', async () => {
    const names = [17, 15, 7].map(id => 'Neural crest_1_' + id);
    const chart = Object.assign(Object.create(context.LineageChart.prototype), {
        detailedPaths: names, cellName: 'Neural crest', getTypeColor() {}, drawChart() {},
        drawCenterImage() {}, resolveDataLoaded() {}, handleLoadError() { assert.fail('Glyph failed'); }
    });
    await chart.loadData();
    assert.equal(chart.neighbors.size, 2488);
    assert.equal(chart.data.find(d => d.cellType === 'Brain').cellNum, 908);
    assert.equal(chart.data.find(d => d.cellType === 'Neural crest').cellNum, 556);
    assert.equal(chart.data.find(d => d.cellType === 'Brain').receiveIntensity.toFixed(2), '94.94');
    assert.equal(d3.sum(chart.data, d => d.cellNum), 2488);
    for (const cell of chart.neighbors.values()) {
        assert.ok(!names.includes(cell.annotation_time_embedding));
    }
    const view = Object.create(context.ChannelView.prototype);
    const repeated = [...names, names[0]];
    assert.equal(await view.getTotalCellCount(repeated), 2488 + 443);
    const { intensityMap } = await view.collectLassoChannelDataByType(
        [{ label: 'Neural crest', specificCells: repeated }], ['Brain'], 'send');
    const raw = d3.sum(names.flatMap(name => readRows(name, '_every_top_100'))
        .filter(r => r['通道'] === 'IGF2_IGF1R' && r['邻居细胞'] === 'Brain' && r['方向'] === '发送'), r => +r['强度']);
    assert.ok(raw > 0);
    assert.ok(Math.abs(intensityMap.get('IGF2_IGF1R_Brain').intensities['Neural crest_0']
        - raw / 2931 * 10000) < 1e-10);
});

// Compare the actual heatmap pipeline with the source CSV's target-cell direction.
// Distinct fixtures ensure swapping send/receive cannot accidentally pass.
for (const count of [1, 2]) {
    for (const [direction, csvDirection] of [['send', '发送'], ['receive', '接收']]) {
        test(`${count} selected node(s): ${direction} uses ${csvDirection} rows and their gene roles`, async () => {
            const cells = ['Neural crest_1_17', 'Neural crest_1_15'].slice(0, count);
            const descriptors = cells.map(cell => ({ label: 'Neural crest', specificCells: [cell] }));
            const view = Object.create(context.ChannelView.prototype);
            const actual = await view.collectLassoChannelDataByType(descriptors, ['Brain'], direction);
            const expectedChannels = new Set();

            cells.forEach((cell, index) => {
                const rows = readRows(cell, '_every_top_100').filter(row => row['邻居细胞'] === 'Brain');
                const selected = rows.filter(row => row['方向'] === csvDirection);
                assert.ok(selected.length > 0);
                assert.notDeepEqual(
                    selected.map(row => [row['通道'], row['强度']]),
                    rows.filter(row => row['方向'] !== csvDirection).map(row => [row['通道'], row['强度']])
                );
                const totalCells = d3.sum(readRows(cell), row => +row.cell_num);
                const expected = d3.rollup(selected, group => d3.sum(group, row => +row['强度']), row => row['通道']);
                for (const [channel, intensity] of expected) {
                    const key = `${channel}_Brain`;
                    expectedChannels.add(key);
                    const result = actual.intensityMap.get(key);
                    const source = selected.find(row => row['通道'] === channel);
                    assert.ok(result, `Missing ${key}`);
                    assert.ok(Math.abs(result.intensities[`Neural crest_${index}`] - intensity / totalCells * 10000) < 1e-10);
                    assert.equal(result.targetGene, source['目标细胞基因']);
                    assert.equal(result.neighborGene, source['邻居细胞基因']);
                }
            });
            assert.deepEqual([...actual.channels].sort(), [...expectedChannels].sort());
            assert.equal(actual.nodes.length, count);
        });
    }
}
