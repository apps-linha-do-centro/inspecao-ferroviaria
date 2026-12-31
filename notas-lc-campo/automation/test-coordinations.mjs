import {fixtureBase} from './test-fixtures.mjs';
process.on('uncaughtException',e=>{console.error(e.message);console.error(String(e.stack).split('\n').filter(l=>l.length<500).join('\n'));process.exit(1)});
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
const root=process.argv[2]?new URL('file://'+process.argv[2]+'/'):new URL('../',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root));
const nodes=new Map;
const node=s=>{if(!nodes.has(s))nodes.set(s,{value:'',textContent:'',innerHTML:'',hidden:false,focus(){},scrollIntoView(){},style:{},classList:{toggle(){}},querySelectorAll:()=>[],close(){this.open=false},showModal(){this.open=true},addEventListener(){},appendChild(){}});return nodes.get(s)};
let registered,stored;
const ctx={console,Blob,File,URL,TextDecoder,TextEncoder,Uint8Array,Int32Array,AbortController,crypto:globalThis.crypto,setTimeout,clearTimeout,localStorage:{getItem:()=>null,setItem(){}},window:{addEventListener(){}},navigator:{onLine:true},document:{querySelector:node,querySelectorAll:()=>[],modelContext:{registerTool:t=>{registered=t}}},FormData:class {constructor(form){this.values=form.values}get(k){return this.values[k]}}};
vm.createContext(ctx);vm.runInContext(read('core.js').toString(),ctx);vm.runInContext(read('audit.js').toString(),ctx);ctx.window.LCAudits={};vm.runInContext(read('pdf-lib.min.js').toString(),ctx);
const app=read('app.js').toString();vm.runInContext(app.slice(0,app.indexOf("\n$('#beginAgainBtn').onclick=")),ctx);
const raw=fixtureBase(),tracks=JSON.parse(read('tracks.json')),binary=zlib.gunzipSync(read('rail.bin.gz')),rail=new Int32Array(binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength));
ctx.raw=raw;ctx.tracksInput=tracks;ctx.railInput=rail;
vm.runInContext("base=C.parseBase(raw);tracks=tracksInput;rail=railInput;",ctx);

const core=ctx.RailCore;
ctx.testNote=core.parseBase(raw).notes.find(n=>n.start!==null&&n.end!==null);
ctx.dbStub={transaction(){const tx={objectStore:()=>({put(v){stored=v}})};queueMicrotask(()=>tx.oncomplete?.());return tx}};
vm.runInContext("db=dbStub;sessions=[{id:'corrections-test',employeeId:'001234',collaborator:'Teste',name:'Teste',start:'2026-10-16T19:00:00Z',version:base.version,treatments:{}}];activeId='corrections-test';freshSnapshot=async()=>({source:'Sem GPS',lat:null,lon:null});",ctx);
const run=code=>vm.runInContext(code,ctx);


run("C.classifyLocations(base.notes,tracks,rail);queryScope='all';renderNotes()");
assert.equal(Number(node('#nearCount').textContent),raw.abas[0].linhas.length);
const centers=new Set(raw.abas[0].linhas.map(r=>r[0]));
assert.deepEqual([...centers].sort(),['FBC','FBJ','FBR','FBV','FCL','FFB']);
for(const c of centers)assert(node('#coordinationOptions').innerHTML.includes('>'+c+'</span>'));
run("selectedCoordinations.add('FBR');selectedCoordinations.add('FBV');renderNotes()");
assert.equal(Number(node('#nearCount').textContent),raw.abas[0].linhas.filter(r=>['FBR','FBV'].includes(r[0])).length);
run("selectedDepartments.add('I');renderNotes()");
const dept=raw.abas[0].colunas.indexOf('Centro de trabalho responsável');
assert.equal(Number(node('#nearCount').textContent),raw.abas[0].linhas.filter(r=>['FBR','FBV'].includes(r[0])&&r[dept].startsWith('I')).length);
assert(!node('#geoCoverageInfo').hidden);
assert(core.parseBase(raw).notes.some(n=>n.start===null&&n.end===null),'Fixture includes missing KM');
const saved=run('JSON.stringify(sessions)');run('resetFilters();renderNotes()');assert.equal(run('JSON.stringify(sessions)'),saved);
for(const [id,expected] of [['000014001617','14001617'],['14001617','14001617'],['0000','0'],['',''],['00009007199254740993','9007199254740993']]){
 ctx.idInput=id;assert.equal(run('displayNoteId(idInput)'),expected);
}
const noteIndex=ctx.testNote.index;
const originalSheet=raw.abas[0];
const longText='Texto detalhado <sinal>\nSegunda linha';
const columns=[...originalSheet.colunas];
const reportRow=[...originalSheet.linhas[noteIndex]];
let longTextIndex=columns.indexOf('Texto longo da nota');
if(longTextIndex<0){longTextIndex=columns.length;columns.push('Texto longo da nota')}
reportRow[longTextIndex]=longText;
const noteWithLongText=core.parseBase({...raw,abas:[{colunas:columns,linhas:[reportRow]},raw.abas[1]]}).notes[0];
assert.equal(noteWithLongText.description,ctx.testNote.description);
assert(!Object.hasOwn(noteWithLongText.original,'Texto longo da nota'));
ctx.noteWithLongText=noteWithLongText;
run('openNote(noteWithLongText)');
assert(node('#dialogContent').innerHTML.includes('<details class="observation"><summary>Observações da Nota</summary>'));
assert(node('#dialogContent').innerHTML.includes('Texto detalhado &lt;sinal&gt;\nSegunda linha'));
ctx.exportSession={name:'Teste',collaborator:'Teste',treatments:{x:{note:{...noteWithLongText,id:'000012345678'},status:'Manter'}}};
const snapshot=JSON.stringify(ctx.exportSession);
const csv=await run('csvBlob(exportSession)').text();assert(csv.includes('"12345678"'));assert(!csv.includes('000012345678'));assert(!csv.includes('Texto detalhado'));
ctx.exportSession.treatments.x.status='Alterar';ctx.exportSession.treatments.x.text=JSON.stringify({nota:'000012345678',alteracoes:[]});
assert.equal(JSON.parse(run('reportTreatmentText(exportSession.treatments.x)')).nota,'12345678');
assert.equal(JSON.parse(run('correctionText(exportSession.treatments.x.note,[])')).nota,'12345678');
const card=run('card(exportSession.treatments.x.note,exportSession.treatments.x)');
assert(card.includes('Nota 12345678'));assert(!card.includes('Nota 000012345678'));
ctx.exportSession.treatments.x.status='Manter';delete ctx.exportSession.treatments.x.text;
ctx.exportSession.start='2026-11-16T12:00:00Z';ctx.exportSession.end='2026-11-16T13:00:00Z';
// Capture text passed to the real PDF renderer, while still generating a valid PDF.
const pdfText=[];const createPDF=ctx.PDFLib.PDFDocument.create;
ctx.PDFLib.PDFDocument.create=async(...args)=>{const pdf=await createPDF(...args),addPage=pdf.addPage.bind(pdf);pdf.addPage=(...args)=>{const page=addPage(...args),draw=page.drawText.bind(page);page.drawText=(value,...options)=>{pdfText.push(value);return draw(value,...options)};return page};return pdf};
const pdf=await run('pdfBlob(exportSession)');assert(pdf.size>0);assert(pdfText.some(v=>v.includes('Nota 12345678')));assert(pdfText.every(v=>!v.includes('000012345678')&&!v.includes('Texto detalhado')));
ctx.PDFLib.PDFDocument.create=createPDF;
delete ctx.exportSession.start;delete ctx.exportSession.end;
assert.equal(JSON.stringify(ctx.exportSession),snapshot,'Display and exports must not change saved note IDs');
assert.equal(run('JSON.stringify(sessions)'),saved,'Existing inspection history is preserved');
// Route matching must never place a new coordination on an old LC line.
const n=ctx.RailCore.parseBase(raw).notes.find(n=>n.center==='FBR'&&n.start!==null);
assert(n);assert(!ctx.RailCore.sameRoute(n,tracks[0]));
assert.equal(ctx.RailCore.near([n],{trackId:0,km:n.start},500,tracks).length,0);
console.log('PASS: six dynamic coordination options; multiple selections; department intersection; all notes including missing KM; note numbers without leading zeros in UI/CSV/PDF; sessions untouched; no invented route matches.');

assert.equal(ctx.RailCore.fmtKm(-7847),'Inconsistente na base');

const html=read('index.html').toString(),css=read('style.css').toString();
const filterMarkup=html.slice(html.indexOf('<div class="filters">'),html.indexOf('<details id="assetFilter"'));
assert(!html.includes('id="scope"'),'Scope belongs only to the settings dialog');
const order=['coordination','department','priority','evaluation'].map(id=>filterMarkup.indexOf('id="'+id+'"'));
assert(order.every((v,i)=>v>=0&&(i===0||v>order[i-1])),'Main filters follow the requested row order');
assert(css.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
assert(css.includes('.filters .search{grid-column:1/-1}'));
// Scope is a setting, so clearing the main-page filters preserves it.
assert.equal(run('queryScope'),'all');
run("settings()");assert(node('#dialogContent').innerHTML.includes('name=\"scope\"'));
assert(node('#dialogContent').innerHTML.includes('value=\"all\" selected'));
const beforeSettings=run('JSON.stringify(sessions)');
run("$('#rangeForm').onsubmit({preventDefault(){},target:{values:{scope:'near',preset:'500'}}})");
assert.equal(run('queryScope'),'near');assert.equal(run('JSON.stringify(sessions)'),beforeSettings);

// Regression: manual km selection includes the new coordinates, with note-based fallback where geometry is unavailable.
const parsed=ctx.RailCore.parseBase(raw).notes;ctx.RailCore.classifyLocations(parsed,tracks,rail);
assert(parsed.some(n=>n.locationIssue==='Km em branco'));
assert(parsed.some(n=>n.locationIssue==='Km inconsistente na base'));
const refs530=ctx.RailCore.manualReferences(parsed,tracks,rail,530000,500);
assert(refs530.some(r=>r.track.ramal==='VPB'));
const withoutGeometry=ctx.RailCore.manualReferences(parsed,[],new Int32Array(),530000,500);
assert(withoutGeometry.some(r=>r.track.coord==='FBR'&&r.track.manualOnly));
assert(withoutGeometry.some(r=>r.track.coord==='FBV'&&r.track.manualOnly));
// Explicitly simulate a legitimate daily change: no FBR note remains in the requested interval.
const noFbrHere=parsed.filter(n=>n.center!=='FBR'||n.start>530500);
assert(noFbrHere.some(n=>n.center==='FBR'),'FBR still exists elsewhere in the base');
const remaining=ctx.RailCore.manualReferences(noFbrHere,[],new Int32Array(),530000,500);
assert(!remaining.some(r=>r.track.coord==='FBR'));
assert(remaining.some(r=>r.track.coord==='FBV'&&r.track.manualOnly));
const noNotes=ctx.RailCore.manualReferences([],[],new Int32Array(),530000,500);
assert.equal(noNotes.length,0);
const geometryOnly=ctx.RailCore.manualReferences([],tracks,rail,530000,500);
assert(geometryOnly.some(r=>r.track.coord==='FBV'&&!r.track.manualOnly));
assert(geometryOnly.every(r=>!r.track.manualOnly));
assert(refs530.some(r=>r.track.coord==='FBR'&&r.track.manualOnly&&r.track.asset==='MF-VPB-TESTE_FBR-L000001'));
assert(refs530.some(r=>r.track.coord==='FBV'&&r.track.asset==='MF-VPB-FBV_FBV-L000001'));
assert.equal(refs530.length,new Set(refs530.map(r=>r.key)).size);
for(const ref of refs530.filter(r=>r.track.manualOnly)){
 assert(parsed.some(n=>n.asset===ref.track.asset&&n.center===ref.track.coord&&!n.locationIssue&&Math.min(n.start,n.end)<=530500&&Math.max(n.start,n.end)>=529500));
 assert(!('lat' in ref.track)&&!('lon' in ref.track));
 const matched=ctx.RailCore.near(parsed,{km:530000,track:ref.track,trackId:null},500,tracks);
 assert(matched.length>0);assert(matched.every(n=>n.center===ref.track.coord&&n.asset.startsWith('MF-VPB-')));
}
const selected=refs530.find(r=>r.track.coord==='FBV'&&r.track.asset==='MF-VPB-FBV_FBV-L000001');
ctx.selectedManual=selected;const originalTrackCount=tracks.length;
run("manual();$('#manualKm').value='530+000';$('#manualKm').onblur()");
assert(node('#trackSelect').innerHTML.includes('MF-VPB-FBV_FBV-L000001'));
assert(!node('#manualSubmit').disabled);
run("$('#trackSelect').value=selectedManual.key;$('#manualForm').onsubmit({preventDefault(){}})");
assert.equal(run('position.km'),530000);assert.equal(run('position.track.coord'),'FBV');
assert.equal(run('position.lat'),null);assert.equal(run('position.lon'),null);
assert.equal(run('restoredPosition(active().lastPosition).track.asset'),selected.track.asset);
ctx.fallbackPosition={source:'Manual',km:530000,track:withoutGeometry[0].track,trackId:null,lat:null,lon:null};
assert.equal(run('restoredPosition(fallbackPosition).track.asset'),withoutGeometry[0].track.asset);
assert.equal(tracks.length,originalTrackCount);
assert.equal(Number(node('#nearCount').textContent),ctx.RailCore.near(parsed,{km:530000,track:selected.track},500,tracks).length);
const refsFar=ctx.RailCore.manualReferences(parsed,tracks,rail,999999999,500);
assert.equal(refsFar.length,0);
run("manual();$('#manualKm').value='999999+999';$('#manualKm').onblur()");
assert(node('#manualSubmit').disabled);
console.log('PASS: manual km 530 covers FBR/FBV fixtures, legitimate disappearance of FBR notes, geometry-only and empty cases; route isolation; valid KM ranges; persisted manual reference; null GPS coordinates; no geometry mutation; empty ranges stay blocked.');

ctx.upgradePosition={source:'Manual',km:530000,track:{asset:'MF-VPB-FBV_FBV-L000001',coord:'FBV',ramal:'VPB',manualOnly:true},trackId:null,lat:null,lon:null};
const upgraded=run('restoredPosition(upgradePosition)');assert(!upgraded.track.manualOnly);assert(Number.isInteger(upgraded.trackId));assert.equal(upgraded.lat,null);assert.equal(upgraded.lon,null);assert(ctx.upgradePosition.track.manualOnly);

// A saved reference must retain its original parent/line when SAP assets repeat.
const byAsset=new Map;for(let i=0;i<tracks.length;i++){const ids=byAsset.get(tracks[i].asset)||[];ids.push(i);byAsset.set(tracks[i].asset,ids)}
const repeated=[...byAsset.values()].find(ids=>ids.length>1&&ids.some(i=>tracks[i].parent!==tracks[ids[0]].parent||tracks[i].name!==tracks[ids[0]].name||tracks[i].line!==tracks[ids[0]].line));
assert(repeated,'Fixture must contain repeated SAP assets with different original references');
const selectedIndex=repeated.at(-1);ctx.savedReference={source:'GPS',track:tracks[selectedIndex],trackId:repeated[0],km:530000,lat:-20,lon:-44};
assert.equal(run('restoredPosition(savedReference).trackId'),selectedIndex);assert.equal(run('restoredPosition(savedReference).track.parent'),tracks[selectedIndex].parent);
console.log('PASS: restoring an inspection retains the complete original reference when SAP assets repeat.');
