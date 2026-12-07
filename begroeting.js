/* Wisselende begroeting bij het inloggen (Brandweer Mobiel).
   Gebruik: Begroeting.tekst(volledigeNaam) -> string. Blijft gelijk binnen één sessie (tab). */
(function(){
  var ALLE = [
    "Goedemorgen {voornaam} — klaar voor een nieuwe dienst.",
    "Welkom terug {voornaam} — mooi dat je er weer bent.",
    "Goedemorgen {voornaam} — koffie geregeld? Dan kunnen we beginnen.",
    "Welkom {voornaam} — eerst overzicht, daarna actie.",
    "Goedemorgen {voornaam} — een goede dienst begint met een goed overzicht.",
    "Welkom terug — vandaag maken we het weer iets makkelijker.",
    "Goedemorgen — iedereen op de juiste plek? Mooi.",
    "Nieuwe dienst, nieuw overzicht.",
    "Welkom — vandaag liever geen verrassingen. Behalve koffie.",
    "Goedemorgen {voornaam} — eerst de Dagstaat, daarna zien we wel wat er komt.",
    "Welkom terug — samen houden we het overzicht.",
    "Goedemorgen — scherp beginnen is half gewonnen.",
    "Vandaag weer één ploeg, één overzicht.",
    "Welkom — minder zoeken, meer weten.",
    "Goedemorgen — informatie op de juiste plek scheelt een hoop gedoe.",
    "Klaar voor 24 uur? De Dagstaat in ieder geval wel.",
    "Welkom terug — even kijken wat vandaag voor ons in petto heeft.",
    "Goedemorgen — wie doet wat? Hier begint het antwoord.",
    "Vandaag maken we het ingewikkelde weer een beetje eenvoudiger.",
    "Welkom — geen Excel gezocht vandaag. Dat is alvast winst.",
    "Goedemorgen — dezelfde informatie, dezelfde start.",
    "Eén ploeg. Eén dienst. Eén actueel overzicht.",
    "Welkom terug — kleine stappen, slimmer werken.",
    "Goedemorgen — eerst overzicht, daarna improviseren.",
    "Vandaag ook weer: liever één goede plek dan vijf losse lijstjes.",
    "Welkom — digitaal waar het helpt, praktisch waar het moet.",
    "Goedemorgen — technologie is mooi, zolang het ons werk makkelijker maakt.",
    "Welkom terug — de techniek staat klaar, nu wij nog.",
    "Goedemorgen — vandaag proberen we het weer zonder sorry-kaart. 😉",
    "Welkom — de doos met sorry-kaarten staat nog dicht.",
    "Goedemorgen — als alles meteen werkt, hebben we vast iets gemist.",
    "Welkom terug — testen, leren, verbeteren.",
    "Goedemorgen — fouten vinden mag. Daar is testen voor.",
    "Vandaag weer een kans om iets slimmer te doen dan gisteren.",
    "Welkom — meldingen opgelost? Dan is dat alvast mooi meegenomen.",
    "Goedemorgen — open punten houden niet van verstoppertje.",
    "Welkom terug — wat open staat, blijft zichtbaar.",
    "Goedemorgen — controle klaar, overdracht duidelijk, koffie erbij.",
    "Vandaag liever een melding in de app dan morgen: “wist jij dat niet?”",
    "Welkom — goede overdracht voorkomt slechte verrassingen.",
    "Goedemorgen — een foto zegt soms meer dan een overdrachtsverhaal.",
    "Welkom terug — voertuig gecontroleerd? Dan kunnen we verder.",
    "Goedemorgen — oefening gepland, ploeg compleet, dag kan beginnen.",
    "Welkom — vakbekwaam blijven doen we samen.",
    "Vandaag staat er vast weer iets anders op de planning.",
    "Goedemorgen — de planning is een plan, geen voorspelling.",
    "Welkom terug — bij de brandweer blijft flexibiliteit gelukkig analoog.",
    "Goedemorgen — digitaal overzicht, ouderwets goed samenwerken.",
    "Welkom — uiteindelijk blijft het mensenwerk.",
    "Goedemorgen {voornaam} — maak er een goede dienst van."
  ];
  var ONTMOETING = "Gefeliciteerd. Tot nu toe werkt alles nog. 😉";
  var K_SESSIE = "brw-begroeting-sessie", K_LAATST = "brw-begroeting-laatst";

  function voornaam(naam){ return String(naam||"").trim().split(/\s+/)[0] || ""; }
  function vul(t, naam){
    var v = voornaam(naam);
    if(v) return t.replace(/\{voornaam\}/g, v);
    return t.replace(/ \{voornaam\}/g, "").replace(/\{voornaam\} ?/g, "");   // zonder naam: weglaten
  }
  function kies(lijst){ return lijst[Math.floor(Math.random()*lijst.length)]; }

  function maak(naam){
    var uur = new Date().getHours(), v = voornaam(naam), nu = Date.now(), laatst = 0;
    try{ laatst = parseInt(localStorage.getItem(K_LAATST)||"0",10)||0; }catch(e){}
    var dagen = laatst ? (nu - laatst) / 86400000 : 0;
    var ochtend = uur >= 5 && uur < 12, avond = uur >= 18;
    var t;
    if(dagen > 7 && v) t = "Hé "+v+", daar ben je weer.";
    else if(Math.random() < 0.02) t = ONTMOETING;
    else if(avond && Math.random() < 0.4) t = "Goedenavond "+(v?v+" ":"")+"— nog even kijken wat er openstaat?";
    else {
      // "Goedemorgen"-teksten alleen 's ochtends (en 's nachts), anders een neutrale
      var pool = ALLE.filter(function(x){ return ochtend || uur < 5 || x.indexOf("Goedemorgen") !== 0; });
      t = vul(kies(pool), naam);
    }
    return t;
  }

  window.Begroeting = {
    tekst: function(naam){
      var t, o;
      try{ o = JSON.parse(sessionStorage.getItem(K_SESSIE)||"null"); }catch(e){}
      if(o && o.naam === naam) t = o.t;
      if(!t){
        t = maak(naam);
        try{ sessionStorage.setItem(K_SESSIE, JSON.stringify({naam:naam,t:t})); }catch(e){}
      }
      try{ localStorage.setItem(K_LAATST, String(Date.now())); }catch(e){}
      return t;
    },
    // Zweeft kort bovenaan de pagina en verdwijnt vanzelf (voor pagina's zonder vaste plek).
    toon: function(naam){
      try{
        var t = this.tekst(naam), el = document.createElement("div");
        el.textContent = t;
        el.setAttribute("role","status");
        el.style.cssText = "position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:9999;max-width:min(92vw,560px);background:#1B2129;color:#EDEFF1;border:1px solid #2E3843;border-left:4px solid #D7E100;border-radius:8px;padding:11px 18px;font:600 14px 'Open Sans',Arial,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4);opacity:0;transition:opacity .4s;cursor:pointer;";
        el.onclick = function(){ el.style.opacity = "0"; setTimeout(function(){ el.remove(); }, 450); };
        document.body.appendChild(el);
        requestAnimationFrame(function(){ el.style.opacity = "1"; });
        setTimeout(el.onclick, 9000);
      }catch(e){}
    },
    // Zet de begroeting in het pincode-scherm (vervangt de losse "Hoi naam"), met de naam er klein onder.
    pin: function(el, naam){
      if(!el) return;
      el.textContent = this.tekst(naam);
      var n = document.createElement("div");
      n.textContent = "Inloggen als " + naam;
      n.style.cssText = "font-size:12px;font-weight:400;color:#8A96A3;margin-top:5px;";
      el.appendChild(n);
    },
    wis: function(){ try{ sessionStorage.removeItem(K_SESSIE); }catch(e){} }
  };
})();
