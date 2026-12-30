const base = './js/components/pathSelection/Every_cell_info_withKJL4';

// Share in-flight requests between views, but allow retry after a failed load.
function indexedTable(filename, parseRow) {
    let pending;
    return () => {
        pending ??= d3.csv(`${base}/${filename}`, parseRow)
            .then(rows => {
                if (!rows.length || rows.some(row => !row.node_name || !row.neighbor)) {
                    throw new Error(`Invalid communication table: ${filename}`);
                }
                return d3.group(rows, row => row.node_name);
            })
            .catch(error => {
                pending = null;
                throw error;
            });
        return pending;
    };
}

const totals = indexedTable('total.csv', d3.autoType);
// Keep gene names and channel IDs as strings, including names with underscores.
const channels = indexedTable('top100.csv');

function rowsFor(index, names) {
    return [...new Set(names)].flatMap(name => {
        const rows = index.get(name);
        if (!rows) throw new Error(`Missing communication data for ${name}`);
        return rows;
    });
}

export async function getTotals(names) {
    return rowsFor(await totals(), names);
}

export async function getChannels(names, neighbor) {
    return rowsFor(await channels(), names).filter(row => row.neighbor === neighbor);
}

export async function getNodeNames(cellType) {
    const index = await totals();
    if (index.has(cellType)) return [cellType];
    return [...index.keys()].filter(name => name.replace(/_\d+_\d+$/, '') === cellType);
}
