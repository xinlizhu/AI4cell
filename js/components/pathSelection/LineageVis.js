import { LineageChart } from './LineageChart.js?v=20261211-ring-tooltip';
import { extractCellType as pvExtractType } from './PathView.js';

class LineageVis {
    constructor(containerId) {
        this.container = d3.select(containerId);
        this.registerEventListeners();
        this.initializeGlobalControls();
        // 状态
        this.treeSessionId = 0;
        this.currentPathsSubset = [];
        this.branchLayout = null; // {root, cols: Map(depth -> columnDiv)}
        this.renderedForkKeys = new Set();
        this.nodePathMap = {};
        this.currentPreviewKey = null;
        // 只有在 Lineage View 内点击 connector 后才产生高亮路线。
        this.activeConnectorKeys = new Set();
        this.connectorColors = {
            base: '#aeb7c0',
            preview: '#5d9dcc',
            selected: '#2f80ed'
        };
        // 预览锁定（点击切换）
        this.previewLocked = false;
        this.lockedPreviewKey = null;
        // 鼠标操作模式
        this.mouseMode = 'pan'; // 默认拖拽模式
        // 布局参数
        this.layoutConfig = {
            chartWidth: 360,    // 与 LineageChart 实际 SVG 宽度一致，避免节点容器产生空白
            columnWidth: 360,
            colGap: 160         // Compact spacing; fit the whole tree without stretching columns
        };
    }

    updateAfterPathMerge(newAllPaths) {
        if (!this.branchLayout) return this.renderTreeExplorer(newAllPaths);
        this.currentPathsSubset = newAllPaths;
        // 重新统计根层分组
        const startGroups = d3.group(newAllPaths, p => {
            const first = p.path_string.split(' -> ')[0];
            return pvExtractType(first.trim());
        });
        const sorted = Array.from(startGroups.entries()).sort((a,b)=> b[1].length - a[1].length);
        const col0 = this.branchLayout.cols.get(0);
        if (!col0) return this.renderTreeExplorer(newAllPaths);
        // 现有根节点 key 集合
        const existing = new Set();
        col0.selectAll('.branch-chart').each(function(){ existing.add(this.getAttribute('data-key')); });
        // 添加缺失的根节点
        let idxAdd = 0;
        sorted.forEach(([type, groupPaths]) => {
            const key = type;
            this.nodePathMap[key] = groupPaths.slice();
            if (!existing.has(key)) {
                const specific = this.getSpecificCellsAtDepth(groupPaths, 0);
                const wrap = col0.append('div')
                    .attr('class','branch-chart')
                    .attr('data-main','0')
                    .attr('data-cell', type)
                    .attr('data-key', key)
                    .attr('data-parent-key','')
                    .attr('data-depth','0')
                    .style('text-align','center')
                    .style('padding', '8px 0 4px 0') // 大幅减少内边距，让容器更紧凑
                    .style('width', this.layoutConfig.chartWidth + 'px')
                    .style('margin','0 auto');
                wrap.append('div')
                    .attr('class','chart-title')
                    .style('margin-bottom','0px') // 减少标题与图表间距
                    .style('font-size','30px') // 增大字体
                    .style('font-weight','600')
                    .text(type);
                const id = `branch-root-added-${this.treeSessionId}-${Date.now()}-${idxAdd++}`;
                wrap.append('div').attr('id', id).classed('lc-host', true);
                new LineageChart(id, type, this.getSpecificCellsAtDepth(groupPaths,0), 0, true);
                this.renderedForkKeys.add(key);
            } else {
                // 已存在根节点：刷新其图表以反映新增路径累计数据
                const nodeSel = col0.select(`.branch-chart[data-key='${key}']`);
                if (!nodeSel.empty()) {
                    // 根节点中隐藏的预览要清理（仅针对根层）
                    nodeSel.selectAll('.lc-preview-host').remove();
                    const hostSel = nodeSel.select('.lc-host');
                    if (!hostSel.empty()) {
                        const hostId = hostSel.attr('id');
                        hostSel.selectAll('*').remove();
                        const specific = this.getSpecificCellsAtDepth(groupPaths, 0);
                        new LineageChart(hostId, type, specific, 0, true);
                    }
                }
            }
        });
        // 重新布局（根节点新增可能影响高度）
        this.reflowBranchLayout();
        this.updateConnectors();
    }

    initializeGlobalControls() {
        if (this.container.select('.lv-global-controls').empty()) {
            const bar = this.container
                .append('div')
                .attr('class', 'lv-global-controls')
                .style('display', 'flex')
                .style('justify-content', 'flex-start')
                .style('gap', '8px')
                .style('margin-bottom', '0');

            // 指标选择下拉框（控制 LineageChart 内外环使用哪种强度数据）
            const metricSelect = bar.append('select')
                .attr('class', 'lineage-metric-select');

            const options = [
                { value: '总强度', label: 'Total Intensity' },
                { value: '通道数', label: 'Channel Count' },
                { value: '平均通道数', label: 'Avg Channel Count' },
                { value: '平均通道强度', label: 'Avg Channel Intensity' },
                { value: '细胞接收强度', label: 'Cell Avg Intensity' } // 使用“细胞接收强度”关键字匹配用户描述
            ];
            metricSelect.selectAll('option')
                .data(options)
                .enter()
                .append('option')
                .attr('value', d => d.value)
                .text(d => d.label);

            // 恢复全局模式（若之前已选择）
            const savedMode = window.lineageMetricMode || '总强度';
            metricSelect.property('value', savedMode);

            metricSelect.on('change', (event) => {
                const mode = event.target.value;
                window.lineageMetricMode = mode; // 记住选择
                document.dispatchEvent(new CustomEvent('lineageMetricModeChanged', { detail: { mode } }));
            });

            // 鼠标操作模式选择框（Pan / Lasso），放到指标下拉框之后
            const modeGroup = bar.append('div')
                .style('display', 'flex')
                .style('align-items', 'center')
                .style('gap', '4px');

            const modeSelect = modeGroup.append('select')
                .attr('class', 'mouse-mode-select');

            const modeOptions = [
                { value: 'pan', label: 'Pan' },
                { value: 'lasso', label: 'Lasso' }
            ];
            modeSelect.selectAll('option')
                .data(modeOptions)
                .enter()
                .append('option')
                .attr('value', d => d.value)
                .text(d => d.label);

            // 默认拖拽模式
            this.mouseMode = 'pan';
            modeSelect.property('value', 'pan');

            modeSelect.on('change', (event) => {
                this.mouseMode = event.target.value;
                this.updateMouseMode();
            });

            // 添加键盘快捷键支持
            document.addEventListener('keydown', (event) => {
                // 只在没有输入框聚焦时响应快捷键
                if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA' || event.target.tagName === 'SELECT') {
                    return;
                }

                const key = event.key.toLowerCase();
                if (key === 'l') {
                    this.mouseMode = 'lasso';
                    modeSelect.property('value', 'lasso');
                    this.updateMouseMode();
                    event.preventDefault();
                } else if (key === 'p') {
                    this.mouseMode = 'pan';
                    modeSelect.property('value', 'pan');
                    this.updateMouseMode();
                    event.preventDefault();
                }
            });

            bar.append('button')
                .text('Clear')
                .attr('class', 'lv-clear-btn')
                .on('click', () => this.clearLineageView());

        }
    }

    initializeArcControls() {
        const settings = LineageChart.getArcSettings();
        const panel = this.container.append('div').attr('class','arc-tuning-panel')
            .style('padding','8px 10px').style('margin-bottom','8px')
            .style('background','#f7f9fb').style('border','1px solid #e1e6eb')
            .style('font-size','12px');
        const row = panel.append('div').style('display','grid')
            .style('grid-template-columns','repeat(4, minmax(0, 1fr))').style('gap','14px');
        const controls = [];
        for (const spec of [
            {key:'outer', label:'外环上限', min:10, max:50, step:1, unit:' SVG px'},
            {key:'inner', label:'内环上限', min:10, max:50, step:1, unit:' SVG px'},
            {key:'minimum', label:'最低可见厚度', min:0, max:10, step:.1, unit:' 屏幕 px'},
            {key:'exponent', label:'差异强调（1=线性比例）', min:.3, max:3, step:.1, unit:''}
        ]) {
            const label = row.append('label').style('display','block');
            const title = label.append('div').style('display','flex').style('justify-content','space-between');
            title.append('span').text(spec.label);
            const output = title.append('output').style('font-variant-numeric','tabular-nums');
            const slider = label.append('input').attr('type','range').attr('aria-label',spec.label)
                .attr('min',spec.min).attr('max',spec.max).attr('step',spec.step)
                .style('width','100%').style('accent-color','#537d95');
            controls.push({spec,output,slider});
            slider.on('input', event => { settings[spec.key] = +event.target.value; update(true); });
        }
        const footer = panel.append('div').style('display','flex').style('align-items','center').style('gap','8px');
        footer.append('span').text('当前参数');
        const values = footer.append('input').attr('type','text').attr('readonly',true)
            .attr('aria-label','当前厚度参数').style('flex','1').style('min-width','0')
            .style('font-size','12px').style('border','0').style('background','transparent');
        footer.append('button').text('复制参数').on('click', async () => {
            values.node().select();
            try { await navigator.clipboard.writeText(values.property('value')); } catch (_) { /* selected for manual copy */ }
        });
        footer.append('button').text('恢复默认').on('click', () => {
            Object.assign(settings,{outer:33,inner:33,minimum:3,exponent:.7}); update(true);
        });
        const update = (redraw) => {
            controls.forEach(({spec,output,slider}) => {
                slider.property('value',settings[spec.key]); output.text(settings[spec.key] + spec.unit);
            });
            values.property('value', 'outer=' + settings.outer + '; inner=' + settings.inner + '; min=' + settings.minimum + 'px; exponent=' + settings.exponent);
            if (!redraw) return;
            try { window.localStorage?.setItem('ecocell.arcSettings',JSON.stringify(settings)); } catch (_) {}
            const charts = (window.__lineageCharts || []).filter(ch => ch.svg?.node()?.isConnected);
            if (charts.length) charts[0].broadcastGlobalRecompute();
        };
        update(false);
    }

    registerEventListeners() {
        document.addEventListener('pathSelected', (event) => {
            const selectedPathData = event.detail.selectedPath;
            const isMultiple = event.detail.isMultiple;
            const depthLimit = event.detail.depthLimit; // 选到哪就展示到哪
            
            if (!selectedPathData || selectedPathData.length === 0) return;
            // Summary selection controls which branches are available, but it is
            // not a path selection in the trajectory view. Connector highlighting
            // is driven only by interactions inside this view.
            this.activeConnectorKeys.clear();
            this.previewLocked = false;
            this.lockedPreviewKey = null;
            this.clearPreviewPath();
            // 合并：多次在 PathView 里点分支，会产生新的路径集合；需要把新的累加进来而不是覆盖
            const mergePaths = (oldArr, newArr) => {
                const map = new Map();
                (oldArr || []).forEach(p => { if (p && p.path_string) map.set(p.path_string, p); });
                (newArr || []).forEach(p => { if (p && p.path_string) map.set(p.path_string, p); });
                return Array.from(map.values());
            };
            if (this.branchLayout) {
                // 已有视图：只更新根节点 & nodePathMap，保留已展开分支
                const merged = mergePaths(this.currentPathsSubset, selectedPathData);
                this.updateAfterPathMerge(merged);
            } else {
                this.renderTreeExplorer(selectedPathData);
            }
        });

        document.addEventListener('treeNodeSelected', (event) => {
            const { chain, paths } = event.detail || {};
            if (!Array.isArray(chain) || chain.length === 0) return;
            this.renderIncrementalBranch(chain, paths || []);
        });
    }

    renderTreeExplorer(pathsData) {
    // 清除内容并重建（保留/恢复全局控制条）
        const hasControls = !this.container.select('.lv-global-controls').empty();
        this.container.selectAll('*').remove();
        if (!hasControls) {
            this.initializeGlobalControls();
        } else {
            // 重新创建控制条后面的内容容器
            this.initializeGlobalControls();
        }
        this.treeSessionId += 1;
        this.currentPathsSubset = pathsData;
        this.renderedForkKeys.clear();

        const zoomOuter = this.container.append('div')
            .attr('class','lineage-zoom-outer')
            .style('width','100%')
            .style('flex','1 1 0')
            .style('min-height','0')
            .style('overflow','hidden')
            .style('position','relative')
            .style('background','#fff')
            .style('cursor','grab');
        const zoomInner = zoomOuter.append('div')
            .attr('class','lineage-zoom-inner')
            .style('position','absolute')
            .style('top','0')
            .style('left','0')
            .style('transform-origin','0 0')
            .style('padding','8px');

        const chartsRow = zoomInner.append('div')
            .attr('class', 'charts-row')
            .style('display', 'flex')
            .style('gap', this.layoutConfig.colGap + 'px')
            .style('align-items', 'stretch')
            .style('flex-wrap', 'nowrap')
            .style('position', 'relative')
            .style('padding', '8px 8px 8px 8px');

    // 连接线 overlay：降低 z-index，并关闭空白区域事件（路径命中区域另设）
        const overlay = zoomOuter.append('svg')
            .attr('class', 'connector-layer')
            .style('position', 'absolute')
            .style('top', '0')
            .style('left', '0')
            .style('width', '100%')
            .style('height', '100%')
            .style('pointer-events', 'none')
            .style('z-index', '1');
        const overlayG = overlay.append('g');
        const defs = overlay.append('defs');
        defs.append('marker')
            .attr('id', 'lv-arrow')
            .attr('viewBox', '0 0 8 8')
            // Attach the shaft to the arrow base; drawConnector reserves its 9px length.
            .attr('refX', 0)
            .attr('refY', 4)
            .attr('markerWidth', 9)
            .attr('markerHeight', 9)
            .attr('markerUnits', 'userSpaceOnUse')
            .attr('orient', 'auto')
            .append('path')
            .attr('d', 'M 0 0 L 8 4 L 0 8 z')
            .attr('fill', this.connectorColors.base);
        defs.append('marker')
            .attr('id', 'lv-arrow-selected')
            .attr('viewBox', '0 0 8 8')
            .attr('refX', 0)
            .attr('refY', 4)
            .attr('markerWidth', 9)
            .attr('markerHeight', 9)
            .attr('markerUnits', 'userSpaceOnUse')
            .attr('orient', 'auto')
            .append('path')
            .attr('d', 'M 0 0 L 8 4 L 0 8 z')
            .attr('fill', this.connectorColors.selected);
        defs.append('marker')
            .attr('id', 'lv-arrow-preview')
            .attr('viewBox', '0 0 8 8')
            .attr('refX', 0)
            .attr('refY', 4)
            .attr('markerWidth', 9)
            .attr('markerHeight', 9)
            .attr('markerUnits', 'userSpaceOnUse')
            .attr('orient', 'auto')
            .append('path')
            .attr('d', 'M 0 0 L 8 4 L 0 8 z')
            .attr('fill', this.connectorColors.preview);

        this.branchLayout = {
            root: chartsRow,
            cols: new Map(),
            overlay,
            overlayG,
            zoomOuter,
            zoomInner
        };

        // 套索相关状态
        this.lassoData = {
            isDrawing: false,
            path: [],
            lassoGroup: null
        };

        let scale = 1;
        let translateX = 0, translateY = 0;
        let isPanning = false;
        let panStart = [0,0];

        // 保存状态供模式切换使用
        this.viewState = { scale, translateX, translateY, isPanning, panStart };

        // 初始化鼠标事件
        this.setupMouseEvents();

        window.addEventListener('resize', () => this.updateConnectors());

        if (!this.branchLayout.cols.has(0)) {
            const col0 = this.branchLayout.root.append('div')
                .attr('class', 'branch-col depth-0')
                .style('display', 'flex')
                .style('flex-direction', 'column')
                .style('gap', '16px')
                .style('align-items', 'center')
                .style('position', 'relative')
                .style('z-index', '2')
                .style('flex', `0 0 ${this.layoutConfig.columnWidth}px`)
                .style('min-width', this.layoutConfig.columnWidth + 'px');
            this.branchLayout.cols.set(0, col0);

            const startGroups = d3.group(pathsData, p => {
                const first = p.path_string.split(' -> ')[0];
                return pvExtractType(first.trim());
            });
            const sorted = Array.from(startGroups.entries()).sort((a,b)=> b[1].length - a[1].length);
            sorted.forEach(([type, groupPaths], idx) => {
                const specific = this.getSpecificCellsAtDepth(groupPaths, 0);
                const key = type;
                this.nodePathMap[key] = groupPaths.slice();
                const wrap = col0.append('div')
                    .attr('class', 'branch-chart')
                    .attr('data-main', idx === 0 ? '1' : '0')
                    .attr('data-cell', type)
                    .attr('data-key', key)
                    .attr('data-parent-key', '')
                    .attr('data-depth', '0')
                    .style('text-align','center')
                    .style('width', this.layoutConfig.chartWidth + 'px')
                    .style('margin','0 auto')
                    .style('padding', '8px 0 4px 0'); // 大幅减少内边距，让容器更紧凑
                wrap.append('div')
                    .attr('class','chart-title')
                    .style('margin-bottom','0px') // 减少标题与图表间距
                    .style('font-size','30px') // 增大字体
                    .style('font-weight','600')
                    .text(`${type}`);
                const id = `branch-root-${this.treeSessionId}-${idx}`;
                wrap.append('div').attr('id', id).classed('lc-host', true);
                new LineageChart(id, type, specific, 0, true);
                if (idx !== 0) this.renderedForkKeys.add(key);
            });
            this.reflowBranchLayout();
        }
    }

    // 已移除旧的 onTreeNodeClick 与单路径公共前缀比较逻辑

    getSpecificCellsAtDepth(paths, depth) {
        const cells = paths.map(p => {
            const parts = p.path_string.split(' -> ');
            return parts[depth] ? parts[depth].trim() : null;
        }).filter(Boolean);
        return [...new Set(cells)];
    }

    renderIncrementalBranch(chain, pathsAtNode) {
        if (!this.branchLayout) {
            // 若尚未初始化，直接调用多路径初始渲染（统一布局体系）
            this.renderTreeExplorer(this.currentPathsSubset || []);
        }

        for (let depth = 0; depth < chain.length; depth++) {
            if (!this.branchLayout.cols.has(depth)) {
                const col = this.branchLayout.root.append('div')
                    .attr('class', `branch-col depth-${depth}`)
                    .style('display', 'flex')
                    .style('flex-direction', 'column')
                    .style('gap', '8px')
                    .style('align-items', 'center')
                    .style('position', 'relative')
                    .style('z-index', '2')
                    .style('flex', `0 0 ${this.layoutConfig.columnWidth}px`)
                    .style('min-width', this.layoutConfig.columnWidth + 'px');
                this.branchLayout.cols.set(depth, col);
            }
        }

        // 使用“当前全量合集 ∪ 本次传入子集”的并集，避免只看最后一次点击的那部分
        const allBasePaths = (() => {
            const base = Array.isArray(this.currentPathsSubset) ? this.currentPathsSubset : [];
            if (Array.isArray(pathsAtNode) && pathsAtNode.length > 0) {
                const map = new Map();
                base.forEach(p => { if (p && p.path_string) map.set(p.path_string, p); });
                pathsAtNode.forEach(p => { if (p && p.path_string) map.set(p.path_string, p); });
                return Array.from(map.values());
            }
            return base;
        })();

    const prefixSubset = (prefixLen) => {
            const pref = chain.slice(0, prefixLen);
            return allBasePaths.filter(p => {
                const nodes = p.path_string.split(' -> ').map(s => pvExtractType(s.trim()));
                if (nodes.length < pref.length) return false;
                for (let i = 0; i < pref.length; i++) {
                    if (nodes[i] !== pref[i]) return false;
                }
                return true;
            });
        };

    const lastDepth = chain.length - 1;
        for (let i = 0; i <= lastDepth; i++) {
            const type = chain[i];
            const col = this.branchLayout.cols.get(i);
            const mainSel = col.select(`.branch-chart[data-main='1']`);
            const key = chain.slice(0, i + 1).join('->');
            const parentKey = i > 0 ? chain.slice(0, i).join('->') : null;

            if (mainSel.empty()) {
                const used = prefixSubset(i + 1);
                this.nodePathMap[key] = used.slice();
                const specific = this.getSpecificCellsAtDepth(used, i);
                const wrap = col.append('div')
                    .attr('class', 'branch-chart')
                    .attr('data-main', '1')
                    .attr('data-cell', type)
                    .attr('data-key', key)
                    .attr('data-parent-key', parentKey || '')
                    .attr('data-depth', String(i))
                    .style('text-align', 'center')
                    .style('width', this.layoutConfig.chartWidth + 'px')
                    .style('margin', '0 auto');
                wrap.append('div')
                    .attr('class', 'chart-title')
                    .style('margin-bottom', '0px') // 减少标题与图表间距
                    .style('font-size','30px') // 增大字体
                    .style('font-weight', '600')
                    .text(`${type}`);
                const id = `branch-main-${this.treeSessionId}-${i}`;
                wrap.append('div').attr('id', id).classed('lc-host', true);
                new LineageChart(id, type, specific, i, true);
                if (i === lastDepth) this.ensureLeafPanel(key, i, used);
                continue; // 主节点刚建完，本层不再建分叉
            }

            const mainType = mainSel.attr('data-cell');
            const mainParentKey = mainSel.attr('data-parent-key') || '';

            // 若主节点已存在且与当前链一致，则刷新该节点为“聚合后的 specificCells”
            if (mainType === type && mainParentKey === (parentKey || '')) {
                const used = prefixSubset(i + 1);
                this.nodePathMap[key] = used.slice();
                const specific = this.getSpecificCellsAtDepth(used, i);
                const hostSel = mainSel.select('.lc-host');
                if (!hostSel.empty()) {
                    const hostId = hostSel.attr('id');
                    // 清理预览与旧图
                    mainSel.selectAll('.lc-preview-host').remove();
                    hostSel.selectAll('*').remove();
                    new LineageChart(hostId, type, specific, i, true);
                }
                if (i === lastDepth) {
                    // 注释掉自动生成 NeighborDetails，只在套索选择时才生成
                    // this.ensureLeafPanel(key, i, used);
                }
                // 同层的分叉逻辑继续判断添加
            }
            if (mainType !== type || mainParentKey !== (parentKey || '')) {
                if (this.renderedForkKeys.has(key) || !col.selectAll(`.branch-chart[data-key='${key}']`).empty()) {
                } else {
                    const used = prefixSubset(i + 1);
                        this.nodePathMap[key] = used.slice();
                    const specific = this.getSpecificCellsAtDepth(used, i);
                    const wrap = col.append('div')
                        .attr('class', 'branch-chart')
                        .attr('data-main', '0')
                        .attr('data-cell', type)
                        .attr('data-key', key)
                        .attr('data-parent-key', parentKey)
                        .attr('data-depth', String(i))
                        .style('text-align', 'center')
                        .style('padding', '8px 0 4px 0') // 大幅减少内边距，让容器更紧凑
                        .style('width', this.layoutConfig.chartWidth + 'px')
                        .style('margin', '0 auto');
                    wrap.append('div')
                        .attr('class', 'chart-title')
                        .style('margin-bottom', '0px') // 减少标题与图表间距
                        .style('font-size','30px') // 增大字体
                        .style('font-weight','600')
                        .text(`${type}`);
                    const id = `branch-fork-${this.treeSessionId}-${i}-${Math.floor(Math.random()*1e6)}`;
                        wrap.append('div').attr('id', id).classed('lc-host', true);
                    new LineageChart(id, type, specific, i, true);
                    this.renderedForkKeys.add(key);
                    if (i === lastDepth) {
                        // 注释掉自动生成 NeighborDetails，只在套索选择时才生成
                        // this.ensureLeafPanel(key, i, used);
                    }
                }
            }
        }
    this.reflowBranchLayout();
    }

    async ensureLeafPanel(leafKey, depth, usedPaths) {
        if (!this.branchLayout) return;
        const types = leafKey.split('->').map(s => s.trim()).filter(Boolean);
        const basePaths = (Array.isArray(usedPaths) && usedPaths.length > 0) ? usedPaths : (this.currentPathsSubset || []);
        const prefixSubset = (prefLen) => {
            const pref = types.slice(0, prefLen);
            return basePaths.filter(p => {
                const nodes = p.path_string.split(' -> ').map(s => pvExtractType(s.trim()));
                if (nodes.length < pref.length) return false;
                for (let i = 0; i < pref.length; i++) if (nodes[i] !== pref[i]) return false;
                return true;
            });
        };
        const descriptors = types.map((t, i) => ({ label: t, specificCells: this.getSpecificCellsAtDepth(prefixSubset(i+1), i) }));
        const neighbors = await this.getAllNeighborCells(descriptors);
        // 注释掉自动生成事件，只在套索选择时才触发
        // const evt = new CustomEvent('showNeighborDetails', { detail: { pathCells: descriptors, neighborCells: neighbors } });
        // document.dispatchEvent(evt);

        try {
            const nodeSel = this.branchLayout.root.select(`.branch-chart[data-key='${leafKey}']`);
            if (!nodeSel.empty()) {
                nodeSel.attr('data-path-key', leafKey);
            }
        } catch(e) {}

    }

    updateConnectors() {
        if (!this.branchLayout) return;
        const row = this.branchLayout.root.node();
        const overlay = this.branchLayout.overlay;
        const g = this.branchLayout.overlayG;
        if (!overlay || !g) return;

        const zoomOuter = this.container.select('.lineage-zoom-outer').node();
        overlay
            .attr('width', zoomOuter ? zoomOuter.clientWidth : row.scrollWidth)
            .attr('height', zoomOuter ? zoomOuter.clientHeight : row.scrollHeight);
        g.selectAll('*').remove();

    const getRect = el => el.getBoundingClientRect();
    // 使用未发生 transform 的外层容器作为基准，避免平移/缩放被相互抵消
    const outer = this.container.select('.lineage-zoom-outer').node();
    const base = outer ? outer.getBoundingClientRect() : row.getBoundingClientRect();
        // Anchor to the actual glyph, not a wrapper containing labels/padding.
        const anchor = (el, right) => {
            const svg = el.querySelector('.lc-host .lineage-chart-svg') || el.querySelector('.lineage-chart-svg') || el;
            const r = getRect(svg);
            const circle = svg.querySelector('.base-circle, .lineage-selection-band');
            const center = circle ? getRect(circle) : r;
            return { x: (right ? r.right : r.left) - base.left, y: center.top - base.top + center.height / 2 };
        };
        const centerRight = el => anchor(el, true);
        const centerLeft = el => anchor(el, false);

        const cols = [...this.branchLayout.cols.keys()].sort((a,b)=>a-b);
        const allCols = cols.map(d => this.branchLayout.cols.get(d));
        const findParentNode = (parentKey, myDepthIdx) => {
            if (!parentKey) return null;
            // 从前一列往前找，直到找到匹配 key 的节点
            for (let j = myDepthIdx - 1; j >= 0; j--) {
                const col = allCols[j];
                if (!col) continue;
                const n = col.select(`.branch-chart[data-key='${parentKey}']`).node();
                if (n) return n;
            }
            return null;
        };
        const findNearestPrevMain = (myDepthIdx) => {
            for (let j = myDepthIdx - 1; j >= 0; j--) {
                const col = allCols[j];
                if (!col) continue;
                const pm = col.select(`.branch-chart[data-main='1']`).node();
                if (pm) return pm;
            }
            return null;
        };

        const edges = [];
        cols.forEach((d, idx) => {
            const col = this.branchLayout.cols.get(d);
            if (!col) return;
            col.selectAll('.branch-chart').each((_, i, nodes) => {
                const node = nodes[i];
                const pk = node.getAttribute('data-parent-key') || '';
                const parent = findParentNode(pk, idx) || findNearestPrevMain(idx);
                if (!parent) return;
                const src = centerRight(parent);
                const dst = centerLeft(node);
                const childKey = node.getAttribute('data-key');
                const parentKey = parent.getAttribute('data-key');
                edges.push({src,dst,childKey,parentKey});
            });
        });
        // Siblings share exactly one junction x. Sharp junctions avoid overlapping
        // independently rounded elbows that appear as offset/doubled branches.
        const groups = d3.group(edges, edge => edge.parentKey);
        groups.forEach(siblings => {
            const src = siblings[0].src;
            const junctionX = src.x + (Math.min(...siblings.map(e => e.dst.x)) - src.x) * .7;
            siblings.forEach(({src,dst,childKey,parentKey}) => {
                const pathSel = this.drawConnector(g, src, dst, junctionX);
                pathSel.attr('data-child-key', childKey || '')
                    .attr('data-parent-key', parentKey || '').attr('data-role','visible');
                g.append('path').attr('class','lv-connector-hit').attr('d',pathSel.attr('d'))
                    .attr('fill','none').attr('stroke','transparent').attr('stroke-width',14)
                    .style('cursor','pointer').style('pointer-events','stroke')
                    .attr('data-child-key', childKey || '').attr('data-parent-key',parentKey || '')
                    .attr('data-role','hit');
            });
        });

            this.updateConnectorSelection();

        g.selectAll('path.lv-connector, path.lv-connector-hit').on('.preview', null);
        g.selectAll('path.lv-connector-hit')
            .on('mouseover.preview', (event) => {
                if (this.previewLocked) return; // 锁定时不响应悬停预览切换
                const childKey = event.currentTarget.getAttribute('data-child-key');
                this.styleConnectorsForKeys(this.getConnectorPrefixKeys(childKey), 'preview');
                if (childKey) this.previewPathByChildKey(childKey);
            })
            .on('mouseout.preview', (event) => {
                const childKey = event.currentTarget.getAttribute('data-child-key');
                const prefixKeys = this.getConnectorPrefixKeys(childKey);
                // 若已锁定并且是锁定的路径，则保持高亮与预览
                if (this.previewLocked && this.lockedPreviewKey === childKey) {
                    this.styleConnectorsForKeys(prefixKeys, 'preview');
                    return;
                }
                // 恢复该条的默认样式
                this.styleConnectorsForKeys(prefixKeys);
                // 未锁定时才清理预览
                if (!this.previewLocked) this.clearPreviewPath();
            })
            .on('click.preview', (event) => {
                const childKey = event.currentTarget.getAttribute('data-child-key');
                if (!childKey) return;
                if (!this.previewLocked) {
                    // 锁定当前预览
                    this.previewLocked = true;
                    this.lockedPreviewKey = childKey;
                    this.previewPathByChildKey(childKey);
                    this.styleConnectorsForKeys(this.getConnectorPrefixKeys(childKey), 'preview');
                } else {
                    if (this.lockedPreviewKey === childKey) {
                        // 解锁
                        this.previewLocked = false;
                        this.lockedPreviewKey = null;
                        this.clearPreviewPath();
                        // 恢复样式
                        this.styleConnectorsForKeys(this.getConnectorPrefixKeys(childKey));
                    } else {
                        // 切换锁定到另一条
                        const prevKey = this.lockedPreviewKey;
                        this.lockedPreviewKey = childKey;
                        if (prevKey) {
                            this.styleConnectorsForKeys(this.getConnectorPrefixKeys(prevKey));
                        }
                        this.previewPathByChildKey(childKey);
                        this.styleConnectorsForKeys(this.getConnectorPrefixKeys(childKey), 'preview');
                    }
                }
            });

        // Redrawing the overlay must not drop the currently previewed route.
        const previewKey = this.previewLocked ? this.lockedPreviewKey : this.currentPreviewKey;
        if (previewKey) {
            this.styleConnectorsForKeys(this.getConnectorPrefixKeys(previewKey), 'preview');
            this.previewPathByChildKey(previewKey);
        }
    }

    reflowBranchLayout() {
        if (!this.branchLayout) return;
        const nodeInfos = new Map();
        this.branchLayout.root.selectAll('.branch-chart').each((_, i, nodes) => {
            const el = nodes[i];
            const key = el.getAttribute('data-key');
            const parentKey = el.getAttribute('data-parent-key') || '';
            const depth = +(el.getAttribute('data-depth') || 0);
            nodeInfos.set(key, { key, parentKey, depth, el, children: [], y: 0 });
        });
        nodeInfos.forEach(info => {
            if (info.parentKey && nodeInfos.has(info.parentKey)) {
                nodeInfos.get(info.parentKey).children.push(info);
            }
        });
        const roots = [];
        nodeInfos.forEach(info => {
            if (!info.parentKey || !nodeInfos.has(info.parentKey)) roots.push(info);
        });
        const virtualRoot = { key: '__root__', depth: -1, children: roots, y: 0 };
        const leaves = [];
        nodeInfos.forEach(info => { if (info.children.length === 0) leaves.push(info); });
        leaves.sort((a,b)=> (a.depth - b.depth) || 0);
        const leafGap = 350; // Compact rows leave more room to enlarge each glyph.
        let nextLeafIndex = 0;
        function assignY(node) {
            if (node.children.length === 0) {
                node.y = nextLeafIndex * leafGap;
                nextLeafIndex++;
            } else {
                node.children.forEach(assignY);
                // Align odd forks to the middle child; even forks to the middle pair.
                const ordered = node.children.map(c => c.y).sort((a,b) => a-b);
                const middle = Math.floor(ordered.length / 2);
                node.y = ordered.length % 2 ? ordered[middle] : (ordered[middle-1] + ordered[middle]) / 2;
            }
        }
        assignY(virtualRoot);
        const allNodeArray = Array.from(nodeInfos.values());
        allNodeArray.forEach(n => {
            // Layout positions are unscaled CSS coordinates.
            n.height = n.el.offsetHeight || 360;
            n.half = n.height / 2;
        });
        const paddingTop = 30; // 视觉留白
        let minTopCandidate = Infinity;
        allNodeArray.forEach(n => {
            const topIfPlaced = n.y - n.half; // 未加 offset 的 top
            if (topIfPlaced < minTopCandidate) minTopCandidate = topIfPlaced;
        });
        const offset = (minTopCandidate === Infinity ? 0 : -minTopCandidate) + paddingTop;
        let maxBottom = -Infinity;
        allNodeArray.forEach(n => {
            const bottomIfPlaced = n.y + n.half + offset;
            if (bottomIfPlaced > maxBottom) maxBottom = bottomIfPlaced;
        });
        const totalHeight = maxBottom + paddingTop; // 底部再加与顶部相同的留白
        const cols = [...this.branchLayout.cols.keys()].sort((a,b)=>a-b);
        cols.forEach(depth => {
            const col = this.branchLayout.cols.get(depth);
            if (!col) return;
            col.style('position','relative')
                .style('display','block')
                .style('min-width', this.layoutConfig.chartWidth + 'px')
                .style('height', totalHeight + 'px');
            const depthNodes = [];
            nodeInfos.forEach(n => { if (n.depth === depth) depthNodes.push(n); });
            depthNodes.forEach(n => {
                const sel = d3.select(n.el);
                sel.style('position','absolute')
                   .style('top', (n.y - n.half + offset) + 'px')
                   .style('left','0');
            });
        });
        requestAnimationFrame(()=>this.fitTree());
    }

    fitTree() {
        const b = this.branchLayout;
        if (!b) return;
        const width = b.zoomOuter.node().clientWidth, height = b.zoomOuter.node().clientHeight;
        const n = b.cols.size;
        const margin = 16;
        if (width <= 2*margin || height <= 2*margin) return;
        b.root.style('gap', `${this.layoutConfig.colGap}px`).style('width','max-content');
        // Measure the glyphs themselves, excluding empty column/wrapper padding.
        // Reset before measuring so repeated fits do not accumulate scale errors.
        b.zoomInner.style('transform', 'translate(0px,0px) scale(1)');
        const measure = () => {
            const origin = b.zoomInner.node().getBoundingClientRect();
            const rects = b.root.selectAll('.branch-chart .lc-host > svg').nodes()
                .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
            if (!rects.length) return null;
            const left = Math.min(...rects.map(r => r.left)) - origin.left;
            const top = Math.min(...rects.map(r => r.top)) - origin.top;
            return {left, top,
                width: Math.max(...rects.map(r => r.right)) - origin.left - left,
                height: Math.max(...rects.map(r => r.bottom)) - origin.top - top};
        };
        let bounds = measure();
        if (!bounds) return;
        // Keep glyphs round; distribute spare horizontal space between columns
        // instead of leaving broad margins on either side of a tall tree.
        const heightScale = Math.min(1, (height - 2*margin) / bounds.height);
        if (n > 1) {
            const extra = (width - 2*margin) / heightScale - bounds.width;
            const gap = this.layoutConfig.colGap + Math.max(0, extra) / (n - 1);
            b.root.style('gap', `${gap}px`);
            bounds = measure();
        }
        const scale = Math.min(1, (width - 2*margin) / bounds.width, (height - 2*margin) / bounds.height);
        if (!(scale > 0)) return;
        const translateX = (width - bounds.width * scale) / 2 - bounds.left * scale;
        const translateY = (height - bounds.height * scale) / 2 - bounds.top * scale;
        this.viewState = {scale, translateX, translateY};
        b.zoomInner.style('transform', `translate(${translateX}px,${translateY}px) scale(${scale})`);
        (window.__lineageCharts || []).forEach(ch => ch.applyGlobalScaling());
        this.updateConnectors();
    }

    drawConnector(g, src, dst, junctionX = src.x + (dst.x - src.x) * .7) {
        // The 9px marker extends from this endpoint to dst. Keeping the shaft
        // behind the arrowhead prevents thick strokes protruding through its tip.
        const shaftEndX = dst.x - 9;
        const controlX = (src.x + shaftEndX) / 2;
        const pathData = Math.abs(dst.y - src.y) < .01
            ? `M${src.x},${src.y} H${shaftEndX}`
            : `M${src.x},${src.y} C${controlX},${src.y} ${controlX},${dst.y} ${shaftEndX},${dst.y}`;

        return g.append('path')
            .attr('class', 'lv-connector')
            .attr('d', pathData)
            .attr('fill', 'none')
            .attr('stroke', this.connectorColors.base)
            .attr('stroke-width', 2.8)
            .attr('marker-end', 'url(#lv-arrow)')
            .attr('stroke-linecap', 'butt')
            .attr('stroke-linejoin', 'round')
            .style('cursor','pointer')
            .style('pointer-events','stroke');
    }

    updateConnectorSelection() {
        if (!this.branchLayout) return;
        this.branchLayout.overlayG.selectAll('path.lv-connector').each((_, i, nodes) => {
            const path = d3.select(nodes[i]);
            const childKey = path.attr('data-child-key') || '';
            const selected = this.activeConnectorKeys.has(childKey);
            path.attr('stroke', selected ? this.connectorColors.selected : this.connectorColors.base)
                .attr('stroke-width', selected ? 3.6 : 2.8)
                .attr('marker-end', selected ? 'url(#lv-arrow-selected)' : 'url(#lv-arrow)');
        });
    }

    styleConnectorsForKey(childKey, mode = 'base') {
        this.styleConnectorsForKeys(childKey ? [childKey] : [], mode);
    }

    styleConnectorsForKeys(childKeys, mode = 'base') {
        if (!this.branchLayout) return;
        const keys = new Set(childKeys || []);
        const preview = mode === 'preview';
        this.branchLayout.overlayG.selectAll('path.lv-connector')
            .each((_, i, nodes) => {
                const path = d3.select(nodes[i]);
                const key = path.attr('data-child-key') || '';
                if (!keys.has(key)) return;
                const selected = this.activeConnectorKeys.has(key);
                const inPreview = preview && keys.has(key);
                const stroke = selected
                    ? this.connectorColors.selected
                    : (inPreview ? this.connectorColors.preview : this.connectorColors.base);
                const width = selected ? 3.6 : (inPreview ? 3.2 : 2.8);
                const marker = selected
                    ? 'url(#lv-arrow-selected)'
                    : (inPreview ? 'url(#lv-arrow-preview)' : 'url(#lv-arrow)');
                path.attr('stroke', stroke)
                    .attr('stroke-width', width)
                    .attr('marker-end', marker);
            });
    }

    getConnectorPrefixKeys(childKey) {
        const parts = String(childKey || '').split('->').filter(Boolean);
        const keys = [];
        for (let i = 1; i < parts.length; i++) {
            keys.push(parts.slice(0, i + 1).join('->'));
        }
        return keys;
    }

    previewPathByChildKey(childKey) {
        if (!this.branchLayout) return;
        if (this.currentPreviewKey === childKey) return; // 已是当前预览
        this.clearPreviewPath();
        const chain = childKey.split('->').filter(Boolean);
        if (chain.length === 0) return;
        const subsetPaths = this.nodePathMap[childKey];
        if (!Array.isArray(subsetPaths) || subsetPaths.length === 0) return;
        this.currentPreviewKey = childKey;
        for (let depth = 0; depth < chain.length; depth++) {
            const prefixKey = chain.slice(0, depth + 1).join('->');
            const nodeSel = this.branchLayout.root.select(`.branch-chart[data-key='${prefixKey}']`);
            if (nodeSel.empty()) continue;
            nodeSel.selectAll('.lc-host').style('display','none');
            const prefixSubset = subsetPaths.filter(p => {
                const nodes = p.path_string.split(' -> ').map(s => pvExtractType(s.trim()));
                if (nodes.length < depth + 1) return false;
                for (let i=0;i<=depth;i++) if (nodes[i] !== chain[i]) return false;
                return true;
            });
            const specificCells = this.getSpecificCellsAtDepth(prefixSubset, depth);
            const previewId = `preview-${prefixKey.replace(/[^a-zA-Z0-9]/g,'_')}`;
            nodeSel.selectAll(`.lc-preview-host#${previewId}`).remove();
            const host = nodeSel.append('div')
                .attr('class','lc-preview-host path-preview-ring')
                .attr('id', previewId)
                .style('position','relative')
                .style('z-index','3');
            new LineageChart(previewId, chain[depth], specificCells, depth, true);
        }
    }

    clearPreviewPath() {
        if (!this.branchLayout) return;
        if (!this.currentPreviewKey) return;
        this.branchLayout.root.selectAll('.lc-preview-host').remove();
        this.branchLayout.root.selectAll('.lc-host').style('display', null);
        this.currentPreviewKey = null;
    }

    clearLineageView() {
        // 1) 清空本容器与本实例状态
        this.container.selectAll('*').remove();
        this.branchLayout = null;
        this.renderedForkKeys.clear();
        this.currentPathsSubset = [];
        this.nodePathMap = {};
        this.activeConnectorKeys = new Set();
        this.currentPreviewKey = null;
        this.previewLocked = false;
        this.lockedPreviewKey = null;
        // 重置套索状态
        this.clearLassoPath();
        this.mouseMode = 'pan'; // 重置为拖拽模式
        d3.selectAll('.path-container').remove();

    // 2) 通知右侧面板清空（保留其容器与监听）
    try { document.dispatchEvent(new CustomEvent('clearNeighborDetails')); } catch (_) {}

        // 3) 重置全局变量/注册表/最大值（彻底清空）
        try { window.__lineageCharts = []; } catch (_) {}
        try { window.__neighborCellGlobalMax = {}; } catch (_) {}
        try { window.__overallCommCharts = []; } catch (_) {}
        try { window.__overallCommGlobalMaxByMode = {}; } catch (_) {}
    try { window.__overallCommGlobalRangeByMode = {}; } catch (_) {}
    try { window.__lineageGlobalRangeByMode = {}; } catch (_) {}
        // 指标模式恢复默认
        try { window.lineageMetricMode = '总强度'; } catch (_) {}
        try { window.__overallCommCurrentMode = '总强度'; } catch (_) {}
        // 触发一次模式变化，便于其他监听者同步复位（若存在）
        try { document.dispatchEvent(new CustomEvent('lineageMetricModeChanged', { detail: { mode: '总强度' } })); } catch (_) {}
        this.initializeGlobalControls();
    }

    async getAllNeighborCells(pathCellsOrDescriptors) {
        const allNeighborTypes = new Set();

        for (const item of pathCellsOrDescriptors) {
            const specificCells = typeof item === 'string' ? [item] : (item.specificCells || []);
            for (const cellName of specificCells) {
                try {
                    const totalPath = `./js/components/pathSelection/Every_cell_info_withKJL4/${cellName}/${cellName}_total.csv`;
                    const totalData = await d3.csv(totalPath, d3.autoType);
                    totalData.forEach(d => {
                        if (d.邻居细胞 && !String(d.邻居细胞).endsWith('Target')) {
                            allNeighborTypes.add(d.邻居细胞);
                        }
                    });
                } catch (error) {
                    console.warn(`无法加载${cellName}的数据:`, error);
                }
            }
        }

        const neighborsWithIntensity = [];
        for (const neighborType of allNeighborTypes) {
            let totalIntensity = 0;
            for (const item of pathCellsOrDescriptors) {
                const specificCells = typeof item === 'string' ? [item] : (item.specificCells || []);
                for (const cellName of specificCells) {
                    try {
                        const totalPath = `./js/components/pathSelection/Every_cell_info_withKJL4/${cellName}/${cellName}_total.csv`;
                        const totalData = await d3.csv(totalPath, d3.autoType);
                        const neighborData = totalData.find(d => d.邻居细胞 === neighborType);
                        if (neighborData) {
                            totalIntensity += neighborData.通讯总强度 || 0;
                        }
                    } catch (error) {
                        console.warn(`计算${neighborType}强度时出错:`, error);
                    }
                }
            }
            neighborsWithIntensity.push({ type: neighborType, totalIntensity });
        }

        return neighborsWithIntensity
            .sort((a, b) => b.totalIntensity - a.totalIntensity)
            .map(d => d.type);
    }

    // 设置鼠标事件
    setupMouseEvents() {
        if (!this.branchLayout) return;
        
        const { zoomOuter, zoomInner } = this.branchLayout;
        
        // 滚轮缩放事件（两种模式都支持）
        zoomOuter.on('wheel.zoom', (event) => {
            event.preventDefault();
            if (event.shiftKey) {
                this.viewState.translateX -= event.deltaY; // shift + 滚轮做水平平移
            } else {
                const mouseX = event.offsetX;
                const mouseY = event.offsetY;
                const prevScale = this.viewState.scale;
                const delta = -event.deltaY * 0.0003;
                this.viewState.scale = Math.min(3, Math.max(0.3, this.viewState.scale + delta));
                const k = this.viewState.scale / prevScale;
                this.viewState.translateX = mouseX - k * (mouseX - this.viewState.translateX);
                this.viewState.translateY = mouseY - k * (mouseY - this.viewState.translateY);
            }
            zoomInner.style('transform', `translate(${this.viewState.translateX}px, ${this.viewState.translateY}px) scale(${this.viewState.scale})`);
            (window.__lineageCharts || []).forEach(ch => ch.applyGlobalScaling());
            this.updateConnectors();
        });

        // 双击重置（两种模式都支持）
        zoomOuter.on('dblclick.reset', () => {
            this.viewState.scale = 1;
            this.viewState.translateX = 0;
            this.viewState.translateY = 0;
            zoomInner.style('transform', `translate(0px, 0px) scale(1)`);
            this.updateConnectors();
        });

        this.updateMouseMode();
    }

    // 更新鼠标模式
    updateMouseMode() {
        if (!this.branchLayout) return;
        
        const { zoomOuter, overlay } = this.branchLayout;
        
        // 清除之前的事件监听器
        zoomOuter.on('mousedown.mode', null);
        d3.select(window).on('mousemove.mode', null).on('mouseup.mode', null);
        
        // 清除套索路径
        this.clearLassoPath();

        if (this.mouseMode === 'pan') {
            this.setupPanMode();
        } else if (this.mouseMode === 'lasso') {
            this.setupLassoMode();
        }
    }

    // 设置拖拽模式
    setupPanMode() {
        const { zoomOuter, zoomInner } = this.branchLayout;
        
        zoomOuter.style('cursor', 'grab');
        
        zoomOuter.on('mousedown.mode', (event) => {
            if (event.button !== 0) return;
            this.viewState.isPanning = true;
            this.viewState.panStart = [event.clientX - this.viewState.translateX, event.clientY - this.viewState.translateY];
            zoomOuter.style('cursor', 'grabbing');
            event.preventDefault();
        });
        
        d3.select(window).on('mousemove.mode', (event) => {
            if (!this.viewState.isPanning) return;
            this.viewState.translateX = event.clientX - this.viewState.panStart[0];
            this.viewState.translateY = event.clientY - this.viewState.panStart[1];
            zoomInner.style('transform', `translate(${this.viewState.translateX}px, ${this.viewState.translateY}px) scale(${this.viewState.scale})`);
            this.updateConnectors();
        }).on('mouseup.mode', () => {
            if (this.viewState.isPanning) {
                this.viewState.isPanning = false;
                zoomOuter.style('cursor', 'grab');
            }
        });
    }

    // 设置套索模式
    setupLassoMode() {
        const { zoomOuter, overlay, overlayG } = this.branchLayout;
        
        zoomOuter.style('cursor', 'crosshair');
        
        zoomOuter.on('mousedown.mode', (event) => {
            if (event.button !== 0) return;
            
            const rect = zoomOuter.node().getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            
            this.lassoData.isDrawing = true;
            this.lassoData.path = [[x, y]];
            
            // 创建套索路径
            if (!this.lassoData.lassoGroup) {
                this.lassoData.lassoGroup = overlayG.append('g').attr('class', 'lasso-group');
            }
            
            this.lassoData.lassoGroup.selectAll('*').remove();
            this.lassoData.lassoGroup.append('path')
                .attr('class', 'lasso-path')
                .style('fill', 'rgba(0, 100, 255, 0.1)')
                .style('stroke', '#0066ff')
                .style('stroke-width', '2px')
                .style('stroke-dasharray', '5,5')
                .style('pointer-events', 'none');
            
            event.preventDefault();
        });
        
        d3.select(window).on('mousemove.mode', (event) => {
            if (!this.lassoData.isDrawing) return;
            
            const rect = zoomOuter.node().getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            
            this.lassoData.path.push([x, y]);
            this.updateLassoPath();
        }).on('mouseup.mode', () => {
            if (this.lassoData.isDrawing) {
                this.lassoData.isDrawing = false;
                this.finalizeLasso();
            }
        });
    }

    // 更新套索路径显示
    updateLassoPath() {
        if (!this.lassoData.lassoGroup || this.lassoData.path.length < 2) return;
        
        const line = d3.line()
            .x(d => d[0])
            .y(d => d[1])
            .curve(d3.curveLinear);
        
        // 闭合路径
        const closedPath = [...this.lassoData.path, this.lassoData.path[0]];
        
        this.lassoData.lassoGroup.select('.lasso-path')
            .attr('d', line(closedPath));
    }

    // 完成套索选择
    finalizeLasso() {
        const selectedNodes = this.getNodesInLasso();
        
        if (selectedNodes.length > 0) {
            this.handleLassoSelection(selectedNodes);
        }
        
        // 清除套索路径
        setTimeout(() => this.clearLassoPath(), 500);
    }

    // 获取套索内的节点
    getNodesInLasso() {
        if (!this.lassoData.path || this.lassoData.path.length < 3) return [];
        
        const selectedNodes = [];
        const { zoomOuter, zoomInner } = this.branchLayout;
        
        // 保存对 LineageVis 实例的引用
        const self = this;
        
        // 获取所有 LineageChart 节点
        zoomInner.selectAll('.branch-chart').each(function() {
            const chartElement = d3.select(this);
            const glyph = this.querySelector('.base-circle, .lineage-selection-band') || this;
            const rect = glyph.getBoundingClientRect();
            const outerRect = zoomOuter.node().getBoundingClientRect();
            
            // 计算节点在 zoomOuter 坐标系中的中心点
            const centerX = rect.left + rect.width / 2 - outerRect.left;
            const centerY = rect.top + rect.height / 2 - outerRect.top;
            
            // 检查点是否在套索内 - 使用 self 而不是 this
            if (self.pointInPolygon([centerX, centerY], self.lassoData.path)) {
                const cellType = chartElement.attr('data-cell');
                const key = chartElement.attr('data-key');
                const depth = +chartElement.attr('data-depth') || 0;
                
                if (cellType && key) {
                    selectedNodes.push({
                        cellType,
                        key,
                        depth,
                        element: this, // 这里的 this 是 DOM 元素，这是正确的
                        paths: self.nodePathMap[key] || []
                    });
                }
            }
        });
        
        return selectedNodes;
    }

    // 点在多边形内判断（射线法）
    pointInPolygon(point, polygon) {
        const [x, y] = point;
        let inside = false;
        
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [xi, yi] = polygon[i];
            const [xj, yj] = polygon[j];
            
            if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
                inside = !inside;
            }
        }
        
        return inside;
    }

    // 处理套索选择结果
    async handleLassoSelection(selectedNodes) {
        selectedNodes = selectedNodes.slice().sort((a,b) => a.depth-b.depth || a.key.localeCompare(b.key));
        const tips = selectedNodes.filter(node => !selectedNodes.some(other => other !== node && other.key.startsWith(node.key + '->')));
        if (tips.length > 1) {
            for (const tip of tips) await this.handleLassoSelection(selectedNodes.filter(node => node === tip || tip.key.startsWith(node.key + '->')));
            return;
        }
        
        // 收集所有选中节点的路径和描述符
        const allSelectedPaths = [];
        const pathDescriptors = [];
        
        selectedNodes.forEach(node => {
            if (node.paths && node.paths.length > 0) {
                allSelectedPaths.push(...node.paths);
            }
            
            // 根据节点类型和深度获取具体细胞
            const specificCells = this.getSpecificCellsForNode(node);
            
            if (specificCells.length > 0) {
                // 创建描述符格式，与原有的 ensureLeafPanel 保持一致
                pathDescriptors.push({
                    label: node.cellType,
                    nodeKey: node.key,
                    specificCells: specificCells
                });
            }
        });
        
        if (pathDescriptors.length === 0) {
            console.warn('No specific cells found for selected nodes');
            return;
        }
        
        console.log('Selected path descriptors:', pathDescriptors);
        
        // 获取邻居细胞并生成 OverallCommChart
        try {
            const neighborCells = await this.getAllNeighborCells(pathDescriptors);
            
            console.log('Generated neighbor cells:', neighborCells);
            
            // 触发右侧面板显示
            document.dispatchEvent(new CustomEvent('showNeighborDetails', {
                detail: {
                    pathCells: pathDescriptors,
                    neighborCells: neighborCells,
                    title: `Lasso Selection (${selectedNodes.length} nodes)`,
                    lassoSelection: true  // 标记这是套索选择
                }
            }));
            
            console.log('showNeighborDetails event dispatched with detail:', {
                pathCells: pathDescriptors,
                neighborCells: neighborCells,
                title: `Lasso Selection (${selectedNodes.length} nodes)`
            });
            
        } catch (error) {
            console.error('Error processing lasso selection:', error);
        }
    }

    // 根据节点获取具体细胞列表
    getSpecificCellsForNode(node) {
        console.log('Getting specific cells for node:', node);
        
        if (node.paths && node.paths.length > 0) {
            // 从路径中提取该深度的具体细胞
            const cells = this.getSpecificCellsAtDepth(node.paths, node.depth);
            console.log(`From paths at depth ${node.depth}:`, cells);
            return cells;
        }
        
        // 如果没有路径信息，尝试从节点映射中获取
        if (this.nodePathMap[node.key]) {
            const cells = this.getSpecificCellsAtDepth(this.nodePathMap[node.key], node.depth);
            console.log(`From nodePathMap[${node.key}] at depth ${node.depth}:`, cells);
            return cells;
        }
        
        console.log('No specific cells found for node:', node);
        return [];
    }

    // 清除套索路径
    clearLassoPath() {
        if (!this.lassoData) return;
        if (this.lassoData.lassoGroup) {
            this.lassoData.lassoGroup.remove();
            this.lassoData.lassoGroup = null;
        }
        this.lassoData.path = [];
        this.lassoData.isDrawing = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // 创建全局实例以便在控制台中访问
    window.lineageVis = new LineageVis('#lineageVisContainer');
});
