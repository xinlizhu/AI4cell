// Reproducible entry for manuscript section 6.2. Uses the current application
// components and CSV data; no manuscript values are injected into the charts.
const neighbors = ['Brain','Neural crest','Cavity','AGM','Heart','Mesenchyme','Connective tissue','Dermomyotome','Sclerotome','Notochord','Branchial arch','Liver'];
const type = id => id.replace(/_\d+_\d+$/, '');
const descriptors = path => path.path_string.split(' -> ').map(id => ({label:type(id),specificCells:[id]}));
window.addEventListener('load', async () => {
  const rows = await d3.csv('./js/components/pathSelection/Path/paths_summary_KJ_L4.csv');
  const paths = [9,14,12,32].map(id=>rows.find(p=>+p.path_id===id));
  const bar = document.createElement('div');
  bar.style.cssText='padding:8px 18px;background:#edf3f7;display:flex;gap:12px;align-items:center;font:14px Arial';
  bar.classList.add('case-replay-controls');
  bar.style.marginTop='64px';
  bar.textContent='Case study · E9.5 · '; document.querySelector('.main-container').after(bar);
  const status=document.createElement('span'); status.style.marginLeft='auto';
  function button(label, fn){const b=document.createElement('button');b.textContent=label;b.style.cssText='padding:6px 12px;cursor:pointer';b.onclick=async()=>{status.textContent='Loading…';await fn();status.textContent='Ready';};bar.append(b);}
  const display = async index => {
    const cv=window.channelView; cv.selectedGene=null;cv.geneSelect.property('value','all');
    await cv.showLassoChannelHeatmap(descriptors(paths[index]),neighbors,'receive','Heart');
    cv.sortByNode=`Neural crest_${index===0?2:1}`;cv.sortDirection='desc';cv.renderFilteredHeatmap(cv.currentHeatmapData);
  };
  button('1 · Four trajectories',async()=>{
    document.dispatchEvent(new CustomEvent('pathSelected',{detail:{selectedPath:paths,isMultiple:true}}));
    for(const p of paths) document.dispatchEvent(new CustomEvent('treeNodeSelected',{detail:{chain:descriptors(p).map(d=>d.label),paths:[p]}}));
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
    const svg=root.cloneNode(true);svg.setAttribute('width','190');svg.setAttribute('height','190');
    svg.querySelectorAll('.neighbor-highlight-layer').forEach(el=>el.setAttribute('opacity','1'));
    inset.append(svg);const note=document.createElement('div');note.textContent='Brain cells highlighted in tissue';inset.append(note);host.append(inset);
  });
  bar.append(status);status.textContent='Ready';
});
