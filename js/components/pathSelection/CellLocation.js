export class CellLocation {
    constructor(options = {}) {
        this.annotationPath = options.annotationPath || './js/components/KJ/cell_annotation_all.csv';
        this.embeddingPath = options.embeddingPath || './js/components/KJ/cell_embedding_info.csv';
        this.embeddingLevel = options.embeddingLevel || 4;
        this.cache = {
            loaded: false,
            merged: [],
            byLevel: new Map()
        };
        this.colors = options.colors ||  {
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
    }

    async load() {
        if (this.cache.loaded) return;
        // All glyphs and the channel view share the same in-flight data load.
        this.loading ??= this.loadCoordinates().finally(() => { this.loading = null; });
        return this.loading;
    }

    async loadCoordinates() {
        const [annotation, embedding] = await Promise.all([
            d3.csv(this.annotationPath, d3.autoType),
            d3.csv(this.embeddingPath, d3.autoType)
        ]);
        const annoByIndex = new Map(annotation.map(d => [d.cell_index, d]));
        const merged = [];
        for (const e of embedding) {
            const a = annoByIndex.get(e.cell_index) || {};
            const timeInt = a.time != null ? parseInt(a.time) : null;
            const yAbs = a.y != null ? Math.abs(+a.y) : null;
            const ann = a.annotation;
            const embIdx = e.embedding_index;
            const annoTimeEmb = (ann != null && timeInt != null && embIdx != null)
                ? `${ann}_${timeInt}_${embIdx}`
                : null;
            merged.push({
                cell_index: e.cell_index,
                embedding_level: e.embedding_level,
                embedding_index: e.embedding_index,
                annotation: ann,
                x: a.x,
                y: yAbs,
                time: timeInt,
                annotation_time_embedding: annoTimeEmb
            });
        }
        this.cache.merged = merged;
        this.cache.loaded = true;
    }

    getLevelData(level) {
        const lvl = level ?? this.embeddingLevel;
        if (this.cache.byLevel.has(lvl)) return this.cache.byLevel.get(lvl);
        const data = this.cache.merged.filter(d => d.embedding_level === lvl && d.x != null && d.y != null);
        this.cache.byLevel.set(lvl, data);
        return data;
    }

    async getNeighborhood(specificNames) {
        await this.load();
        const names = new Set(specificNames);
        const targets = new Set();
        const neighbors = new Map();
        for (const name of names) {
            const group = this.getGroupNeighborhood(name);
            for (const cell of group.targets) targets.add(cell.cell_index);
            for (const cell of group.neighbors) neighbors.set(cell.cell_index, cell);
        }
        // A focal cell in one group can also be a neighbor of another group.
        for (const id of targets) neighbors.delete(id);
        const counts = new Map();
        for (const cell of neighbors.values()) {
            counts.set(cell.annotation, (counts.get(cell.annotation) || 0) + 1);
        }
        return {
            neighbors,
            targetCount: targets.size,
            totalCount: targets.size + neighbors.size,
            rows: Array.from(counts, ([cell_type, cell_num]) => ({ cell_type, cell_num }))
                .sort((a, b) => a.cell_type.localeCompare(b.cell_type))
        };
    }

    getGroupNeighborhood(name) {
        // Match pythonthings/all2.py before taking the union across groups.
        const radius = 10;
        const cells = this.getLevelData();
        this.groups ??= d3.group(cells, d => d.annotation_time_embedding);
        this.neighborhoods ??= new Map();
        if (this.neighborhoods.has(name)) return this.neighborhoods.get(name);
        const targets = this.groups.get(name);
        if (!targets?.length) throw new Error(`Unknown cell population: ${name}`);
        this.tree ??= d3.quadtree(cells, d => d.x, d => d.y);
        const nearby = new Set();
        for (const center of targets) {
            this.tree.visit((node, x0, y0, x1, y1) => {
                if (x0 > center.x + radius || x1 < center.x - radius ||
                    y0 > center.y + radius || y1 < center.y - radius) return true;
                if (!node.length) {
                    // A leaf may hold several distinct cells at identical coordinates.
                    for (let leaf = node; leaf; leaf = leaf.next) {
                        const cell = leaf.data;
                        if (cell.time !== center.time || cell.embedding_index === center.embedding_index) continue;
                        const distance2 = (cell.x - center.x) ** 2 + (cell.y - center.y) ** 2;
                        if (distance2 <= radius ** 2) nearby.add(cell);
                    }
                }
                return false;
            });
        }
        const group = { targets, neighbors: nearby };
        this.neighborhoods.set(name, group);
        return group;
    }

    /**
     * 渲染中心位置散点图
     * @param {d3.Selection} groupSel 需要渲染到的分组（已处于中心并带有裁剪）
     * @param {string[]} specificNames 具体细胞名数组，如 ["Liver_1_118", "Liver_1_122"]
     * @param {{size?:number, embeddingLevel?:number, baseType?:string}} opts 
     */
    async renderInto(groupSel, specificNames, opts = {}) {
        try {
            await this.load();
            const level = opts.embeddingLevel ?? this.embeddingLevel;
            const levelData = this.getLevelData(level);
            const size = opts.size ?? 80;
            const baseType = opts.baseType; // 可用于统一颜色
            const backgroundPointRadius = size / 140;

            // 目标集合
            const targetSet = new Set((specificNames || []).filter(Boolean));

            const otherCells = levelData.filter(d => !targetSet.has(d.annotation_time_embedding));
            const targetCells = levelData.filter(d => targetSet.has(d.annotation_time_embedding));

            // 比例尺（填满 size x size）
            const xExtent = d3.extent(levelData, d => d.x);
            const yExtent = d3.extent(levelData, d => d.y);
            const xScale = d3.scaleLinear().domain(xExtent).range([-size/2, size/2]);
            const yScale = d3.scaleLinear().domain(yExtent).range([size/2, -size/2]);

            // 容器
            const g = groupSel.append('g')
                .attr('class', 'cell-location-mini')
                .attr('opacity', 0);

            // Use an opaque neutral fill so overlapping samples cannot create
            // resolution-dependent dark bands in the miniature silhouette.
            g.selectAll('.other-cell')
                .data(otherCells)
                .enter()
                .append('circle')
                .attr('class', 'other-cell')
                .attr('cx', d => xScale(d.x))
                .attr('cy', d => yScale(d.y))
                .attr('r', backgroundPointRadius)
                .attr('fill', '#e8e8e8')
                .attr('fill-opacity', 1)
                .attr('stroke', 'none');

            // 目标细胞（按类型上色）
            g.selectAll('.target-cell')
                .data(targetCells)
                .enter()
                .append('circle')
                .attr('class', 'target-cell')
                .attr('cx', d => xScale(d.x))
                .attr('cy', d => yScale(d.y))
                .attr('r', 1.4)
                .attr('fill', d => {
                    const key = baseType || (d.annotation ? d.annotation.split('_')[0] : null);
                    return this.colors[key] || 'steelblue';
                })
                .attr('fill-opacity', 0.85)
                .attr('stroke', 'none');

            // 淡入
            g.transition().duration(200).attr('opacity', 1);
        } catch (err) {
            console.warn('CellLocation render failed:', err);
            // 降级：显示占位文本
            groupSel.append('text')
                .attr('text-anchor', 'middle')
                .attr('dy', '0.3em')
                .text('无图片')
                .style('font-size', '10px')
                .style('fill', '#999');
        }
    }

    /**
     * 在已有中心图上覆盖高亮某个邻居类型（按 annotation 基类型匹配）。
     * @param {d3.Selection} groupSel 与 renderInto 使用的相同中心分组（含裁剪）。
     * @param {string|null} neighborType 邻居类型名，如 'Heart'；为 null 时清除高亮。
     * @param {{embeddingLevel?:number,size?:number}} opts 可选。
     */
    async setNeighborHighlight(groupSel, neighborType, opts = {}) {
        try {
            await this.load();
            // 先移除旧的覆盖层
            groupSel.selectAll('.neighbor-highlight-layer').remove();
            if (!neighborType) return;

            const level = opts.embeddingLevel ?? this.embeddingLevel;
            const levelData = this.getLevelData(level);
            const size = opts.size ?? 80;

            const data = levelData.filter(d => d.annotation === neighborType &&
                (!opts.neighbors || opts.neighbors.has(d.cell_index)));
            if (data.length === 0) return;

            const xExtent = d3.extent(levelData, d => d.x);
            const yExtent = d3.extent(levelData, d => d.y);
            const xScale = d3.scaleLinear().domain(xExtent).range([-size/2, size/2]);
            const yScale = d3.scaleLinear().domain(yExtent).range([size/2, -size/2]);

            const layer = groupSel.append('g')
                .attr('class', 'neighbor-highlight-layer')
                .attr('opacity', 0);

            layer.selectAll('circle')
                .data(data)
                .enter()
                .append('circle')
                .attr('cx', d => xScale(d.x))
                .attr('cy', d => yScale(d.y))
                .attr('r', 1.2)
                .attr('fill', this.colors[neighborType] || 'crimson')
                .attr('fill-opacity', 0.9)
                .attr('stroke', 'none');

            layer.transition().duration(120).attr('opacity', 1);
        } catch (err) {
            // 忽略高亮失败
        }
    }

    clearNeighborHighlight(groupSel) {
        groupSel.selectAll('.neighbor-highlight-layer').remove();
    }
}

export const cellLocation = new CellLocation();
