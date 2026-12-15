export class ChannelView {
    constructor(containerId) {
        this.containerId = containerId;
        this.container = d3.select(containerId);
        this.width = 490; // Match the wider gene panel, excluding its outer padding.
        this.height = 970; // 减少高度，避免过长
        this.margin = { top: 20, right: 15, bottom: 20, left: 15 }; // 减少边距，更紧凑
        
        // 悬浮窗管理
        this.floatingWindows = [];
        this.windowCounter = 0;
        
        // 套索模式状态
        this.isLassoMode = false;
        this.currentLassoData = null;
        
        // 控制台状态
        this.selectedGene = null;
        this.channelDisplayCount = 20;
        this.availableGenes = new Set();
        this.currentHeatmapData = null;
        this.hideHeatmapTooltip = this.hideHeatmapTooltip.bind(this);
        this.sortByNode = null; // 排序基准节点
        this.sortDirection = 'desc';
        
        // 细胞类型颜色映射
        this.cellTypeColors = {
            'Heart': '#EF778C', // 浅红色
            'Neural crest': '#7BC031', // 绿色
            'Branchial arch': '#BA956A', // 棕色
            'AGM': '#B624D9', // 紫色
            'Liver': '#D4A017', // 金黄色，和路径选中蓝色区分
            'Cavity': '#B13E00', // 橙色
            'Brain': '#F9D7BE', // 米色
            'Connective tissue': '#008C95', // 青绿色，和路径选中蓝色区分
            'Dermomyotome': '#EE4FF9', // 粉紫色
            'Mesenchyme': '#D3245A', // 深红色
            'Notochord': '#EF833A', // 橙色
            'Sclerotome': '#35586D' // 深灰色
        };
        
        this.init();
        this.registerEventListeners();
        this.initFloatingWindowStyles();
    }

    updateSVGHeight(height, width = this.width) {
        if (this.svg) {
            this.svg.attr('height', height)
                .attr('viewBox', `0 0 ${width} ${height}`)
                .style('min-width', width > this.width ? `${width}px` : null);
        }
    }

    init() {
        // 清空容器
        this.container.selectAll('*').remove();
        
        // 创建控制台
        this.createControlPanel();

        // 创建滚动容器
        this.scrollContainer = this.container.append('div')
            .attr('class', 'channel-scroll-container')
            .style('overflow-y', 'auto')
            .style('overflow-x', 'auto')
            .style('border', 'none') /* 移除边框，减少视觉噪音 */
            .style('background-color', '#fff') /* 使用更淡的背景色 */
            .style('border-radius', '6px') /* 添加轻微圆角 */;

        // 在滚动容器内创建SVG
        this.svg = this.scrollContainer.append('svg')
            .attr('width', '100%')
            .style('height', 'auto')
            .style('display', 'block')
            .style('background-color', 'transparent'); /* 透明背景，与容器颜色保持一致 */
        
        // 初始时设置一个默认高度
        this.updateSVGHeight(400);

        // 创建接收区域（上半部分）
        this.receiveGroup = this.svg.append('g')
            .attr('class', 'receive-group')
            .attr('transform', `translate(${this.margin.left}, ${this.margin.top})`);

        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 0)
            .attr('text-anchor', 'middle')
            .attr('font-weight', '600') // 减轻字重
            .attr('font-size', '14px') // 减小字号
            .attr('fill', '#555') // 更柔和的颜色
            .text('Receive Channels');

        // 创建发送区域（下半部分）
        this.sendGroup = this.svg.append('g')
            .attr('class', 'send-group')
            .attr('transform', `translate(${this.margin.left}, ${this.height * 0.50 + this.margin.top})`); // 调整位置比例

        this.sendGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 0)
            .attr('text-anchor', 'middle')
            .attr('font-weight', '600') // 减轻字重
            .attr('font-size', '14px') // 减小字号
            .attr('fill', '#555') // 更柔和的颜色
            .text('Send Channels');

        // 创建提示文本
        this.showEmptyState();
    }

    initFloatingWindowStyles() {
        // 只添加一次样式
        if (d3.select('#floating-window-styles').empty()) {
            d3.select('head').append('style')
                .attr('id', 'floating-window-styles')
                .text(`
                    .floating-channel-window {
                        position: fixed;
                        background: white;
                        border: none; /* 移除边框 */
                        border-radius: 8px; /* 增加圆角 */
                        box-shadow: 0 12px 32px rgba(0,0,0,0.12); /* 更现代的阴影 */
                        z-index: 1000;
                        min-width: 320px;
                        max-width: 400px;
                        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
                        overflow: hidden; /* 确保圆角效果 */
                    }
                    .floating-window-header {
                        background: linear-gradient(135deg, #4a90e2, #357abd); /* 渐变背景 */
                        color: white;
                        padding: 12px 16px; /* 增加内边距 */
                        cursor: move;
                        user-select: none;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                    }
                    .floating-window-title {
                        font-size: 14px;
                        font-weight: 600;
                    }
                    .floating-window-close {
                        background: none;
                        border: none;
                        color: white;
                        font-size: 18px;
                        cursor: pointer;
                        padding: 0;
                        width: 28px; /* 稍微增大 */
                        height: 28px;
                        border-radius: 50%; /* 圆形按钮 */
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        transition: background-color 0.2s ease;
                    }
                    .floating-window-close:hover {
                        background: rgba(255,255,255,0.2);
                        transform: scale(1.05); /* 轻微放大效果 */
                    }
                    .floating-window-content {
                        padding: 12px;
                        max-height: 500px;
                        overflow-y: auto;
                    }

                    .lasso-heatmap-container {
                        background: white;
                        border-radius: 0px;
                        padding: 15px;
                        box-shadow: 0 2px 8px rgba(0,0,0,0.1);
                        margin: 10px 0;
                    }
                    .heatmap-title {
                        font-size: 16px;
                        font-weight: bold;
                        margin-bottom: 15px;
                        text-align: center;
                        color: #2c3e50;
                    }
                    .heatmap-cell {
                        stroke: #fff;
                        stroke-width: 0.35;
                        cursor: pointer;
                    }
                    .heatmap-cell:hover {
                        stroke: #537f8c;
                        stroke-width: 2;
                        filter: drop-shadow(2px 2px 3px rgba(31, 57, 65, .25));
                    }
                    .heatmap-tooltip {
                        position: fixed;
                        z-index: 10000;
                        pointer-events: none;
                        box-sizing: border-box;
                        width: max-content;
                        max-width: min(320px, 100vw - 16px);
                        overflow-wrap: anywhere;
                        padding: 4px 9px;
                        border: 2px solid #7896a5;
                        border-radius: 10px;
                        background: #fff;
                        color: #111;
                        font: 11px/1.6 Arial, sans-serif;
                    }
                    .heatmap-label {
                        font-size: 14px; /* 放大字体 */
                        fill: #555; /* 使用更柔和的颜色 */
                        font-weight: 600; /* 增加字重提升可读性 */
                    }
                    .heatmap-channel-label {
                        font-size: 12px; /* 放大字体 */
                        fill: #777; /* 更柔和的标签色 */
                        text-anchor: end;
                        font-weight: 500;
                    }
                    .heatmap-node-label {
                        font-size: 12px; /* 放大字体 */
                        fill: #777; /* 更柔和的标签色 */
                        text-anchor: middle;
                        font-weight: 600; /* 增加字重 */
                    }
                    .channel-tag {
                        font-size: 12px;
                        fill: #333;
                        text-anchor: middle;
                        font-weight: 500;
                    }
                    .channel-tag-bg {
                        stroke: none;
                        rx: 1;
                        ry: 1;
                    }
                    .ligand-tag {
                        fill: transparent;
                    }
                    .receptor-tag {
                        fill: transparent;
                    }
                    .control-panel {
                        background: #f8fafe; /* 更淡的背景 */
                        border: 1px solid #e8f0fe; /* 极淡的边框 */
                        border-radius: 6px; /* 增加圆角 */
                        padding: 8px 10px; /* 减少内边距，更紧凑 */
                        margin-bottom: 8px; /* 减少底部间距 */
                        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
                        box-shadow: 0 1px 3px rgba(0,0,0,0.05); /* 添加轻微阴影 */
                    }
                    .control-row {
                        display: flex;
                        align-items: center;
                        gap: 8px; /* 减少元素间距 */
                        margin-bottom: 5px; /* 减少行间距 */
                    }
                    .control-row:last-child {
                        margin-bottom: 0;
                    }
                    .control-label {
                        font-size: 11px; /* 稍微减小标签字号 */
                        font-weight: 600;
                        color: #495057;
                        min-width: 50px; /* 减少标签宽度 */
                    }
                    .gene-select {
                        flex: 1;
                        max-width: 160px; /* 减少最大宽度 */
                        padding: 5px 8px; /* 减少内边距 */
                        border: 1px solid #d6e4ff; /* 更柔和的边框色 */
                        border-radius: 4px; /* 增加圆角 */
                        font-size: 11px; /* 减小字号 */
                        background: white;
                        transition: border-color 0.2s ease; /* 添加过渡效果 */
                    }
                    .gene-select:focus {
                        outline: none;
                        border-color: #4a90e2; /* 聚焦时的边框色 */
                        box-shadow: 0 0 0 2px rgba(74, 144, 226, 0.1); /* 聚焦时的阴影 */
                    }
                    .channel-count-select {
                        padding: 5px 8px; /* 减少内边距 */
                        border: 1px solid #d6e4ff;
                        border-radius: 4px;
                        font-size: 11px; /* 减小字号 */
                        background: white;
                        min-width: 160px; /* 减少最小宽度 */
                        transition: border-color 0.2s ease;
                    }
                    .channel-count-select:focus {
                        outline: none;
                        border-color: #4a90e2;
                        box-shadow: 0 0 0 2px rgba(74, 144, 226, 0.1);
                    }
                    .sort-node-select {
                        padding: 5px 8px; /* 减少内边距 */
                        border: 1px solid #d6e4ff;
                        border-radius: 4px;
                        font-size: 11px; /* 减小字号 */
                        background: white;
                        min-width: 160px; /* 减少最小宽度 */
                        max-width: 160px; /* 减少最大宽度 */
                        transition: border-color 0.2s ease;
                    }
                    .sort-node-select:focus {
                        outline: none;
                        border-color: #4a90e2;
                        box-shadow: 0 0 0 2px rgba(74, 144, 226, 0.1);
                    }
                    .clear-btn {
                        background: linear-gradient(135deg, #ff6b6b, #ee5a52); /* 渐变背景 */
                        color: white;
                        border: none;
                        padding: 6px 12px; /* 减少内边距 */
                        border-radius: 4px; /* 减少圆角 */
                        font-size: 11px; /* 减小字号 */
                        cursor: pointer;
                        font-weight: 600;
                        transition: all 0.2s ease; /* 添加过渡效果 */
                        box-shadow: 0 1px 3px rgba(238, 90, 82, 0.2); /* 减轻阴影 */
                    }
                    .clear-btn:hover {
                        background: linear-gradient(135deg, #ff5252, #e53935);
                        transform: translateY(-1px); /* 悬停时轻微上移 */
                        box-shadow: 0 4px 8px rgba(238, 90, 82, 0.3);
                    }
                    .clear-btn:active {
                        transform: translateY(0); /* 点击时恢复位置 */
                    }
                    .control-divider {
                        margin-left: auto;
                    }
                `);
        }
    }

    registerEventListeners() {
        document.addEventListener('communicationArcSelected', (event) => {
            const { cellName, neighborCell, communicationType, specificCells } = event.detail;
            
            // 检查是否处于套索选择状态
            if (this.isLassoMode && this.currentLassoData) {
                // 套索模式：显示对应类型的热图
                this.showLassoChannelHeatmap(this.currentLassoData.pathCells, this.currentLassoData.neighborCells, communicationType, neighborCell);
            } else {
                // 普通模式：显示单个节点的通道数据
                const currentCellName = cellName;        // 当前点击的节点（如AGM）
                const neighborCellName = neighborCell;   // 邻居细胞（如Brain）
                
                this.updateChannelData(currentCellName, neighborCellName, communicationType, specificCells);
            }
        });

        // 监听套索选择事件
        document.addEventListener('showNeighborDetails', (event) => {
            const { pathCells, neighborCells, lassoSelection } = event.detail;
            
            if (lassoSelection && pathCells && pathCells.length > 0) {
                // 进入套索模式，保存数据但不立即显示热图
                this.isLassoMode = true;
                this.currentLassoData = { pathCells, neighborCells };
                document.dispatchEvent(new CustomEvent('communicationArcCleared'));
                this.showLassoModeInstruction();
            } else {
                // 退出套索模式
                this.isLassoMode = false;
                this.currentLassoData = null;
            }
        });
    }

    showEmptyState() {
        // 清除所有内容
        if (this.receiveGroup) this.receiveGroup.selectAll('*').remove();
        if (this.sendGroup) this.sendGroup.selectAll('*').remove();
        
        // 重置SVG高度
        this.updateSVGHeight(400);

        if (this.receiveGroup) {
            this.receiveGroup.append('text')
                .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
                .attr('y', 200)
                .attr('text-anchor', 'middle')
                .attr('font-size', '14px')
                .attr('fill', '#666')
                .text('Click arc to view channel details');
        }

        if (this.sendGroup) {
            this.sendGroup.append('text')
                .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
                .attr('y', 180)
                .attr('text-anchor', 'middle')
                .attr('font-size', '14px')
                .attr('fill', '#666')
                .text('Click arc to view channel details');
        }
    }

    createControlPanel() {
        // 创建控制台容器
        const controlPanel = this.container.append('div')
            .attr('class', 'control-panel');

        // 第一行：基因选择
        const row1 = controlPanel.append('div')
            .attr('class', 'control-row');

        row1.append('span')
            .attr('class', 'control-label')
            .text('Gene:');

        this.geneSelect = row1.append('select')
            .attr('class', 'gene-select')
            .on('change', (event) => {
                this.selectedGene = event.target.value === 'all' ? null : event.target.value;
                this.applyFilters();
            });

        // 默认选项
        this.geneSelect.append('option')
            .attr('value', 'all')
            .text('all');

        // Sorting is performed directly on the heatmap column headers.
        // 第三行：通道数量选择和清除按钮
        const row3 = controlPanel.append('div')
            .attr('class', 'control-row');

        row3.append('span')
            .attr('class', 'control-label')
            .text('Count:');

        this.channelCountSelect = row3.append('select')
            .attr('class', 'channel-count-select')
            .on('change', (event) => {
                this.channelDisplayCount = parseInt(event.target.value);
                this.applyFilters();
            });

        // 通道数量选项
        const countOptions = [5, 10, 20, 50, 100, 200];
        countOptions.forEach(count => {
            const option = this.channelCountSelect.append('option')
                .attr('value', count)
                .text(count);
            if (count === this.channelDisplayCount) {
                option.attr('selected', 'selected');
            }
        });

        // 清除按钮
        row3.append('div')
            .attr('class', 'control-divider');

        row3.append('button')
            .attr('class', 'clear-btn')
            .text('Clean')
            .on('click', () => {
                this.clearHeatmap();
            });
    }

    updateGeneOptions(channels) {
        // 提取所有基因
        const genes = new Set();
        channels.forEach(channelKey => {
            const parts = channelKey.split('_');
            const channel = parts[0];
            const channelParts = channel.split('_');
            if (channelParts.length >= 2) {
                genes.add(channelParts[0]); // 配体
                genes.add(channelParts[1]); // 受体
            } else {
                genes.add(channel);
            }
        });

        // 清除旧选项（保留“所有基因”）
        this.geneSelect.selectAll('option:not([value="all"])').remove();

        // 添加新选项
        Array.from(genes).sort().forEach(gene => {
            this.geneSelect.append('option')
                .attr('value', gene)
                .text(gene);
        });

        this.availableGenes = genes;
    }

    updateSortNodeOptions(nodes) {
        if (!nodes.includes(this.sortByNode)) this.sortByNode = null;
    }

    filterChannelsByGene(channels) {
        if (!this.selectedGene) {
            return channels;
        }

        return channels.filter(channelKey => {
            const parts = channelKey.split('_');
            const channel = parts[0];
            return channel.includes(this.selectedGene);
        });
    }

    sortChannelsByNode(channels, intensityMap, nodes) {
        if (!this.sortByNode || !nodes.includes(this.sortByNode)) {
            return channels; // 使用默认排序
        }

        // 按指定节点的强度排序
        return channels.slice().sort((a, b) => {
            const channelDataA = intensityMap.get(a);
            const channelDataB = intensityMap.get(b);
            
            const intensityA = (channelDataA && channelDataA.intensities) ? 
                (channelDataA.intensities[this.sortByNode] || 0) : 
                (channelDataA?.[this.sortByNode] || 0);
            const intensityB = (channelDataB && channelDataB.intensities) ? 
                (channelDataB.intensities[this.sortByNode] || 0) : 
                (channelDataB?.[this.sortByNode] || 0);
                
            return this.sortDirection === 'asc' ? intensityA - intensityB : intensityB - intensityA;
        });
    }

    applyFilters() {
        if (!this.currentHeatmapData) {
            return;
        }

        // 重新渲染热图，应用过滤器
        this.renderFilteredHeatmap(this.currentHeatmapData);
    }

    clearHeatmap() {
        document.dispatchEvent(new CustomEvent('communicationArcCleared'));
        // 清除热图
        if (this.receiveGroup) this.receiveGroup.selectAll('*').remove();
        if (this.sendGroup) this.sendGroup.selectAll('*').remove();
        
        // 重置滚动位置
        if (this.scrollContainer) {
            this.scrollContainer.node().scrollTop = 0;
        }
        
        // 重置SVG高度
        this.updateSVGHeight(400);

        // 重置状态
        this.currentHeatmapData = null;
        this.selectedGene = null;
        this.sortByNode = null;
        this.availableGenes.clear();

        // 重置选择框
        if (this.geneSelect) {
            this.geneSelect.property('value', 'all');
            this.geneSelect.selectAll('option:not([value="all"])').remove();
        }
        
        this.updateSortNodeOptions([]);

        // 显示初始状态
        this.showEmptyState();
    }

    async updateChannelData(currentCellName, neighborCellName, clickedType, specificCells = null) {
        try {
            let currentCellSubTypes;
            
            // 使用传递过来的具体细胞列表
            if (specificCells && Array.isArray(specificCells)) {
                // 从 detailedPaths 中提取与当前细胞类型匹配的细胞名
                currentCellSubTypes = specificCells.filter(cell => 
                    cell.includes(currentCellName)
                );
            } else {
                // 如果没有传递具体细胞列表，回退到原来的方法
                currentCellSubTypes = await this.getSubTypes(currentCellName);
            }

            // 获取当前细胞类型的总细胞数
            const totalCellCount = await this.getTotalCellCount(currentCellSubTypes);

            // 读取并合并数据，传入细胞总数用于计算平均强度
            const mergedData = await this.loadAndMergeChannelData(currentCellSubTypes, neighborCellName, totalCellCount);

            // 直接显示热图（不使用列表展示）
            console.log('Channel data loaded, but list display removed. Use heatmap view instead.');
            
        } catch (error) {
            this.showErrorState(error.message);
        }
    }

    async getSubTypes(cellName) {
        // 根据细胞名称获取所有可能的子类型
        const baseDir = './js/components/pathSelection/Every_cell_info_withKJL4';
        const subTypes = [];

        // 常见的子类型模式，根据实际数据减少范围
        const possibleSubTypes = [];
        
        // 检查直接名称匹配
        possibleSubTypes.push(cellName);
        
        // 检查带数字后缀的子类型，但限制范围以减少无效请求
        // 基于观察，大部分子类型是 _1_X 格式
        for (let i = 1; i <= 5; i++) {  // 减少从10到5
            for (let j = 0; j <= 30; j++) {
                possibleSubTypes.push(`${cellName}_${i}_${j}`);
            }
        }

        let foundCount = 0;
        
        // 测试每个可能的子类型
        for (const subType of possibleSubTypes) {
            try {
                const filePath = `${baseDir}/${subType}/${subType}_every_top_100.csv`;
                const response = await fetch(filePath);
                if (response.ok) {
                    subTypes.push(subType);
                    foundCount++;
                } else {
                    // 不记录404错误，减少console噪音
                }
            } catch (error) {
                // 忽略文件不存在的错误，不打印日志
            }
        }

        if (subTypes.length === 0) {
            return [cellName]; // 返回原始名称作为fallback
        }

        return subTypes;
    }

    async getTotalCellCount(subTypes) {
        let totalCellCount = 0;
        
        for (const subType of subTypes) {
            try {
                const filePath = `./js/components/pathSelection/Every_cell_info_withKJL4/${subType}/${subType}.csv`;
                const response = await fetch(filePath);
                
                if (!response.ok) {
                    continue;
                }
                
                const csvText = await response.text();
                const data = this.parseCSV(csvText);
                
                // 计算该subType的总细胞数
                const cellCount = data.reduce((sum, row) => {
                    return sum + (parseInt(row['cell_num']) || 0);
                }, 0);
                
                totalCellCount += cellCount;
                
            } catch (error) {
                // 忽略加载错误
            }
        }
        
        return Math.max(totalCellCount, 1); // 避免除以0
    }

    async loadAndMergeChannelData(subTypes, targetCellName, totalCellCount = 1) {
        const allChannelData = [];
        
        for (const subType of subTypes) {
            try {
                const filePath = `./js/components/pathSelection/Every_cell_info_withKJL4/${subType}/${subType}_every_top_100.csv`;
                const response = await fetch(filePath);
                
                if (!response.ok) {
                    continue;
                }
                
                const csvText = await response.text();
                const data = this.parseCSV(csvText);
                
                // 过滤出目标邻居细胞的数据
                const targetData = data.filter(row => 
                    row['邻居细胞'] && row['邻居细胞'].includes(targetCellName)
                );
                
                allChannelData.push(...targetData);
                
            } catch (error) {
                // 忽略加载错误
            }
        }

        return this.mergeChannelData(allChannelData, totalCellCount);
    }

    parseCSV(csvText) {
        const lines = csvText.trim().split('\n');
        if (lines.length < 2) return [];
        
        const headers = lines[0].split(',');
        const data = [];
        
        for (let i = 1; i < lines.length; i++) {
            const values = lines[i].split(',');
            const row = {};
            headers.forEach((header, index) => {
                row[header.trim()] = values[index] ? values[index].trim() : '';
            });
            data.push(row);
        }
        
        return data;
    }

    mergeChannelData(allData, totalCellCount = 1) {
        console.log(`mergeChannelData: Processing ${allData.length} raw channel records`);
        if (allData.length === 0) return { send: [], receive: [] };

        // 按通道和方向分组
        const channelMap = new Map();

        allData.forEach(row => {
            const channel = row['通道'];
            const direction = row['方向'];
            const intensity = parseFloat(row['强度']) || 0;
            const significance = parseFloat(row['显著性']) || 0;
            
            if (!channel || !direction) return;

            const key = `${channel}_${direction}`;
            
            if (channelMap.has(key)) {
                const existing = channelMap.get(key);
                // 强度加和
                existing.intensity += intensity;
                // 显著性取平均
                existing.significanceSum += significance;
                existing.count += 1;
                existing.significance = existing.significanceSum / existing.count;
            } else {
                channelMap.set(key, {
                    channel: channel,
                    direction: direction,
                    intensity: intensity,
                    significance: significance,
                    significanceSum: significance,
                    count: 1,
                    neighborCell: row['邻居细胞'],
                    targetCell: row['目标细胞'],
                    neighborGene: row['邻居细胞基因'],
                    targetGene: row['目标细胞基因']
                });
            }
        });

        // 计算平均强度并分离发送和接收数据
        const processedData = Array.from(channelMap.values()).map(item => ({
            ...item,
            // 将总强度除以细胞总数得到平均强度，乘以10000提高可读性
            averageIntensity: (item.intensity / totalCellCount) * 10000,
            originalIntensity: item.intensity, // 保留原始强度用于tooltip显示
            totalCellCount: totalCellCount
        }));

        const sendData = processedData
            .filter(item => item.direction === '发送')
            .sort((a, b) => b.averageIntensity - a.averageIntensity);

        const receiveData = processedData
            .filter(item => item.direction === '接收')
            .sort((a, b) => b.averageIntensity - a.averageIntensity);

        console.log(`mergeChannelData: Returning ${sendData.length} send channels, ${receiveData.length} receive channels`);
        return { send: sendData, receive: receiveData };
    }




    showErrorState(message) {
        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 50)
            .attr('text-anchor', 'middle')
            .attr('font-size', '14px')
            .attr('fill', '#d73027')
            .text(`Error: ${message}`);
    }







    async showLassoHeatmap(pathCells, neighborCells) {
        console.log('Showing lasso heatmap for:', pathCells);
        
        // 清除现有内容
        this.receiveGroup.selectAll('*').remove();
        this.sendGroup.selectAll('*').remove();
        
        // 重置滚动位置
        if (this.scrollContainer) {
            this.scrollContainer.node().scrollTop = 0;
        }

        // 创建热图标题
        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 0)
            .attr('text-anchor', 'middle')
            .attr('font-weight', 'bold')
            .attr('font-size', '16px')
            .text(`Lasso Selection Heatmap (${pathCells.length} nodes)`);

        try {
            // 收集所有节点的通道数据
            const heatmapData = await this.collectLassoChannelData(pathCells, neighborCells);
            
            // 渲染热图
            this.renderChannelHeatmap(heatmapData, pathCells);
            
        } catch (error) {
            console.error('Error creating lasso heatmap:', error);
            this.showErrorState('Failed to create heatmap: ' + error.message);
        }
    }

    async collectLassoChannelData(pathCells, neighborCells) {
        const channelIntensityMap = new Map(); // channel -> {node1: intensity, node2: intensity, ...}
        const allChannels = new Set();
        
        // 为每个路径节点收集通道数据（保持路径顺序和节点的具体子集）
        for (let i = 0; i < pathCells.length; i++) {
            const pathCell = pathCells[i];
            const cellType = pathCell.label;
            const specificCells = pathCell.specificCells || [];
            
            // 创建节点标识符：节点类型 + 在路径中的位置
            const nodeId = `${cellType}_${i}`;
            
            console.log(`Processing path node: ${cellType} at position ${i}, specific cells:`, specificCells);
            
            try {
                // 获取该路径节点的子类型
                let subTypes;
                if (specificCells && specificCells.length > 0) {
                    subTypes = specificCells.filter(cell => cell.includes(cellType));
                } else {
                    subTypes = await this.getSubTypes(cellType);
                }
                
                console.log(`SubTypes for ${nodeId}:`, subTypes);
                
                // 获取细胞总数
                const totalCellCount = await this.getTotalCellCount(subTypes);
                
                // 为每个邻居细胞收集通道数据
                for (const neighborCell of neighborCells) {
                    const channelData = await this.loadAndMergeChannelData(subTypes, neighborCell, totalCellCount);
                    
                    // 合并发送和接收数据
                    const allChannels_temp = [...channelData.send, ...channelData.receive];
                    
                    allChannels_temp.forEach(channel => {
                        const channelKey = `${channel.channel}_${neighborCell}`;
                        allChannels.add(channelKey);
                        
                        if (!channelIntensityMap.has(channelKey)) {
                            channelIntensityMap.set(channelKey, {
                                channel: channel.channel,
                                targetGene: channel.targetGene,
                                neighborGene: channel.neighborGene,
                                intensities: {}
                            });
                        }
                        
                        // 使用节点标识符作为列名（保持路径位置信息）
                        channelIntensityMap.get(channelKey).intensities[nodeId] = channel.averageIntensity || 0;
                    });
                }
                
            } catch (error) {
                console.warn(`Error processing ${nodeId}:`, error);
            }
        }
        
        // 生成节点列表，包含位置信息但显示为可读的标签
        const nodeColumns = pathCells.map((pathCell, i) => {
            const cellType = pathCell.label;
            const nodeId = `${cellType}_${i}`;
            // 如果有多个同类型节点，显示位置信息；否则只显示类型
            const sameTypeCounts = pathCells.filter(p => p.label === cellType).length;
            const displayName = sameTypeCounts > 1 ? `${cellType}(${i+1})` : cellType;
            return { id: nodeId, displayName: displayName, cellType };
        });
        
        return {
            channels: Array.from(allChannels),
            nodes: nodeColumns.map(n => n.id), // 内部使用的ID
            nodeDisplayNames: nodeColumns, // 用于显示的名称映射
            intensityMap: channelIntensityMap
        };
    }

    getFullChannelLabels(data = {}) {
        let left = data.targetGene || '';
        let right = data.neighborGene || '';
        const channel = data.channel || '';
        // CSV gene fields can abbreviate complexes as "integrin"; the channel retains the full name.
        if (left && right && channel) {
            if (channel.startsWith(left + '_') && channel.slice(left.length + 1).startsWith(right)) {
                right = channel.slice(left.length + 1);
            } else if (channel.endsWith('_' + left) && channel.slice(0, -left.length - 1).startsWith(right)) {
                right = channel.slice(0, -left.length - 1);
            } else if (channel.startsWith(right + '_') && channel.slice(right.length + 1).startsWith(left)) {
                left = channel.slice(right.length + 1);
            } else if (channel.endsWith('_' + right) && channel.slice(0, -right.length - 1).startsWith(left)) {
                left = channel.slice(0, -right.length - 1);
            }
        }
        return { left, right };
    }

    renderChannelHeatmap(heatmapData, pathCells) {
        // 保存当前数据用于过滤
        if (this.currentHeatmapData !== heatmapData) this.sortByNode = null;
        this.currentHeatmapData = heatmapData;
        
        // 更新基因选项
        if (heatmapData.channels) {
            this.updateGeneOptions(heatmapData.channels);
        }
        
        // 更新排序节点选项
        if (heatmapData.nodes) {
            this.updateSortNodeOptions(heatmapData.nodes, heatmapData.nodeDisplayNames);
        }
        
        // 渲染过滤后的热图
        this.renderFilteredHeatmap(heatmapData);
    }

    renderFilteredHeatmap(heatmapData) {
        this.hideHeatmapTooltip();
        const { channels, nodes, intensityMap } = heatmapData;
        this.updateSortNodeOptions(nodes);
        
        if (channels.length === 0 || nodes.length === 0) {
            // 清除现有内容
            this.receiveGroup.selectAll('.lasso-heatmap').remove();
            this.receiveGroup.append('text')
                .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
                .attr('y', 100)
                .attr('text-anchor', 'middle')
                .attr('font-size', '14px')
                .attr('fill', '#666')
                .text('No channel data found for selected nodes');
            return;
        }
        
        // 应用基因过滤
        let filteredChannels = this.filterChannelsByGene(channels);
        
        if (filteredChannels.length === 0) {
            // 清除现有内容
            this.receiveGroup.selectAll('.lasso-heatmap').remove();
            this.receiveGroup.append('text')
                .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
                .attr('y', 100)
                .attr('text-anchor', 'middle')
                .attr('font-size', '14px')
                .attr('fill', '#666')
                .text(`No channels found containing gene: ${this.selectedGene}`);
            return;
        }
        
        // 应用排序
        const distributionChannels = filteredChannels.slice();
        filteredChannels = this.sortChannelsByNode(filteredChannels, intensityMap, nodes);

        // 热图参数
        // Reserve both gene labels, the gap, and the legend within group coordinates.
        const legendSpace = 38;
        const labelWidth = 90;
        const labelFontSize = 12;
        const labelLineHeight = 15;
        // Keep columns readable even when a lasso contains many nodes.
        const innerWidth = Math.max(this.width - this.margin.left - this.margin.right,
            labelWidth * 2 + 5 + 10 + legendSpace + nodes.length * 64);
        const availableWidth = innerWidth - labelWidth * 2 - 5 - 10 - legendSpace;
        const cellWidth = availableWidth / Math.max(1, nodes.length);
        // Wrap full gene names within fixed label columns and grow rows to fit.
        const measure = document.createElement('canvas').getContext('2d');
        measure.font = `500 ${labelFontSize}px ${getComputedStyle(this.svg.node()).fontFamily}`;
        const wrappedLabels = new Map();
        const wrapLabel = text => {
            const value = String(text);
            if (wrappedLabels.has(value)) return wrappedLabels.get(value);
            const maxWidth = labelWidth - 6;
            if (measure.measureText(value).width <= maxWidth) {
                wrappedLabels.set(value, [value]);
                return [value];
            }
            // Prefer a complete two-line label split at a gene-name boundary.
            // Both label columns use the same font size, including long names.
            const splits = Array.from(value.matchAll(/_/g), match => match.index + 1);
            const candidates = splits.map(index => ({
                lines: [value.slice(0, index), value.slice(index)],
                width: Math.max(measure.measureText(value.slice(0, index)).width,
                    measure.measureText(value.slice(index)).width)
            })).filter(candidate => candidate.lines.every(Boolean));
            candidates.sort((a, b) => a.width - b.width);
            const best = candidates[0];
            if (best && best.width <= maxWidth) {
                wrappedLabels.set(value, best.lines);
                return best.lines;
            }
            const lines = [];
            let remaining = value;
            while (remaining) {
                let count = 1;
                while (count < remaining.length && measure.measureText(remaining.slice(0, count + 1)).width <= labelWidth - 6) count++;
                if (count < remaining.length) {
                    const boundary = remaining.slice(0, count).lastIndexOf('_');
                    if (boundary >= 0) count = boundary + 1;
                }
                lines.push(remaining.slice(0, count));
                remaining = remaining.slice(count);
            }
            if (!lines.length) lines.push('');
            wrappedLabels.set(value, lines);
            return lines;
        };
        const labels = new Map(filteredChannels.slice(0, this.channelDisplayCount)
            .map(key => [key, this.getFullChannelLabels(intensityMap.get(key))]));
        const lineCount = Math.max(1, ...Array.from(labels.values(), names => Math.max(wrapLabel(names.left).length, wrapLabel(names.right).length)));
        const cellHeight = Math.max(34, lineCount * labelLineHeight + 8);
        const columnLabels = nodes.map(node => heatmapData.nodeDisplayNames?.find(n => n.id === node)?.cellType || node.replace(/_\d+$/, ''));
        const headerFontSize = 11;
        const headerLineHeight = 15;
        measure.font = `600 ${headerFontSize}px ${getComputedStyle(this.svg.node()).fontFamily}`;
        const columnLabelLines = columnLabels.map(label => {
            const lines = [];
            let line = '';
            for (const word of label.split(/\s+/)) {
                const candidate = line ? `${line} ${word}` : word;
                if (line && measure.measureText(candidate).width > cellWidth - 4) {
                    lines.push(line);
                    line = '';
                }
                for (const char of (line ? ' ' : '') + word) {
                    if (line && measure.measureText(line + char).width > cellWidth - 4) {
                        lines.push(line);
                        line = '';
                    }
                    line += char;
                }
            }
            if (line) lines.push(line);
            return lines;
        });
        const violinHeight = 250;
        const violinMargin = 58 + (Math.max(1, ...columnLabelLines.map(lines => lines.length)) - 1) * headerLineHeight;
        const startX = labelWidth;
        const violinY = 25; // 小提琴图起始Y位置
        const startY = violinY + violinHeight + violinMargin; // 热图起始Y位置（在小提琴图下方）
        
        // 清除之前的热图
        this.receiveGroup.selectAll('.lasso-heatmap').remove();
        
        // 应用数量限制
        const maxChannels = Math.min(filteredChannels.length, this.channelDisplayCount);
        const displayChannels = filteredChannels.slice(0, maxChannels);
        
        console.log(`renderFilteredHeatmap: Showing ${displayChannels.length} out of ${filteredChannels.length} filtered channels (limit: ${this.channelDisplayCount})`);
        
        // 计算并更新SVG高度（包含小提琴图空间）
        const heatmapHeight = startY + displayChannels.length * cellHeight + 100; // 额外空间给图例
        this.updateSVGHeight(heatmapHeight, innerWidth + this.margin.left + this.margin.right);
        
        // 计算所有强度的范围
        let minIntensity = Infinity;
        let maxIntensity = -Infinity;
        
        intensityMap.forEach(channelData => {
            if (channelData.intensities) {
                // 新数据结构
                Object.values(channelData.intensities).forEach(intensity => {
                    if (intensity > 0) {
                        minIntensity = Math.min(minIntensity, intensity);
                        maxIntensity = Math.max(maxIntensity, intensity);
                    }
                });
            } else {
                // 旧数据结构兼容
                Object.values(channelData).forEach(intensity => {
                    if (intensity > 0) {
                        minIntensity = Math.min(minIntensity, intensity);
                        maxIntensity = Math.max(maxIntensity, intensity);
                    }
                });
            }
        });
        
        if (minIntensity === Infinity) {
            minIntensity = 0;
            maxIntensity = 1;
        }
        
        // Muted teal-gray palette; the legend uses the identical intensity scale.
        const colorScale = d3.scaleSequential(d3.interpolateRgb('#edf2f3', '#7f9fa5'))
            .domain([minIntensity, maxIntensity]);
        
        // 创建热图SVG组
        const heatmapGroup = this.receiveGroup.append('g')
            .attr('class', 'lasso-heatmap')
            .attr('transform', `translate(0, 0)`);
        
        // 绘制小提琴图
        // Distribution uses all gene-filtered channels, independently of rank and Count.
        this.renderViolinPlot(heatmapGroup, nodes, intensityMap, distributionChannels, startX, violinY, cellWidth, violinHeight, heatmapData.nodeDisplayNames, innerWidth);

        heatmapGroup.append('line')
            .attr('class', 'channel-section-divider')
            .attr('x1', 0).attr('x2', innerWidth)
            .attr('y1', violinY + violinHeight + 8)
            .attr('y2', violinY + violinHeight + 8)
            .attr('stroke', '#dedede').attr('stroke-width', 1);

        nodes.forEach((node, index) => {
            const label = columnLabels[index];
            const header = heatmapGroup.append('g')
                .attr('class', 'heatmap-column-header')
                .attr('transform', `translate(${startX + (index + 0.5) * cellWidth}, ${startY - 6})`);
            header.append('title').text(`${label} · Step ${index + 1}`);
            const size = Math.max(1, cellWidth - 2);
            const name = header.append('text').attr('text-anchor', 'middle')
                .attr('class', 'column-name').attr('aria-label', label)
                .style('font-size', `${headerFontSize}px`);
            const lines = columnLabelLines[index];
            lines.forEach((line, lineIndex) => name.append('tspan')
                .attr('x', 0).attr('y', -28 - (lines.length - 1 - lineIndex) * headerLineHeight)
                .text(line));
            ['asc', 'desc'].forEach((direction, directionIndex) => {
                const active = this.sortByNode === node && this.sortDirection === direction;
                const sort = () => {
                    this.sortByNode = active ? null : node;
                    this.sortDirection = direction;
                    this.applyFilters();
                    this.receiveGroup.selectAll('.column-sort-arrow')
                        .filter((d, i) => i === index * 2 + directionIndex).node()?.focus();
                };
                const arrow = header.append('g')
                    .attr('class', `column-sort-arrow${active ? ' is-active' : ''}`)
                    .attr('transform', `translate(${(directionIndex - 0.5) * size / 2}, 0)`)
                    .attr('role', 'button').attr('tabindex', 0)
                    .attr('aria-label', `${label}, step ${index + 1}: ${direction === 'asc' ? 'ascending, low to high' : 'descending, high to low'}`)
                    .attr('aria-pressed', String(active))
                    .on('click', sort)
                    .on('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            sort();
                        }
                    });
                arrow.append('title').text(`${label} · Step ${index + 1}\n${direction === 'asc' ? '↑ Ascending: low to high' : '↓ Descending: high to low'}${active ? '\nClick again to restore default order.' : ''}`);
                arrow.append('rect').attr('x', -size / 4).attr('y', -22)
                    .attr('width', size / 2).attr('height', 22);
                arrow.append('text').attr('text-anchor', 'middle').attr('y', -5)
                    .style('font-size', `${Math.min(18, size * 0.6)}px`)
                    .text(direction === 'asc' ? '↑' : '↓');
            });
        });
        
        // 绘制通道标签（行标签）- 使用两个tag形式
        displayChannels.forEach((channelKey, i) => {
            const parts = channelKey.split('_');
            const channel = parts[0];
            const neighbor = parts.slice(1).join('_');
            
            // 从intensityMap中获取正确的基因信息
            const channelData = intensityMap.get(channelKey);
            let ligand, receptor;
            
            if (channelData && channelData.targetGene && channelData.neighborGene) {
                // 使用数据中的真实基因信息
                ligand = channelData.targetGene;  // 目标细胞基因
                receptor = channelData.neighborGene;  // 邻居细胞基因
            } else {
                // 回退到解析通道名称
                const channelParts = channel.split('_');
                ligand = channelParts[0] || channel;
                receptor = channelParts[1] || channel;
            }
            
            const yPos = startY + i * cellHeight + cellHeight / 2;
            
            // 创建标签组
            const labelGroup = heatmapGroup.append('g')
                .attr('class', 'channel-label-group')
                .attr('transform', `translate(0, ${yPos})`); // 从左边开始布局
            
            // 重新计算标签布局
            const fullNames = labels.get(channelKey);
            const ligandText = fullNames?.left || ligand;
            const receptorText = fullNames?.right || receptor;
            
            // 使用固定宽度确保所有标签对齐
            const ligandWidth = labelWidth;
            const receptorWidth = labelWidth;
            
            // 配体标签（左侧）
            const ligandX = 0; // 标签右边缘与热图起点对齐，避免被单元格覆盖
            labelGroup.append('rect')
                .attr('class', 'channel-tag-bg ligand-tag')
                .attr('x', ligandX)
                .attr('y', -cellHeight / 2 + 1)
                .attr('width', ligandWidth)
                .attr('height', cellHeight - 2)
                .attr('rx', 2)
                .attr('fill', 'transparent');
            
            labelGroup.append('text')
                .attr('class', 'channel-tag')
                .attr('x', ligandX + ligandWidth/2)
                .attr('y', 0)
                .attr('dy', '0.35em')
                .attr('text-anchor', 'middle')
                .attr('font-size', '9px')
                .attr('fill', '#333')
                .attr('font-weight', '500')
                .call(text => {
                    const lines = wrapLabel(ligandText);
                    text.style('font-size', `${labelFontSize}px`).attr('dy', null);
                    text.append('title').text(ligandText);
                    lines.forEach((line, i) => text.append('tspan').attr('x', ligandX + ligandWidth / 2)
                        .attr('y', (i - (lines.length - 1) / 2) * labelLineHeight + 4).text(line));
                });
            
            // 受体标签（热图右侧）
            const receptorX = startX + nodes.length * cellWidth + 5; // 紧跟热图右边
            labelGroup.append('rect')
                .attr('class', 'channel-tag-bg receptor-tag')
                .attr('x', receptorX)
                .attr('y', -cellHeight / 2 + 1)
                .attr('width', receptorWidth)
                .attr('height', cellHeight - 2)
                .attr('rx', 2)
                .attr('fill', 'transparent');
            
            labelGroup.append('text')
                .attr('class', 'channel-tag')
                .attr('x', receptorX + receptorWidth/2)
                .attr('y', 0)
                .attr('dy', '0.35em')
                .attr('text-anchor', 'middle')
                .attr('font-size', '9px')
                .attr('fill', '#333')
                .attr('font-weight', '500')
                .call(text => {
                    const lines = wrapLabel(receptorText);
                    text.style('font-size', `${labelFontSize}px`).attr('dy', null);
                    text.append('title').text(receptorText);
                    lines.forEach((line, i) => text.append('tspan').attr('x', receptorX + receptorWidth / 2)
                        .attr('y', (i - (lines.length - 1) / 2) * labelLineHeight + 4).text(line));
                });
        });
        
        // 绘制热图单元格
        displayChannels.forEach((channel, rowIndex) => {
            nodes.forEach((node, colIndex) => {
                const channelData = intensityMap.get(channel);
                const intensity = (channelData && channelData.intensities) ? 
                    (channelData.intensities[node] || 0) : 
                    (intensityMap.get(channel)?.[node] || 0);
                
                heatmapGroup.append('rect')
                    .attr('class', 'heatmap-cell')
                    .attr('x', startX + colIndex * cellWidth)
                    .attr('y', startY + rowIndex * cellHeight)
                    .attr('width', cellWidth)
                    .attr('height', cellHeight)
                    .attr('fill', intensity > 0 ? colorScale(intensity) : '#fafcfc')
                    .attr('stroke', '#fff')
                    .attr('stroke-width', 0.35)
                    .on('mouseenter', event => this.showHeatmapTooltip(event.currentTarget, node, channel, intensity))
                    .on('mouseleave', () => this.hideHeatmapTooltip());
            });
        });
        
        // 添加颜色图例 - 始终贴在右侧，但留出标签空间
        const legendX = innerWidth - legendSpace / 2 - 15 / 2;
        this.addHeatmapLegend(heatmapGroup, colorScale, minIntensity, maxIntensity, 
            legendX, startY);
    }

    showHeatmapTooltip(cell, node, channel, intensity) {
        this.hideHeatmapTooltip();
        // Paint the hover outline and shadow above adjacent SVG cells.
        d3.select(cell).raise();
        const tooltip = d3.select('body').append('div')
            .attr('class', 'heatmap-tooltip')
            .attr('role', 'tooltip');
        const fields = [['Node', node], ['Channel', channel], ['Intensity', `${intensity.toFixed(2)}×10⁻⁴`]];
        for (const [label, value] of fields) {
            const row = tooltip.append('div');
            row.append('strong').text(`${label}: `);
            row.append('span').text(value);
        }

        const rect = cell.getBoundingClientRect();
        const { width, height } = tooltip.node().getBoundingClientRect();
        const gap = 8;
        const left = Math.min(rect.left + rect.width / 2 + gap, document.documentElement.clientWidth - width - gap);
        const above = rect.top - height - gap;
        const headerBottom = document.querySelector('.app-topbar')?.getBoundingClientRect().bottom || 0;
        const top = above >= headerBottom + gap ? above : rect.bottom + gap;
        tooltip.style('left', `${Math.max(gap, left)}px`)
            .style('top', `${Math.min(top, document.documentElement.clientHeight - height - gap)}px`);

        this.heatmapTooltip = tooltip;
        document.addEventListener('scroll', this.hideHeatmapTooltip, true);
    }

    hideHeatmapTooltip() {
        if (!this.heatmapTooltip) return;
        this.heatmapTooltip.remove();
        this.heatmapTooltip = null;
        document.removeEventListener('scroll', this.hideHeatmapTooltip, true);
    }

    addHeatmapLegend(parentGroup, colorScale, minValue, maxValue, x, y) {
        const legendHeight = 150;
        const legendWidth = 15;
        const steps = 20;
        
        // 创建图例组
        const legendGroup = parentGroup.append('g')
            .attr('class', 'heatmap-legend')
            .attr('transform', `translate(${x}, ${y})`);
        
        // 绘制图例色块
        for (let i = 0; i < steps; i++) {
            const value = minValue + (maxValue - minValue) * i / (steps - 1);
            
            legendGroup.append('rect')
                .attr('x', 0)
                .attr('y', legendHeight - (i + 1) * legendHeight / steps)
                .attr('width', legendWidth)
                .attr('height', legendHeight / steps)
                .attr('fill', colorScale(value))
                .attr('stroke', 'none');
        }
        
        // 添加图例标签
        legendGroup.append('text')
            .attr('x', legendWidth / 2)
            .attr('y', -9)
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px')
            .attr('fill', '#333')
            .attr('font-weight', '700') /* 增加字重 */
            .text(maxValue.toFixed(2));
        
        legendGroup.append('text')
            .attr('x', legendWidth / 2)
            .attr('y', legendHeight + 16)
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px')
            .attr('fill', '#333')
            .attr('font-weight', '700') /* 增加字重 */
            .text(minValue.toFixed(2));
        
        legendGroup.append('text')
            .attr('x', legendWidth / 2)
            .attr('y', legendHeight + 30)
            .attr('text-anchor', 'middle')
            .attr('font-size', '11px') /* 放大字体 */
            .attr('fill', '#666')
            .attr('font-weight', '500')
            .text('×10⁻⁴');
    }

    showLassoModeInstruction() {
        // 清除现有内容
        this.receiveGroup.selectAll('*').remove();
        this.sendGroup.selectAll('*').remove();
        
        // 重置SVG高度
        this.updateSVGHeight(400);

        // 显示套索模式说明
        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 0)
            .attr('text-anchor', 'middle')
            .attr('font-weight', 'bold')
            .attr('font-size', '16px')
            .text(`Lasso Mode (${this.currentLassoData.pathCells.length} nodes selected)`);

        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 100)
            .attr('text-anchor', 'middle')
            .attr('font-size', '14px')
            .attr('fill', '#666')
            .html('Click inner arc to view receive channels');

        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 130)
            .attr('text-anchor', 'middle')
            .attr('font-size', '14px')
            .attr('fill', '#666')
            .html('Click outer arc to view send channels');

        this.receiveGroup.append('text')
            .attr('x', (this.width - this.margin.left - this.margin.right) / 2)
            .attr('y', 160)
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px')
            .attr('fill', '#999')
            .html('Heatmap will show all selected nodes');
    }

    async showLassoChannelHeatmap(pathCells, neighborCells, communicationType, targetNeighbor) {
        console.log('Showing lasso channel heatmap:', {
            pathCells: pathCells.length,
            communicationType,
            targetNeighbor
        });
        
        // 清除现有内容
        this.receiveGroup.selectAll('*').remove();
        this.sendGroup.selectAll('*').remove();
        
        // 重置滚动位置
        if (this.scrollContainer) {
            this.scrollContainer.node().scrollTop = 0;
        }

        try {
            // 收集指定类型的通道数据
            const heatmapData = await this.collectLassoChannelDataByType(
                pathCells, 
                [targetNeighbor], 
                communicationType
            );
            
            // 渲染热图
            this.renderChannelHeatmap(heatmapData, pathCells);
            
        } catch (error) {
            console.error('Error creating lasso channel heatmap:', error);
            this.showErrorState('Failed to create heatmap: ' + error.message);
        }
    }

    async collectLassoChannelDataByType(pathCells, neighborCells, communicationType) {
        const channelIntensityMap = new Map(); // channel -> {node1: intensity, node2: intensity, ...}
        const allChannels = new Set();
        
        // 为每个路径节点收集指定类型的通道数据
        for (let i = 0; i < pathCells.length; i++) {
            const pathCell = pathCells[i];
            const cellType = pathCell.label;
            const specificCells = pathCell.specificCells || [];
            
            // 创建节点标识符：节点类型 + 在路径中的位置
            const nodeId = `${cellType}_${i}`;
            
            console.log(`Processing path node: ${cellType} at position ${i}, type: ${communicationType}`);
            
            try {
                // 获取该路径节点的子类型
                let subTypes;
                if (specificCells && specificCells.length > 0) {
                    subTypes = specificCells.filter(cell => cell.includes(cellType));
                } else {
                    subTypes = await this.getSubTypes(cellType);
                }
                
                console.log(`SubTypes for ${nodeId}:`, subTypes);
                
                // 获取细胞总数
                const totalCellCount = await this.getTotalCellCount(subTypes);
                
                // 为每个邻居细胞收集通道数据
                for (const neighborCell of neighborCells) {
                    const channelData = await this.loadAndMergeChannelData(subTypes, neighborCell, totalCellCount);
                    
                    // CSV 的方向以中心（目标）细胞为准，与内弧接收、外弧发送一致。
                    const selectedChannels = communicationType === 'receive' ? channelData.receive : channelData.send;
                    
                    console.log(`Channel data for ${nodeId} -> ${neighborCell}:`, selectedChannels.length, 'channels');
                    
                    selectedChannels.forEach(channel => {
                        const channelKey = `${channel.channel}_${neighborCell}`;
                        allChannels.add(channelKey);
                        
                        if (!channelIntensityMap.has(channelKey)) {
                            channelIntensityMap.set(channelKey, {
                                channel: channel.channel,
                                targetGene: channel.targetGene,
                                neighborGene: channel.neighborGene,
                                intensities: {}
                            });
                        }
                        
                        // 使用节点标识符作为列名（保持路径位置信息）
                        channelIntensityMap.get(channelKey).intensities[nodeId] = channel.averageIntensity || 0;
                    });
                }
                
            } catch (error) {
                console.warn(`Error processing ${nodeId}:`, error);
            }
        }
        
        // 生成节点列表，包含位置信息但显示为可读的标签
        const nodeColumns = pathCells.map((pathCell, i) => {
            const cellType = pathCell.label;
            const nodeId = `${cellType}_${i}`;
            // 如果有多个同类型节点，显示位置信息；否则只显示类型
            const sameTypeCounts = pathCells.filter(p => p.label === cellType).length;
            const displayName = sameTypeCounts > 1 ? `${cellType}(${i+1})` : cellType;
            return { id: nodeId, displayName: displayName };
        });
        
        return {
            channels: Array.from(allChannels),
            nodes: nodeColumns.map(n => n.id), // 内部使用的ID
            nodeDisplayNames: nodeColumns, // 用于显示的名称映射
            intensityMap: channelIntensityMap
        };
    }

    createUniqueNodeId(pathCell, index, allPathCells) {
        const cellType = pathCell.label;
        
        // 检查是否有其他节点具有相同的label
        const sameTypeCells = allPathCells.filter(p => p.label === cellType);
        
        if (sameTypeCells.length === 1) {
            // 如果只有一个同类型节点，直接使用label
            return cellType;
        } else {
            // 如果有多个同类型节点，添加索引或使用specificCells的特征
            const specificCells = pathCell.specificCells || [];
            if (specificCells.length > 0) {
                // 使用第一个specific cell的后缀作为区分
                const firstCell = specificCells[0];
                const parts = firstCell.split('_');
                if (parts.length >= 3) {
                    return `${cellType}_${parts[parts.length-2]}_${parts[parts.length-1]}`;
                }
            }
            
            // 回退方案：使用索引
            const sameTypeIndex = allPathCells.filter((p, i) => i <= index && p.label === cellType).length;
            return `${cellType}_${sameTypeIndex}`;
        }
    }

    createColoredPathDisplay(nodeDisplayNames) {
        // 创建带颜色编码的路径显示，支持自动换行
        const pathContainer = document.createElement('span');
        pathContainer.style.display = 'inline-flex';
        pathContainer.style.alignItems = 'flex-start'; // 顶部对齐，支持多行
        pathContainer.style.gap = '4px';
        pathContainer.style.flexWrap = 'wrap'; // 允许换行
        pathContainer.style.whiteSpace = 'normal'; // 允许换行
        pathContainer.style.maxWidth = '100%'; // 限制最大宽度
        pathContainer.style.lineHeight = '1.3'; // 设置行高

        nodeDisplayNames.forEach((nodeData, index) => {
            const displayName = nodeData.displayName;
            // 从displayName中提取基础细胞类型（去掉位置信息）
            const cellType = displayName.replace(/\(\d+\)$/, '').replace(/_\d+_\d+$/, '').replace(/_\d+$/, '');
            const color = this.cellTypeColors[cellType] || '#999'; // 使用预定义颜色
            
            // 创建颜色指示器
            const colorIndicator = document.createElement('span');
            colorIndicator.style.display = 'inline-block';
            colorIndicator.style.width = '10px';
            colorIndicator.style.height = '10px';
            colorIndicator.style.backgroundColor = color;
            colorIndicator.style.borderRadius = '50%';
            colorIndicator.style.marginRight = '2px';
            colorIndicator.style.border = '1px solid rgba(0,0,0,0.1)';
            colorIndicator.style.flexShrink = '0'; // 防止缩小
            
            // 创建文本标签
            const textLabel = document.createElement('span');
            textLabel.textContent = cellType;
            textLabel.style.fontSize = '13px';
            textLabel.style.fontWeight = '500';
            textLabel.style.whiteSpace = 'nowrap';
            textLabel.style.flexShrink = '0'; // 防止缩小
            
            // 创建包装容器
            const cellContainer = document.createElement('span');
            cellContainer.style.display = 'inline-flex';
            cellContainer.style.alignItems = 'center';
            cellContainer.style.flexShrink = '0'; // 防止缩小
            cellContainer.style.marginBottom = '2px'; // 行间距
            cellContainer.appendChild(colorIndicator);
            cellContainer.appendChild(textLabel);
            
            pathContainer.appendChild(cellContainer);
            
            // 添加箭头（除了最后一个元素）
            if (index < nodeDisplayNames.length - 1) {
                const arrow = document.createElement('span');
                arrow.textContent = '→';
                arrow.style.margin = '0 3px';
                arrow.style.color = '#666';
                arrow.style.fontSize = '12px';
                arrow.style.flexShrink = '0'; // 防止缩小
                arrow.style.marginBottom = '2px'; // 行间距
                pathContainer.appendChild(arrow);
            }
        });

        return pathContainer;
    }

    renderViolinPlot(parentGroup, nodes, intensityMap, displayChannels, startX, violinY, cellWidth, violinHeight, nodeDisplayNames, innerWidth) {
        // 为每个节点收集强度数据
        const violinData = nodes.map(nodeId => {
            const intensities = [];
            displayChannels.forEach(channelKey => {
                const channelData = intensityMap.get(channelKey);
                const intensity = (channelData && channelData.intensities) ? 
                    (channelData.intensities[nodeId] || 0) : 0;
                if (intensity > 0) {
                    intensities.push(intensity);
                }
            });
            
            const nodeInfo = (nodeDisplayNames || []).find(n => n.id === nodeId);
            const displayName = nodeInfo ? nodeInfo.displayName : nodeId;
            
            return {
                nodeId: nodeId,
                displayName: displayName,
                intensities: intensities,
                count: intensities.length
            };
        });

        // 创建小提琴图组
        const violinGroup = parentGroup.append('g')
            .attr('class', 'violin-plot-group');

        // 计算全局强度范围
        const allIntensities = violinData.flatMap(d => d.intensities);
        const globalMax = d3.max(allIntensities) || 1;
        const globalMin = d3.min(allIntensities) || 0;

        // Y轴比例尺（强度）
        const yScale = d3.scaleLinear()
            .domain([globalMin, globalMax])
            .range([violinY + violinHeight - 20, violinY + 20]);

        // 获取细胞类型颜色的函数
        const getCellTypeColor = (displayName) => {
            // 从displayName中提取细胞类型（去掉位置信息）
            const cellType = displayName.replace(/\(\d+\)$/, ''); // 移除末尾的(1), (2)等
            return this.cellTypeColors[cellType] || '#666'; // 默认灰色
        };

        // 为每个节点绘制小提琴
        // 计算小提琴图专用的布局参数，不受热图限制
        const violinPlotWidth = innerWidth - 100; // Reserve space for the y-axis while filling the wider panel.
        const violinCellWidth = violinPlotWidth / nodes.length; // 每个小提琴的分配宽度
        const violinStartX = 80; // 增加起始X位置，为Y轴标签留出更多空间
        
        violinData.forEach((nodeData, i) => {
            if (nodeData.intensities.length === 0) return;

            const violinX = violinStartX + i * violinCellWidth + violinCellWidth / 2;
            const violinWidth = Math.min(violinCellWidth * 0.85, 110);

            // 创建密度估计
            const bins = d3.histogram()
                .domain(yScale.domain())
                .thresholds(20)(nodeData.intensities);

            // 计算最大密度用于归一化
            const maxDensity = d3.max(bins, d => d.length) || 1;

            // 创建小提琴形状的路径
            const violinPath = bins.map(bin => {
                const y = yScale((bin.x0 + bin.x1) / 2);
                const width = (bin.length / maxDensity) * (violinWidth / 2);
                return { y: y, width: width };
            });

            // 绘制小提琴轮廓（左半边）
            const leftPath = violinPath.map((d, idx) => 
                `${idx === 0 ? 'M' : 'L'}${violinX - d.width},${d.y}`
            ).join(' ');

            // 绘制小提琴轮廓（右半边，反向）
            const rightPath = violinPath.slice().reverse().map((d, idx) => 
                `L${violinX + d.width},${d.y}`
            ).join(' ');

            // 完整路径
            const fullPath = leftPath + rightPath + 'Z';

            // 绘制小提琴形状
            const cellColor = getCellTypeColor(nodeData.displayName);
            violinGroup.append('path')
                .attr('d', fullPath)
                .attr('fill', cellColor)
                .attr('fill-opacity', 0.6)
                .attr('stroke', cellColor)
                .attr('stroke-width', 1);

            // 绘制中位数线
            const median = d3.median(nodeData.intensities);
            if (median !== undefined) {
                violinGroup.append('line')
                    .attr('x1', violinX - violinWidth/4)
                    .attr('x2', violinX + violinWidth/4)
                    .attr('y1', yScale(median))
                    .attr('y2', yScale(median))
                    .attr('stroke', '#333')
                    .attr('stroke-width', 2);
            }

            // 绘制四分位数箱线图
            const q1 = d3.quantile(nodeData.intensities.sort(d3.ascending), 0.25);
            const q3 = d3.quantile(nodeData.intensities.sort(d3.ascending), 0.75);
            
            if (q1 !== undefined && q3 !== undefined) {
                violinGroup.append('rect')
                    .attr('x', violinX - 2)
                    .attr('y', yScale(q3))
                    .attr('width', 4)
                    .attr('height', yScale(q1) - yScale(q3))
                    .attr('fill', 'white')
                    .attr('stroke', '#333')
                    .attr('stroke-width', 1);
            }

            // 小提琴图不显示标签，只在热图上方显示
            // 节点标签和通道数量标签都被移除
        });

        // 添加Y轴
        const yAxis = d3.axisLeft(yScale)
            .ticks(5)
            .tickFormat(d => d.toFixed(2));

        violinGroup.append('g')
            .attr('transform', `translate(${violinStartX - 8}, 0)`) // 使用小提琴图的起始位置
            .call(yAxis)
            .selectAll('text')
            .style('font-size', '11px')
            .style('font-weight', '500')
            .style('fill', '#333');

        // 添加Y轴标签 - 增加左侧距离避免遮挡
        violinGroup.append('text')
            .attr('transform', `translate(${violinStartX - 62}, ${violinY + violinHeight/2}) rotate(-90)`) // Leave a clear gap between the title and two-decimal tick labels.
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px')
            .attr('font-weight', '600')
            .attr('fill', '#333')
            .text('Intensity (×10⁻⁴)');

        // 添加标题
        violinGroup.append('text')
            .attr('x', violinStartX + (nodes.length * violinCellWidth) / 2) // 使用小提琴图的中心位置
            .attr('y', violinY - 5)
            .attr('text-anchor', 'middle')
            .attr('font-size', '12px')
            .attr('font-weight', '600')
            .attr('fill', '#2c3e50')
            .text('Channel Intensity Distribution');
    }
}
