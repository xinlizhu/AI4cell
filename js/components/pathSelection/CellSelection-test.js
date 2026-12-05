class CellSelectionTest {
    constructor() {
        this.data = [];
        this.selectedCells = new Set(); // 用于存储选中的细胞名称
        this.colors = {
        'Heart': 'rgba(239, 119, 140, 0.6)', // 浅红色
        'Neural crest': 'rgba(123, 192, 49, 0.6)', // 绿色
        'Branchial arch': 'rgba(186, 149, 106, 0.6)', // 棕色
        'AGM': 'rgba(182, 36, 217, 0.6)', // 紫色
        'Liver': 'rgba(212, 160, 23, 0.6)', // 金黄色，和路径选中蓝色区分
        'Cavity': 'rgba(177, 62, 0, 0.6)', // 橙色
        'Brain': 'rgba(249, 215, 190, 0.6)', // 米色
        'Connective tissue': 'rgba(0, 140, 149, 0.6)', // 青绿色，和路径选中蓝色区分
        'Dermomyotome': 'rgba(238, 79, 249, 0.6)', // 粉紫色
        'Mesenchyme': 'rgba(211, 36, 90, 0.6)', // 深红色
        'Notochord': 'rgba(239, 131, 58, 0.6)', // 橙色
        'Sclerotome': 'rgba(53, 88, 109, 0.6)' // 深灰色
        };
        this.init();
    }

    async init() {
        await this.loadData();
        this.render();
    }

    async loadData() {
        try {
            const response = await fetch('./js/components/pathSelection/Path/cellcount_KJ.csv');
            const csvText = await response.text();
            const lines = csvText.trim().split('\n');
            const headers = lines[0].split(',');

            this.data = lines.slice(1).map(line => {
                const values = line.split(',');
                return {
                    annotation: values[0],
                    time1: parseInt(values[1]),
                    time2: parseInt(values[2]),
                    total: parseInt(values[3]),
                    ratio: parseFloat(values[4]),
                    out: parseInt(values[5]),
                    in: parseInt(values[6]),
                    outtype: parseInt(values[7]),
                    intype: parseInt(values[8])
                };
            });

            this.data.sort((a, b) => b.ratio - a.ratio);
            // data loaded
        } catch (error) {
            console.error('加载数据失败:', error);
        }
    }

    render() {
        const container = d3.select('#cellSelectionContainer');
        container.selectAll('*').remove();

        const header = container.append('div')
            .attr('class', 'cell-selection-header');

        const title = header.append('h2')
            .style('display', 'flex')
            .style('align-items', 'center');
        const icon = title.append('svg')
            .attr('class', 'panel-icon summary-icon')
            .attr('viewBox', '0 0 24 24')
            .attr('aria-hidden', 'true')
            .attr('focusable', 'false');
        icon.append('rect').attr('x', 3).attr('y', 3)
            .attr('width', 18).attr('height', 18).attr('rx', 2);
        icon.append('path').attr('d', 'M7 16v-4M12 16V7M17 16v-6');
        title.append('span').text('Cell Distribution Summary');

        const cellList = container.append('div')
            .attr('class', 'cell-list');

        this.cellList = cellList;
        this.updateItems();
    }

    updateItems() {
        const items = this.cellList.selectAll('.cell-item')
            .data(this.data, d => d.annotation);

        const itemsEnter = items.enter()
            .append('div')
            .attr('class', 'cell-item')
            .on('click', (event, d) => {
                if (this.selectedCells.has(d.annotation)) {
                    this.selectedCells.delete(d.annotation);
                } else {
                    this.selectedCells.add(d.annotation);
                }
                this.updateSelection();
                this.triggerSelectionChange(); // 触发选中状态变化事件
            });

        const itemsUpdate = itemsEnter.merge(items);

        // 清空并重新构建内部结构（两行卡片）
        itemsUpdate.html('');

        const row1 = itemsUpdate.append('div')
            .attr('class', 'cell-row1');

        row1.append('div')
            .attr('class', 'cell-color')
            .style('background-color', d => this.colors[d.annotation] || '#999');

        row1.append('div')
            .attr('class', 'cell-name')
            .text(d => d.annotation);

        row1.append('div')
            .attr('class', 'cell-percentage')
            .text(d => `${(d.ratio * 100).toFixed(1)}%`);

        const row2 = itemsUpdate.append('div')
            .attr('class', 'cell-row2');

        const metrics = ['out','in','outtype','intype'];
        const labels = { out: 'O', in: 'I', outtype: 'oT', intype: 'iT' };
        row2.selectAll('.cell-metric')
            .data(d => metrics.map(k => ({ key: k, value: d[k] })))
            .enter()
            .append('div')
            .attr('class', 'cell-metric')
            .attr('title', m => `${labels[m.key]}: ${m.value}`)
            .text(m => `${labels[m.key]}:${m.value}`);

        items.exit().remove();
        this.updateSelection();
    }
    updateSelection() {
        this.cellList.selectAll('.cell-item')
            .classed('selected', d => this.selectedCells.has(d.annotation));
    }

    triggerSelectionChange() {
        // 触发自定义事件，通知其他脚本选中状态已改变
        const event = new CustomEvent('cellSelectionChange', {
            detail: {
                selectedCells: Array.from(this.selectedCells) // 将选中的细胞名称数组传递出去
            }
        });
        document.dispatchEvent(event); // 改为 document.dispatchEvent
    // selection event dispatched
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new CellSelectionTest();
});
