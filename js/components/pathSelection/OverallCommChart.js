
// 计算三个独立图表的数据：细胞总数、发送通信、接收通信
async function computeThreeChartSeries(pathCellsOrDescriptors, neighborCells, metricMode) {
    const descriptors = pathCellsOrDescriptors.map(item => (
        typeof item === 'string' ? { label: item, specificCells: [item] } : item
    ));

    const neighborSet = new Set(Array.isArray(neighborCells) ? neighborCells : []);
    const cellCountPositions = []; // 细胞总数数据
    const receivePositions = []; // 接收通信数据
    const sendPositions = [];    // 发送通信数据

    const mode = metricMode || (typeof window !== 'undefined' && (window.lineageMetricMode || window.__overallCommCurrentMode)) || '总强度';
    const mapVals = (row) => {
        switch (mode) {
            case '通道数':
                return { send: (+row['发送通道数'] || 0), recv: (+row['接收通道数'] || 0) };
            case '平均通道数':Nodes:
                return { send: (+row['平均发送通道数'] || 0), recv: (+row['平均接收通道数'] || 0) };
            case '平均通道强度':
                return { send: (+row['发送平均强度'] || 0), recv: (+row['接收平均强度'] || 0) };
            case '细胞接收强度':
            case '细胞平均强度':
                return { send: (+row['细胞发送平均强度'] || 0), recv: (+row['细胞接收平均强度'] || 0) };
            case '总强度':
            default:
                return { send: (+row['发送总强度'] || 0), recv: (+row['接收总强度'] || 0) };
        }
    };

    for (let i = 0; i < descriptors.length; i++) {
        const desc = descriptors[i];
        const totalsReceive = {}; // { neighbor: receiveVal }
        const totalsSend = {};    // { neighbor: sendVal }
        let totalCellCount = 0;   // 该位置的总细胞数

        for (const sc of new Set(desc.specificCells)) {
            // 读取细胞总数
            const cellCsv = `./js/components/pathSelection/Every_cell_info_withKJL4/${sc}/${sc}.csv`;
            try {
                const cellRows = await d3.csv(cellCsv, d3.autoType);
                totalCellCount += d3.sum(cellRows.filter(d => d.cluster_id === 'target'), d => d.cell_num || 0);
            } catch (e) {
                console.warn('读取细胞数据失败（忽略该 specificCell）:', cellCsv, e);
            }

            // 读取通信数据
            const totalCsv = `./js/components/pathSelection/Every_cell_info_withKJL4/${sc}/${sc}_total.csv`;
            try {
                const rows = await d3.csv(totalCsv, d3.autoType);
                for (const r of rows) {
                    const n = r['邻居细胞'];
                    if (!n) continue;
                    if (neighborSet.size > 0 && !neighborSet.has(n)) continue;
                    if (neighborSet.size === 0) neighborSet.add(n);
                    const { send: sendVal, recv: recvVal } = mapVals(r);
                    totalsSend[n] = (totalsSend[n] || 0) + sendVal;
                    totalsReceive[n] = (totalsReceive[n] || 0) + recvVal;
                }
            } catch (e) {
                console.warn('读取通信数据失败（忽略该 specificCell）:', totalCsv, e);
            }
        }

        // 细胞总数数据
        cellCountPositions.push({ index: i, label: desc.label, totalCells: totalCellCount });

        // 接收和发送数据
        const recvObj = { index: i, label: desc.label };
        const sendObj = { index: i, label: desc.label };
        for (const n of neighborSet) {
            recvObj[n] = totalsReceive[n] || 0;
            sendObj[n] = totalsSend[n] || 0;
        }
        receivePositions.push(recvObj);
        sendPositions.push(sendObj);
    }

    const keys = Array.from(neighborSet);
    // 排序依据：接收+发送总量降序
    const totalsByKey = new Map(keys.map(k => [k, (
        d3.sum(receivePositions, d => +d[k] || 0) + d3.sum(sendPositions, d => +d[k] || 0)
    )]));
    keys.sort((a, b) => (totalsByKey.get(b) || 0) - (totalsByKey.get(a) || 0));

    return { cellCountPositions, receivePositions, sendPositions, keys };
}

export class OverallCommChart {
    constructor(containerId, pathCellsOrDescriptors, neighborCells) {
        this.containerId = containerId;
        this.pathCellsOrDescriptors = pathCellsOrDescriptors;
        this.neighborCells = neighborCells || [];
        // 指标模式（与 LineageVis 选择同步）
        this.metricMode = (typeof window !== 'undefined' && (window.lineageMetricMode || window.__overallCommCurrentMode)) || '总强度';
        // 全局注册，供统一尺度时广播重绘（按模式隔离最大值）
        if (!window.__overallCommCharts) window.__overallCommCharts = [];
        if (!window.__overallCommGlobalMaxByMode) window.__overallCommGlobalMaxByMode = {};
        if (!window.__overallCommCurrentMode) window.__overallCommCurrentMode = this.metricMode;
        // 如存在旧版全局最大值，迁移到“总强度”模式下
        if (window.__overallCommGlobalMax && !window.__overallCommGlobalMaxByMode['总强度']) {
            window.__overallCommGlobalMaxByMode['总强度'] = Object.assign({ receive: 0, send: 0 }, window.__overallCommGlobalMax);
            try { delete window.__overallCommGlobalMax; } catch(_) {}
        }
        window.__overallCommCharts.push(this);
        // 记录最近一次 render 的点击回调，便于广播时复用
        this._onClick = null;
    this.margin = { top: 18, right: 16, bottom: 56, left: 58 };
    // 宽度改为在 render 时根据父容器自动计算；先设一个基准
    this.baseWidth = 500;
    this.width = null; // 延迟计算
    this.height = 250 - this.margin.top - this.margin.bottom;

        // 颜色映射：优先与既有类型色一致，回退到 Category10
        this.typeColorMap = {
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
        this.scheme = d3.schemeCategory10;

        // 只注册一次模式监听器
        if (!window.__overallCommModeListenerAttached) {
            document.addEventListener('lineageMetricModeChanged', (event) => {
                const mode = (event && event.detail && event.detail.mode) || window.lineageMetricMode || '总强度';
                window.__overallCommCurrentMode = mode;
                // 重置该模式下的全局最大值，避免跨模式串扰
                if (!window.__overallCommGlobalMaxByMode) window.__overallCommGlobalMaxByMode = {};
                window.__overallCommGlobalMaxByMode[mode] = { receive: 0, send: 0 };
                // 同步重置该模式的全局百分位范围
                if (!window.__overallCommGlobalRangeByMode) window.__overallCommGlobalRangeByMode = {};
                window.__overallCommGlobalRangeByMode[mode] = { low: Infinity, high: 0 };
                const list = Array.isArray(window.__overallCommCharts) ? window.__overallCommCharts : [];
                list.forEach(ch => { try { ch.setMetricMode(mode); ch.render(ch._onClick); } catch(_) {} });
            });
            window.__overallCommModeListenerAttached = true;
        }
    }

    setMetricMode(mode) {
        this.metricMode = mode || this.metricMode || '总强度';
    }

    async render(onClick) {
        this._onClick = onClick || this._onClick;
        const mode = this.metricMode || window.__overallCommCurrentMode || window.lineageMetricMode || '总强度';
        const request = this._renderRequest = (this._renderRequest || 0) + 1;
        const series = await computeThreeChartSeries(this.pathCellsOrDescriptors, this.neighborCells, mode);
        if (request !== this._renderRequest || mode !== this.metricMode) return;
        this._series = series;
        this._seriesMode = mode;
        OverallCommChart.refreshVisible();
    }

    static refreshVisible() {
        const live = (window.__overallCommCharts || []).filter(ch => document.getElementById(ch.containerId));
        window.__overallCommCharts = live;
        for (const mode of new Set(live.map(ch => ch.metricMode))) {
            const charts = live.filter(ch => ch._series && ch._seriesMode === mode && ch.metricMode === mode);
            const keys = [...new Set(charts.flatMap(ch => ch._series.keys))].sort();
            const limits = { cells: 1, receive: 1, send: 1 };
            for (const ch of charts) {
                limits.cells = Math.max(limits.cells, d3.max(ch._series.cellCountPositions, d => d.totalCells) || 0);
                for (const direction of ['receive', 'send']) {
                    limits[direction] = Math.max(limits[direction], d3.max(ch._series[`${direction}Positions`], p => d3.sum(keys, k => +p[k] || 0)) || 0);
                }
            }
            for (const ch of charts) { ch._sharedLimits = limits; ch.drawSeries({...ch._series, keys}); }
        }
    }

    drawSeries({ cellCountPositions, receivePositions, sendPositions, keys }) {

        const container = d3.select(`#${this.containerId}`);
        container
            .style('position','relative')
            .style('overflow','hidden')
            .style('display', 'flex')
            .style('flex-direction', 'row')
            .style('flex-wrap', 'wrap')
            .style('gap', '8px');
        container.selectAll('*').remove();
        const metricLabels = {'总强度':'Total intensity','通道数':'Channel count','平均通道数':'Channels per target cell','平均通道强度':'Mean channel intensity','细胞接收强度':'Intensity per target cell','细胞平均强度':'Intensity per target cell'};
        container.append('div').style('flex','0 0 100%').style('font-size','12px').style('color','#536171')
            .text(`${metricLabels[this.metricMode] || this.metricMode} · Shared axes across comparison entries`);

        // 动态计算可用宽度
        const bboxParent = container.node().parentNode?.getBoundingClientRect?.() || { width: this.baseWidth };
        const bboxSelf = container.node().getBoundingClientRect();
        const fullWidth = (bboxSelf.width > 40 ? bboxSelf.width : (bboxParent.width > 40 ? bboxParent.width : this.baseWidth));
        // 每个图表容器宽度，减去边框、padding和间隙
        const containerWidth = (fullWidth - 24) / 3; // 3个容器，减去间隙和边距
        // SVG实际绘图宽度，减去左右边距
        this.width = containerWidth - this.margin.left - this.margin.right - 10; // 减去padding

        // 创建三个图表容器，横向排列
        const chartHeight = 230; // 增加图表高度以更好地利用容器空间
        
        // 1. 细胞总数图
        const cellCountContainer = container.append('div')
            .style('background', '#fff')
            .style('border', '1px solid #ddd')
            .style('border-radius', '0px')
            .style('padding', '4px')
            .style('flex', '1')
            .style('min-width', '0');
        
        // 图表标题
        const cellTitle = cellCountContainer.append('div')
            .style('font-size', '14px')
            .style('font-weight', '600')
            .style('margin-bottom', '6px')
            .style('text-align', 'center')
            .style('color', '#2c3e50')
            .style('letter-spacing', '0.3px');
        
        cellTitle.append('span')
            .text('Population Dynamics');

        this.renderCellCountChart(cellCountContainer, cellCountPositions, chartHeight);

        // 2. 接收通信图
        const receiveContainer = container.append('div')
            .style('background', '#fff')
            .style('border', '1px solid #ddd')
            .style('border-radius', '0px')
            .style('padding', '4px')
            .style('flex', '1')
            .style('min-width', '0');
            
        const receiveTitle = receiveContainer.append('div')
            .style('font-size', '14px')
            .style('font-weight', '600')
            .style('margin-bottom', '6px')
            .style('text-align', 'center')
            .style('color', '#2c3e50')
            .style('letter-spacing', '0.3px');
            
        receiveTitle.append('span')
            .text('Incoming Signals');

        this.renderCommChart(receiveContainer, receivePositions, keys, chartHeight, 'receive');

        // 3. 发送通信图
        const sendContainer = container.append('div')
            .style('background', '#fff')
            .style('border', '1px solid #ddd')
            .style('border-radius', '0px')
            .style('padding', '4px')
            .style('flex', '1')
            .style('min-width', '0');
            
        const sendTitle = sendContainer.append('div')
            .style('font-size', '14px')
            .style('font-weight', '600')
            .style('margin-bottom', '6px')
            .style('text-align', 'center')
            .style('color', '#2c3e50')
            .style('letter-spacing', '0.3px');
            
        sendTitle.append('span')
            .text('Outgoing Signals');

        this.renderCommChart(sendContainer, sendPositions, keys, chartHeight, 'send');
        const legend = container.append('div').style('flex','0 0 100%').style('display','flex').style('flex-wrap','wrap').style('gap','6px 12px').style('font-size','11px');
        keys.forEach(key => { const item = legend.append('span'); item.append('span').style('display','inline-block').style('width','9px').style('height','9px').style('margin-right','4px').style('background',this.typeColorMap[key] || '#888'); item.append('span').text(key); });
    }

    renderCellCountChart(container, cellCountPositions, height) {
        const svg = container.append('svg')
            .attr('width', '100%')
            .attr('height', height)
            .attr('class', 'cell-count-svg')
            .attr('viewBox', `0 0 ${this.width + this.margin.left + this.margin.right} ${height}`);

        const g = svg.append('g')
            .attr('transform', `translate(${this.margin.left},${this.margin.top})`);

        // 为两端的完整细胞名称预留空间。
        const padding = 40;
        const x = d3.scaleLinear()
            .domain([0, Math.max(1, cellCountPositions.length - 1)])
            .range([padding, this.width - padding]);

        const maxCellCount = this._sharedLimits.cells;
        // 为标签留出更多空间，在最大值基础上增加10%的缓冲
        const y = d3.scaleLinear()
            .domain([0, maxCellCount * 1.1])
            .range([height - this.margin.top - this.margin.bottom, 0]);

        // 按相邻观测值绘制直线段，不对节点之间的变化进行平滑插值。
        const line = d3.line()
            .x(d => x(d.index))
            .y(d => y(d.totalCells))
            .curve(d3.curveLinear);

        // 绘制折线
        g.append('path')
            .datum(cellCountPositions)
            .attr('fill', 'none')
            .attr('stroke', '#4CAF50')
            .attr('stroke-width', 2)
            .attr('d', line);

        // 绘制数据点
        g.selectAll('.cell-dot')
            .data(cellCountPositions)
            .enter()
            .append('circle')
            .attr('class', 'cell-dot')
            .attr('cx', d => x(d.index))
            .attr('cy', d => y(d.totalCells))
            .attr('r', 3)
            .attr('fill', '#4CAF50')
            .attr('stroke', 'white')
            .attr('stroke-width', 1);

        // 添加数值标签 - 智能定位避免遮挡
        g.selectAll('.cell-label')
            .data(cellCountPositions)
            .enter()
            .append('text')
            .attr('class', 'cell-label')
            .attr('x', d => x(d.index))
            .attr('y', d => {
                const yPos = y(d.totalCells);
                const chartTop = 0;
                const labelHeight = 12;
                // 如果标签会超出上边界，则放在点的下方
                if (yPos - labelHeight < chartTop) {
                    return yPos + 15; // 放在点下方
                } else {
                    return yPos - 8; // 正常放在点上方
                }
            })
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px') // 稍微减小字体避免拥挤
            .attr('font-weight', '600')
            .attr('fill', d => {
                const yPos = y(d.totalCells);
                const chartTop = 0;
                const labelHeight = 12;
                // 如果标签在点下方，使用稍暗的颜色以避免与轴标签混淆
                return (yPos - labelHeight < chartTop) ? '#666' : '#2c5aa0';
            })
            .attr('stroke', 'white')
            .attr('stroke-width', '1')
            .attr('paint-order', 'stroke')
            .text(d => d.totalCells);

        // X轴 — 让 axis line 延伸到 0 处，与 Y 轴相交；
        // 但 ticks（标签和刻度线）仍保持在 padding 之后，使第一个坐标点不与 Y 轴重合。
        const xAxis = d3.axisBottom(x)
            .tickValues(cellCountPositions.map(d => d.index))
            .tickFormat(i => {
                const idx = Math.round(i);
                if (cellCountPositions[idx]) {
                    return cellCountPositions[idx].label;
                }
                return `${idx}`;
            });

        const xAxisY = height - this.margin.top - this.margin.bottom;
        const xAxisG = g.append('g')
            .attr('transform', `translate(0,${xAxisY})`)
            .call(xAxis);

        // 重写 X 轴底部 axis line：让 line 从 0 延伸到右边，覆盖左侧 padding 区域，使 X 轴线与 Y 轴相交
        xAxisG.select('.domain').remove();
        xAxisG.append('path')
            .attr('class', 'domain')
            .attr('fill', 'none')
            .attr('stroke', 'currentColor')
            .attr('stroke-width', '1px')
            .attr('d', `M0,0H${this.width}`);

        xAxisG.selectAll('text')
            .style('font-size', '12px')
            .attr('text-anchor', 'middle')
            .call(selection => {
                selection.each(function() {
                    const text = d3.select(this);
                    const words = text.text().split(/\s+/);
                    text.text(null);
                    words.forEach((word, i) => text.append('tspan').attr('x', 0).attr('dy', i ? '1.1em' : '0.8em').text(word));
                });
            });

        // Y轴
        const yAxis = d3.axisLeft(y).ticks(3)
            .tickFormat(d => d3.format(Number.isInteger(d) ? ',d' : ',.2f')(d));
        g.append('g')
            .call(yAxis)
            .selectAll('text')
            .style('font-size', '12px');
    }

    renderCommChart(container, positions, keys, height, type) {
        const svg = container.append('svg')
            .attr('width', '100%')
            .attr('height', height)
            .attr('class', `${type}-comm-svg`)
            .attr('viewBox', `0 0 ${this.width + this.margin.left + this.margin.right} ${height}`);

        const g = svg.append('g')
            .attr('transform', `translate(${this.margin.left},${this.margin.top})`);

        // 使用 band scale 用于柱状图
        const x = d3.scaleBand()
            .domain(positions.map(d => d.index))
            .range([0, this.width])
            .padding(0.2); // 柱子之间的间距

        // 计算最大值
        const maxTotal = this._sharedLimits[type] * 1.05;
        const y = d3.scaleLinear()
            .domain([0, maxTotal])
            .range([height - this.margin.top - this.margin.bottom, 0]);

        // 生成堆叠数据
        const stack = d3.stack().keys(keys).order(d3.stackOrderNone).offset(d3.stackOffsetNone);
        const series = stack(positions);

        // 颜色函数
        const colorFor = (key) => {
            const base = (key || '').split('_')[0];
            if (this.typeColorMap[base]) return this.typeColorMap[base];
            let hash = 0; const s = String(base);
            for (let i = 0; i < s.length; i++) { hash = ((hash << 5) - hash) + s.charCodeAt(i); hash |= 0; }
            const idx = Math.abs(hash) % this.scheme.length;
            return this.scheme[idx];
        };

        // 绘制堆叠柱状图
        g.selectAll('.stack-layer')
            .data(series)
            .enter()
            .append('g')
            .attr('class', 'stack-layer')
            .attr('fill', s => colorFor(s.key))
            .selectAll('rect')
            .data(d => d)
            .enter()
            .append('rect')
            .attr('x', d => x(d.data.index))
            .attr('y', d => y(d[1]))
            .attr('height', d => y(d[0]) - y(d[1]))
            .attr('width', x.bandwidth())
            .attr('stroke', 'white')
            .attr('stroke-width', 0.5);

        // X轴
        const xAxis = d3.axisBottom(x)
            .tickFormat(i => {
                const idx = +i;
                if (positions[idx]) {
                    return positions[idx].label;
                }
                return `${idx}`;
            });

        g.append('g')
            .attr('transform', `translate(0,${height - this.margin.top - this.margin.bottom})`)
            .call(xAxis)
            .selectAll('text')
            .style('font-size', '12px')
            .attr('text-anchor', 'middle')
            .call(selection => {
                selection.each(function() {
                    const text = d3.select(this);
                    const words = text.text().split(/\s+/);
                    text.text(null);
                    words.forEach((word, i) => text.append('tspan').attr('x', 0).attr('dy', i ? '1.1em' : '0.8em').text(word));
                });
            });

        // Y轴与堆叠柱共用比例尺，随当前通信指标更新。
        // 使用紧凑数值格式，避免较大或较小的数值超出左侧边距。
        g.append('g')
            .attr('class', 'comm-y-axis')
            .call(d3.axisLeft(y).ticks(4)
                .tickFormat(d3.formatPrefix('.2f', maxTotal))
                .tickSizeOuter(0))
            .selectAll('text')
            .style('font-size', '12px');

        // 工具提示
        const tooltip = d3.select('body').select('.overall-stacked-tooltip');
        const tip = tooltip.empty() ? d3.select('body').append('div')
            .attr('class', 'overall-stacked-tooltip')
            .style('position', 'absolute')
            .style('pointer-events', 'none')
            .style('opacity', 0)
            .style('background', 'rgba(0,0,0,0.75)')
            .style('color', '#fff')
            .style('padding', '6px 8px')
            .style('border-radius', '0px')
            .style('font-size', '14px')
          : tooltip;

        // 悬浮交互 - 修改为适配柱状图
        g.selectAll('.stack-layer')
            .selectAll('rect')
            .on('mouseover', (event, d) => {
                const layer = d3.select(event.target.parentNode).datum();
                const val = +d.data[layer.key] || 0;
                // 分母为当前节点、当前指标、同一收发方向的全部可见邻居值。
                const total = d3.sum(keys, key => +d.data[key] || 0);
                const share = total > 0 ? `${(val / total * 100).toFixed(2)}%` : 'N/A';
                tip.style('opacity', 1)
                    .style('width', 'max-content')
                    .style('max-width', 'calc(100vw - 32px)')
                    .html(`<strong>${layer.key}</strong><br/>${type === 'receive' ? 'Receive' : 'Send'}: ${val.toFixed(2)}<br/>Share of node ${type === 'receive' ? 'incoming' : 'outgoing'} total: ${share}`);
                const bounds = tip.node().getBoundingClientRect();
                tip.style('left', Math.max(window.scrollX + 8,
                    Math.min(event.pageX + 10, window.scrollX + window.innerWidth - bounds.width - 8)) + 'px')
                    .style('top', Math.max(window.scrollY + 8,
                        Math.min(event.pageY - 24, window.scrollY + window.innerHeight - bounds.height - 8)) + 'px');
            })
            .on('mouseout', () => tip.style('opacity', 0));
    }

    _updateGlobalMaxIfNeeded(localReceiveMax, localSendMax, mode) {
        if (!window.__overallCommGlobalMaxByMode) window.__overallCommGlobalMaxByMode = {};
        const m = mode || window.__overallCommCurrentMode || '总强度';
        if (!window.__overallCommGlobalMaxByMode[m]) window.__overallCommGlobalMaxByMode[m] = { receive: 0, send: 0 };
        const g = window.__overallCommGlobalMaxByMode[m];
    // 统一标尺存储：仍分别维护，但下游取 max(receive, send)
    const newReceive = Math.max(g.receive || 0, localReceiveMax || 0);
    const newSend = Math.max(g.send || 0, localSendMax || 0);
    const changed = (newReceive !== (g.receive || 0)) || (newSend !== (g.send || 0));
    if (changed) { g.receive = newReceive; g.send = newSend; }
        return changed;
    }

    _updateGlobalRangeIfNeeded(localLow, localHigh, mode) {
        if (!window.__overallCommGlobalRangeByMode) window.__overallCommGlobalRangeByMode = {};
        const m = mode || window.__overallCommCurrentMode || '总强度';
        const g = window.__overallCommGlobalRangeByMode[m] || { low: Infinity, high: 0 };
        const newLow = Math.min(g.low, localLow);
        const newHigh = Math.max(g.high, localHigh);
        const changed = (newLow !== g.low) || (newHigh !== g.high);
        if (changed) window.__overallCommGlobalRangeByMode[m] = { low: newLow, high: newHigh };
        return changed;
    }

    _broadcastGlobalRescale() {
        const list = Array.isArray(window.__overallCommCharts) ? window.__overallCommCharts : [];
        // 触发所有实例按新的全局尺度重绘；避免自触发死循环，因为更新后不再增加全局最大值
        list.forEach(ch => {
            try { ch.render(ch._onClick); } catch (e) { /* noop */ }
        });
    }
}
