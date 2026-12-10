'use strict';
const $=s=>document.querySelector(s), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])), C=RailCore;
let selectedAnomalies=new Set,selectedAssets=new Set,selectedPriorities=new Set,selectedEvaluations=new Set,selectedDepartments=new Set,selectedCoordinations=new Set;
let profile=JSON.parse(localStorage.getItem('lc-profile')||'null');
let routeReferences=null;
let db,base,tracks,rail,sessions=[],activeId=null,position=null,tab='nearby',limit=60,offlineReady=false,saveQueue=Promise.resolve(),offlineSetup=Promise.resolve(),clearingData=false;
let range=Number(localStorage.getItem('lc-range')||500);if(!Number.isFinite(range)||range<1)range=500;
const active=()=>sessions.find(s=>s.id===activeId), editable=()=>active()&&!active().end;
const now=()=>new Date().toISOString(), date=v=>v?new Date(v).toLocaleString('pt-BR'):'—';
let queryScope=localStorage.getItem('lc-scope')==='all'?'all':'near';
const displayNoteId=id=>LCAudit.normalizeId(id);
function toast(s){$('#toast').textContent=s;$('#toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').style.display='none',5000)}
function openDialog(title,html){$('#dialogContent').innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button id="closeDialog" aria-label="Fechar">×</button></div>${html}`;$('#closeDialog').onclick=()=>$('#dialog').close();if(!$('#dialog').open)$('#dialog').showModal()}
function warning(s){$('#locationWarning').hidden=!s;$('#locationWarning').textContent=s||''}
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('mrs-notas-lc',1);r.onupgradeneeded=()=>r.result.createObjectStore('sessions',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function readAll(){return new Promise((resolve,reject)=>{const r=db.transaction('sessions').objectStore('sessions').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function persist(s){if(clearingData)return Promise.reject(new Error('Limpeza dos dados em andamento'));const copy=JSON.parse(JSON.stringify(s));saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{const t=db.transaction('sessions','readwrite');t.objectStore('sessions').put(copy);t.oncomplete=()=>{ $('#saveInfo').textContent='Salvo neste dispositivo · '+new Date().toLocaleTimeString('pt-BR');resolve()};t.onerror=t.onabort=()=>{const e=t.error||new Error('Não foi possível salvar');$('#saveInfo').textContent='Falha ao salvar. Exporte o relatório antes de sair.';toast('Falha no armazenamento. Seus registros ainda estão nesta tela; exporte uma cópia.');reject(e)}}));return saveQueue}
function restoredPosition(p){if(!p)return null;if(p.track?.routeOnly&&p.track.geographySource==='railway-segments-v2.bin')return {...p,trackId:null};if(p.source==='Manual'&&p.track?.manualOnly){const allowed=new Set(C.tracksAtKm(rail,p.km,range)),ids=tracks.map((t,i)=>allowed.has(i)&&t.asset===p.track.asset&&t.coord===p.track.coord?i:-1).filter(i=>i>=0),id=ids.length===1?ids[0]:-1;return {...p,trackId:id<0?null:id,track:id<0?p.track:tracks[id],manualReferenceKey:id<0?p.manualReferenceKey:'geo:'+id,lat:null,lon:null,accuracy:null}}if(p.track){const matches=t=>t.asset===p.track.asset&&['coord','ramal','parent','line','name'].every(k=>p.track[k]==null||t[k]===p.track[k]);let id=Number.isInteger(p.trackId)&&tracks[p.trackId]&&matches(tracks[p.trackId])?p.trackId:tracks.findIndex(matches);if(id<0)return null;return {...p,trackId:id,track:tracks[id]}}return p} function chooseSession(id){const old=sessions.find(v=>v.id===id);if(old&&!old.end&&!old.employeeId){completeLegacy(old);return}showWork();activeId=id;localStorage.setItem('lc-active',id);position=restoredPosition(active()?.lastPosition);render();setTab('treatments')}
async function loadCompressed(url,binary=false,signal){const r=await fetch(url,{signal});if(!r.ok)throw Error('Não foi possível carregar '+url);const b=new Uint8Array(await r.arrayBuffer());const plain=b[0]===31&&b[1]===139?pako.ungzip(b):b;return binary?new Int32Array(plain.buffer.slice(plain.byteOffset,plain.byteOffset+plain.byteLength)):JSON.parse(new TextDecoder().decode(plain))}
function updateConnection(){ $('#connection').textContent=(navigator.onLine?'Online':'Offline')+' · '+(offlineReady?'Pronto para uso offline':'Preparando uso offline…')}
async function setupOffline(){
 if(!('serviceWorker'in navigator)){ $('#connection').textContent='Este navegador não oferece abertura offline.';return}
 try{
  // Reuse the installed worker offline; registration/update itself can require a network.
  let reg=await navigator.serviceWorker.getRegistration('./');
  if(navigator.onLine||!reg){try{reg=await navigator.serviceWorker.register('sw.js')}catch(error){if(!reg)throw error}}
  if(!reg.active)reg=await navigator.serviceWorker.ready;
  const worker=reg.active;if(!worker)throw Error('Sem serviço offline');
  const ask=type=>new Promise((resolve,reject)=>{const ch=new MessageChannel;const done=(fn,value)=>{clearTimeout(timer);ch.port1.close();fn(value)};const timer=setTimeout(()=>done(reject,Error('Tempo excedido')),type==='PREPARE_OFFLINE'?90000:10000);ch.port1.onmessage=e=>done(resolve,e.data.ready);worker.postMessage({type},[ch.port2])});
  let ready=await ask('CHECK_READY');if(!ready&&navigator.onLine)ready=await ask('PREPARE_OFFLINE');offlineReady=ready;updateConnection();
  if(!ready)toast(navigator.onLine?'Preparação offline incompleta. Mantenha o aplicativo aberto para concluir.':'Alguns arquivos não estão salvos neste aparelho. Use as funções disponíveis e complete o preparo quando recuperar o sinal.');
 }catch(error){offlineReady=false;$('#connection').textContent=navigator.onLine?'Preparação offline pendente':'Offline · não foi possível confirmar todos os arquivos';if(navigator.onLine)toast('O modo offline ainda não ficou pronto. Mantenha o app aberto com internet.')}
}

function renderPosition(){const t=position&&(position.track||tracks[position.trackId]);$('#kmLabel').innerHTML=position?esc(C.fmtKm(position.km))+'<small>km ferroviário</small>':'—<small>km ferroviário</small>';$('#trackLabel').textContent=t?t.asset+' · '+t.name+' · Coord. '+t.coord:'Atualize o GPS ou informe o trecho e o km.';$('#sourceLabel').textContent=position?(position.source==='GPS recente confirmado'?'GPS recente · confirmado':position.source==='GPS'?'GPS · km estimado':'Km manual'):'Não definida';$('#positionMeta').textContent=position?'Atualizada em '+date(position.time)+(position.accuracy!=null?' · Precisão GPS ±'+Math.round(position.accuracy)+' m':'')+(position.distance!=null?' · Distância da referência '+Math.round(position.distance)+' m':''):'';$('#rangeLabel').textContent=position?'Faixa '+C.fmtKm(Math.max(0,position.km-range))+' a '+C.fmtKm(position.km+range)+' · ±'+range+' m':'Alcance: '+range+' m antes e depois'}
function treatmentFor(n){return active()?.treatments[n.id]}
const importedAuditRecords=LCAudit.index(window.LCAudits||{});
function auditRecords(n){const id=LCAudit.normalizeId(n.id);const all=[...(importedAuditRecords[id]||[])];for(const session of sessions){for(const [noteId,t] of Object.entries(session.treatments||{})){if(LCAudit.normalizeId(noteId)===id&&t?.status==='Manter'&&t.time)all.push({day:LCAudit.day(t.time),time:t.time,who:t.collaborator||session.collaborator||'Não informado',source:'Conferência neste dispositivo'})}}return LCAudit.recent(all)}
function auditBadge(n){const a=auditRecords(n)[0];return a?`<button type="button" class="audit-indicator" data-audit="${esc(n.id)}" title="Conferida há ${a.days} dias — ver quem e quando" aria-label="Nota ${esc(displayNoteId(n.id))}: conferida há ${a.days} dias. Ver quem e quando."><span class="audit-dot">${a.days}<small>d</small></span><span>Conferida</span></button>`:''}
function openAudit(id){const records=auditRecords({id});openDialog('Conferida 60d · Nota '+displayNoteId(id),records.length?`<p>Existência confirmada com a opção <strong>Manter</strong>.</p>${records.map(a=>`<div class="audit-record"><strong>${esc(a.who)}</strong><p>${a.time?esc(date(a.time)):esc(a.day.split('-').reverse().join('/'))} · há ${a.days} dia${a.days===1?'':'s'}</p><small>${esc(a.source)}</small></div>`).join('')}<p class="dialog-note">A sinalização vence 60 dias após a conferência mais recente. Datas do consolidado correspondem ao início da conferência; o arquivo não informa horário.</p>`:'<p>Esta confirmação já completou 60 dias. Será necessário um novo registro de Manter.</p>')}
function card(n,t){const critic=C.criticidade(n.priority),high=/^[12]-/.test(critic),tone=t?({'Tratada':'treated','Inexistente':'absent','Alterar':'change','Manter':'keep'}[t.status]||''):'';return `<article class="note-card ${high?'high':''} ${tone}"><div class="card-top"><span class="note-id">Nota ${esc(displayNoteId(n.id))}</span>${auditBadge(n)}<span class="badge ${high?'high':''}">${esc(critic||'Criticidade não informada')}</span></div><h3>${esc(n.anomaly)}</h3><div class="km-row"><div><small>KM INICIAL</small>${esc(C.fmtKm(n.start))}</div><div><small>KM FINAL</small>${esc(C.fmtKm(n.end))}</div></div><div class="asset">${esc(n.asset)}</div>${n.locationIssue?`<small class="warning">${esc(n.locationIssue)}</small>`:''}<div class="card-bottom"><span>Centro ${esc(n.center)}</span><button class="evaluate-button" data-note="${esc(n.id)}" data-index="${n.index}">${esc(t?t.status+' · Ver':'Avaliar Nota')}</button></div></article>`}
function bindCards(container){container.querySelectorAll('[data-audit]').forEach(el=>el.onclick=()=>openAudit(el.dataset.audit));container.querySelectorAll('[data-note]').forEach(el=>el.onclick=()=>{const t=active()?.treatments[el.dataset.note];const n=t?.note||base.notes.find(n=>n.index===Number(el.dataset.index));if(n)openNote(n)})}
// Classify only the responsible work center; the coordination center is a different field.
function noteDepartment(n){const key=Object.keys(n.original||{}).find(k=>k.trim().toLocaleLowerCase('pt-BR')==='centro de trabalho responsável');return String(key?n.original[key]??'':'').trim().toUpperCase().charAt(0)}
function matchesDepartment(n){return !selectedDepartments.size||selectedDepartments.has(noteDepartment(n))}
function resetFilters(){selectedAnomalies.clear();selectedAssets.clear();selectedPriorities.clear();selectedEvaluations.clear();selectedDepartments.clear();selectedCoordinations.clear();$('#coordination').open=false;$('#department').open=false;$('#priority').open=false;$('#evaluation').open=false;$('#assetFilter').open=false;$('#anomalyFilter').open=false;$('#search').value='';limit=60}
function renderChoiceFilters(){
 const groups=[{id:'coordination',title:'Coordenação',selected:selectedCoordinations,options:[...new Set(base.notes.map(n=>n.center))].sort().map(v=>[v,v])},{id:'department',title:'Departamento',selected:selectedDepartments,options:[['E','Eletro'],['V','Via'],['I','Infra']]},{id:'priority',title:'Criticidade',selected:selectedPriorities,options:[...new Set(base.notes.map(n=>n.priority).filter(Boolean))].sort().map(v=>[v,v])},{id:'evaluation',title:'Avaliação',selected:selectedEvaluations,options:[['none','Não avaliadas'],['audited','Conferida 60d'],...['Inexistente','Tratada','Alterar','Manter'].map(v=>[v,v])]}];
 for(const g of groups){$('#'+g.id+'Summary').textContent=['department','coordination'].includes(g.id)?(g.selected.size?g.options.filter(([v])=>g.selected.has(v)).map(([,label])=>label).join(', '):'Todos'):(g.selected.size?g.selected.size+' selecionada'+(g.selected.size>1?'s':''):'Todas');$('#'+g.id+'Options').innerHTML=g.options.map(([value,label])=>`<label class="choice-option"><input type="checkbox" data-choice="${esc(value)}" ${g.selected.has(value)?'checked':''}><span>${esc(label)}</span></label>`).join('');$('#'+g.id+'Options').querySelectorAll('[data-choice]').forEach(el=>el.onchange=()=>{if(el.checked)g.selected.add(el.dataset.choice);else g.selected.delete(el.dataset.choice);limit=60;renderNotes()});$('#clear'+g.id).onclick=()=>{g.selected.clear();limit=60;renderNotes()}}
}
function renderAssetFilter(list){const options=[...new Set(list.map(n=>n.asset))].sort((a,b)=>a.localeCompare(b,'pt-BR'));const allowed=new Set(options);selectedAssets=new Set([...selectedAssets].filter(a=>allowed.has(a)));const visible=options.length>0;$('#assetFilter').hidden=!visible;$('#assetFilterSummary').textContent=selectedAssets.size?'Ativos · '+selectedAssets.size+' selecionados':'Ativos · todos na faixa';$('#assetOptions').innerHTML=options.map(a=>`<label class="asset-option"><input type="checkbox" data-asset="${esc(a)}" ${selectedAssets.has(a)?'checked':''}><span>${esc(a)}</span></label>`).join('');$('#assetOptions').querySelectorAll('[data-asset]').forEach(el=>el.onchange=()=>{if(el.checked)selectedAssets.add(el.dataset.asset);else selectedAssets.delete(el.dataset.asset);limit=60;renderNotes()});$('#clearAssets').onclick=()=>{selectedAssets.clear();renderNotes()}}
function renderAnomalyFilter(list){const options=[...new Set(list.map(n=>n.anomaly))].sort((a,b)=>a.localeCompare(b,'pt-BR'));const allowed=new Set(options);selectedAnomalies=new Set([...selectedAnomalies].filter(a=>allowed.has(a)));const visible=options.length>0;$('#anomalyFilter').hidden=!visible;$('#anomalyFilterSummary').textContent=selectedAnomalies.size?'Anomalias · '+selectedAnomalies.size+' selecionadas':'Anomalias · todas na faixa';$('#anomalyOptions').innerHTML=options.map(a=>`<label class="asset-option"><input type="checkbox" data-anomaly="${esc(a)}" ${selectedAnomalies.has(a)?'checked':''}><span>${esc(a)}</span></label>`).join('');$('#anomalyOptions').querySelectorAll('[data-anomaly]').forEach(el=>el.onchange=()=>{if(el.checked)selectedAnomalies.add(el.dataset.anomaly);else selectedAnomalies.delete(el.dataset.anomaly);limit=60;renderNotes()});$('#clearAnomalies').onclick=()=>{selectedAnomalies.clear();renderNotes()}}
// Cache only the coverage calculation; keep the existing warning and its scope unchanged.
let coverageCache=null;
function geographicCoverageCenters(){
 if(!coverageCache||coverageCache.notes!==base.notes||coverageCache.tracks!==tracks){
  const centers=[...new Set(base.notes.filter(n=>!tracks.some(t=>C.sameRoute(n,t))).map(n=>n.center))].sort();
  coverageCache={notes:base.notes,tracks,centers};
 }
 return coverageCache.centers;
}
function renderNotes(){if(!base)return;renderChoiceFilters();const uncovered=geographicCoverageCenters();$('#geoCoverageInfo').textContent=uncovered.length?'Há notas sem trecho geográfico compatível em '+uncovered.join(', ')+'. Em Configurações, selecione Todas as notas para consultá-las; o GPS depende de geometria validada, e a consulta manual também usa referências da base de notas.':'';$('#geoCoverageInfo').hidden=!uncovered.length;let list;const scope=queryScope;list=scope==='all'?base.notes:C.near(base.notes,position,range,tracks);const q=$('#search').value.toLocaleLowerCase('pt-BR');list=list.filter(n=>(!selectedCoordinations.size||selectedCoordinations.has(n.center))&&matchesDepartment(n)&&(!q||[n.id,LCAudit.normalizeId(n.id),n.asset,n.anomaly].join(' ').toLocaleLowerCase('pt-BR').includes(q))&&(!selectedPriorities.size||selectedPriorities.has(n.priority))&&LCAudit.matches(selectedEvaluations,treatmentFor(n)?.status,!!auditRecords(n).length));renderAssetFilter(list);renderAnomalyFilter(list);if(selectedAnomalies.size)list=list.filter(n=>selectedAnomalies.has(n.anomaly));if(selectedAssets.size)list=list.filter(n=>selectedAssets.has(n.asset));list.sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||a.id.localeCompare(b.id));$('#listTitle').textContent=scope==='all'?'Todas as notas':'Notas próximas';$('#nearCount').textContent=list.length;$('#resultInfo').textContent=list.length+' registro'+(list.length===1?'':'s');$('#notesList').innerHTML=list.length?list.slice(0,limit).map(n=>card(n,treatmentFor(n))).join(''):`<div class="empty"><strong>${!position&&scope==='near'?'Defina sua localização':'Nenhuma Nota encontrada'}</strong>${!position&&scope==='near'?'Use o GPS ou informe o trecho e o km para consultar a faixa.':'Confira a faixa, o trecho selecionado e os filtros.'}</div>`;$('#moreBtn').hidden=list.length<=limit;bindCards($('#notesList'))}
function renderTreatments(){const s=active(),ts=Object.values(s?.treatments||{}).sort((a,b)=>a.note.id.localeCompare(b.note.id));$('#treatCount').textContent=ts.length;$('#finishBtn').textContent=s?.end?'Exportar relatório':'Finalizar inspeção';$('#finishBtn').disabled=!s;$('#treatmentsList').innerHTML=ts.length?ts.map(t=>card(t.note,t)).join(''):'<div class="empty"><strong>Nenhuma tratativa registrada</strong>Abra uma Nota e registre sua constatação.</div>';bindCards($('#treatmentsList'))}
function renderHistory(){const list=[...sessions].sort((a,b)=>b.start.localeCompare(a.start));$('#historyList').innerHTML=list.length?list.map(s=>`<article class="history-card"><div class="card-top"><strong>${esc(s.name)}</strong><span class="badge">${s.end?'Concluída':'Em andamento'}</span></div><p>${esc(s.collaborator)} · ${date(s.start)}</p><p>${Object.keys(s.treatments).length} tratativas · Base ${esc(s.version)}</p><button data-session="${s.id}">${s.end?'Ver e exportar':'Retomar conferência'}</button></article>`).join(''):'<div class="empty"><strong>Seu histórico aparecerá aqui</strong>Conferências são guardadas neste dispositivo.</div>';$('#historyList').querySelectorAll('[data-session]').forEach(el=>el.onclick=()=>chooseSession(el.dataset.session))}
function render(){if(!base)return;const s=active();$('#sessionInfo').innerHTML=s?`<strong>${esc(s.origin||s.name)}</strong><p>${esc(s.collaborator)}${s.employeeId?' · Matrícula '+esc(s.employeeId):''} · ${s.end?'Finalizada':'Em andamento'} · ${date(s.start)}</p>`:'<strong>Histórico de inspeções</strong>';$('#finishTopBtn').hidden=!s;$('#finishTopBtn').textContent=s?.end?'Ver relatório':'Finalizar inspeção';$('#beginAgainBtn').hidden=!!s&&!s.end;renderPosition();renderNotes();renderTreatments();renderHistory()}
function setTab(t){tab=t;['nearby','treatments','history'].forEach(v=>{ $('#'+v+'View').hidden=t!==v;document.querySelector(`[data-tab="${v}"]`).classList.toggle('selected',v===t)});render()}
function showStart(){if(!base||!db){toast('Aguarde a preparação da base.');return}$('#appWork').hidden=true;$('#welcome').hidden=false;$('#startFields').innerHTML=`<form id="sessionForm" class="fields"><div class="identity-fields"><label class="field">Matrícula<input name="employeeId" required maxlength="40" autocomplete="off" value="${esc(profile?.employeeId||'')}"></label><label class="field">Nome do avaliador<input name="collaborator" required autocomplete="name" maxlength="120" value="${esc(profile?.name||'')}"></label></div><p class="dialog-note">Matrícula e nome ficam salvos neste dispositivo para as próximas inspeções.</p><label class="field">Origem da inspeção<input name="origin" required maxlength="160" placeholder="Ex.: inspeção de trecho ou fiscalização de serviço"></label><label class="field">Foto da inspeção<input name="photo" type="file" accept="image/*"><small class="muted">Selecione uma foto da galeria ou tire uma foto pelo celular.</small></label><div class="button-row"><button id="startInspectionBtn" class="primary">Iniciar inspeção</button><button type="button" id="startHistoryBtn">Ver histórico</button></div></form>`;const inProgress=sessions.filter(v=>!v.end);$('#resumeList').innerHTML=inProgress.length?'<h2>Retomar inspeção</h2>'+inProgress.map(v=>`<button class="resume" data-resume="${v.id}">${esc(v.origin||v.name)} · ${date(v.start)}<small>${esc(v.collaborator)} · ${Object.keys(v.treatments).length} avaliações</small></button>`).join(''):'';$('#resumeList').querySelectorAll('[data-resume]').forEach(b=>b.onclick=()=>chooseSession(b.dataset.resume));$('#startHistoryBtn').onclick=()=>{showWork();setTab('history')};$('#sessionForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),name=String(f.get('collaborator')||'').trim(),employeeId=String(f.get('employeeId')||'').trim(),origin=String(f.get('origin')||'').trim();if(!name||!employeeId||!origin){toast('Preencha matrícula, nome e origem.');return}const file=f.get('photo');$('#startInspectionBtn').disabled=true;try{const photo=file?.size?await resizePhoto(file):null;profile={name,employeeId};localStorage.setItem('lc-profile',JSON.stringify(profile));const inspection={id:crypto.randomUUID(),collaborator:name,employeeId,origin,name:origin,photo,start:now(),end:null,version:base.version,treatments:{},lastPosition:null};await persist(inspection);sessions.push(inspection);activeId=inspection.id;localStorage.setItem('lc-active',activeId);position=null;showWork();setTab('nearby');toast('Inspeção iniciada')}catch(e){toast('Não foi possível iniciar. Confira a foto e tente novamente.');console.error(e)}finally{$('#startInspectionBtn').disabled=false}}}
function completeLegacy(inspection){openDialog('Completar identificação',`<form id="legacyForm" class="fields"><p class="dialog-note">Esta inspeção começou na versão anterior. Informe a matrícula para continuar. Avaliações anteriores permanecem com seus dados originais.</p><label class="field">Matrícula<input name="employeeId" required maxlength="40" value="${esc(profile?.employeeId||'')}"></label><label class="field">Nome<input name="name" required maxlength="120" value="${esc(inspection.collaborator)}"></label><button class="primary">Retomar inspeção</button></form>`);$('#legacyForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),employeeId=String(f.get('employeeId')||'').trim(),name=String(f.get('name')||'').trim();if(!employeeId||!name)return;for(const t of Object.values(inspection.treatments))if(t.employeeId===undefined)t.employeeId='';inspection.employeeId=employeeId;inspection.collaborator=name;inspection.origin=inspection.origin||inspection.name;profile={employeeId,name};localStorage.setItem('lc-profile',JSON.stringify(profile));await persist(inspection);$('#dialog').close();chooseSession(inspection.id)}}
function newSession(){showStart()}
function showWork(){$('#welcome').hidden=true;$('#appWork').hidden=false}
async function resizePhoto(file){if(!file.type.startsWith('image/'))throw Error('Selecione uma imagem');const url=URL.createObjectURL(file);try{const img=await new Promise((resolve,reject)=>{const image=new Image;image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Imagem não suportada'));image.src=url});const scale=Math.min(1,1200/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.8)}finally{URL.revokeObjectURL(url)}}
function editProfile(){openDialog('Cadastro do avaliador',`<form id="profileForm" class="fields"><label class="field">Matrícula<input name="employeeId" required maxlength="40" value="${esc(profile?.employeeId||'')}"></label><label class="field">Nome<input name="name" required maxlength="120" value="${esc(profile?.name||'')}"></label><p class="dialog-note">O cadastro será usado nas próximas inspeções. As avaliações anteriores e a inspeção atual mantêm a identificação original.</p><button class="primary">Salvar cadastro</button></form>`);$('#profileForm').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),name=String(f.get('name')||'').trim(),employeeId=String(f.get('employeeId')||'').trim();if(!name||!employeeId)return;profile={name,employeeId};localStorage.setItem('lc-profile',JSON.stringify(profile));$('#dialog').close();toast('Cadastro salvo para as próximas inspeções')}}
function setPosition(p){queryScope='near';localStorage.setItem('lc-scope',queryScope);resetFilters();p.track=p.track||tracks[p.trackId];position=p;const s=active();if(s&&!s.end){s.lastPosition=p;persist(s).catch(()=>{})}render();warning('')}
function settings(){openDialog('Configurações',`<form id="rangeForm" class="fields"><label class="field">Consulta<select id="scope" name="scope"><option value="near" ${queryScope==='near'?'selected':''}>Na faixa atual</option><option value="all" ${queryScope==='all'?'selected':''}>Todas as notas</option></select></label><label class="field">Alcance antes e depois<select name="preset"><option value="250" ${range===250?'selected':''}>250 metros</option><option value="500" ${range===500?'selected':''}>500 metros</option><option value="custom" ${![250,500].includes(range)?'selected':''}>Personalizado</option></select></label><label class="field">Valor personalizado em metros<input name="custom" type="number" min="1" max="50000" step="1" value="${range}"></label><p class="dialog-note">A distância é aplicada para cada lado, ao longo da quilometragem da mesma linha.</p><button class="primary">Salvar configuração</button><button type="button" id="editProfileBtn">Editar matrícula e nome</button></form>`);$('#editProfileBtn').onclick=editProfile;$('#rangeForm').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),v=f.get('preset')==='custom'?Number(f.get('custom')):Number(f.get('preset'));if(!Number.isInteger(v)||v<1||v>50000){toast('Informe um alcance entre 1 e 50.000 metros.');return}range=v;queryScope=f.get('scope')==='all'?'all':'near';localStorage.setItem('lc-range',range);localStorage.setItem('lc-scope',queryScope);$('#dialog').close();limit=60;render()}}
function kmInputMask(value,deleting=false){
 const text=String(value).trim();if(!text)return '';
 if(/^\d+[.,]\d{1,3}$/.test(text)){const km=C.manualKm(text);return km===null?text:C.fmtKm(km)}
 if(/^\d+\+\d{0,3}$/.test(text))return text;
 if(!/^\d+$/.test(text))return text;
 if(text.length<3)return text;
 if(text.length===3)return text+(deleting?'':'+');
 const split=text.length>6?text.length-3:3;
 return text.slice(0,split)+'+'+text.slice(split);
}
function formatKmInput(input,event){
 const before=input.value,start=input.selectionStart,end=input.selectionEnd;
 const deleting=event?.inputType?.startsWith('delete')||false,formatted=kmInputMask(before,deleting);
 if(formatted===before)return;
 const caret=offset=>{const digits=before.slice(0,offset).replace(/\D/g,'').length;let p=0,count=0;while(p<formatted.length&&count<digits){if(/\d/.test(formatted[p]))count++;p++}if(!deleting&&formatted[p]==='+')p++;return p};
 input.value=formatted;
 if(start!==null&&start!==undefined&&input.setSelectionRange)input.setSelectionRange(caret(start),caret(end));
}
function completeKmInput(input){
 let value=input.value.trim();if(/^\d+\+$/.test(value))value+='000';
 const km=C.manualKm(value);if(km!==null)input.value=C.fmtKm(km);
}
function bindCorrectionKm(){
 for(const id of ['km_inicial','km_final']){
  const input=$(`[name="change:${id}"]`);if(!input)continue;
  input.oninput=event=>formatKmInput(input,event);
  input.onblur=()=>{completeKmInput(input);input.dispatchEvent?.(new Event('change',{bubbles:true}))};
 }
}
function manual(){
 if(!tracks||!rail){toast('Aguarde a preparação da base.');return}
 openDialog('Informar trecho e quilômetro',`<form id="manualForm" class="fields"><label class="field">Quilômetro<input id="manualKm" name="km" required inputmode="numeric" placeholder="Ex.: 210+500 ou 210,500" value="${position?C.fmtKm(position.km):''}"></label><label class="field">Filtrar trecho ou ativo<input id="trackSearch" placeholder="Ex.: FBJ, LC1, FFP"></label><label class="field">Linha / ativo da referência<select id="trackSelect" name="track" required></select></label><p id="manualRangeInfo" class="dialog-note" aria-live="polite"></p><p class="dialog-note">A lista reúne linhas da base geográfica e ativos com notas na faixa informada. Referências da base de notas permitem consulta manual mesmo sem geometria GPS. Selecione uma referência para identificar a coordenação e o ramal. A consulta inclui as notas das linhas, AMVs e ativos compatíveis com a referência dentro da faixa, mesmo que você filtre a lista por nome. A localização manual não recebe coordenadas fictícias.</p><button id="manualSubmit" class="primary">Consultar faixa</button></form>`);
 const select=$('#trackSelect'),input=$('#manualKm');
 const references=k=>C.manualReferences(base.notes,tracks,rail,k,range);
 function updateTracks(preferred=select.value){
  const k=C.manualKm(input.value),q=$('#trackSearch').value.trim().toUpperCase();
  const refs=references(k).filter(r=>Object.values(r.track).join(' ').toUpperCase().includes(q));
  select.innerHTML='<option value="">'+(refs.length?'Selecione a linha / ativo da referência':'Nenhuma linha / ativo nesta faixa')+'</option>'+refs.map(r=>`<option value="${esc(r.key)}">${esc(r.track.asset+' · '+r.track.coord+' · '+(r.track.manualOnly?'Base de notas · sem geometria GPS':r.track.name))}</option>`).join('');
  select.value=refs.some(r=>r.key===preferred)?preferred:'';
  select.disabled=!refs.length;
  $('#manualSubmit').disabled=k===null||!refs.length;
  $('#manualRangeInfo').textContent=k===null?'Informe um km válido para filtrar as referências pela tolerância de ±'+range+' m.':'Faixa '+C.fmtKm(Math.max(0,k-range))+' a '+C.fmtKm(k+range)+' · ±'+range+' m · '+refs.length+' linhas / ativos compatíveis'+(refs.length?'':'. Não há geometria nem ativos com notas nesta faixa. Confira o km e o filtro de trecho.');
 }
 input.oninput=event=>{formatKmInput(input,event);updateTracks()};input.onblur=()=>{completeKmInput(input);updateTracks()};$('#trackSearch').oninput=()=>updateTracks();updateTracks(position?.manualReferenceKey||(position?.trackId!=null?'geo:'+position.trackId:''));
 $('#manualForm').onsubmit=e=>{e.preventDefault();const k=C.manualKm(input.value),ref=references(k).find(r=>r.key===select.value);if(k===null||!ref){toast('Selecione uma referência compatível com o km e a tolerância.');return}setPosition({trackId:ref.trackId,track:ref.track,manualReferenceKey:ref.key,km:k,source:'Manual',time:now(),lat:null,lon:null,accuracy:null});$('#dialog').close()}

}
function trackOptions(ids){return ids.map(i=>`<option value="${i}">${esc(tracks[i].asset+' · '+tracks[i].name+' · '+tracks[i].coord)}</option>`).join('')}
// Route-only references are original project data; they do not invent an SAP asset or a line.
async function loadRouteReferences(){
 const controller=new AbortController,timer=setTimeout(()=>controller.abort(),12000);
 try{const [trackList,data]=await Promise.all([fetch('gps-routes.json?v=45',{signal:controller.signal}).then(r=>{if(!r.ok)throw Error('Referências adicionais indisponíveis');return r.json()}),loadCompressed('gps-routes.bin.gz?v=45',true,controller.signal)]);if(!Array.isArray(trackList)||data.length%7)throw Error('Referências adicionais inválidas');return {tracks:trackList,rail:data}}
 catch(error){console.info('Complemento GPS indisponível; referências de ativos e consulta manual preservadas.',error);return null}
 finally{clearTimeout(timer)}
}
function gpsCandidates(latitude,longitude,accuracy){
 const detailed=C.candidates(rail,tracks,latitude,longitude,accuracy);if(detailed.length||!routeReferences)return detailed;
 return C.candidates(routeReferences.rail,routeReferences.tracks,latitude,longitude,accuracy).map(c=>({...c,track:routeReferences.tracks[c.trackId],trackId:null}));
}
async function gps(){
 if($('#gpsBtn').disabled)return;
 if(!rail||!tracks){toast('Aguarde a preparação da base.');return}
 if(!navigator.geolocation){warning('GPS indisponível. Informe trecho e km manualmente.');return}
 $('#gpsBtn').disabled=true;$('#gpsBtn').textContent='Obtendo localização…';
 try{
  const {fix:p,reused}=await LCGPS.read({allowRecent:true});
  const {latitude,longitude,accuracy}=p.coords;
  const choices=gpsCandidates(latitude,longitude,accuracy).map(c=>({...c,time:new Date(p.timestamp||Date.now()).toISOString(),gpsTime:new Date(p.timestamp||Date.now()).toISOString(),source:reused?'GPS recente confirmado':'GPS'}));
  if(!choices.length){warning('GPS obtido, mas sem referência ferroviária validada próxima. Informe trecho e km manualmente. A última posição foi mantida.');return}
  if(reused||accuracy>75||choices.length>1||choices.some(c=>c.track?.routeOnly||c.pointReference)){
   openDialog('Confirme o trecho',`<p class="dialog-note">${reused?'Nova leitura indisponível. O navegador forneceu uma posição de '+date(p.timestamp)+', obtida há menos de 1 minuto. Confirme se ainda está nesse local. ':accuracy>75?'O GPS está impreciso. ':'Confirme a referência ferroviária próxima. '}Pontos originais conservam o km informado na planilha, sem interpolação entre pontos isolados. Referências por coordenação e ramal não identificam uma linha ou ativo específico.</p><div class="fields">${choices.map((c,i)=>{const t=c.track||tracks[c.trackId];return `<button data-candidate="${i}">${esc(t.asset)}<br><small>${c.pointReference?'Ponto original · ':''}Km ${C.fmtKm(c.km)} · ${Math.round(c.distance)} m da referência · ${esc(t.name)}</small></button>`}).join('')}</div><div class="button-row"><button id="candidateManual">Informar manualmente</button></div>`);
   document.querySelectorAll('[data-candidate]').forEach(b=>b.onclick=()=>{setPosition(choices[Number(b.dataset.candidate)]);$('#dialog').close();if(reused||accuracy>75)warning((reused?'Leitura GPS recente confirmada. ':'')+'Precisão GPS ±'+Math.round(accuracy)+' m. Confirme a quilometragem em campo.')});$('#candidateManual').onclick=manual;
  }else setPosition(choices[0]);
 }catch(e){warning(e.code===1?'Permita a localização nas configurações do navegador, ou informe o km manualmente.':e.code===3?'O GPS não retornou uma posição dentro do prazo. Sem sinal, o navegador pode demorar a localizar. Tente novamente em local aberto ou informe o km manualmente. A última posição foi mantida.':'O navegador não conseguiu obter a localização. Tente em local aberto ou informe trecho e km manualmente. A última posição foi mantida.')}
 finally{$('#gpsBtn').disabled=false;$('#gpsBtn').textContent='◎ Atualizar localização'}
}
function locateCoordinates(lat,lon,accuracy,reference){const choices=gpsCandidates(lat,lon,accuracy);const matching=choices.filter(c=>{const t=c.track||tracks[c.trackId];return reference&&(reference.routeOnly?t.coord===reference.coord&&t.ramal===reference.ramal:C.sameRoute({asset:reference.asset,center:reference.coord},t))});if(reference?.manualOnly&&!matching.length)return {lat,lon,accuracy,km:null,source:'GPS',track:null,issue:'Sem geometria GPS para a referência manual'};const candidates=matching.length?matching:choices;if(!candidates.length)return {lat,lon,accuracy,km:null,source:'GPS',track:null};const first=candidates[0];if(candidates.some(c=>c.distance<=first.distance+10&&Math.abs(c.km-first.km)>100))return {lat,lon,accuracy,km:null,source:'GPS',track:null,issue:'Referência ferroviária ambígua'};return {...first,track:first.track||tracks[first.trackId]}}
async function freshSnapshot(reference){if(!navigator.geolocation)return {lat:null,lon:null,km:null,source:'GPS indisponível',track:null};try{const {fix}=await LCGPS.read({timeout:20000});const {latitude,longitude,accuracy}=fix.coords;return {...locateCoordinates(latitude,longitude,accuracy,reference),gpsTime:new Date(fix.timestamp||Date.now()).toISOString()}}catch(e){return {lat:null,lon:null,km:null,source:e.code===1?'GPS não autorizado':'GPS não obtido',track:null}}}
function photoLines(meta){const lines=[];if(Number.isFinite(meta?.lat)&&Number.isFinite(meta?.lon))lines.push('Lat '+meta.lat.toFixed(6)+' | Lon '+meta.lon.toFixed(6));else lines.push('Georreferência não disponível');lines.push(meta?.km!=null?'Km '+C.fmtKm(meta.km)+(meta.track?.ramal?' · '+meta.track.ramal:''):'Km não disponível');if(meta?.capturedAt)lines.push('Foto: '+(meta.dateLiteral||date(meta.capturedAt)));if(meta?.source)lines.push(meta.source);return lines}
async function stampPhoto(image,meta){const img=await new Promise((resolve,reject)=>{const i=new Image;i.onload=()=>resolve(i);i.onerror=reject;i.src=image});const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const cx=canvas.getContext('2d');cx.drawImage(img,0,0);const font=Math.max(12,Math.round(canvas.width*.023)),padding=Math.max(8,Math.round(canvas.width*.015)),lines=photoLines(meta);cx.font='600 '+font+'px sans-serif';const width=Math.min(canvas.width,Math.max(...lines.map(t=>cx.measureText(t).width))+padding*2),height=font*1.35*lines.length+padding*2,x=canvas.width-width,y=canvas.height-height;cx.fillStyle='rgba(0,0,0,.72)';cx.fillRect(x,y,width,height);cx.fillStyle='white';cx.textAlign='right';cx.textBaseline='top';lines.forEach((line,i)=>cx.fillText(line,canvas.width-padding,y+padding+i*font*1.35,width-padding*2));return canvas.toDataURL('image/jpeg',.85)}
async function photoMetadata(file,reference){const missing={lat:null,lon:null,km:null,source:'Foto da galeria · sem GPS no arquivo'};try{const data=await file.arrayBuffer(),v=new DataView(data);if(v.getUint16(0)!==0xffd8)return missing;let offset=2,tiff=-1;while(offset+4<v.byteLength){const marker=v.getUint16(offset);offset+=2;if(marker===0xffda||marker===0xffd9)break;const len=v.getUint16(offset);if(len<2||offset+len>v.byteLength)break;if(marker===0xffe1&&v.getUint32(offset+2)===0x45786966&&v.getUint16(offset+6)===0){tiff=offset+8;break}offset+=len}if(tiff<0)return missing;const little=v.getUint16(tiff)===0x4949;if(v.getUint16(tiff+2,little)!==42)return missing;const sizes={1:1,2:1,3:2,4:4,5:8,9:4,10:8};function ifd(relative){const o=tiff+relative,n=v.getUint16(o,little),tags={};if(n>256)throw Error('Invalid EXIF');for(let j=0;j<n;j++){const e=o+2+j*12,tag=v.getUint16(e,little),type=v.getUint16(e+2,little),count=v.getUint32(e+4,little),size=sizes[type];if(!size||count>10000)continue;const q=size*count<=4?e+8:tiff+v.getUint32(e+8,little);if(q+size*count>v.byteLength)continue;if(type===2){tags[tag]=new TextDecoder().decode(new Uint8Array(data,q,count)).replace(/\0+$/,'')}else{tags[tag]=[];for(let k=0;k<count;k++){const at=q+k*size;tags[tag].push(type===5?v.getUint32(at,little)/v.getUint32(at+4,little):type===3?v.getUint16(at,little):type===4?v.getUint32(at,little):v.getUint8(at))}}}return tags}const root=ifd(v.getUint32(tiff+4,little)),gps=root[0x8825]?ifd(root[0x8825][0]):{},exif=root[0x8769]?ifd(root[0x8769][0]):{};const dms=a=>a&&a.length===3?a[0]+a[1]/60+a[2]/3600:NaN,lat=dms(gps[2])*(gps[1]==='S'?-1:1),lon=dms(gps[4])*(gps[3]==='W'?-1:1);const literal=exif[0x9003]||root[0x132];const time=literal?{capturedAt:literal,dateLiteral:literal}:{};if(!['N','S'].includes(gps[1])||!['E','W'].includes(gps[3])||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return {...missing,...time};return {...locateCoordinates(lat,lon,undefined,reference),...time,source:'GPS original da foto (EXIF)'}}catch(e){return missing}}
// Stable correction contract: original notes and export columns stay unchanged.
const CHANGE_SCHEMA='notas-lc.alteracao.v1';
function correctionFields(n){
 const definitions=[
 ['anomalia','Anomalia','anomaly',['Texto code codific.','Texto breve para o código']],
 ['criticidade','Criticidade','priority',['Texto prioridade','Texto referente à prioridade']],
 ['observacao','Observação da nota','description',['Descrição','Texto breve']],
 ['km_inicial','Km inicial','start',['Marcador inic.','Dist.PP marc.','Marcador para o ponto de partida','Market Dist Start 2']],
 ['km_final','Km final','end',['Marcador final','Dist.PF marc.','Marcador para o ponto final','Maker Dist End 1']],
 ['codigo_anomalia','Código da anomalia','code',['Code codificação','Codificação 1']],
 ['centro','Centro','center',['Centro p/CenTrab.','Centro para centro de trabalho responsável']],
 ['tam','TAM / tipo de atividade de manutenção','tam',['Tipo da atividade de manutenção','Tipo de atividade de manutenção']],
 ['data_nota','Data da nota','date',['Data da nota']],
 ['numero_nota','Número da nota','id',['Nota','Número da nota']]
 ];
 const used=new Set(['Local de instalação','Local de instalação TPLNR']);
 const fields=definitions.map(([id,label,prop,columns])=>{columns.forEach(k=>used.add(k));return {id,label,columns:columns.filter(k=>Object.hasOwn(n.original||{},k)),value:prop==='start'||prop==='end'?(n[prop]==null?'':C.fmtKm(n[prop])):String(n[prop]??''),km:prop==='start'||prop==='end'}});
 for(const [column,value]of Object.entries(n.original||{}))if(!used.has(column)){fields.push({id:'original:'+column,label:column,columns:[column],value:String(value??'')})}
 if(!fields.some(f=>/^(lado|lado da anomalia|lado anomalia|lado do defeito)$/i.test(f.label.trim())))fields.push({id:'lado_anomalia',label:'Lado da anomalia',columns:[],value:C.noteSide(n)});
 return fields;
}
// Only these characteristics are offered for new corrections.
const CORRECTION_EDITABLE=new Set(['criticidade','observacao','km_inicial','km_final','codigo_anomalia','lado_anomalia']);
function editableCorrectionFields(n){return correctionFields(n).filter(f=>CORRECTION_EDITABLE.has(f.id)||/^(lado|lado da anomalia|lado anomalia|lado do defeito)$/i.test(f.label.trim()))}
function correctionSearchKey(value){return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim()}
function correctionOptionLabel(field,value){
 if(!value)return 'Não informado / limpar campo';
 if(field.id==='codigo_anomalia'){
  const names=[...new Set(base.notes.filter(n=>String(n.code??'')===value).map(n=>n.anomaly).filter(Boolean))];
  return value+(names.length?' · '+names.join(' / '):'');
 }
 return field.id==='tam'&&base.tam?.[value]?value+' · '+base.tam[value]:value;
}
function correctionOptionRows(items,current,query){
 const key=correctionSearchKey(query),matches=items.filter(item=>correctionSearchKey(item.label).includes(key));
 const shown=items.filter(item=>!key||item.value===current||matches.includes(item));
 return {html:shown.map(item=>`<option value="${esc(item.value)}" ${item.value===current?'selected':''}>${esc(item.label)}</option>`).join(''),count:matches.length};
}
function bindCorrectionSearch(n,t){
 $('#dialog').onpointerdown=event=>{for(const root of document.querySelectorAll('[data-correction-dropdown]'))if(!root.contains(event.target)){root.querySelector('details').open=false;root.querySelector('summary').setAttribute('aria-expanded','false')}};
 const previous=new Map((t?.alteracoes||[]).map(c=>[c.campo,String(c.para)]));
 for(const field of editableCorrectionFields(n)){
  const options=correctionOptions(field,n,previous.get(field.id)??field.value);if(!options)continue;
  const root=$(`[data-correction-dropdown="${field.id}"]`);if(!root?.querySelector)continue;
  const menu=root.querySelector('details'),search=root.querySelector('input[type="search"]'),select=root.querySelector('input[type="hidden"]'),summary=root.querySelector('summary'),list=root.querySelector('[role="listbox"]'),message=root.querySelector('[role="status"]');
  const items=options.map(value=>({value,label:correctionOptionLabel(field,value)}));
  const render=()=>{
   const key=correctionSearchKey(search.value),matches=items.filter(item=>correctionSearchKey(item.label).includes(key));
   list.innerHTML=matches.map(item=>`<button type="button" role="option" aria-selected="${item.value===select.value}" data-value="${esc(item.value)}">${esc(item.label)}${item.value===select.value?' ✓':''}</button>`).join('');
   message.textContent=matches.length?matches.length+' opções encontradas.':'Nenhuma opção encontrada.';
  };
  const close=()=>{menu.open=false;summary.setAttribute('aria-expanded','false')};
  menu.ontoggle=()=>{
   summary.setAttribute('aria-expanded',String(menu.open));
   if(menu.open){for(const other of document.querySelectorAll('[data-correction-dropdown]'))if(other!==root)other.querySelector('details').open=false;search.value='';render()}
  };
  search.oninput=render;
  const choose=(option,keyboard=false)=>{
   if(!option||!list.contains(option))return;
   const item=items.find(item=>item.value===option.dataset.value);if(!item)return;
   select.value=item.value;summary.querySelector('span').textContent=item.label;
   close();select.dispatchEvent(new Event('change',{bubbles:true}));
   if(keyboard)summary.focus({preventScroll:true});
  };
  // Commit touch and pen taps before a delayed click or keyboard dismissal can cancel them.
  // A drag must continue scrolling the list without selecting the item under the finger.
  let tap=null;
  list.onpointerdown=event=>{tap=event.isPrimary!==false&&event.button===0?{id:event.pointerId,x:event.clientX,y:event.clientY,option:event.target.closest('[role="option"]')}:null};
  list.onpointermove=event=>{if(tap&&event.pointerId===tap.id&&Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>10)tap=null};
  list.onpointercancel=()=>{tap=null};
  list.onpointerup=event=>{
   const pending=tap;tap=null;
   if(pending&&event.pointerId===pending.id&&event.target.closest('[role="option"]')===pending.option&&Math.hypot(event.clientX-pending.x,event.clientY-pending.y)<=10){event.preventDefault();choose(pending.option)}
  };
  list.onclick=event=>{choose(event.target.closest('[role="option"]'),event.detail===0)};
  root.onkeydown=event=>{
   if(event.key==='Escape'&&menu.open){event.preventDefault();event.stopPropagation();close();summary.focus({preventScroll:true})}
   if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)&&menu.open){
    const buttons=[...list.querySelectorAll('[role="option"]')];if(!buttons.length)return;
    if(event.target===search&&['Home','End'].includes(event.key))return;
    event.preventDefault();const index=buttons.indexOf(document.activeElement);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowDown'?Math.min(index+1,buttons.length-1):index<0?buttons.length-1:Math.max(index-1,0);buttons[next].focus();
   }
  };
  // Close through outside pointerdown or Escape; focus changes must not cancel option taps.
 }
}
// Enumerations use the current extraction; existing saved values are always retained.
function correctionOptions(field,n,current){
 const props={anomalia:'anomaly',criticidade:'priority',codigo_anomalia:'code',centro:'center',tam:'tam'};
 const categorical=/^(Criado por|Centro de trabalho responsável|Denominação do tipo de atividade de manutenção|Campo de ordenação|Nº equipamento EQUNR|Nome do responsável que adicionou o objeto|Nome completo da pessoa|Nome do autor da nota|lado|lado da anomalia|lado anomalia|lado do defeito)$/i;
 let values;
 if(props[field.id])values=base.notes.map(note=>note[props[field.id]]);
 else if(field.id==='lado_anomalia'||/^(lado|lado da anomalia|lado anomalia|lado do defeito)$/i.test(field.label))values=['Direito','Esquerdo','Direito e esquerdo','Não informado na base'];
 else if(categorical.test(field.label))values=base.notes.flatMap(note=>field.columns.map(column=>note.original?.[column]));
 else return null;
 if(field.id==='tam')values.push(...Object.keys(base.tam||{}));
 return [...new Set(['',field.value,current,...values].map(v=>String(v??'')))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));
}
function correctionDate(value){
 const s=String(value||'');if(!s)return '';
 const match=s.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/);if(match)return match[1];
 const br=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return br?`${br[3]}-${br[2]}-${br[1]}`:null;
}
function correctionControl(field,n,value){
 const name='change:'+field.id,options=correctionOptions(field,n,value);
 if(options){const items=options.map(v=>({value:v,label:correctionOptionLabel(field,v)})),label=correctionOptionLabel(field,value),id='correction-list-'+field.id;return `<div class="correction-control" data-correction-dropdown="${esc(field.id)}"><input type="hidden" name="${esc(name)}" value="${esc(value)}"><details class="correction-dropdown"><summary role="combobox" aria-label="${esc(field.label)}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${esc(id)}"><span>${esc(label)}</span><span aria-hidden="true">⌄</span></summary><div class="correction-dropdown-panel"><input type="search" data-correction-search="${esc(field.id)}" aria-label="Pesquisar ${esc(field.label)}" placeholder="Pesquisar ${esc(field.label.toLocaleLowerCase('pt-BR'))}…" autocomplete="off"><div id="${esc(id)}" role="listbox" aria-label="${esc(field.label)}"></div><small role="status" aria-live="polite"></small></div></details></div>`}
 if(field.id==='observacao')return `<textarea name="${esc(name)}">${esc(value)}</textarea>`;
 if((field.id==='data_nota'||/^Data /i.test(field.label))&&correctionDate(value)!==null)return `<input type="date" name="${esc(name)}" value="${esc(correctionDate(value))}">`;
 return `<input name="${esc(name)}" value="${esc(value)}" ${field.km?'inputmode="numeric" placeholder="Ex.: 210+500"':''}>`;
}
function correctionValues(n,form,previous=[]){
 const fields=editableCorrectionFields(n),editableIds=new Set(fields.map(f=>f.id));
 const changes=previous.filter(c=>!editableIds.has(c.campo));
 for(const field of fields){
  let value=String(form.get('change:'+field.id)??field.value);
  if((field.id==='data_nota'||/^Data /i.test(field.label))&&correctionDate(field.value)!==null&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
   if(value===correctionDate(field.value))value=field.value;
   else if(/^\d{2}\/\d{2}\/\d{4}$/.test(field.value)){const [y,m,d]=value.split('-');value=d+'/'+m+'/'+y}
   else if(field.value.includes('T'))value+=field.value.slice(10);
  }
  if(field.km&&value.trim()){
   const km=C.manualKm(value);if(km===null||!Number.isSafeInteger(km)||km<0)throw Error(field.label+': informe um km válido, como 210+500.');
   value=C.fmtKm(km);
  }else if(field.km)value='';
  if(value!==field.value)changes.push({campo:field.id,colunas:field.columns,originais:Object.fromEntries(field.columns.map(k=>[k,n.original[k]])),de:field.value,para:value});
 }
 return changes;
}
function correctionText(n,changes){return JSON.stringify({schema:CHANGE_SCHEMA,nota:displayNoteId(n.id),alteracoes:changes})}
function correctionFieldChanged(field,value){
 value=String(value??'');
 if(field.km&&value.trim()){const km=C.manualKm(value);if(km!==null&&Number.isSafeInteger(km)&&km>=0)value=C.fmtKm(km)}
 return value!==field.value;
}
function syncCorrectionHighlights(n){
 for(const field of editableCorrectionFields(n)){
  const control=$(`[name="change:${field.id}"]`),changed=correctionFieldChanged(field,control?control.value:field.value);
  $(`[data-correction-field="${field.id}"]`)?.classList.toggle('correction-changed',changed);
  const indicator=$(`[data-correction-indicator="${field.id}"]`);if(indicator)indicator.hidden=!changed;
 }
}
function correctionEditor(n,t){
 const previous=new Map((t?.status==='Alterar'?t.alteracoes||[]:[]).map(c=>[c.campo,c.para]));
 return `<fieldset id="correctionEditor" class="fields" hidden disabled><legend>Alterações solicitadas na nota</legend><p class="dialog-note">Edite as características que precisam de correção. O ativo permanece bloqueado. Os dados originais serão preservados.</p><label class="field">Ativo (não pode ser alterado)<input value="${esc(n.asset)}" disabled></label>${editableCorrectionFields(n).map(f=>{const value=previous.has(f.id)?String(previous.get(f.id)):f.value,changed=correctionFieldChanged(f,value);return `<div class="field${changed?' correction-changed':''}" data-correction-field="${esc(f.id)}"><span>${esc(f.label)} <small class="correction-change-indicator" data-correction-indicator="${esc(f.id)}" ${changed?'':'hidden'}>Alterado</small></span>${correctionControl(f,n,value)}</div>`}).join('')}<p class="dialog-note">As alterações serão registradas automaticamente na tratativa, com o valor anterior e o solicitado de cada campo.</p>${t?.status==='Alterar'&&!t.alteracoes?`<details><summary>Tratativa anterior (registro antigo)</summary><p>${esc(t.text||'')}</p></details>`:''}<details><summary>Prévia do registro padronizado</summary><pre id="correctionPreview" class="correction-preview"></pre></details></fieldset>`;
}
const ATGMS_NOTICE='Nota de ATGMS (YAG). Nesta conferência, registre apenas “Manter” e, se necessário, anexe uma foto. O atendimento e a conclusão desta nota dependem da análise do especialista após uma nova passagem do ATGMS.';
const isATGMSNote=n=>String(n.tam??'').trim().toUpperCase()==='YAG';
const treatmentOptions=n=>isATGMSNote(n)?['Manter']:['Inexistente','Tratada','Alterar','Manter'];
function openNote(n){
 const yag=isATGMSNote(n),s=active(),t=s?.treatments[n.id],readonly=!editable(),openedAt=now(),reference=position&&(position.track||tracks[position.trackId]),clickSnapshot=readonly?null:freshSnapshot(reference);let evidence=t?.evidencePhoto||null,evidenceMeta=t?.evidenceMeta||null,cameraStream=null;
 openDialog('Nota '+displayNoteId(n.id),`<dl class="details-grid"><div><dt>Anomalia</dt><dd>${esc(n.anomaly)}</dd></div><div><dt>Lado da anomalia na nota</dt><dd>${esc(C.noteSide(n))}</dd></div><div><dt>Criticidade</dt><dd>${esc(C.criticidade(n.priority)||'Não informada')}</dd></div><div><dt>Km inicial</dt><dd>${esc(C.fmtKm(n.start))}</dd></div><div><dt>Km final</dt><dd>${esc(C.fmtKm(n.end))}</dd></div><div><dt>Ativo</dt><dd>${esc(n.asset)}</dd></div><div><dt>Ordenação</dt><dd>${esc(String(n.original?.['Campo de ordenação']??'').trim()||'Não informado na base')}</dd></div><div><dt>TAM / origem</dt><dd>${esc(n.tam||'Não informado')} · ${esc(n.tam?(base.tam[n.tam]||'Código sem referência'):'Sem TAM na extração')}</dd></div><div><dt>Data da Nota</dt><dd>${esc(n.date)}</dd></div><div><dt>Código da anomalia</dt><dd>${esc(n.code||'Não informado')}</dd></div></dl>${yag?`<p class="warning" role="note">${ATGMS_NOTICE}</p>`:''}<details class="observation"><summary>Observações da Nota</summary>${n.description||!n.longText?`<p>${esc(n.description||'Não preenchidas na extração.')}</p>`:''}${n.longText&&n.longText!==n.description?`<p><strong>Texto longo da nota</strong><br>${esc(n.longText)}</p>`:''}${!n.longText&&/^\d+$/.test(String(n.description||''))?'<small>A extração contém um valor numérico neste campo; o texto original não foi disponibilizado.</small>':''}</details>${readonly?`<div class="observation"><strong>${esc(t?.status||'Sem tratativa')}</strong><p>${esc(t?.text||'')}</p>${evidence?`<img class="evidence-preview" src="${esc(evidence)}" alt="Evidência da Nota ${esc(displayNoteId(n.id))}">`:''}</div><p class="dialog-note">${s?.end?'Conferência concluída. Consulte ou exporte no histórico.':'Inicie uma conferência para registrar uma tratativa.'}</p>${!s?'<button id="startFromNote" class="primary">Iniciar inspeção</button>':''}`:`<form id="treatmentForm" class="fields"><label class="field">Sua constatação</label><div class="choices">${treatmentOptions(n).map(v=>`<label><input type="radio" name="status" value="${v}" required ${t?.status===v?'checked':''}>${v}</label>`).join('')}</div><label id="treatmentTextField" class="field">Texto livre da tratativa (opcional)<textarea name="text" maxlength="20000" placeholder="Descreva a constatação, o serviço ou a alteração necessária.">${esc(t?.status==='Alterar'&&t?.alteracoes?'':t?.text||'')}</textarea></label>${correctionEditor(n,t)}<p id="clickLocationInfo" class="dialog-note">Registrando localização no clique…</p><button id="cameraEvidence" type="button">Tirar foto de evidência</button><div id="cameraPanel" hidden><video id="evidenceVideo" autoplay playsinline muted></video><div class="button-row"><button type="button" id="captureEvidence">Fotografar</button><button type="button" id="cancelCamera">Cancelar câmera</button></div></div><label class="field">Foto da galeria (opcional)<input id="evidenceInput" type="file" accept="image/*"><small>A localização da galeria será lida do arquivo, quando disponível. A evidência será incluída no PDF.</small></label><div id="evidencePreview"></div><button id="removeEvidence" type="button" class="text-button" ${evidence?'':'hidden'}>Remover foto</button><p class="dialog-note" ${yag?'hidden':''}>“Manter” confirma que a Nota permanece como está e dispensa observações. “Alterar” registra uma solicitação à coordenação. Os dados originais da MRS permanecem preservados.</p><p id="treatmentError" class="warning error" role="alert" tabindex="-1" hidden></p><div class="button-row"><button id="saveTreatment" type="submit" class="primary">Salvar tratativa</button>${t?'<button type="button" class="danger" id="removeTreatment">Remover tratativa</button>':''}</div></form>`}`);
 if($('#startFromNote'))$('#startFromNote').onclick=newSession;if(readonly)return;
 bindCorrectionSearch(n,t);bindCorrectionKm();
 const syncCorrection=()=>{
  const changing=!yag&&$('#treatmentForm input[name="status"]:checked')?.value==='Alterar';
  $('#correctionEditor').hidden=!changing;$('#correctionEditor').disabled=!changing;
  $('#treatmentTextField').hidden=changing||yag;$('#treatmentTextField textarea').disabled=changing||yag;
  if(changing){syncCorrectionHighlights(n);try{$('#correctionPreview').textContent=correctionText(n,correctionValues(n,new FormData($('#treatmentForm')),t?.status==='Alterar'?t.alteracoes||[]:[]))}catch(error){$('#correctionPreview').textContent=error.message}}
 };
 $('#treatmentForm').addEventListener('change',syncCorrection);$('#correctionEditor').addEventListener('input',syncCorrection);syncCorrection();

 const drawEvidence=()=>{$('#evidencePreview').innerHTML=evidence?`<img class="evidence-preview" src="${esc(evidence)}" alt="Evidência da Nota ${esc(displayNoteId(n.id))}">`:'';$('#removeEvidence').hidden=!evidence};drawEvidence();
 let photoPending=null;
 clickSnapshot.then(snapshot=>{if($('#clickLocationInfo'))$('#clickLocationInfo').textContent='Clique: '+date(openedAt)+' · '+(snapshot.lat!=null?'GPS obtido'+(snapshot.accuracy!=null?' · ±'+Math.round(snapshot.accuracy)+' m':''):snapshot.source)});
 const stopCamera=()=>{cameraStream?.getTracks().forEach(track=>track.stop());cameraStream=null;$('#cameraPanel').hidden=true};$('#dialog').addEventListener('close',stopCamera,{once:true});
 $('#cameraEvidence').onclick=async()=>{try{stopCamera();cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});$('#cameraPanel').hidden=false;$('#evidenceVideo').srcObject=cameraStream;await $('#evidenceVideo').play()}catch(e){stopCamera();toast('Câmera indisponível. Você pode selecionar uma foto da galeria.')}};
 $('#cancelCamera').onclick=stopCamera;
 $('#captureEvidence').onclick=()=>{const video=$('#evidenceVideo');if(!video.videoWidth){toast('Aguarde a imagem da câmera.');return}const capturedAt=now(),locationPromise=freshSnapshot(reference),canvas=document.createElement('canvas'),scale=Math.min(1,1200/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);const raw=canvas.toDataURL('image/jpeg',.85);stopCamera();$('#saveTreatment').disabled=true;$('#removeEvidence').disabled=true;photoPending=locationPromise.then(async snapshot=>{evidenceMeta={...snapshot,capturedAt,source:'GPS solicitado na captura'};if(snapshot.lat==null)evidenceMeta.source=snapshot.source+' na captura';evidence=await stampPhoto(raw,evidenceMeta);drawEvidence()}).catch(()=>toast('Não foi possível preparar a foto.')).finally(()=>{$('#saveTreatment').disabled=false;$('#removeEvidence').disabled=false;photoPending=null})};
 $('#evidenceInput').onchange=()=>{const file=$('#evidenceInput').files?.[0];if(!file)return;$('#saveTreatment').disabled=true;$('#removeEvidence').disabled=true;photoPending=Promise.all([resizePhoto(file),photoMetadata(file,reference)]).then(async([image,meta])=>{evidenceMeta=meta;evidence=await stampPhoto(image,meta);drawEvidence()}).catch(error=>{toast('Não foi possível ler a foto. Selecione uma imagem compatível.');console.error(error)}).finally(()=>{$('#saveTreatment').disabled=false;$('#removeEvidence').disabled=false;photoPending=null})};
 $('#removeEvidence').onclick=()=>{evidence=null;evidenceMeta=null;$('#evidenceInput').value='';drawEvidence()};
 const treatmentError=message=>{const box=$('#treatmentError');box.textContent=message;box.hidden=false;box.focus({preventScroll:true});box.scrollIntoView({block:'nearest',behavior:'smooth'});toast(message)};
 $('#treatmentForm').onsubmit=async e=>{e.preventDefault();$('#treatmentError').hidden=true;if(photoPending)await photoPending;const f=new FormData(e.target),status=f.get('status');let text=String(f.get('text')||'').trim(),alteracoes=null;if(!treatmentOptions(n).includes(status)){treatmentError(yag?'Notas de ATGMS (YAG) permitem apenas Manter e foto.':'Selecione uma constatação válida.');return}if(yag)text='';if(status==='Alterar'){try{alteracoes=correctionValues(n,f,t?.status==='Alterar'?t.alteracoes||[]:[])}catch(error){treatmentError(error.message);return}if(!alteracoes.length){treatmentError('Nenhuma alteração foi selecionada. Escolha um novo valor em pelo menos uma característica da nota e toque em Salvar tratativa.');return}text=correctionText(n,alteracoes)}if(Object.values(s.treatments).some(v=>v.note.id===n.id&&v.note.index!==n.index)){toast('Este número de Nota está duplicado na base. Revise os registros antes de tratá-lo.');return}$('#saveTreatment').disabled=true;const snapshot=await clickSnapshot;const old=s.treatments[n.id];s.treatments[n.id]={...(old||{}),note:JSON.parse(JSON.stringify(n)),status,text,alteracoes,evidencePhoto:evidence,evidenceMeta,collaborator:s.collaborator,employeeId:s.employeeId||'',time:openedAt,clickTime:openedAt,savedTime:now(),position:snapshot,version:base.version};$('#saveTreatment').disabled=true;try{await persist(s);stopCamera();$('#dialog').close();render();toast('Tratativa salva neste dispositivo')}catch(error){if(old)s.treatments[n.id]=old;else delete s.treatments[n.id];$('#saveTreatment').disabled=false;treatmentError('Não foi possível salvar a tratativa neste dispositivo. Tente novamente.')}};
 const remove=$('#removeTreatment');if(remove)remove.onclick=()=>{openDialog('Remover tratativa?',`<p>Remover a avaliação da Nota ${esc(displayNoteId(n.id))} desta conferência? A Nota continuará na base.</p><button id="confirmRemove" class="danger">Confirmar remoção</button>`);$('#confirmRemove').onclick=async()=>{const old=s.treatments[n.id];delete s.treatments[n.id];try{await persist(s);$('#dialog').close();render()}catch(e){s.treatments[n.id]=old}}}
}

function finish(){const s=active();if(!s)return;const ts=Object.values(s.treatments);openDialog(s.end?'Relatório da conferência':'Revisar e finalizar inspeção',`<p><strong>${esc(s.name)}</strong><br>${esc(s.collaborator)} · Matrícula ${esc(s.employeeId||'Não informada')}</p><div class="details-grid">${['Tratada','Inexistente','Alterar','Manter'].map(v=>`<div><span class="badge">${v}</span><p>${ts.filter(t=>t.status===v).length} Notas</p></div>`).join('')}</div><p class="dialog-note">Tratadas e inexistentes são indicações para análise de conclusão pela assistente. Alterações são encaminhadas separadamente. “Manter” não indica encerramento. Notas não avaliadas não recebem classificação. O relatório não encerra Notas no sistema da MRS.</p>${!s.end?'<button id="confirmFinish" class="primary">Confirmar finalização</button>':''}<div class="button-row"><button id="pdfBtn">Baixar PDF</button><button id="csvBtn">Baixar CSV</button><button id="shareBtn">Compartilhar PDF e CSV</button></div><p class="dialog-note">O botão Compartilhar PDF e CSV envia os dois arquivos juntos ao aplicativo escolhido. As conferências continuam salvas. Para importar CSV no Excel, use UTF-8 e separador ponto e vírgula; defina identificadores e códigos como Texto.</p><p id="exportMessage" class="muted"></p><button id="clearCacheBtn" class="text-button small" ${s.end?'':'hidden'}>Limpar cache</button><div id="cacheConfirm" class="warning" hidden>Esta ação apaga TODO o histórico do Notas LC neste aparelho: inspeções finalizadas e em andamento, avaliações, fotos, matrícula, nome e configurações, além dos arquivos offline. Exporte os relatórios que deseja guardar antes de continuar. A exclusão não pode ser desfeita. Os arquivos já baixados e os dados de outros aparelhos permanecem. O histórico de páginas visitadas do navegador não pode ser apagado por este botão. Será necessário abrir novamente com internet.<div class="button-row"><button id="confirmClearCache" class="danger">Apagar histórico e cache</button><button id="cancelClearCache">Cancelar</button></div></div>`);$('#clearCacheBtn').onclick=()=>{$('#cacheConfirm').hidden=false};$('#cancelClearCache').onclick=()=>{$('#cacheConfirm').hidden=true};$('#confirmClearCache').onclick=clearAppCache;const done=async()=>{if(!s.end){s.end=now();try{await persist(s);render()}catch(e){s.end=null;throw e}}};if($('#confirmFinish'))$('#confirmFinish').onclick=async()=>{await done();$('#confirmFinish').hidden=true;$('#exportMessage').textContent='Inspeção finalizada. Baixe ou compartilhe os dois arquivos.';$('#clearCacheBtn').hidden=false};$('#pdfBtn').onclick=async()=>{await done();await downloadPdf(s)};$('#csvBtn').onclick=async()=>{await done();downloadCsv(s)};$('#shareBtn').onclick=async()=>{await done();await exportFiles(s,true)}}
const filename=s=>'Notas_LC_'+s.start.slice(0,10)+'_'+s.id.slice(0,8);
function reportTreatmentText(t){
 if(t.status!=='Alterar')return t.text;
 try{const value=JSON.parse(t.text);if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.hasOwn(value,'nota')){value.nota=displayNoteId(value.nota);return JSON.stringify(value)}}catch{}
 return t.text;
}

function csvBlob(s){const headers=['Inspeção','Colaborador','Matrícula','Origem da inspeção','Início conferência','Conclusão conferência','Base conferência','Número da Nota','Ativo','Km inicial','Km final','Criticidade','Código anomalia','Anomalia','TAM','Descrição original','Tratativa','Texto livre','Data avaliação','Base avaliação','Origem localização','Ativo localização','Km avaliação','Latitude','Longitude','Precisão GPS metros','Lado da anomalia','Data/hora clique avaliar nota','Data/hora leitura GPS do clique','Data/hora gravação'];const records=Object.values(s.treatments);const rows=records.map(t=>{const p=t.position,track=p&&(p.track||tracks[p.trackId]);return [s.name,t.collaborator,t.employeeId??s.employeeId??'',s.origin||s.name,s.start,s.end,s.version,displayNoteId(t.note.id),t.note.asset,C.fmtKm(t.note.start),C.fmtKm(t.note.end),C.criticidade(t.note.priority),t.note.code,t.note.anomaly,t.note.tam,t.note.description,t.status,reportTreatmentText(t),t.time,t.version,p?.source,track?.asset,p?C.fmtKm(p.km):'',t.clickTime?p?.lat:null,t.clickTime?p?.lon:null,t.clickTime?p?.accuracy:null,C.noteSide(t.note),t.clickTime||'',t.clickTime?p?.gpsTime||'':'',t.savedTime||'']});if(!records.length){const empty=Array(headers.length).fill('');[s.name,s.collaborator,s.employeeId||'',s.origin||s.name,s.start,s.end,s.version].forEach((v,i)=>empty[i]=v);empty[headers.indexOf('Tratativa')]='Nenhuma Nota avaliada';rows.push(empty)}const safe=v=>{let z=String(v??'');if(/^[=+@-]/.test(z)&&!/^-[0-9]+(?:\.[0-9]+)?$/.test(z))z="'"+z;return '"'+z.replace(/"/g,'""')+'"'};return new Blob(['\ufeff'+[headers.map((h,i)=>(i>=7&&i<=15||i===26?'NOTA ORIGINAL | ':'INSPEÇÃO | ')+h),...rows].map(r=>r.map(safe).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'})}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function downloadCsv(s){downloadBlob(csvBlob(s),filename(s)+'.csv')}
async function pdfBlob(s){const {PDFDocument,StandardFonts,rgb,PDFName,PDFString}=PDFLib,pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);const photo=s.photo?await pdf.embedJpg(s.photo):null;let page,y;const W=595,H=842,M=32;const clean=v=>String(v??'').replace(/[^\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022]/g,' ');function text(v,x,yy,size=9,f=font,color=rgb(.12,.2,.28)){page.drawText(clean(v),{x,y:yy,size,font:f,color})}function wrap(v,width,size=9){const lines=[];for(const paragraph of clean(v).replace(/\r/g,'').split('\n')){let line='';for(const word of paragraph.split(' ')){const candidate=line?line+' '+word:word;if(font.widthOfTextAtSize(candidate,size)<=width){line=candidate;continue}if(line){lines.push(line);line=''}for(const char of word){if(font.widthOfTextAtSize(line+char,size)>width){lines.push(line);line=''}line+=char}}lines.push(line)}return lines}function newPage(){page=pdf.addPage([W,H]);page.drawRectangle({x:0,y:H-70,width:W,height:70,color:rgb(.025,.21,.38)});text('MRS | NOTAS LC - CONFERÊNCIA EM CAMPO',M,H-30,13,bold,rgb(1,1,1));text(wrap(s.name,W-2*M,10)[0],M,H-49,10,font,rgb(1,1,1));y=H-90;for(const line of wrap('Avaliador: '+s.collaborator+' | Matrícula: '+(s.employeeId||'Não informada'),W-2*M)){text(line,M,y);y-=12}for(const line of wrap('Origem: '+(s.origin||s.name),W-2*M)){text(line,M,y);y-=12}y-=3;text('Início: '+date(s.start)+' | Conclusão: '+date(s.end),M,y);y-=15;text('Base: '+s.version+' | Indicações para avaliação da coordenação',M,y);y-=20;if(photo&&pdf.getPageCount()===1){const dims=photo.scale(Math.min(160/photo.width,115/photo.height));page.drawImage(photo,{x:M,y:y-dims.height,width:dims.width,height:dims.height});y-=dims.height+22}text('NOTA / ATIVO / LOCALIZAÇÃO',M,y,9,bold);text('TRATATIVA / ANOMALIA / OBSERVAÇÕES',M+220,y,9,bold);y-=10;page.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:1,color:rgb(.7,.77,.82)});y-=15}newPage();const ts=Object.values(s.treatments).sort((a,b)=>['Tratada','Inexistente','Alterar','Manter'].indexOf(a.status)-['Tratada','Inexistente','Alterar','Manter'].indexOf(b.status)||a.note.id.localeCompare(b.note.id));if(!ts.length)text('Nenhuma Nota avaliada nesta inspeção.',M,y,11,bold);for(const t of ts){const n=t.note,p=t.position,tr=p&&(p.track||tracks[p.trackId]);const image=t.evidencePhoto?await pdf.embedJpg(t.evidencePhoto):null,dims=image?image.scale(Math.min((W-2*M-220)/image.width,220/image.height)):null;let evidenceDone=!image;const left=wrap('Nota '+displayNoteId(n.id)+'\n'+n.asset+'\nKm '+C.fmtKm(n.start)+' a '+C.fmtKm(n.end)+'\nCriticidade: '+(C.criticidade(n.priority)||'Não informada')+'\nTAM: '+(n.tam||'Não informado')+'\nAvaliador: '+t.collaborator+' | Matrícula: '+((t.employeeId??s.employeeId)||'Não informada')+'\n'+(t.clickTime?'Clique avaliar: '+date(t.clickTime):'Avaliação (registro antigo): '+date(t.time))+'\nBase: '+t.version+'\n'+(p?.gpsTime?'GPS lido: '+date(p.gpsTime)+'\n':'')+(p? p.source+' - km '+C.fmtKm(p.km)+(t.clickTime?'':' (última consulta; registro antigo)')+'\n'+(tr?.asset||'')+'\n'+(p.lat!=null?'Lat '+p.lat+' | Lon '+p.lon:'Sem coordenadas')+(p.accuracy!=null?'\nPrecisão GPS: '+Math.round(p.accuracy)+' m':''):'Localização não registrada'),205,8);const right=wrap(t.status+'\n'+n.anomaly+'\nLado na nota: '+C.noteSide(n)+'\nCódigo: '+(n.code||'Não informado')+'\n'+(reportTreatmentText(t)||'Sem observação adicional.'),W-2*M-220,9);let cursor=0;while(cursor<Math.max(left.length,right.length)){if(y<95)newPage();const top=y,available=Math.floor((y-70)/12),count=Math.min(available,Math.max(left.length,right.length)-cursor);for(let j=0;j<count;j++){if(left[cursor+j])text(left[cursor+j],M,y-j*12,8);if(right[cursor+j])text(right[cursor+j],M+220,y-j*12,9)}const rightEnd=Math.max(0,Math.min(count,right.length-cursor)),photoTop=top-rightEnd*12-8;let photoBottom=null;if(!evidenceDone&&cursor+count>=right.length&&photoTop-dims.height-30>=65){text('Evidência da Nota '+displayNoteId(n.id),M+220,photoTop,9,bold);page.drawImage(image,{x:M+220,y:photoTop-15-dims.height,width:dims.width,height:dims.height});photoBottom=photoTop-15-dims.height-12;evidenceDone=true}y=Math.min(top-count*12,photoBottom??Infinity);cursor+=count;if(cursor<Math.max(left.length,right.length)){newPage();text('Continuação da Nota '+displayNoteId(n.id),M,y,9,bold);y-=18}}if(!evidenceDone){newPage();text('Evidência da Nota '+displayNoteId(n.id),M+220,y,9,bold);y-=15;page.drawImage(image,{x:M+220,y:y-dims.height,width:dims.width,height:dims.height});y-=dims.height+15}if(p?.lat!=null&&p?.lon!=null){if(y<75)newPage();text('Abrir mapa',M,y,9,font,rgb(.04,.3,.65));const link=pdf.context.register(pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[M,y-2,M+80,y+10],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFString.of('https://www.google.com/maps/search/?api=1&query='+p.lat+','+p.lon)}}));page.node.addAnnot(link);y-=15}page.drawLine({start:{x:M,y:y-4},end:{x:W-M,y:y-4},thickness:.5,color:rgb(.8,.85,.9)});y-=20}const pages=pdf.getPages();pages.forEach((pg,i)=>pg.drawText('Página '+(i+1)+' de '+pages.length+' | Registro de campo; não comprova encerramento no sistema MRS.',{x:M,y:25,size:8,font}));return new Blob([await pdf.save()],{type:'application/pdf'})}
async function downloadPdf(s){try{$('#exportMessage').textContent='Gerando PDF…';const blob=await pdfBlob(s);downloadBlob(blob,filename(s)+'.pdf');$('#exportMessage').textContent='PDF gerado.'}catch(e){toast('Não foi possível gerar o PDF. Seus registros continuam salvos.');console.error(e)}}
async function exportFiles(s,share){try{$('#exportMessage').textContent='Preparando arquivos…';const pdf=await pdfBlob(s),csv=csvBlob(s),files=[new File([pdf],filename(s)+'.pdf',{type:'application/pdf'}),new File([csv],filename(s)+'.csv',{type:'text/csv'})];if(share&&navigator.canShare?.({files})){await navigator.share({files,title:s.name});$('#exportMessage').textContent='Arquivos enviados para compartilhamento.'}else{downloadBlob(pdf,files[0].name);downloadBlob(csv,files[1].name);$('#exportMessage').innerHTML='PDF e CSV preparados. Se o navegador permitir apenas um download por vez, use os botões individuais.'}}catch(e){if(e.name!=='AbortError'){toast('Falha na exportação. Use os botões individuais.');console.error(e)}}}
async function clearAppCache(){
 if(clearingData)return;
 if(!active()?.end){toast('Finalize a inspeção antes de limpar o cache.');return}
 clearingData=true;
 baseCheckController?.abort();baseDownloadController?.abort();
 $('#confirmClearCache').disabled=true;
 let historyCleared=false;
 try{
  if(baseDownloadTask)await baseDownloadTask;
  pendingBaseDataset=null;availableBaseStatus=null;$('#baseUpdatePanel').hidden=true;showBaseCurrent(false);
  await saveQueue;
  await new Promise((resolve,reject)=>{
   const transaction=db.transaction('sessions','readwrite');
   transaction.objectStore('sessions').clear();
   transaction.oncomplete=resolve;
   transaction.onerror=transaction.onabort=()=>reject(transaction.error||Error('Falha ao apagar o histórico'));
  });
  historyCleared=true;
  sessions=[];activeId=null;position=null;profile=null;range=500;
  const failures=[];
  try{await LCBaseUpdates.clear()}catch(error){failures.push(error)}
  for(const storageName of ['localStorage','sessionStorage'])try{
   const storage=window[storageName];
   if(storage)for(const key of ['lc-profile','lc-range','lc-active'])storage.removeItem(key);
  }catch(e){failures.push(e)}
  // Wait for offline preparation so it cannot repopulate a cache after deletion.
  await offlineSetup;
  if('serviceWorker'in navigator)try{
   const scope=new URL('./',window.location.href).href;
   for(const registration of await navigator.serviceWorker.getRegistrations())if(registration.scope===scope)await registration.unregister();
  }catch(e){failures.push(e)}
  if('caches'in window)try{
   for(const key of await caches.keys())if(key.startsWith('notas-lc-'))await caches.delete(key);
  }catch(e){failures.push(e)}
  offlineReady=false;resetFilters();render();showStart();
  $('#saveInfo').textContent='Histórico local apagado';
  $('#connection').textContent='Arquivos offline removidos · reabra com internet';
  openDialog(failures.length?'Histórico apagado · limpeza parcial':'Histórico e cache apagados',
   `<p>As inspeções, avaliações e fotos deste aparelho foram apagadas.</p><p>${failures.length?'Não foi possível concluir a limpeza do cadastro, das configurações ou dos arquivos offline. Para completar, apague os dados deste site nas configurações do navegador.':'O cadastro, as configurações e os arquivos offline também foram removidos. Reabra o site com internet para preparar o uso offline.'}</p><p class="dialog-note">Arquivos já baixados e dados de outros aparelhos permanecem. O histórico de páginas visitadas é gerenciado pelo navegador.</p>`);
  if(failures.length)console.error('Limpeza parcial',failures);
 }catch(e){toast(historyCleared?'Histórico apagado. Complete a limpeza dos dados do site nas configurações do navegador.':'Não foi possível apagar o histórico. Tente novamente.');console.error(e)}
 finally{clearingData=false;$('#confirmClearCache').disabled=false}
}
let currentBaseStatus=null,availableBaseStatus=null,pendingBaseDataset=null,baseDownloadTask=null;
let baseCheckController=null,baseDownloadController=null,lastBaseCheck=0,dismissedBaseSignature='';
const baseDate=value=>String(value||'').split('-').reverse().join('/');
function renderBaseIdentity(){
 const excluded=base.notes.filter(n=>n.locationIssue).length;
 $('#baseInfo').textContent='Base '+base.version+' · '+(base.notes.length-excluded)+' Notas com km · '+excluded+' sem km utilizável';
 $('.brand strong').textContent='Notas em campo · Base '+baseDate(base.version);
 document.title='Notas LC · Base '+baseDate(base.version);
}
async function loadCurrentBase(){
 let saved=null;try{saved=await LCBaseUpdates.read()}catch(error){console.info('Base adicional indisponível; usando arquivos offline.',error)}
 if(saved){currentBaseStatus=saved.status;return C.parseBase(saved.raw)}
 const raw=await loadCompressed('notes.json.gz');
 try{const response=await fetch('base-status.json');if(!response.ok)throw Error('Sem identificação');const status=await response.json();LCBaseUpdates.validate(raw,status);currentBaseStatus=status}catch{currentBaseStatus={version:raw.versao_base,total:raw.abas[0].linhas.length}}
 return C.parseBase(raw);
}
function baseUpdateNotice(title,message,canUpdate=false){
 $('#baseUpdatePanel').hidden=false;$('#baseUpdateTitle').textContent=title;$('#baseUpdateMessage').textContent=message;
 $('#updateBaseBtn').hidden=!canUpdate;$('#updateBaseBtn').disabled=!navigator.onLine||!!baseDownloadTask||clearingData;
 $('#updateBaseBtn').textContent=baseDownloadTask?'Baixando…':'Atualizar base';
}
function showBaseCurrent(confirmed){$('#baseCurrentIndicator').hidden=!confirmed}
function showAvailableBase(){
 if(!availableBaseStatus)return;
 showBaseCurrent(false);
 baseUpdateNotice('Nova base disponível · '+baseDate(availableBaseStatus.version),navigator.onLine?'Você está usando a base de '+baseDate(base.version)+'. Atualize quando for conveniente. Suas inspeções serão preservadas.':'Sem conexão. Continue usando a base de '+baseDate(base.version)+'. Você poderá atualizar quando o sinal voltar.',true);
}
async function checkBaseUpdate(force=false){
 if(!base||!currentBaseStatus||clearingData||baseDownloadTask||baseCheckController)return;
 if(!navigator.onLine){showBaseCurrent(false);if(force)baseUpdateNotice('Uso offline','Base de '+baseDate(base.version)+' disponível neste aparelho. Continue a inspeção normalmente.');return}
 if(!force&&Date.now()-lastBaseCheck<60000)return;
 lastBaseCheck=Date.now();const controller=new AbortController;baseCheckController=controller;const timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const remote=await LCBaseUpdates.status(controller.signal);
  if(clearingData)return;
  if(remote.version>=base.version&&LCBaseUpdates.signature(remote)!==LCBaseUpdates.signature(currentBaseStatus)){
   availableBaseStatus=remote;
   showBaseCurrent(false);
   if(force||dismissedBaseSignature!==LCBaseUpdates.signature(remote))showAvailableBase();
  }else{
   availableBaseStatus=null;
   showBaseCurrent(LCBaseUpdates.signature(remote)===LCBaseUpdates.signature(currentBaseStatus));
   $('#baseUpdatePanel').hidden=true;
  }
 }catch(error){
  showBaseCurrent(false);
  if(force)baseUpdateNotice('Não foi possível verificar agora','A base de '+baseDate(base.version)+' continua disponível. Use o aplicativo normalmente e tente verificar novamente quando houver sinal.');
 }finally{clearTimeout(timeout);baseCheckController=null}
}
function applyPendingBase(){
 if(!pendingBaseDataset||clearingData||$('#dialog').open)return;
 base=pendingBaseDataset.parsed;currentBaseStatus=pendingBaseDataset.status;pendingBaseDataset=null;availableBaseStatus=null;
 renderBaseIdentity();render();
 showBaseCurrent(navigator.onLine);$('#baseUpdatePanel').hidden=true;
}
async function downloadBaseUpdate(){
 if(baseDownloadTask||clearingData||!availableBaseStatus)return;
 if(!navigator.onLine){showAvailableBase();return}
 const expected=availableBaseStatus,controller=new AbortController;baseDownloadController=controller;
 const timeout=setTimeout(()=>controller.abort(),30000);
 baseDownloadTask=(async()=>{
  try{
   const dataset=await LCBaseUpdates.download(expected,controller.signal);
   if(controller.signal.aborted||clearingData)throw Error('Download interrompido');
   const parsed=C.parseBase(dataset.raw);C.classifyLocations(parsed.notes,tracks,rail);
   await saveQueue;
   if(controller.signal.aborted||clearingData)throw Error('Download interrompido');
   await LCBaseUpdates.save(dataset);
   if(clearingData)return;
   pendingBaseDataset={parsed,status:dataset.status};
   if($('#dialog').open)baseUpdateNotice('Nova base pronta','O download foi concluído. Termine sua avaliação normalmente; a base será aplicada quando este painel de avaliação for fechado.');
   applyPendingBase();
  }catch(error){
   if(!clearingData)baseUpdateNotice('Atualização não concluída','A conexão pode ter caído ou o download não pôde ser validado ou salvo. A base de '+baseDate(base.version)+' foi mantida. Continue a inspeção e tente novamente depois.',true);
   console.info('Base anterior preservada.',error);
  }finally{
   clearTimeout(timeout);baseDownloadController=null;baseDownloadTask=null;
   $('#updateBaseBtn').disabled=!navigator.onLine;$('#updateBaseBtn').textContent='Atualizar base';
  }
 })();
 baseUpdateNotice('Baixando a nova base','Você pode continuar usando o aplicativo. Se o sinal cair, a base anterior será mantida.',true);
 await baseDownloadTask;
}
function baseConnectionChanged(){
 if(!navigator.onLine){showBaseCurrent(false);baseCheckController?.abort();baseDownloadController?.abort();if(!baseDownloadTask&&availableBaseStatus)showAvailableBase();return}
 if(availableBaseStatus&&!$('#baseUpdatePanel').hidden)showAvailableBase();
 lastBaseCheck=0;checkBaseUpdate();
}
function setupBaseUpdateUI(){
 $('#checkBaseBtn').onclick=()=>checkBaseUpdate(true);
 $('#updateBaseBtn').onclick=downloadBaseUpdate;
 $('#dismissBaseUpdate').onclick=()=>{if(availableBaseStatus)dismissedBaseSignature=LCBaseUpdates.signature(availableBaseStatus);$('#baseUpdatePanel').hidden=true};
 $('#dialog').addEventListener('close',applyPendingBase);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkBaseUpdate()});
 window.addEventListener('focus',()=>checkBaseUpdate());
 window.addEventListener('online',baseConnectionChanged);window.addEventListener('offline',baseConnectionChanged);
 checkBaseUpdate();
}

function registerTools(){if(!document.modelContext?.registerTool)return;const lifecycle=new AbortController;const tool={name:'consultar_notas_por_km',title:'Consultar Notas por km',description:'Configura a consulta por linha e quilômetro e exibe as Notas próximas; não registra tratativas.',inputSchema:{type:'object',properties:{trackId:{type:'integer'},kmMeters:{type:'integer'},rangeMeters:{type:'integer'}},required:['trackId','kmMeters'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute(input){if(!editable())throw Error('Inicie uma inspeção antes de consultar pelo agente');if(!input||!Number.isInteger(input.trackId)||!tracks[input.trackId]||!Number.isInteger(input.kmMeters)||input.kmMeters<0||(input.rangeMeters!==undefined&&(!Number.isInteger(input.rangeMeters)||input.rangeMeters<1||input.rangeMeters>50000)))throw Error('Trecho, km ou alcance inválido');if(input.rangeMeters){range=input.rangeMeters;localStorage.setItem('lc-range',range)}setPosition({trackId:input.trackId,km:input.kmMeters,source:'Manual',time:now(),lat:null,lon:null,accuracy:null});setTab('nearby');return {track:tracks[input.trackId].asset,km:C.fmtKm(position.km),notes:C.near(base.notes,position,range,tracks).map(n=>({id:n.id,anomaly:n.anomaly,start:n.start,end:n.end}))}}};try{Promise.resolve(document.modelContext.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{})}catch(e){}window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true})}
async function init(){try{loadRouteReferences().then(refs=>{routeReferences=refs});[db,base,tracks,rail]=await Promise.all([openDB(),loadCurrentBase(),fetch('tracks.json?v=48').then(r=>{if(!r.ok)throw Error('Base de linhas indisponível');return r.json()}),loadCompressed('rail.bin.gz?v=48',true)]);sessions=await readAll();C.classifyLocations(base.notes,tracks,rail);activeId=localStorage.getItem('lc-active');position=restoredPosition(active()?.lastPosition);renderBaseIdentity();render();if(active()&&!active().end&&active().employeeId)showWork();else showStart();registerTools();setupBaseUpdateUI();offlineSetup=setupOffline();navigator.storage?.persist?.().catch(()=>{});const duplicates=base.notes.length-new Set(base.notes.map(n=>n.id)).size;if(duplicates)toast(duplicates+' números de Nota repetidos na base; revise antes de tratar.')}catch(e){$('#connection').textContent='Não foi possível preparar o aplicativo';$('#notesList').innerHTML='<div class="empty"><strong>Falha ao carregar dados</strong>Reabra com internet para preparar o uso offline. Se persistir, consulte o responsável pelo aplicativo.</div>';console.error(e)}}
$('#beginAgainBtn').onclick=showStart;$('#finishTopBtn').onclick=finish;$('#settingsBtn').onclick=settings;$('#manualBtn').onclick=manual;$('#gpsBtn').onclick=gps;$('#finishBtn').onclick=finish;document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));$('#search').addEventListener('input',()=>{limit=60;renderNotes()});$('#moreBtn').onclick=()=>{limit+=60;renderNotes()};window.addEventListener('online',()=>{updateConnection();setupOffline()});window.addEventListener('offline',updateConnection);window.addEventListener('storage',e=>{if(e.key==='lc-active')toast('Outra aba está usando este aplicativo. Evite editar a mesma conferência em duas abas.');});init();



let auditRenderedDay=LCAudit.day(new Date());
function refreshAuditDay(){const day=LCAudit.day(new Date());if(base&&day!==auditRenderedDay){auditRenderedDay=day;renderNotes();renderTreatments()}}
setInterval(refreshAuditDay,60000);
window.addEventListener('focus',refreshAuditDay);

