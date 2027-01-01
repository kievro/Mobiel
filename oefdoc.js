/* oefdoc.js — gedeelde code voor het oefenplanning-werkdocument (Excel).
   Gebruikt door Dagstaat (dagplanning-brandweer.html) en de oefeningenpagina (oefeningen.html):
   inlezen, vergelijken met de database en exporteren in dezelfde indeling als het werkdocument. */
(function(){
if(typeof fmtKey!=='function'){ window.fmtKey = function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }; }
if(typeof parseFlexibleDatum!=='function'){ window.parseFlexibleDatum = function(s){
  s = String(s||'').trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
  if(m) return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  return null; }; }
// ===OEFDOC-START===
/* ---------- oefenplanning-document (jaarplanning, bijv. 2027): inlezen, vertalen en vergelijken ----------
   Het Excel-document is leidend. Elke oefening uit het document krijgt een vaste sleutel (bron_sleutel: post, datum,
   piket, regel en plek 1-3) en een controlegetal van de inhoud (bron_hash). Bij opnieuw inlezen geldt:
   - sleutel nog niet bekend: nieuw
   - sleutel bekend, inhoud in het document veranderd: bijwerken (alleen de velden uit het document)
   - sleutel bekend, inhoud in het document gelijk: ongemoeid laten (ook als iemand in de app iets heeft aangevuld)
   - sleutel niet meer in het document en de datum ligt in de toekomst: verwijderen
   - datum in het verleden: nooit aanraken. */
function odNorm(s){ return String(s==null?'':s).replace(/\s+/g,' ').trim(); }
function odHash(tekst){
  let h1=0xdeadbeef, h2=0x41c6ce57;
  for(let i=0;i<tekst.length;i++){ const ch=tekst.charCodeAt(i); h1=Math.imul(h1^ch,2654435761); h2=Math.imul(h2^ch,1597334677); }
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (4294967296*(2097151&h2)+(h1>>>0)).toString(36);
}
function odDatum(v){
  if(v instanceof Date && !isNaN(v)) return fmtKey(v);
  if(typeof v==='number' && v>20000 && v<80000){ return new Date(Math.round((v-25569)*86400000)).toISOString().slice(0,10); }
  return parseFlexibleDatum(v);
}
function odCelTekst(v){
  if(v instanceof Date && !isNaN(v)) return fmtKey(v);
  return odNorm(v);
}
// "E. Lankwarden" / "J.J. de Graaf" -> persoon uit de personeelslijst, alleen bij een eenduidige treffer.
// Functies en afspraken ("DI / DPL", "werkplan A-piket", "VB / PI") zijn geen personen en blijven tekst.
function odZoekPersoon(raw, personen){
  const t = odNorm(raw);
  if(!t || /werkplan/i.test(t) || /^(di|dpl|vb|pi)(\s*[\/,+&]\s*(di|dpl|vb|pi))*$/i.test(t)) return null;
  const m = t.match(/^((?:[A-Za-z]\.\s*)+)\s*(.+)$/);
  if(!m) return null;
  const initiaal = m[1].replace(/[^A-Za-z]/g,'')[0].toLowerCase();
  const achter = m[2].toLowerCase().replace(/[.,]/g,' ').split(/\s+/).filter(Boolean);
  const kand = personen.filter(p=>{
    const tokens = String(p.naam||'').toLowerCase().replace(/[.,]/g,' ').split(/\s+/).filter(Boolean);
    return achter.every(a=>tokens.includes(a)) && tokens.some(tk=>tk[0]===initiaal && !achter.includes(tk));
  });
  return kand.length===1 ? kand[0] : null;
}
function odDuikCodes(onderwerp){
  const i = String(onderwerp).search(/BWD/i);
  if(i<0) return [];
  const uit = []; const re = /\.(\d{2})/g; let m; const rest = String(onderwerp).slice(i);
  while((m = re.exec(rest))) { const c = 'BRW-BWD.'+m[1]; if(!uit.includes(c)) uit.push(c); }
  return uit;
}
function odMateriaalSoort(groep){
  const g = odNorm(groep).toLowerCase();
  if(/rolcontainer/.test(g)) return 'rolcontainer';
  if(/wrak/.test(g)) return 'wrakken';
  if(/overig/.test(g)) return 'overig';
  return odNorm(groep);
}
// aoa = rijen van het tabblad (arrays), ctx = {posten, ploegen, themaInfo, personen}
  // ---- Legenda: tabblad "kleurcodes oefeningen" ----
  // Leest de paren "code = naam" uit het tabblad. De kleur komt uit de celopvulling van de code-cel
  // (alleen als SheetJS die meegeeft, dus bij XLSX.read(..., {cellStyles:true})); anders blijft de kleur leeg.
  function odLeesLegenda(wb, XL){
    const res = {gevonden:false, items:[]};
    if(!wb || !XL || !XL.utils) return res;
    const naam = (wb.SheetNames||[]).find(n=>/kleurcodes/i.test(n));
    if(!naam) return res;
    const ws = wb.Sheets[naam]; if(!ws) return res;
    res.gevonden = true;
    const ref = ws['!ref']; if(!ref) return res;
    const bereik = XL.utils.decode_range(ref);
    const tekst = c=>{ if(!c || c.v==null) return ''; return odNorm(c.w!=null && typeof c.v!=='string' ? c.w : c.v); };
    const kleurVan = c=>{
      const s = c && c.s; if(!s) return '';
      const k = (s.fgColor && s.fgColor.rgb) || (s.bgColor && s.bgColor.rgb) || '';
      const m = /^(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(k)); if(!m) return '';
      const h = m[1].toUpperCase(); return (h==='000000'||h==='FFFFFF') ? '' : '#'+h;
    };
    const gezien = new Set();
    for(let r=bereik.s.r; r<=bereik.e.r; r++){
      for(let c=bereik.s.c; c<=bereik.e.c-2; c++){
        const a = ws[XL.utils.encode_cell({r, c})];
        const b = ws[XL.utils.encode_cell({r, c:c+1})];
        const d = ws[XL.utils.encode_cell({r, c:c+2})];
        const code = tekst(a), eq = tekst(b), nm = tekst(d);
        if(code && eq==='=' && nm){
          const sl = code.toLowerCase(); if(gezien.has(sl)) continue; gezien.add(sl);
          res.items.push({code, naam:nm, kleur:kleurVan(a)});
        }
      }
    }
    return res;
  }
  // Vergelijkt de legenda met de themalijst: ontbrekende codes (worden toegevoegd) en naamverschillen (alleen gemeld).
  function odLegendaVerschil(legenda, themaInfo){
    const info = themaInfo || {};
    const perCode = {}; let maxVolg = 0;
    Object.keys(info).forEach(n=>{ const i = info[n]; if(i.code) perCode[odNorm(i.code).toLowerCase()] = n; if(typeof i.volgorde==='number' && i.volgorde<9999 && i.volgorde>maxVolg) maxVolg = i.volgorde; });
    const namen = new Set(Object.keys(info).map(n=>n.toLowerCase()));
    const nieuw = [], naamVerschil = [];
    let volg = Math.max(maxVolg, 199);
    (legenda.items||[]).forEach(it=>{
      const sl = it.code.toLowerCase();
      if(sl in perCode){
        const huidig = perCode[sl];
        if(huidig.toLowerCase()!==it.naam.toLowerCase() && huidig.toLowerCase()!==sl) naamVerschil.push({code:it.code, legenda:it.naam, lijst:huidig});
        return;
      }
      let nm = it.naam; if(namen.has(nm.toLowerCase())) nm = it.naam+' ('+it.code+')';
      namen.add(nm.toLowerCase()); volg++;
      nieuw.push({code:it.code, naam:nm, kleur:it.kleur||'#AEAEAE', type:/^duik/i.test(it.code)?'duik':'ploeg', blokken:[], volgorde:volg});
    });
    return {nieuw, naamVerschil};
  }
  // Themalijst-kopie met de nieuwe codes erbij, zodat de import ze meteen herkent.
  function odThemaInfoMet(themaInfo, nieuw){
    const kopie = Object.assign({}, themaInfo||{});
    (nieuw||[]).forEach(t=>{ kopie[t.naam] = {code:t.code, kleur:t.kleur, type:t.type, blokken:[], volgorde:t.volgorde}; });
    return kopie;
  }


  // Codes die wel in het planningsblad staan maar niet in de themalijst: maak er thema's van (alleen toevoegen).
  // Kleur en type worden afgeleid van een verwante code ("Duik di jan 27" -> "Duik di 1", "Duik XVR 3" -> "Duik XVR 1",
  // "thema IBGS" -> de IBGS-reeks); lukt dat niet, dan grijs. Bestaande thema's worden nooit aangepast.
  const OD_MAANDEN = {jan:1,januari:1,feb:2,februari:2,mrt:3,maart:3,apr:4,april:4,mei:5,jun:6,juni:6,jul:7,juli:7,aug:8,augustus:8,sep:9,sept:9,september:9,okt:10,oktober:10,nov:11,november:11,dec:12,december:12};
  function odThemasVoorOnbekend(onbekendeCodes, onderwerpen, themaInfo, reedsNieuw){
    const info = Object.assign({}, themaInfo||{});
    (reedsNieuw||[]).forEach(t=>{ info[t.naam] = {code:t.code, kleur:t.kleur, type:t.type, volgorde:t.volgorde}; });
    const perCode = {}; let maxVolg = 199; const namen = new Set();
    Object.keys(info).forEach(n=>{ namen.add(n.toLowerCase()); const i = info[n]; if(i.code) perCode[odNorm(i.code).toLowerCase()] = i; if(typeof i.volgorde==='number' && i.volgorde<9999 && i.volgorde>maxVolg) maxVolg = i.volgorde; });
    const zoek = c=>perCode[String(c).toLowerCase()];
    const uit = [];
    Object.keys(onbekendeCodes||{}).sort().forEach(code=>{
      const c = odNorm(code); if(!c || zoek(c)) return;
      let verwant = null, m;
      if((m = c.match(/^duik\s+(di|do)\s+([a-zé]+)\b/i)) && OD_MAANDEN[m[2].toLowerCase()]) verwant = zoek('Duik '+m[1].toLowerCase()+' '+OD_MAANDEN[m[2].toLowerCase()]);
      else if((m = c.match(/^duik\s+xvr\b/i))) verwant = zoek('Duik XVR 1') || zoek('Duik XVR 2');
      else if((m = c.match(/^thema\s+(\S+)/i))){ const w = m[1].toLowerCase()+' '; const k = Object.keys(perCode).filter(x=>x.indexOf(w)===0 && x!==c.toLowerCase() && !perCode[x].automatisch).sort()[0]; if(k) verwant = perCode[k]; }
      const duik = /^duik/i.test(c) || (verwant && verwant.type==='duik');
      const onderwerp = odNorm((onderwerpen||{})[code]);
      let naam = (!duik && onderwerp) ? onderwerp : c;
      if(namen.has(naam.toLowerCase())) naam = c+' ('+(onderwerp||'nieuw')+')';
      if(namen.has(naam.toLowerCase())) naam = c;
      if(namen.has(naam.toLowerCase())) return;
      namen.add(naam.toLowerCase()); maxVolg++;
      const t = {code:c, naam, kleur:(verwant&&verwant.kleur)||(duik?'#00B0F0':'#AEAEAE'), type:duik?'duik':'ploeg', blokken:[], volgorde:maxVolg, automatisch:true};
      perCode[c.toLowerCase()] = t; uit.push(t);
    });
    return uit;
  }

  // Per oefencode de gegevens uit de tabbladen "oefenmomenten <post>": oefenvorm, deelnemers, frequentie, uitwerking, middelen.
  // posten = [{id,naam}]. Geeft {gevonden, items:[{thema_code, post_id, oefenvorm, deelnemers, frequentie, aantal_cyclus, uitwerking_door, middelen, wijziging}]}.
  function odLeesCodeDetails(wb, XLSX, posten){
    const res = {gevonden:false, items:[], bladen:[]};
    const txt = v=>{ const t = odNorm(v); return t===''?null:t; };
    const getal = v=>{ const n = parseInt(String(v==null?'':v).replace(/[^\d]/g,''),10); return isNaN(n)?null:n; };
    // Opmerking (notitie) bij een cel: tekst met regels onder elkaar, of ''.
    const opm = (ws, r, c)=>{
      if(!ws || c<0) return '';
      const cel = ws[XLSX.utils.encode_cell({r:r, c:c})];
      if(!cel || !cel.c || !cel.c.length) return '';
      return cel.c.map(x=>String(x.t||'')).join('\n').split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>x && !/^\[?threaded comment\]?/i.test(x)).join('\n');
    };
    (wb.SheetNames||[]).forEach(naam=>{
      if(!/^oefenmomenten/i.test(naam)) return;
      const kort = /noord/i.test(naam)?'noord':/zuid/i.test(naam)?'zuid':/ede/i.test(naam)?'ede':null;
      const post = kort && (posten||[]).find(p=>odPostKort(p.naam)===kort);
      if(!post) return;
      const wsTab = wb.Sheets[naam];
      const aoa = XLSX.utils.sheet_to_json(wsTab, {header:1, defval:''});
      const kopIdx = aoa.findIndex(r=>Array.isArray(r) && /^code\s*:?$/i.test(odNorm(r[1]||'')) );
      if(kopIdx<0) return;
      const kop = aoa[kopIdx].map(c=>odNorm(c).toLowerCase());
      const idx = f=>kop.findIndex(f);
      const cCode = idx(h=>/^code/.test(h)), cOnd = idx(h=>/^onderwerp/.test(h)), cVorm = idx(h=>/^oefenvorm/.test(h)), cDeel = idx(h=>/^deelnemers/.test(h));
      const cFreq = idx(h=>h==='oefening'), cAant = idx(h=>/^in te plannen/.test(h)), cDoor = idx(h=>/^uitwerking/.test(h)), cMid = idx(h=>/^middelen/.test(h)), cWijz = idx(h=>/^wijziging/.test(h));
      const gezien = new Set(); let n = 0;
      for(let r=kopIdx+1;r<aoa.length;r++){
        const rij = aoa[r]; const code = odNorm(rij[cCode]);
        if(!code || /^code\s*:?$/i.test(code) || /^oefendag\s*\d/i.test(code)) continue;
        const vorm = cVorm>=0 ? txt(rij[cVorm]) : null;
        if(/^oefenvorm/i.test(vorm||'')) continue;
        // Niet-gelabelde kolom(men) tussen onderwerp en oefenvorm: korte opmerking, bijv. "2 groepen van 4 personen gelijktijdig".
        const opmTxt = []; if(cOnd>=0 && cVorm>cOnd+1) for(let cc=cOnd+1; cc<cVorm; cc++){ const t2 = txt(rij[cc]); if(t2) opmTxt.push(t2); }
        const item = {thema_code:code, post_id:post.id, opmerking: opmTxt.length?opmTxt.join(' '):null, onderwerp: cOnd>=0?txt(rij[cOnd]):null, oefenvorm:vorm, deelnemers: cDeel>=0?getal(rij[cDeel]):null,
          frequentie: cFreq>=0?txt(rij[cFreq]):null, aantal_cyclus: cAant>=0?txt(rij[cAant]):null, uitwerking_door: cDoor>=0?txt(rij[cDoor]):null,
          middelen: cMid>=0?txt(rij[cMid]):null, wijziging: cWijz>=0?txt(rij[cWijz]):null, toelichting: txt(opm(wsTab, r, cOnd))};
        if(!(item.oefenvorm||item.deelnemers||item.uitwerking_door||item.middelen||item.wijziging||item.toelichting||item.opmerking||item.frequentie)) continue;
        const sl = code.toLowerCase()+'|'+post.id; if(gezien.has(sl)) continue; gezien.add(sl);
        res.items.push(item); n++;
      }
      res.bladen.push({naam, post_id:post.id, aantal:n});
    });
    // Opmerkingen bij de thema- en onderwerpcellen in het planningsblad: gelden voor de hele code (bijv. "pas na september plannen").
    try{
      const nm = (wb.SheetNames||[]).find(n=>/^oefenplanning|oefenjaar/i.test(n));
      const ws = nm && wb.Sheets[nm];
      if(ws){
        const aoa = XLSX.utils.sheet_to_json(ws, {header:1, defval:''});
        const kopIdx = aoa.findIndex(r=>Array.isArray(r) && r.some(c=>odNorm(c).toLowerCase()==='datum') && r.some(c=>odNorm(c).toLowerCase()==='piket'));
        if(kopIdx>=0){
          const themaCols = []; aoa[kopIdx].forEach((h,c)=>{ if(odNorm(h).toLowerCase()==='thema') themaCols.push(c); });
          const perCode = {};
          for(let r=kopIdx+1;r<aoa.length;r++){
            themaCols.forEach(t=>{
              const code = odNorm(aoa[r][t]); if(!code) return;
              [t, t+1].forEach(c=>{ const x = opm(ws, r, c); if(x){ const k = code.toLowerCase(); (perCode[k] = perCode[k] || []); if(perCode[k].indexOf(x)<0) perCode[k].push(x); } });
            });
          }
          const norm = x=>x.toLowerCase().replace(/[^a-z0-9]/g,'');
          res.items.forEach(it=>{
            const extra = perCode[it.thema_code.toLowerCase()]; if(!extra) return;
            const delen = it.toelichting ? [it.toelichting] : [];
            extra.forEach(x=>{ if(!delen.some(d=>norm(d).indexOf(norm(x))>=0 || norm(x).indexOf(norm(d))>=0)) delen.push(x); });
            it.toelichting = delen.join('\n') || null;
          });
        }
      }
    }catch(e){ console.warn('opmerkingen planningsblad niet gelezen', e); }
    res.gevonden = res.items.length>0;
    return res;
  }
  // Vergelijkt met wat al in de tabel staat (rijen uit oefen_code_details). Geeft {nieuw, gewijzigd, gelijk}.
  function odCodeDetailsVerschil(items, bestaand){
    const map = {}; (bestaand||[]).forEach(r=>{ map[String(r.thema_code).toLowerCase()+'|'+r.post_id] = r; });
    const vel = ['oefenvorm','deelnemers','frequentie','aantal_cyclus','uitwerking_door','middelen','wijziging','toelichting','opmerking'];
    const d = {nieuw:0, gewijzigd:0, gelijk:0};
    items.forEach(it=>{ const b = map[it.thema_code.toLowerCase()+'|'+it.post_id]; if(!b) d.nieuw++; else if(vel.some(k=>(b[k]==null?null:b[k])!==(it[k]==null?null:it[k]))) d.gewijzigd++; else d.gelijk++; });
    return d;
  }
  // Gegevens van een oefening: de aangepaste waarden van de oefening zelf (eigen) of anders die van de code bij de post.
  // Geeft {oefenvorm, deelnemers, uitwerking_door, middelen, toelichting, aangepast} of null.
  function odCodeGegevens(det, code, postId, eigen){
    const r = (det && code) ? det[String(code).toLowerCase().trim()+'|'+postId] : null;
    const bron = eigen || r; if(!bron) return null;
    const t = k=>(bron[k]==null?'':bron[k]);
    return {oefenvorm:t('oefenvorm'), deelnemers:t('deelnemers'), frequentie:t('frequentie'), aantal_cyclus:t('aantal_cyclus'), uitwerking_door:t('uitwerking_door'),
            middelen:t('middelen'), wijziging:t('wijziging'), opmerking:t('opmerking'), toelichting:eigen?t('toelichting'):(r&&r.toelichting)||'', aangepast:!!eigen};
  }
  // Eén regel tekst met de gegevens (leeg als onbekend). eigen = aangepaste gegevens van de oefening (mag leeg zijn).
  function odCodeDetailsRegel(det, code, postId, eigen){
    const r = odCodeGegevens(det, code, postId, eigen); if(!r) return null;
    const d = [];
    if(r.oefenvorm) d.push(r.oefenvorm);
    if(r.deelnemers) d.push(r.deelnemers+' deelnemers');
    if(r.frequentie) d.push('frequentie: '+r.frequentie+'× per piket/cyclus');
    if(r.aantal_cyclus) d.push('in te plannen: '+r.aantal_cyclus+'× per cyclus');
    if(r.uitwerking_door) d.push('uitwerking: '+r.uitwerking_door);
    if(r.middelen) d.push('middelen: '+r.middelen);
    return d.length ? d.join(' · ')+(r.aangepast?' (aangepast)':'') : null;
  }
  // Losse aanvullingen onder de regel: opmerking, wijziging en toelichting (regels onder elkaar).
  function odCodeInfoTekst(g){
    if(!g) return '';
    const d = [];
    if(g.opmerking) d.push(g.opmerking);
    if(g.wijziging) d.push('wijziging: '+g.wijziging);
    if(g.toelichting) d.push(g.toelichting);
    return d.join('\n');
  }
  // Komt de ingevulde waarde overeen met die van de code? Dan hoeft er niets bij de oefening bewaard te worden (volgt het document).
  function odCodeGegevensGelijk(a, b){
    const n = v=>String(v==null?'':v).replace(/\s+/g,' ').trim();
    return ['oefenvorm','deelnemers','frequentie','aantal_cyclus','uitwerking_door','middelen','wijziging','opmerking','toelichting'].every(k=>n(a&&a[k])===n(b&&b[k]));
  }

  // ---- Status van de Outlook-synchronisatie per oefening (en per post) ----
  // o: oefening (camelCase of kolomnamen); ks: koppelingsrijen van deze oefening; actief: hoofdschakelaar.
  // Vier toestanden: ok (gesynchroniseerd), wacht (wacht op synchronisatie), fout (synchronisatiefout), uit (publicatie uitgeschakeld).
  function odAgendaStatus(o, ks, actief){
    const hoofd = o.postId || o.post_id;
    const pub = o.agendaPubliceren!==undefined ? !!o.agendaPubliceren : !!o.agenda_publiceren;
    const extra = o.agendaPosten || o.agenda_posten || [];
    const geldig = ['post1','post2','post3'];
    const doel = pub ? [hoofd].concat(extra).filter((p,i,a)=>geldig.includes(p) && a.indexOf(p)===i) : [];
    const perPost = {}; (ks||[]).forEach(k=>{ perPost[k.post_id] = k; });
    const nu = new Date(), vandaag = nu.getFullYear()+'-'+String(nu.getMonth()+1).padStart(2,'0')+'-'+String(nu.getDate()).padStart(2,'0');
    const posten = [];
    new Set(doel.concat(Object.keys(perPost))).forEach(p=>{
      const k = perPost[p], gewenst = doel.includes(p);
      let st, tekst;
      if(k && k.status==='fout'){ st='fout'; tekst='Synchronisatiefout'+(k.laatste_fout?': '+k.laatste_fout:''); }
      else if(k && (!gewenst || k.gewenst===false || k.status==='verwijderen')){ st='wacht'; tekst='Wordt uit Outlook verwijderd'; }
      else if(!gewenst){ return; }
      else if(!k){
        if(String(o.datum||'') < vandaag){ st='uit'; tekst='Verleden: niet gepubliceerd'; }
        else { st = actief ? 'wacht' : 'uit'; tekst = actief ? 'Wacht op synchronisatie' : 'Wacht in de wachtrij; publiceren staat uit (hoofdschakelaar)'; }
      }
      else if(k.status==='gesynchroniseerd' && (k.gewenste_hash==null || k.gewenste_hash===k.laatste_hash)){
        st='ok'; tekst='Gesynchroniseerd met Outlook'+(k.laatste_sync?' ('+new Date(k.laatste_sync).toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+')':'');
      }
      else { st = actief ? 'wacht' : 'uit'; tekst = actief ? 'Wacht op synchronisatie' : 'Wacht in de wachtrij; publiceren staat uit (hoofdschakelaar)'; }
      posten.push({post_id:p, status:st, tekst});
    });
    if(!posten.length) posten.push({post_id:hoofd, status:'uit', tekst: pub ? 'Verleden: niet gepubliceerd' : 'Publicatie uitgeschakeld voor deze oefening'});
    const rang = {fout:0, wacht:1, uit:2, ok:3};
    const totaal = posten.slice().sort((a,b)=>rang[a.status]-rang[b.status])[0].status;
    return {posten, totaal};
  }
  const OD_ST_ICOON = {ok:'✓', wacht:'⏳', fout:'⚠', uit:'⊘'};
  const OD_ST_KORT = {ok:'Outlook', wacht:'Wacht', fout:'Fout', uit:'Uit'};
  function odAgendaBadgeHtml(o, ks, actief, postNaamFn, escFn){
    const e = escFn || (x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])));
    const pn = postNaamFn || (id=>id);
    const kort = id=>{ const n = String(pn(id)||id); const w = n.split(/\s+/); return w[w.length-1]; };
    const r = odAgendaStatus(o, ks, actief);
    const regels = r.posten.map(p=>pn(p.post_id)+': '+p.tekst).join('\n');
    const label = r.posten.length===1
      ? OD_ST_ICOON[r.totaal]+' '+OD_ST_KORT[r.totaal]
      : r.posten.map(p=>e(kort(p.post_id))+' '+OD_ST_ICOON[p.status]).join(' · ');
    return '<span class="oef-agendabadge '+r.totaal+'" title="'+e(regels)+'">📅 '+label+'</span>';
  }
  function odAgendaStatusRegelsHtml(o, ks, actief, postNaamFn, escFn){
    const e = escFn || (x=>String(x));
    const pn = postNaamFn || (id=>id);
    return odAgendaStatus(o, ks, actief).posten.map(p=>'<div class="ag-regel '+p.status+'">'+OD_ST_ICOON[p.status]+' <strong>'+e(pn(p.post_id))+'</strong>: '+e(p.tekst)+'</div>').join('');
  }

  function parseOefenplanningDocument(aoa, ctx){
  const res = {items:[], feestdagen:[], onbekendeCodes:{}, onbekendeOnderwerp:{}, onbekendePosten:{}, onbekendePloegen:{}, materiaalGenegeerd:0, namenGekoppeld:0, namenTekst:0, rijenMetDatum:0, fout:null, bron:null, jaar:null};
  const kopIdx = aoa.findIndex(r=>Array.isArray(r) && r.some(c=>odNorm(c).toLowerCase()==='datum') && r.some(c=>odNorm(c).toLowerCase()==='piket'));
  if(kopIdx<0){ res.fout = 'Kon de koptekstrij (met "datum" en "piket") niet vinden.'; return res; }
  const kop = aoa[kopIdx].map(c=>odNorm(c).toLowerCase());
  const boven = (aoa[kopIdx-1]||[]).map(odNorm);
  const onder = (aoa[kopIdx+1]||[]).map(c=>odNorm(c).toLowerCase());
  const colDatum = kop.indexOf('datum'), colPiket = kop.indexOf('piket'), colPost = kop.indexOf('post');
  // "bijzonderheden" staat in het werkdocument in de bovenste kopregel (boven de kolom), soms in de koptekstrij zelf
  let colBijz = kop.indexOf('bijzonderheden'); if(colBijz<0) colBijz = boven.findIndex(c=>String(c).toLowerCase()==='bijzonderheden');
  if(colPost<0){ res.fout = 'Kon de kolom "post" niet vinden.'; return res; }
  const triples = [];
  kop.forEach((h,c)=>{ if(h==='thema') triples.push({t:c, o:c+1, l:c+2}); });
  if(!triples.length){ res.fout = 'Kon geen kolommen "thema / onderwerp / oefenleider" vinden.'; return res; }
  // Materiaalkolommen: in de koptekstrij staat "oefening 1/2/3", erboven de soort, eronder besteld/bevestigd/specificatie.
  const matGroepen = [];
  kop.forEach((h,c)=>{
    const m = h.match(/^oefening\s*(\d)$/);
    if(!m) return;
    const kols = [];
    for(let k=0;k<3;k++){
      const lab = onder[c+k];
      if(!lab) break;
      if(k>0 && /^oefening\s*\d$/.test(kop[c+k]||'')) break;
      kols.push({c:c+k, label:lab});
    }
    if(kols.length) matGroepen.push({slot:parseInt(m[1],10), soort:odMateriaalSoort(boven[c]), kols});
  });
  const posten = ctx.posten, personen = ctx.personen||[];
  const postCache = {};
  const zoekPost = txt=>{
    const t = odNorm(txt).toLowerCase(); if(!t) return null;
    if(t in postCache) return postCache[t];
    let r = posten.find(p=>p.naam.toLowerCase()===t) || null;
    if(!r){ const l = posten.filter(p=>p.naam.toLowerCase().includes(t)); if(t.length>=3 && l.length===1) r = l[0]; }
    return postCache[t]=r;
  };
  const zoekPloeg = (postId, letter)=>{
    const L = String(letter||'').toUpperCase(); if(!L) return null;
    return ctx.ploegen.find(p=>p.postId===postId && (p.naam.toUpperCase()==='PLOEG '+L || p.naam.toUpperCase()===L || new RegExp('\\s'+L+'$').test(p.naam.toUpperCase()))) || null;
  };
  const codeMap = {};
  Object.keys(ctx.themaInfo||{}).forEach(naam=>{ const i = ctx.themaInfo[naam]; if(i.code) codeMap[odNorm(i.code).toLowerCase()] = Object.assign({naam}, i); });
  // Teksten die in het document zelf als onderwerp of leider voorkomen: staan die in een materiaalkolom, dan is
  // dat een per ongeluk gekopieerde cel (in het werkdocument gebeurt dat op een paar plekken) en tellen ze niet mee.
  const bekendeTeksten = new Set();
  for(let r=kopIdx+2; r<aoa.length; r++){
    const rij = aoa[r]; if(!Array.isArray(rij)) continue;
    triples.forEach(tr=>{ [rij[tr.o], rij[tr.l]].forEach(v=>{ const t = odCelTekst(v); if(t) bekendeTeksten.add(t); }); });
  }
  res.materiaalGenegeerdDatums = [];
  const teller = {}, feestSet = new Set(), ruw = [];
  for(let r=kopIdx+2; r<aoa.length; r++){
    const rij = aoa[r]; if(!Array.isArray(rij)) continue;
    const datum = odDatum(rij[colDatum]); if(!datum) continue;
    res.rijenMetDatum++;
    const postTxt = odNorm(rij[colPost]);
    const piket = odNorm(rij[colPiket]).toUpperCase();
    const post = zoekPost(postTxt);
    const sleutelRij = postTxt.toLowerCase()+'|'+datum+'|'+piket;
    teller[sleutelRij] = (teller[sleutelRij]||0)+1; const regelNr = teller[sleutelRij];
    const rijItems = [];
    triples.forEach((tr, idx)=>{
      const slot = idx+1;
      const thema = odNorm(rij[tr.t]), onderwerp = odNorm(rij[tr.o]), leider = odNorm(rij[tr.l]);
      if(!thema && !onderwerp) return;
      if(!thema){ const k = datum+'|'+onderwerp; if(!feestSet.has(k)){ feestSet.add(k); res.feestdagen.push({datum, naam:onderwerp}); } return; }
      if(!post){ res.onbekendePosten[postTxt||'(leeg)'] = (res.onbekendePosten[postTxt||'(leeg)']||0)+1; return; }
      const ploeg = zoekPloeg(post.id, piket);
      if(!ploeg){ const k = post.naam+' / '+(piket||'(leeg)'); res.onbekendePloegen[k] = (res.onbekendePloegen[k]||0)+1; }
      const info = codeMap[thema.toLowerCase()];
      let type = info ? info.type : 'ploeg';
      if(!info){
        res.onbekendeCodes[thema] = (res.onbekendeCodes[thema]||0)+1;
        if(onderwerp && !res.onbekendeOnderwerp[thema]) res.onbekendeOnderwerp[thema] = onderwerp;
        if(/BWD|^duikoefening/i.test(onderwerp)) type = 'duik';
      }
      const themaNaam = info ? info.naam : thema;
      const code = info ? info.code : thema;
      const vorm = (/\sth$/i.test(code) || /theorie/i.test(themaNaam)) ? 'theorie' : 'praktijk';
      // materiaal bij deze plek (oefening 1/2/3)
      const aanvragen = [];
      matGroepen.filter(g=>g.slot===slot).forEach(g=>{
        const a = {soort:g.soort}; let heeft = false;
        g.kols.forEach(k=>{
          const w = odCelTekst(rij[k.c]); if(!w) return;
          if(bekendeTeksten.has(w)){ res.materiaalGenegeerd++; if(!res.materiaalGenegeerdDatums.includes(datum)) res.materiaalGenegeerdDatums.push(datum); return; }  // per ongeluk gekopieerde tekst
          a[k.label] = w; heeft = true;
        });
        if(heeft) aanvragen.push(a);
      });
      let oefenleiders = [];
      const pers = odZoekPersoon(leider, personen);
      if(pers){ oefenleiders = [{naam:pers.naam, email:pers.email||(typeof ctx.genereerEmail==='function'?ctx.genereerEmail(pers.naam):'')}]; res.namenGekoppeld++; }
      else if(leider && !/werkplan/i.test(leider) && !/^(di|dpl|vb|pi)(\s*[\/,+&]\s*(di|dpl|vb|pi))*$/i.test(leider)) res.namenTekst++;
      rijItems.push({bijz: (colBijz>=0 && type!=='duik') ? odNorm(rij[colBijz]) : '', datum, postId:post.id, postTxt, piket, ploegId:ploeg?ploeg.id:null, regelNr, slot, themaCode:code, themaNaam, type, vorm,
        welke:onderwerp, leiding:leider, oefenleiders, aanvragen,
        duikCodes: type==='duik' ? odDuikCodes(onderwerp) : [],
        blokkenThema: (info && info.blokken) ? info.blokken.slice() : []});
    });
    // Elke ingevulde kolom (oefening 1 t/m 5) is een eigen oefening, behalve dat direct naast elkaar staande kolommen
    // met precies hetzelfde thema, onderwerp en dezelfde oefenleider één oefening worden. De kolommen zijn tijdblokken:
    // bij een oefendag (OD ...) is kolom 1 t/m 4 blok 1 t/m 4, en een oefening die in kolom 1 en 2 staat beslaat blok 1 en 2.
    const samen = [];
    rijItems.forEach(it=>{
      const vorige = samen.length ? samen[samen.length-1] : null;
      if(vorige && vorige.type===it.type && vorige.themaCode===it.themaCode && vorige.welke===it.welke && vorige.leiding===it.leiding
         && it.slot === vorige.slots[vorige.slots.length-1]+1){
        vorige.slots.push(it.slot);
        it.aanvragen.forEach(a=>{ if(!vorige.aanvragen.some(b=>JSON.stringify(b)===JSON.stringify(a))) vorige.aanvragen.push(a); });
        return;
      }
      it.slots = [it.slot]; samen.push(it);
    });
    samen.forEach(it=>ruw.push(it));
  }
  // jaar van het document = jaar dat het vaakst voorkomt in de datums
  const perJaar = {}; ruw.forEach(x=>{ const j = x.datum.slice(0,4); perJaar[j]=(perJaar[j]||0)+1; });
  res.jaar = Object.keys(perJaar).sort((a,b)=>perJaar[b]-perJaar[a])[0] || null;
  res.bron = res.jaar ? 'oefenplanning-'+res.jaar : 'oefenplanning';
  ruw.forEach(x=>{
    x.sleutel = [res.bron, x.postId, x.datum, x.piket||'-', 'r'+x.regelNr+'s'+x.slots[0]].join('|');
    // Blokken: de standaardblokken van het thema (het document noemt geen tijden).
    x.blokken = x.blokkenThema.slice();
    // Oefendag: de kolommen zijn blok 1 t/m 4. Een oefening beslaat de blokken van haar kolommen.
    const isOefendag = /^OD\s*\d/i.test(x.themaCode||'');
    if(isOefendag){
      const bl = x.slots.filter(n=>n>=1 && n<=4).map(n=>'blok'+n);
      if(bl.length) x.blokken = bl;
    }
    const hashDeel = [x.datum, x.postId, x.ploegId, x.themaCode, x.welke, x.leiding, x.aanvragen, x.type, x.slots];
    if(isOefendag) hashDeel.push('blokken:'+x.blokken.join(','));   // verandert de blokindeling, dan geldt de oefening als gewijzigd
    if(x.bijz) hashDeel.push(x.bijz);   // alleen meetellen als er iets staat, zodat bestaande oefeningen zonder bijzonderheden niet als gewijzigd gelden
    x.hash = odHash(JSON.stringify(hashDeel));
  });
  res.items = ruw;
  return res;
}
// Vergelijkt het document met wat al in de app staat. bestaandPloeg = State.oefeningen, bestaandDuik = duik_oefeningen-rijen.
function vergelijkOefenplanningDocument(parsed, bestaandPloeg, bestaandDuik, vandaagKey){
  const dv = {nieuw:[], gewijzigd:[], ongewijzigd:[], verwijderen:[], verleden:0, duikUitgevoerdBlijft:0};
  const pMap = new Map(bestaandPloeg.filter(o=>o.bron===parsed.bron && o.bronSleutel).map(o=>[o.bronSleutel,o]));
  const dMap = new Map(bestaandDuik.filter(o=>o.bron===parsed.bron && o.bron_sleutel).map(o=>[o.bron_sleutel,o]));
  const inDoc = new Set(parsed.items.map(x=>x.sleutel));
  parsed.items.forEach(it=>{
    if(it.datum < vandaagKey){ dv.verleden++; return; }
    const eigen = it.type==='duik' ? dMap : pMap, ander = it.type==='duik' ? pMap : dMap;
    const ex = eigen.get(it.sleutel);
    const exAnder = ander.get(it.sleutel);
    if(exAnder) dv.verwijderen.push({soort: it.type==='duik' ? 'ploeg' : 'duik', rij:exAnder, reden:'type veranderd'});
    if(!ex) dv.nieuw.push(it);
    else {
      const hashOud = it.type==='duik' ? ex.bron_hash : ex.bronHash;
      if(hashOud!==it.hash) dv.gewijzigd.push({item:it, bestaand:ex}); else dv.ongewijzigd.push(it);
    }
  });
  pMap.forEach((o,k)=>{ if(!inDoc.has(k) && o.datum>=vandaagKey) dv.verwijderen.push({soort:'ploeg', rij:o, reden:'niet meer in het document'}); });
  dMap.forEach((o,k)=>{
    if(inDoc.has(k) || o.datum<vandaagKey) return;
    if(o.uitgevoerd){ dv.duikUitgevoerdBlijft++; return; }
    dv.verwijderen.push({soort:'duik', rij:o, reden:'niet meer in het document'});
  });
  return dv;
}
// ===OEFDOC-END===
/* ---------- export: zelfde indeling als het werkdocument (tabblad "oefenplanning <jaar>") ----------
   inv = {oefeningen:[db-rijen], duik:[db-rijen], posten:[{id,naam}], ploegen:[{id,naam,postId}], themas:[{naam,code}], jaar}
   Eén regel per datum, post en piket; oefening 1 t/m 5 naast elkaar; bij meer dan 5 komt er een extra regel.
   Het tabblad is weer te importeren (Dagstaat of oefeningenpagina): de import leest op kopteksten. */
var OD_DAGEN = ['zo','ma','di','wo','do','vr','za'];
var OD_POSTKORT = [[/noord/i,'noord'],[/zuid/i,'zuid'],[/ede/i,'ede']];
function odPostKort(naam){ var n = String(naam||''); for(var i=0;i<OD_POSTKORT.length;i++) if(OD_POSTKORT[i][0].test(n)) return OD_POSTKORT[i][1]; return n.toLowerCase(); }
function odPiketLetter(ploeg){ if(!ploeg) return ''; var m = String(ploeg.naam||'').trim().match(/([A-Za-z])$/); return m ? m[1].toUpperCase() : String(ploeg.naam||''); }
function odSleutelDelen(sleutel){
  // bron|post|datum|piket|r<regel>s<plek>
  var d = String(sleutel||'').split('|'); var m = (d[4]||'').match(/^r(\d+)s(\d+)$/);
  return m ? {piket:d[3]==='-'?'':d[3], regel:parseInt(m[1],10), slot:parseInt(m[2],10)} : null;
}
function odSerial(datumStr){ var p = datumStr.split('-'); return Math.round(Date.UTC(+p[0], +p[1]-1, +p[2]) / 86400000) + 25569; }
function odBouwWerkdocumentAoa(inv){
  var posten = inv.posten||[], ploegen = inv.ploegen||[], themas = inv.themas||[];
  var postById = {}; posten.forEach(function(p){ postById[p.id] = p; });
  var ploegById = {}; ploegen.forEach(function(p){ ploegById[p.id] = p; });
  var codeVanNaam = {}; themas.forEach(function(t){ if(t.code) codeVanNaam[String(t.naam).toLowerCase()] = t.code; });
  var volgPost = {noord:1, zuid:2, ede:3};
  var groepen = {};   // sleutel: datum|post|piket -> {datum, postId, piket, regels:[ {slots:{1:item,..}} ]}
  function groep(datum, postId, piket){
    var k = datum+'|'+postId+'|'+piket;
    return groepen[k] || (groepen[k] = {datum:datum, postId:postId, piket:piket, regels:[]});
  }
  function plaats(g, item, voorkeur){
    var r, s;
    if(voorkeur && voorkeur.regel>=1 && voorkeur.slot>=1 && voorkeur.slot<=5){
      r = voorkeur.regel-1; g.regels[r] = g.regels[r] || {slots:{}};
      if(!g.regels[r].slots[voorkeur.slot]){ g.regels[r].slots[voorkeur.slot] = item; return; }
    }
    for(r=0;;r++){
      g.regels[r] = g.regels[r] || {slots:{}};
      for(s=1;s<=5;s++){ if(!g.regels[r].slots[s]){ g.regels[r].slots[s] = item; return; } }
    }
  }
  var metSleutel = [], zonder = [];
  (inv.oefeningen||[]).forEach(function(o){
    var ploeg = ploegById[o.ploeg_id], code = o.thema_code || codeVanNaam[String(o.thema||'').toLowerCase()] || o.thema || '';
    var leiding = o.leiding_tekst || (o.oefenleiders||[]).map(function(x){ return x && x.naam; }).filter(Boolean).join(', ');
    var item = {thema:code, onderwerp:o.welke_oefening||'', leiding:leiding, aanvragen:o.materiaal_aanvragen||[], bijz:o.bijzonderheden||''};
    var d = odSleutelDelen(o.bron_sleutel);
    var piket = ploeg ? odPiketLetter(ploeg) : (d ? d.piket : '');   // altijd de huidige ploeg (de oefening kan verplaatst zijn)
    if(o.volgorde){ d = {piket:piket, regel:1, slot:o.volgorde}; }     // handmatig gekozen plek gaat voor de plek uit het document
    (d ? metSleutel : zonder).push({o:o, item:item, d:d, piket:piket});
  });
  (inv.duik||[]).forEach(function(o){
    var item = {thema:o.thema_code||'duik', onderwerp:o.omschrijving||'', leiding:o.leiding_tekst||'', aanvragen:o.materiaal_aanvragen||[], bijz:''};
    var d = odSleutelDelen(o.bron_sleutel), piket = d ? d.piket : '';
    if(o.volgorde){ d = {piket:piket, regel:1, slot:o.volgorde}; }
    (d ? metSleutel : zonder).push({o:o, item:item, d:d, piket:piket});
  });
  var postVan = function(o){ return o.post_id; };
  metSleutel.forEach(function(x){
    var g = groep(x.o.datum, postVan(x.o), x.piket);
    // Een oefendag die meerdere blokken beslaat, staat in het document in elke bijbehorende kolom (blok 1 t/m 4).
    var isOd = /^OD\s*\d/i.test(String((x.o.thema_code)||''));
    var nrs = isOd && !x.o.volgorde && x.d && x.d.slot ? (x.o.blokken||[]).map(function(b){ var m = String(b).match(/^blok([1-4])$/); return m ? +m[1] : 0; }).filter(Boolean) : [];
    if(nrs.length && x.d.slot !== nrs[0]) nrs = [];   // alleen als de oefening op haar eerste blok staat (anders: oude indeling, ongewijzigd laten)
    if(nrs.length > 1){ nrs.forEach(function(n){ plaats(g, x.item, {regel:x.d.regel, slot:n}); }); }
    else if(nrs.length === 1 && x.d){ plaats(g, x.item, {regel:x.d.regel, slot:nrs[0]}); }
    else plaats(g, x.item, x.d);
  });
  zonder.forEach(function(x){ plaats(groep(x.o.datum, postVan(x.o), x.piket), x.item, null); });

  var kopBoven = [], kopMid = [], kopOnder = [];
  function zet(rij, i, v){ while(rij.length<i) rij.push(''); rij[i] = v; }
  var jaar = inv.jaar || '';
  zet(kopBoven,2,'oefenjaarplanning '+jaar);
  ['datum','dag','piket','post'].forEach(function(t,i){ zet(kopMid,2+i,t); });
  for(var k=1;k<=5;k++){
    var t0 = 7+4*(k-1);
    zet(kopBoven,t0,'oefening '+k+' / tijdblok');
    zet(kopMid,t0,'thema'); zet(kopMid,t0+1,'onderwerp'); zet(kopMid,t0+2,'oefenleider / instructeur');
  }
  zet(kopBoven,27,'sport'); zet(kopBoven,29,'bijzonderheden');
  var MAT = [ {soort:'rolcontainer', titel:'VB rolcontainer oefenmiddelen', start:31, breed:3, labels:['besteld','bevestigd']},
              {soort:'wrakken', titel:'oefen wrakken', start:40, breed:4, labels:['besteld','bevestigd','specificatie']},
              {soort:'overig', titel:'overige oefenmiddelen', start:52, breed:4, labels:['besteld','bevestigd','specificatie']} ];
  MAT.forEach(function(m){ for(var s=0;s<3;s++){
    var c0 = m.start + s*m.breed;
    zet(kopBoven,c0,m.titel); zet(kopMid,c0,'oefening '+(s+1));
    m.labels.forEach(function(l,i){ zet(kopOnder,c0+i,l); });
  } });
  var aoa = [[],[],[],[],kopBoven,kopMid,kopOnder];
  aoa[0][13] = 'oefenmoment volgorde / tijdvak per dag door piket zelf te bepalen';
  var lijst = Object.keys(groepen).map(function(k){ return groepen[k]; });
  lijst.sort(function(a,b){
    if(a.datum!==b.datum) return a.datum<b.datum?-1:1;
    var pa = volgPost[odPostKort((postById[a.postId]||{}).naam)]||9, pb = volgPost[odPostKort((postById[b.postId]||{}).naam)]||9;
    if(pa!==pb) return pa-pb;
    return String(a.piket).localeCompare(String(b.piket));
  });
  var aantal = 0;
  lijst.forEach(function(g){
    var p = postById[g.postId] || {naam:g.postId};
    var dp = g.datum.split('-'); var dag = OD_DAGEN[new Date(+dp[0], +dp[1]-1, +dp[2]).getDay()];
    for(var ri=0; ri<g.regels.length; ri++){
      var reg = g.regels[ri] || {slots:{}};   // lege regel in het document (bijv. een dag met alleen een feestdag) blijft staan zodat de regelnummers kloppen
      var rij = []; zet(rij,2,{__datum:g.datum}); zet(rij,3,dag); zet(rij,4,g.piket); zet(rij,5,odPostKort(p.naam));
      var bijz = [];
      for(var s=1;s<=5;s++){
        var it = reg.slots[s]; if(!it) continue; aantal++;
        var t0 = 7+4*(s-1);
        zet(rij,t0,it.thema); zet(rij,t0+1,it.onderwerp); zet(rij,t0+2,it.leiding);
        if(it.bijz && bijz.indexOf(it.bijz)<0) bijz.push(it.bijz);
        if(s<=3) (it.aanvragen||[]).forEach(function(a){
          var m = MAT.filter(function(x){ return x.soort===a.soort; })[0]; if(!m) return;
          var c0 = m.start + (s-1)*m.breed;
          m.labels.forEach(function(l,i){ if(a[l]) zet(rij,c0+i,a[l]); });
        });
      }
      if(bijz.length) zet(rij,29,bijz.join(' / '));
      aoa.push(rij);
    }
  });
  return {aoa:aoa, aantal:aantal, regels:aoa.length-7};
}
function odExporteerXlsx(inv, bestandsnaam){
  if(typeof XLSX==='undefined') throw new Error('Excel-bibliotheek niet geladen');
  var uit = odBouwWerkdocumentAoa(inv);
  var datums = [];
  var data = uit.aoa.map(function(r, ri){ return r.map(function(c){ if(c && c.__datum){ datums.push(true); return odSerial(c.__datum); } return c===undefined?'':c; }); });
  var ws = XLSX.utils.aoa_to_sheet(data);
  data.forEach(function(r, ri){ var c = r[2]; if(typeof c==='number' && ri>=7){ var a = XLSX.utils.encode_cell({r:ri, c:2}); if(ws[a]) ws[a].z = 'dd-mm-yyyy'; } });
  ws['!cols'] = [{wch:2},{wch:2},{wch:11},{wch:4},{wch:6},{wch:8},{wch:2}].concat([0,1,2,3,4].reduce(function(a){ return a.concat([{wch:12},{wch:34},{wch:22},{wch:2}]); }, []));
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'oefenplanning '+(inv.jaar||''));
  XLSX.writeFile(wb, bestandsnaam || ('oefenplanning_'+(inv.jaar||'')+'_export.xlsx'));
  return uit;
}

window.odNorm = odNorm;
window.odHash = odHash;
window.odDatum = odDatum;
window.odCelTekst = odCelTekst;
window.odZoekPersoon = odZoekPersoon;
window.odDuikCodes = odDuikCodes;
window.odMateriaalSoort = odMateriaalSoort;
window.parseOefenplanningDocument = parseOefenplanningDocument;
window.odLeesLegenda = odLeesLegenda;
window.odThemasVoorOnbekend = odThemasVoorOnbekend;
window.odLeesCodeDetails = odLeesCodeDetails;
window.odCodeDetailsVerschil = odCodeDetailsVerschil;
window.odCodeDetailsRegel = odCodeDetailsRegel;
window.odCodeGegevens = odCodeGegevens;
window.odCodeGegevensGelijk = odCodeGegevensGelijk;
window.odCodeInfoTekst = odCodeInfoTekst;
window.odAgendaStatus = odAgendaStatus;
window.odAgendaBadgeHtml = odAgendaBadgeHtml;
window.odAgendaStatusRegelsHtml = odAgendaStatusRegelsHtml;
window.odLegendaVerschil = odLegendaVerschil;
window.odThemaInfoMet = odThemaInfoMet;
window.vergelijkOefenplanningDocument = vergelijkOefenplanningDocument;
window.odBouwWerkdocumentAoa = odBouwWerkdocumentAoa;
window.odSleutelDelen = odSleutelDelen;
window.odExporteerXlsx = odExporteerXlsx;
window.odPostKort = odPostKort;
window.odPiketLetter = odPiketLetter;
})();
