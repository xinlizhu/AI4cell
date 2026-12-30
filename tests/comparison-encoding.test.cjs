const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const d3=require('../js/d3.v7.js');
const ctx=vm.createContext({console, window:{}, document:{getElementById:()=>true},d3:{...d3,csv:async(file,parse)=>d3.csvParse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''),parse)}});
for (const file of ['CommunicationData', 'CellLocation', 'OverallCommChart']) {
    vm.runInContext(fs.readFileSync('js/components/pathSelection/'+file+'.js','utf8')
        .replace(/^import[^\n]*\n/gm,'').replace('export class OverallCommChart','globalThis.OverallCommChart = class OverallCommChart')
        .replace(/^export /gm,''),ctx);
}
test('population counts target cells once, not surrounding cells',async()=>{
 const series=await ctx.computeThreeChartSeries([{label:'Neural crest',specificCells:['Neural crest_1_17','Neural crest_1_17']},{label:'Mesenchyme',specificCells:['Mesenchyme_1_27']}],['Heart'],'总强度');
 assert.deepEqual(Array.from(series.cellCountPositions,x=>x.totalCells),[170,238]);
 assert.ok(Math.abs(series.receivePositions[0].Heart-62.758)<1e-8);
});
test('comparison axes share maxima and shrink after a card is removed',()=>{
 const make=(id,value)=>({containerId:id,metricMode:'总强度',_seriesMode:'总强度',_series:{keys:['Heart'],cellCountPositions:[{totalCells:value}],receivePositions:[{Heart:value}],sendPositions:[{Heart:value*2}]},drawSeries(s){this.drawn=s;}});
 const a=make('a',100),b=make('b',200);ctx.window.__overallCommCharts=[a,b];ctx.OverallCommChart.refreshVisible();
 assert.equal(a._sharedLimits.receive,200);assert.equal(b._sharedLimits.receive,200);
 ctx.document.getElementById=id=>id==='a';ctx.OverallCommChart.refreshVisible();assert.equal(a._sharedLimits.receive,100);
});
const glyphCtx=vm.createContext({console,window:{},d3});
vm.runInContext(fs.readFileSync('js/components/pathSelection/LineageChart.js','utf8').replace(/^import[^\n]*\n/gm,'').replace('export class LineageChart','globalThis.LineageChart = class LineageChart'),glyphCtx);
const makeGlyph=(send,receive,connected=true)=>Object.assign(Object.create(glyphCtx.LineageChart.prototype),{
 metricMode:'总强度',svg:{node:()=>({isConnected:connected,getBoundingClientRect:()=>({width:144})})},
 g:{selectAll:()=>({attr(){}})},data:send.map((v,i)=>({sendIntensity:v,receiveIntensity:receive[i]}))
});
test('shared maxima fill both caps and preserve 37.62 / 105.16 ratio across glyphs',()=>{
 const a=makeGlyph([105.16,0],[20,0]),b=makeGlyph([37.62,.001],[80,.001]),removed=makeGlyph([1000],[1000],false);
 glyphCtx.window.lineageArcSettings={outer:50,inner:50,minimum:.7,exponent:1};
 glyphCtx.window.__lineageCharts=[a,b,removed];a.broadcastGlobalRecompute();
 assert.equal(a.data[0].sendExtension,50);assert.equal(b.data[0].receiveExtension,50);
 assert.equal(a.data[1].sendExtension,0);assert.equal(a.data[1].receiveExtension,0);
 assert.ok(Math.abs(b.data[0].sendExtension/50-37.62/105.16)<1e-10);
 const screenScale=b.svg.node().getBoundingClientRect().width/glyphCtx.LineageChart.viewBoxSize;
 assert.ok(b.data[1].sendExtension*screenScale>=.7-1e-12);
 assert.equal(glyphCtx.window.__lineageCharts.length,2);
});
test('contrast and cap changes retain exact maximum and equal-value thickness',()=>{
 const a=makeGlyph([105.16,37.62],[80,20]),b=makeGlyph([37.62],[20]);
 glyphCtx.window.lineageArcSettings={outer:45,inner:40,minimum:.7,exponent:2};
 glyphCtx.window.__lineageCharts=[a,b];a.broadcastGlobalRecompute();
 assert.equal(a.data[0].sendExtension,45);assert.equal(a.data[0].receiveExtension,40);
 assert.equal(a.data[1].sendExtension,b.data[0].sendExtension);
 assert.ok(b.data[0].sendExtension < 45*37.62/105.16);
});
