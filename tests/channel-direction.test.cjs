const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const d3 = require('../js/d3.v7.js');

const root = path.resolve(__dirname, '..');
const context = vm.createContext({
    console: { log() {}, warn() {} },
    fetch: async url => {
        const file = path.resolve(root, url);
        return { ok: fs.existsSync(file), text: async () => fs.readFileSync(file, 'utf8') };
    }
});
vm.runInContext(fs.readFileSync(path.join(root, 'js/components/pathSelection/ChannelView.js'), 'utf8')
    .replace('export class ChannelView', 'globalThis.ChannelView = class ChannelView'), context);

function readRows(cell, suffix = '') {
    const file = path.join(root, 'js/components/pathSelection/Every_cell_info_withKJL4', cell, `${cell}${suffix}.csv`);
    return d3.csvParse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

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
