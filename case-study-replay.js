// Reproducible entry for manuscript section 6.2. Uses the current application
// components and CSV data; no manuscript values are injected into the charts.
const neighbors = ['Brain','Neural crest','Cavity','AGM','Heart','Mesenchyme','Connective tissue','Dermomyotome','Sclerotome','Notochord','Branchial arch','Liver'];
const type = id => id.replace(/_\d+_\d+$/, '');
const descriptors = path => path.path_string.split(' -> ').map(id => ({label:type(id),specificCells:[id]}));
window.addEventListener('load', async () => {
  const rows = await d3.csv('./js/components/pathSelection/Path/paths_summary_KJ_L4.csv');
  const paths = [9,14,12,32].map(id=>rows.find(p=>+p.path_id===id));
  const bar = document.createElement('div');
  bar.style.cssText='padding:8px 18px;background:#edf3f7;display:flex;flex-wrap:wrap;gap:12px;align-items:center;font:14px Arial';
  bar.classList.add('case-replay-controls');
  bar.style.marginTop='64px';
  bar.textContent='Case study · E9.5 · '; document.querySelector('.main-container').after(bar);
  const status=document.createElement('span'); status.style.marginLeft='auto';
  function button(label, fn){
    const b=document.createElement('button');b.textContent=label;b.style.cssText='padding:6px 12px;cursor:pointer';
    b.onclick=async()=>{
      const buttons=[...bar.querySelectorAll('button')];buttons.forEach(el=>el.disabled=true);
      status.textContent='Loading…';
      try {await fn();status.textContent='Ready';}
      catch(error){console.error(error);status.textContent='加载失败，请重试';}
      finally {buttons.forEach(el=>el.disabled=false);}
    };bar.append(b);
  }
  const liveCharts=()=> (window.__lineageCharts || []).filter(ch=>ch.svg?.node()?.isConnected);
  const closeGlyphCapture=()=>document.querySelector('.case-glyph-capture')?.remove();
  async function showTree(selected, rootOnly=false, visibleBranches=null){
    closeGlyphCapture();
    window.lineageVis.clearLineageView();
    document.dispatchEvent(new CustomEvent('pathSelected',{detail:{selectedPath:selected,isMultiple:true}}));
    if(!rootOnly) {
      const branches=visibleBranches || selected.map(p=>({chain:descriptors(p).map(d=>d.label),paths:[p]}));
      for(const branch of branches) document.dispatchEvent(new CustomEvent('treeNodeSelected',{detail:branch}));
    }
    const charts=liveCharts();
    let timer;
    try {
      await Promise.race([
        Promise.all(charts.map(ch=>ch.dataLoaded)),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Glyph loading timed out')),30000);})
      ]);
    } finally {clearTimeout(timer);}
    if(!charts.length || charts.some(ch=>!ch.data?.length)) throw new Error('Glyph data is unavailable');
    await new Promise(resolve=>requestAnimationFrame(resolve));
    window.lineageVis.fitTree();
  }
  async function showSubset(path){
    // This is a real single-trajectory selection, not a static capture of the
    // merged root. Keep the chart's own arc hover and channel drill-down handlers.
    await showTree([path]);
    document.querySelector('#lineageVisContainer').scrollIntoView({block:'center',inline:'center'});
  }
  async function showNCSummary(){
    // Reproduce selecting the NC -> NC branch and the terminal Brain in
    // NC -> Brain -> Brain within the NC-to-Brain trajectory summary.
    // The merged root contains NC_1_14, NC_1_15, NC_1_17 and NC_1_7 once each.
    const brainPaths=rows.filter(p=>type(p.start_node)==='Neural crest' && type(p.end_node)==='Brain');
    const branches=[['Neural crest','Neural crest'],['Neural crest','Brain','Brain']].map(chain=>({
      chain,
      paths:brainPaths.filter(p=>{
        const labels=descriptors(p).map(d=>d.label);
        return chain.every((label,i)=>labels[i]===label);
      })
    }));
    if(branches.some(branch=>!branch.paths.length)) throw new Error('NC summary trajectories are unavailable');
    const selected=[...new Map(branches.flatMap(branch=>branch.paths).map(p=>[p.path_id,p])).values()];
    await showTree(selected,false,branches);
    document.querySelector('#lineageVisContainer').scrollIntoView({block:'center',inline:'start'});
  }
  let captureSerial=0;
  function cloneGlyph(source){
    // Copy the rendered geometry, including the shared angular slots and gaps.
    // Rescaling/rebuilding a chart here changes what the screenshot represents.
    const copy=source.cloneNode(true);
    const prefix=`capture-${++captureSerial}-`;
    const ids=new Map();
    for(const el of [copy,...copy.querySelectorAll('[id]')]){
      if(el.id){ids.set(el.id,prefix+el.id);el.id=prefix+el.id;}
    }
    for(const el of [copy,...copy.querySelectorAll('*')]){
      for(const attr of [...el.attributes]){
        let value=attr.value;
        if(attr.localName==='href' && ids.has(value.slice(1))) value='#'+ids.get(value.slice(1));
        value=value.replace(/url\(#([^)]*)\)/g,(match,id)=>ids.has(id)?`url(#${ids.get(id)})`:match);
        if(value!==attr.value) el.setAttributeNS(attr.namespaceURI,attr.name,value);
      }
    }
    // SVG clones do not inherit D3 fade-in timers. Capture their settled state.
    copy.querySelectorAll('.cell-location-mini, .neighbor-highlight-layer').forEach(el=>el.setAttribute('opacity','1'));
    return copy;
  }
  async function showGlyphCapture(selected, rootOnly=false, neighbor=null){
    closeGlyphCapture();
    const keyOf=ch=>ch.svg.node().closest('.branch-chart')?.dataset.key;
    const requiredKeys=[...new Set(paths.flatMap(p=>{
      const chain=descriptors(p).map(d=>d.label);
      return chain.map((_,i)=>chain.slice(0,i+1).join('->'));
    }))];
    // Keep all original charts mounted: their presence determines both the
    // arc capacity and intensity scales. Only build the full case if missing.
    if(!requiredKeys.every(key=>liveCharts().some(ch=>keyOf(ch)===key))){
      await showTree(paths);
    }
    const chain=descriptors(selected[0]).map(d=>d.label);
    const keys=rootOnly?[chain[0]]:chain.map((_,i)=>chain.slice(0,i+1).join('->'));
    const charts=keys.map(key=>liveCharts().find(ch=>keyOf(ch)===key));
    await Promise.all(charts.map(ch=>ch.dataLoaded));
    const copies=[];
    for(const chart of charts){
      const source=chart.svg.node();
      // Highlight through the original tissue-map implementation, then restore
      // that map so closing the capture does not leave a synthetic hover behind.
      const center=source.querySelector('.center-image');
      const previousHighlights=[...center.querySelectorAll('.neighbor-highlight-layer')].map(el=>el.cloneNode(true));
      let copy;
      try {
        chart._clearHighlight?.();
        if(neighbor) await chart._highlightNeighbor(neighbor);
        copy=cloneGlyph(source);
      } finally {
        chart._clearHighlight?.();
        center.append(...previousHighlights);
      }
      copy.dataset.sourceKey=keyOf(chart);
      copies.push(copy);
    }
    const host=document.querySelector('#lineageVisContainer');
    const overlay=document.createElement('div');overlay.className='case-glyph-capture';
    overlay.style.cssText='position:absolute;inset:0;z-index:10;background:white;display:flex;align-items:center;justify-content:center;padding:30px;box-sizing:border-box';
    const size=Math.min(440,host.clientHeight-70,(host.clientWidth-60-36*(copies.length-1))/copies.length);
    copies.forEach((copy,i)=>{
      if(i){
        const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');
        arrow.setAttribute('viewBox','0 0 36 16');arrow.setAttribute('width','36');arrow.setAttribute('height','16');
        arrow.style.flex='0 0 36px';
        arrow.innerHTML='<path d="M0 8 H27" fill="none" stroke="#aeb9c4" stroke-width="2"/><path d="M27 4 L35 8 L27 12 Z" fill="#aeb9c4"/>';
        overlay.append(arrow);
      }
      copy.setAttribute('width',String(size));copy.setAttribute('height',String(size));
      copy.style.cssText=`width:${size}px;height:${size}px;flex:0 0 ${size}px;pointer-events:none`;
      overlay.append(copy);
    });
    host.append(overlay);
    host.scrollIntoView({block:'center',inline:'center'});
  }
  const display = async index => {
    const cv=window.channelView; cv.selectedGene=null;cv.geneSelect.property('value','all');
    await cv.showLassoChannelHeatmap(descriptors(paths[index]),neighbors,'receive','Heart');
    cv.sortByNode=`Neural crest_${index===0?2:1}`;cv.sortDirection='desc';cv.renderFilteredHeatmap(cv.currentHeatmapData);
  };
  button('1 · Four trajectories',async()=>{
    if(document.querySelector('.case-glyph-capture')) closeGlyphCapture();
    else await showTree(paths);
  });
  button('2 · Compare NC / Mesenchyme',async()=>{
    document.dispatchEvent(new CustomEvent('clearNeighborDetails'));
    for(const index of [0,1]) document.dispatchEvent(new CustomEvent('showNeighborDetails',{detail:{pathCells:descriptors(paths[index]),neighborCells:neighbors,lassoSelection:true,title:index===0?'Reference · five Neural crest states':'Mesenchyme trajectory · three states'}}));
    await display(1);
  });
  button('3 · Heart → Mesenchyme path',()=>display(1));
  button('4 · Heart → NC reference',()=>display(0));
  button('5 · FGF2–FGFR2',async()=>{await display(1);const cv=window.channelView;cv.selectedGene='FGF2';cv.geneSelect.property('value','FGF2');cv.renderFilteredHeatmap(cv.currentHeatmapData);});
  button('Fit tree / show both cards',async()=>{
    const lv=window.lineageVis, b=lv.branchLayout;
    lv.fitTree();
    const c=document.querySelector('#neighborDetailsContainer');c.style.cssText='height:940px;min-height:940px;max-height:940px;display:flex;flex-direction:column';
  });
  button('Hover detail · Brain',async()=>{
    const host=document.querySelector('.lineage-zoom-outer');
    if(!host) return;
    const existing=host.querySelector('.hover-detail-inset');
    if(existing){existing.querySelector('.hover-detail-close').click();return;}
    const root=document.querySelector('.branch-chart[data-depth="0"] .lineage-chart-svg');
    const chart=(window.__lineageCharts || []).find(ch=>ch.svg.node()===root);
    if(!chart || !chart._highlightNeighbor) return;
    await chart._highlightNeighbor('Brain');
    const inset=document.createElement('div');inset.className='hover-detail-inset';
    inset.style.cssText='position:absolute;right:14px;bottom:8px;width:230px;padding:8px;background:#fff;border:1px solid #c8d2dc;border-radius:4px;z-index:3;font:12px Arial;color:#344454;text-align:center';
    const heading=document.createElement('div');heading.textContent='Hover detail · Brain outer arc';inset.append(heading);
    const close=document.createElement('button');close.className='hover-detail-close';
    close.textContent='×';close.setAttribute('aria-label','Close hover detail');
    close.title='Close hover detail';
    close.style.cssText='position:absolute;top:3px;right:4px;width:22px;height:22px;padding:0;border:0;background:transparent;color:#667;cursor:pointer;font:20px Arial;line-height:22px';
    close.onclick=()=>{inset.remove();chart._clearHighlight?.();};inset.append(close);
    const svg=cloneGlyph(root);svg.setAttribute('width','190');svg.setAttribute('height','190');
    inset.append(svg);const note=document.createElement('div');note.textContent='Brain cells highlighted in tissue';inset.append(note);host.append(inset);
  });
  const captureRow=document.createElement('div');captureRow.style.flexBasis='100%';bar.append(captureRow);
  button('截图 A · 起始 NC',()=>showGlyphCapture(paths,true));
  button('截图 B · NC → Brain → Notochord',()=>showGlyphCapture([paths[3]]));
  button('截图 C · NC → Branchial arch → Heart → Connective tissue',()=>showGlyphCapture([paths[2]]));
  for(const neighbor of ['Brain','Branchial arch','Notochord']) {
    button(`起点高亮 · ${neighbor}`,()=>showGlyphCapture(paths,true,neighbor));
  }
  button('核对 · Brain 子集',()=>showSubset(paths[3]));
  button('核对 · Branchial arch 子集',()=>showSubset(paths[2]));
  button('核对 · NC 汇总信号',showNCSummary);
  bar.append(status);status.textContent='Ready';
});
