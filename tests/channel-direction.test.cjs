const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const d3 = require('../js/d3.v7.js');

const root = path.resolve(__dirname, '..');
const reads = [];
const context = vm.createContext({
    window: {},
    d3: { ...d3, csv: async (file, parse) => {
        reads.push(file);
        return d3.csvParse(fs.readFileSync(path.resolve(root, file), 'utf8').replace(/^\uFEFF/, ''), parse);
    } },
    console: { log() {}, warn() {} }
});
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/CommunicationData.js'), 'utf8')
    .replace(/^export /gm, ''), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/CellLocation.js'), 'utf8')
    .replace('export class CellLocation', 'class CellLocation')
    .replace('export const cellLocation', 'globalThis.cellLocation'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/LineageChart.js'), 'utf8')
    .replace(/^import[^\n]*\n/gm, '')
    .replace('export class LineageChart', 'globalThis.LineageChart = class LineageChart'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/ChannelView.js'), 'utf8')
    .replace(/^import[^\n]*\n/gm, '')
    .replace('export class ChannelView', 'globalThis.ChannelView = class ChannelView'), context);

function readTable(file) {
    const csv = fs.readFileSync(path.join(root, 'js/components', file), 'utf8');
    return d3.csvParse(csv.replace(/^\uFEFF/, ''));
}

const dataDir = 'pathSelection/Every_cell_info_withKJL4';
const totalsTable = readTable(`${dataDir}/total.csv`);
const channelsTable = readTable(`${dataDir}/top100.csv`);
const totalsByNode = d3.group(totalsTable, row => row.node_name);
const channelsByNode = d3.group(channelsTable, row => row.node_name);
const nodeNames = readTable('KJ/embedding_level4_names_only.csv').map(row => row.embedding_name);

test('communication tables use the expected column names and order', () => {
    assert.deepEqual(channelsTable.columns, [
        'node_name', 'neighbor', 'direction', 'rank', 'interaction', 'target_type',
        'target_gene', 'neighbor_gene', 'strength', 'p_value'
    ]);
    assert.deepEqual(totalsTable.columns, [
        'node_name', 'neighbor', 'sent_count', 'received_count', 'total_count',
        'sent_sum', 'received_sum', 'total_sum', 'sent_mean', 'received_mean', 'total_mean',
        'received_per_cell', 'sent_per_cell', 'sent_count_per_cell', 'received_count_per_cell',
        'total_count_per_cell'
    ]);
});

test('both tables cover every L4 node and load once across concurrent requests', async () => {
    assert.equal(nodeNames.length, 32);
    for (const table of [totalsByNode, channelsByNode]) {
        assert.deepEqual(new Set(table.keys()), new Set(nodeNames));
    }
    await Promise.all(nodeNames.map(async name => {
        const totals = await context.getTotals([name, name]);
        assert.deepEqual(Array.from(totals), totalsByNode.get(name).map(row => d3.autoType({ ...row })));
        const groups = d3.group(channelsByNode.get(name), row => row.neighbor);
        for (const [neighbor, rows] of groups) {
            const channels = await context.getChannels([name, name], neighbor);
            assert.deepEqual(Array.from(channels), rows);
        }
    }));
    assert.ok((await context.getNodeNames('Connective tissue')).includes('Connective tissue_1_31'));
    assert.deepEqual(reads.map(f => path.basename(f)), ['total.csv', 'top100.csv']);
});

// Independent spatial reference for the L4 export rule, without the UI's quadtree.
const cells = d3.index(readTable('KJ/cell_annotation_all.csv'), r => r.cell_index);
const level4 = readTable('KJ/cell_embedding_info.csv').filter(r => r.embedding_level === '4').map(r => {
    const cell = cells.get(r.cell_index);
    return { ...cell, x: +cell.x, y: Math.abs(cell.y), group: r.embedding_index,
        name: `${cell.annotation}_${cell.time}_${r.embedding_index}` };
});
function referenceNeighborhood(name) {
    const targets = level4.filter(c => c.name === name);
    const neighbors = level4.filter(c => c.time === targets[0].time && c.group !== targets[0].group &&
        targets.some(t => (c.x - t.x) ** 2 + (c.y - t.y) ** 2 <= 100));
    return { targets, neighbors };
}

test('each L4 neighborhood matches the original radius rule with targets excluded', async () => {
    for (const name of nodeNames) {
        const data = await context.cellLocation.getNeighborhood([name]);
        const { targets, neighbors } = referenceNeighborhood(name);
        assert.equal(data.targetCount, targets.length);
        assert.deepEqual(new Set(data.neighbors.keys()), new Set(neighbors.map(c => +c.cell_index)), name);
        assert.deepEqual(Object.fromEntries(data.rows.map(r => [r.cell_type, r.cell_num])),
            Object.fromEntries(d3.rollup(neighbors, rows => rows.length, r => r.annotation)), name);
    }
});

test('merged glyph deduplicates neighbors and channel normalization counts only targets', async () => {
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
    assert.equal(await view.getTotalCellCount(repeated), 443);
    const { intensityMap } = await view.collectLassoChannelDataByType(
        [{ label: 'Neural crest', specificCells: repeated }], ['Brain'], 'send');
    const raw = d3.sum(names.flatMap(name => channelsByNode.get(name))
        .filter(r => r.interaction === 'IGF2_IGF1R' && r.neighbor === 'Brain' && r.direction === '发送'), r => +r.strength);
    assert.ok(raw > 0);
    assert.ok(Math.abs(intensityMap.get('IGF2_IGF1R_Brain').intensities['Neural crest_0']
        - raw / 443 * 10000) < 1e-10);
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

            for (const [index, cell] of cells.entries()) {
                const rows = channelsByNode.get(cell).filter(row => row.neighbor === 'Brain');
                const selected = rows.filter(row => row.direction === csvDirection);
                assert.ok(selected.length > 0);
                assert.notDeepEqual(
                    selected.map(row => [row.interaction, row.strength]),
                    rows.filter(row => row.direction !== csvDirection).map(row => [row.interaction, row.strength])
                );
                const { targets } = referenceNeighborhood(cell);
                assert.equal(await view.getTotalCellCount([cell]), targets.length);
                const expected = d3.rollup(selected, group => d3.sum(group, row => +row.strength), row => row.interaction);
                for (const [channel, intensity] of expected) {
                    const key = `${channel}_Brain`;
                    expectedChannels.add(key);
                    const result = actual.intensityMap.get(key);
                    const source = selected.find(row => row.interaction === channel);
                    assert.ok(result, `Missing ${key}`);
                    assert.ok(Math.abs(result.intensities[`Neural crest_${index}`] - intensity / targets.length * 10000) < 1e-10);
                    assert.equal(result.targetGene, source.target_gene);
                    assert.equal(result.neighborGene, source.neighbor_gene);
                }
            }
            assert.deepEqual([...actual.channels].sort(), [...expectedChannels].sort());
            assert.equal(actual.nodes.length, count);
        });
    }
}
