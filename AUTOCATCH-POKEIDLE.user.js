// ==UserScript==
// @name         PokeIdle — auto catch (todos os Pokémon)
// @namespace    https://pokeidle.io/
// @version      1.14
// @description  Captura cada Pokémon caído (shiny primeiro, relança até sumir) e repõe bolas, poções e revive. Diagnóstico embutido.
// @match        https://pokeidle.io/*
// @match        https://*.pokeidle.io/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

// AUTO CATCH DO POKEIDLE (script pessoal, 27/09/2026).
//
// v1.1 — A v1.0 assumia a engine do PokePixel (`window.PokeIdle`). O
// pokeidle.io NAO e essa engine: a captura mora no painel "PROXIMIDADE PARA
// CAPTURAR" (lista "Geodude Nv1" com barra roxa + botao de Pokebola no topo).
// Agora o script age pela INTERFACE, como o jogador:
//
//   1. Acha o painel pelo titulo (pt/en/es).
//   2. Cada linha da lista (texto "Nome Nv N") recebe o clique completo
//      (pointerdown → mousedown → pointerup → mouseup → click). Se a linha
//      tiver um botao proprio, o clique vai nele.
//   3. Shiny primeiro (linha com "shiny"/✨ no texto ou na classe).
//   4. Se a mesma linha continuar na lista, clica de novo depois de
//      `reclicarMs` — util se a captura so vale com a barra cheia.
//   5. Opcional: clicar no botao de Pokebola do topo do painel
//      (`CONFIG.botaoTopo`), caso ele seja o "capturar todos".
//
// v1.2 — MODO ECONOMIA: com a cena desligada o painel vira `.caidos.hidden`
// (tamanho zero). A v1.1 descartava linhas invisiveis e mirava o clique por
// coordenada (elementFromPoint), entao no modo economia nada acontecia.
// Agora usa os seletores reais medidos no diagnostico de 27/09/2026:
//   div.caidos > div.caidos-lista > button.caido {title="arremessar bola neste"}
//   div.caidos-bolas > button.caidos-bola.on {title="Poké Ball — você tem N"}
// e dispara o clique DIRETO no botao, visivel ou nao. O estoque de bolas vem
// do WebSocket (`{"t":"estado","estado":{"balls":{"1":64}}}`); sem bola, para.
//
// v1.5 — BOLA POR TIPO + JANELA FLUTUANTE. Menu com a bola para Pokemon
// normal e a bola para shiny (ids de `estado.balls`; nomes do title dos
// `.caidos-bola` quando aparecem). Com o molde aprendido o lance vai SEMPRE
// pelo socket (cena ligada ou nao), porque so assim a bola e escolhida. Sem
// estoque da bola escolhida, cai para a bola com estoque de menor id e avisa.
// Shiny: `sh` dos mobs de `campo` e do `spawn`. O painel arrasta pelo topo.
//
// v1.8 — NENHUM POKEMON PERDIDO + LOJA (07/10/2026). Falhas da v1.7:
//   - um lance so por Pokemon: bola que falhava deixava ele no chao. Agora
//     relanca a cada `relancarMs` (ate `maxLances`) enquanto ele estiver la;
//   - morte no mesmo slot em menos de 3 s era descartada (hunt rapida);
//   - lance abortado (socket fechado, sem bola, script desligado) nunca
//     voltava para a fila: agora tenta de novo dentro de `janelaChaoMs`;
//   - o socket usado era o ultimo aberto, nao o da batalha;
//   - "esse pokémon não está mais no chão": o aviso vira sinal de que ele
//     saiu (para os lances nele) e NAO aparece mais na tela.
// LOJA: compre cada item UMA vez no Market; o script grava o pedido e qual
// estoque subiu. Daí, abaixo do piso compra ate o teto, uma vez; se o
// estoque nao subir, o item trava (nunca compra em laco).
//
// v1.9 (08/10/2026) — LOJA DIRETA: a compra e {"t":"shop.buy","kind","id","qty"}
// e o estoque e balls.N / items.N; o item e ligado na hora da compra.
//
// SE NAO CAPTURAR: botao "diagnóstico" no painel do script copia a estrutura
// do painel do jogo e os tipos de mensagem do WebSocket. Cole na conversa.
//
// O RISCO: automatiza o que o jogo vende no VIP. Os cliques tem atraso
// aleatorio, mas o servidor recebe cada captura.

(function () {
  'use strict';

  // ENCOLHER (padrao fzN em todos os scripts): um "–" no canto do painel o
  // transforma numa bolinha de 14px quase transparente; clique na bolinha
  // reabre. O estado e a posicao ficam em localStorage. O "–" e a bolinha
  // sao elementos a parte (o painel pode reescrever o proprio conteudo) e o
  // painel some por atributo, sem brigar com o display que o script controla.
  // fzN REDIMENSIONAVEL (17/10/2026, pedido do usuario): alca no canto inferior
  // esquerdo (v2, usuario: em cima ficava estranho); o canto superior direito
  // fica parado. Arrastar muda largura/altura; o tamanho fica salvo
  // por janela e por conta; dois cliques na alca voltam ao tamanho automatico.
  // Conteudo que nao couber rola dentro da janela.
  function fznRedimensionavel(painel, chave) {
    if (!painel || painel.dataset.fznRedim) return;
    painel.dataset.fznRedim = '1';
    const doc = painel.ownerDocument;
    const win = doc.defaultView;
    const orig = { width: painel.style.width, height: painel.style.height, maxWidth: painel.style.maxWidth, maxHeight: painel.style.maxHeight, overflow: painel.style.overflow, boxSizing: painel.style.boxSizing };
    let tam = null;
    try { tam = JSON.parse(localStorage.getItem(chave)); } catch {}
    const aplicar = () => {
      if (!tam) { Object.assign(painel.style, orig); return; }
      Object.assign(painel.style, { width: tam.w + 'px', height: tam.h + 'px', maxWidth: '98vw', maxHeight: '98vh', overflow: 'auto', boxSizing: 'border-box' });
    };
    aplicar();
    const alca = doc.createElement('div');
    alca.title = 'Arraste para redimensionar · dois cliques: tamanho automatico';
    Object.assign(alca.style, {
      position: 'fixed', zIndex: 2147483647, width: '12px', height: '12px', display: 'none', touchAction: 'none',
      background: 'linear-gradient(135deg, transparent 45%, rgba(255,255,255,.55) 45%, rgba(255,255,255,.55) 55%, transparent 55%, transparent 70%, rgba(255,255,255,.55) 70%, rgba(255,255,255,.55) 80%, transparent 80%)',
      opacity: '0.6'
    });
    alca.addEventListener('mouseenter', () => { alca.style.opacity = '1'; });
    alca.addEventListener('mouseleave', () => { alca.style.opacity = '0.6'; });
    const ancora = () => {
      const cs = win.getComputedStyle(painel);
      const porBaixo = (painel.style.top === '' || painel.style.top === 'auto') && cs.bottom !== 'auto';
      const pelaDireita = (painel.style.left === '' || painel.style.left === 'auto') && cs.right !== 'auto';
      return { porBaixo, pelaDireita };
    };
    const posicionar = () => {
      const r = painel.getBoundingClientRect();
      const visivel = painel.isConnected && painel.dataset.fznEncolhido !== '1' && r.width > 0 && r.height > 0 && win.getComputedStyle(painel).visibility !== 'hidden';
      if (!visivel) { alca.style.display = 'none'; return; }
      alca.style.left = r.left + 'px';
      alca.style.top = (r.bottom - 12) + 'px';
      alca.style.transform = 'scaleX(-1)';
      alca.style.cursor = 'nesw-resize';
      alca.style.display = 'block';
    };
    let arr = null;
    alca.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const r = painel.getBoundingClientRect();
      arr = { x: e.clientX, y: e.clientY, w: r.width, h: r.height, dir: r.right, topo: r.top };
      alca.setPointerCapture(e.pointerId);
    });
    alca.addEventListener('pointermove', (e) => {
      if (!arr) return;
      const dx = e.clientX - arr.x, dy = e.clientY - arr.y;
      const w = Math.round(Math.min(win.innerWidth - 8, Math.max(140, arr.w - dx)));
      const h = Math.round(Math.min(win.innerHeight - 8, Math.max(60, arr.h + dy)));
      tam = { w, h }; aplicar(); Object.assign(painel.style, { left: Math.max(0, arr.dir - w) + 'px', top: Math.max(0, arr.topo) + 'px', right: 'auto', bottom: 'auto' }); posicionar();
    });
    alca.addEventListener('pointerup', () => {
      if (!arr) return;
      arr = null;
      try { localStorage.setItem(chave, JSON.stringify(tam)); } catch {}
    });
    alca.addEventListener('dblclick', (e) => {
      e.preventDefault(); e.stopPropagation();
      tam = null; aplicar(); posicionar();
      try { localStorage.removeItem(chave); } catch {}
    });
    (doc.body || doc.documentElement).appendChild(alca);
    posicionar();
    win.setInterval(() => { if (!alca.isConnected && doc.body) doc.body.appendChild(alca); if (!arr) posicionar(); }, 400);
    win.addEventListener('resize', posicionar);
  }

  const fznEncolhivel = (painel, chave) => {
    if (!painel || painel.dataset.fznEnc) return;
    painel.dataset.fznEnc = '1'; fznRedimensionavel(painel, chave + '-tamanho');
    const doc = painel.ownerDocument;
    const win = doc.defaultView;
    if (!doc.getElementById('fzn-enc-css')) {
      const css = doc.createElement('style');
      css.id = 'fzn-enc-css';
      css.textContent = '[data-fzn-encolhido="1"]{display:none!important}';
      doc.head.appendChild(css);
    }
    let est = { e: false, x: null, y: null };
    try { est = { ...est, ...JSON.parse(localStorage.getItem(chave)) }; } catch {}
    const gravar = () => { try { localStorage.setItem(chave, JSON.stringify(est)); } catch {} };
    const btn = doc.createElement('div');
    btn.textContent = '–';
    btn.title = 'Encolher';
    Object.assign(btn.style, {
      position: 'fixed', zIndex: 2147483647, width: '14px', height: '14px', lineHeight: '12px',
      textAlign: 'center', font: 'bold 12px sans-serif', color: '#fff', background: 'rgba(0,0,0,.55)',
      border: '1px solid rgba(255,255,255,.35)', borderRadius: '4px', cursor: 'pointer', userSelect: 'none', display: 'none'
    });
    const bola = doc.createElement('div');
    bola.title = 'Abrir';
    Object.assign(bola.style, {
      position: 'fixed', zIndex: 2147483647, width: '14px', height: '14px', borderRadius: '50%',
      background: '#999', border: '1px solid #fff', opacity: '0.25', cursor: 'pointer', display: 'none', transition: 'opacity .15s'
    });
    bola.addEventListener('mouseenter', () => { bola.style.opacity = '0.9'; });
    bola.addEventListener('mouseleave', () => { bola.style.opacity = '0.25'; });
    const posicionar = () => {
      const visivel = painel.isConnected && painel.style.display !== 'none' && win.getComputedStyle(painel).visibility !== 'hidden';
      if (est.e) {
        painel.dataset.fznEncolhido = '1';
        btn.style.display = 'none';
        bola.style.left = Math.min(Math.max(0, est.x ?? win.innerWidth - 22), win.innerWidth - 16) + 'px';
        bola.style.top = Math.min(Math.max(0, est.y ?? win.innerHeight - 22), win.innerHeight - 16) + 'px';
        bola.style.display = painel.isConnected && painel.style.display !== 'none' ? 'block' : 'none';
        return;
      }
      delete painel.dataset.fznEncolhido;
      bola.style.display = 'none';
      const r = painel.getBoundingClientRect();
      if (!visivel || !r.width) { btn.style.display = 'none'; return; }
      btn.style.left = Math.min(r.right - 7, win.innerWidth - 16) + 'px';
      btn.style.top = Math.max(0, r.top - 7) + 'px';
      btn.style.display = 'block';
    };
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const r = painel.getBoundingClientRect();
      est = { e: true, x: Math.round(r.right - 14), y: Math.round(r.top) };
      gravar();
      posicionar();
    });
    bola.addEventListener('click', (ev) => {
      ev.stopPropagation();
      est.e = false;
      gravar();
      posicionar();
    });
    doc.body.append(btn, bola);
    posicionar();
    win.setInterval(posicionar, 400);
  };
  if (window.__FZN_AUTOCATCH_PI__) return;
  window.__FZN_AUTOCATCH_PI__ = true;

  const CONFIG = {
    varreduraMs: 250,
    atrasoMin: 40,
    atrasoMax: 130,
    espacoEntreCliquesMs: 100,
    reclicarMs: 330,      // corpo ainda na lista: bola de novo a cada ~0,3 s (v1.11: 3x)
    maxCliquesCorpo: 60,  // por botao da lista (lista congelada nao vira laco)
    botaoTopo: false, // o botao do topo so escolhe a bola; nao e 'capturar todos'
    botaoTopoACadaMs: 3000,
    relancarMs: 260,      // bola falhou e ele segue no chao: lanca de novo
    maxLances: 45,        // por Pokemon caido
    janelaChaoMs: 15000,  // depois disso a morte e dada como encerrada
    lojaACadaMs: 15000,
    lojaReciboMs: 12000   // compra sem o estoque subir nesse tempo = trava
  };
  // Aviso do jogo para lance num Pokemon que ja saiu do chao (pt/en/es).
  const NAO_CHAO = /n[ãa]o est[áa] mais no ch[ãa]o|no longer on the ground|ya no est[áa] en el suelo/i;

  const TITULO = /proximidade\s+para\s+capturar|nearby\s+to\s+capture|proximidad\s+para\s+capturar|para\s+capturar|to\s+capture/i;
  const LINHA = /\b(nv|lv|lvl|nivel|nível|level)\.?\s*\d+/i;
  const SHINY = /shiny|brilhante|variocolor|✨|★/i;

  const MODOS = ['off', 'real'];
  const ROTULO = { off: 'DESLIGADO', real: 'LIGADO' };
  const CHAVE_MODO = 'fzn.autocatch.pi.modo.v2';
  function lerModo() {
    try { const v = localStorage.getItem(CHAVE_MODO); if (MODOS.indexOf(v) !== -1) return v; } catch (e) {}
    return 'real';
  }

  const estado = {
    modo: lerModo(),
    cliques: 0,
    shinies: 0,
    capturas: 0,
    ultimoCliqueEm: 0,
    ultimoTopoEm: 0,
    painelAchado: false,
    ultimaLinha: '',
    bolas: null, // total no ultimo `estado.balls`
    bolasPorId: {}, // id -> quantidade
    // Nomes da loja do jogo (Market): 1 Poke, 2 Great, 3 Super, 4 Ultra.
    nomesBola: { 1: 'Poké Ball', 2: 'Great Ball', 3: 'Super Ball', 4: 'Ultra Ball' },
    wsTipos: new Map() // tipo de mensagem -> { n, exemplo }
  };
  // linha (elemento) -> { ultimoClique, agendado }
  const linhas = new WeakMap();

  const CHAVE_BOLAS = 'fzn.autocatch.pi.bolas';
  let escolha = { normal: 1, shiny: 1 };
  try { Object.assign(escolha, JSON.parse(localStorage.getItem(CHAVE_BOLAS) || '{}')); } catch (e) {}
  function gravarEscolha() { try { localStorage.setItem(CHAVE_BOLAS, JSON.stringify(escolha)); } catch (e) {} }

  // Bola escolhida; sem estoque, a de menor id que tiver.
  function bolaPara(shiny) {
    const quer = Number(shiny ? escolha.shiny : escolha.normal);
    const qtd = estado.bolasPorId;
    if (!Object.keys(qtd).length || (qtd[quer] || 0) > 0) return quer;
    const outra = Object.keys(qtd).map(Number).sort((a, b) => a - b).find((id) => qtd[id] > 0);
    if (outra) registrar('sem ' + nomeBola(quer) + ' — usando ' + nomeBola(outra));
    return outra || null;
  }
  function nomeBola(id) { return estado.nomesBola[id] || ('Bola #' + id); }

  function registrar(msg) {
    estado.ultimaLinha = String(msg);
    try { console.log('[autocatch-pi]', msg); } catch (e) {}
    pintar();
  }
  const sortear = (a, b) => Math.round(a + Math.random() * Math.max(0, b - a));

  // --------------------------------------------------------------- WebSocket
  // v1.3 — MODO ECONOMIA SEM LISTA. Com a cena desligada o jogo nao monta os
  // botoes `.caido`: a lista fica vazia e nao ha onde clicar. A captura entao
  // vai pelo MESMO pedido que o botao manda ao servidor:
  //
  //   1. APRENDER (uma vez, com a cena LIGADA): quando um `.caido` e clicado
  //      (pelo script ou por voce), o proximo `send` do jogo que contem o
  //      `slot` de um selvagem morto e gravado como MOLDE (qual campo leva o
  //      slot). Fica salvo no localStorage.
  //   2. REPETIR (modo economia): cada `batalha` → `morte` de selvagem vira um
  //      pedido igual ao molde, com o slot novo, pelo socket do proprio jogo.
  //
  // O servidor continua decidindo tudo (bola, chance, janela de captura).
  const CHAVE_MOLDE = 'fzn.autocatch.pi.molde';
  let molde = null;
  try { molde = JSON.parse(localStorage.getItem(CHAVE_MOLDE) || 'null'); } catch (e) {}
  // v1.7: a v1.6 podia gravar campo "ballId" (id da bola igual a um slot
  // morto) e todo lance ia para o slot velho do molde. Conserta o gravado.
  if (molde && molde.base && molde.campo !== 'slot' && 'slot' in molde.base) {
    molde.campo = 'slot';
    try { localStorage.setItem(CHAVE_MOLDE, JSON.stringify(molde)); } catch (e) {}
  }
  let socketJogo = null;
  let aprenderAte = 0;
  // v1.4: o jogo avisa o servidor com {"t":"cliente.economia","ativo":true}. Ao ligar a
  // economia a lista `.caido` CONGELA com botoes velhos ("esse pokémon não está
  // mais no chão"), entao a lista nao serve para saber o modo.
  let economiaAtiva = null;
  const mortos = new Map(); // slot -> { nome, shiny, em, lances, foi, timer }
  const enviados = [];      // ultimos envios do jogo (diagnostico)
  let ultimoLance = null;   // { slot, em } — a quem o aviso "nao esta mais no chao" se refere
  let enviandoScript = false;

  function registrarMorte(slot, nome, shiny) {
    if (!Number.isFinite(slot)) return;
    // O jogo REAPROVEITA slots. So a MESMA mensagem repetida (< 400 ms) e
    // duplicata; qualquer outra morte no slot e outro Pokemon.
    const velho = mortos.get(slot);
    if (velho && !velho.foi && Date.now() - velho.em < 400) return;
    marcarFoi(slot);
    mortos.delete(slot);
    mortos.set(slot, { nome: nome || '?', shiny: !!shiny, em: Date.now(), lances: 0, foi: false, timer: null });
    while (mortos.size > 60) { const k = mortos.keys().next().value; marcarFoi(k); mortos.delete(k); }
    if (shiny) { estado.shinies += 1; registrar('SHINY caiu: ' + nome); }
    agendarPorSocket(slot, shiny ? sortear(30, 100) : sortear(CONFIG.atrasoMin, CONFIG.atrasoMax));
  }

  // O Pokemon saiu do chao (capturado, fugiu, slot renasceu): para os lances.
  function marcarFoi(slot) {
    const m = mortos.get(slot);
    if (!m) return;
    m.foi = true;
    if (m.timer) { clearTimeout(m.timer); m.timer = null; }
  }

  function aprenderMolde(texto) {
    let obj;
    try { obj = JSON.parse(texto); } catch (e) { return; }
    if (!obj || typeof obj !== 'object' || obj.t === 'ping') return;
    // "slot" primeiro; nunca campo de bola (ballId pode coincidir com um slot).
    const campos = Object.entries(obj).filter(([c]) => !/ball/i.test(c))
      .sort(([a], [b]) => (b === 'slot') - (a === 'slot'));
    for (const [campo, v] of campos) {
      if (typeof v === 'number' && mortos.has(v)) {
        molde = { base: obj, campo: campo };
        try { localStorage.setItem(CHAVE_MOLDE, JSON.stringify(molde)); } catch (e) {}
        aprenderAte = 0;
        registrar('arremesso aprendido: {"t":"' + obj.t + '", ' + campo + '} — modo economia liberado');
        return;
      }
    }
  }

  function modoEconomia() {
    if (economiaAtiva !== null) return economiaAtiva;
    const p = document.querySelector('.caidos');
    return !p || p.classList.contains('hidden') || !p.querySelector('.caidos-lista .caido');
  }

  function agendarPorSocket(slot, atraso) {
    const m = mortos.get(slot);
    if (!m || !molde || m.foi || m.timer) return;
    m.timer = setTimeout(() => { m.timer = null; lancar(slot, m); }, Math.max(0, atraso));
  }

  // Nunca abandona um Pokemon por falta momentanea (socket, bola, script
  // desligado): reagenda enquanto ele estiver dentro da janela do chao.
  function lancar(slot, m) {
    if (mortos.get(slot) !== m || m.foi) return;
    if (Date.now() - m.em > CONFIG.janelaChaoMs) { m.foi = true; return; }
    if (estado.modo === 'off') return agendarPorSocket(slot, 1000);
    const bola = bolaPara(m.shiny);
    if (estado.bolas === 0 || bola === null) { registrar('sem Pokébola — esperando reposição'); return agendarPorSocket(slot, 3000); }
    if (!socketJogo || socketJogo.readyState !== 1) { registrar('socket do jogo fechado — tentando de novo'); return agendarPorSocket(slot, 1000); }
    const espera = estado.ultimoCliqueEm + CONFIG.espacoEntreCliquesMs - Date.now();
    if (espera > 0) return agendarPorSocket(slot, espera + sortear(0, 120));
    estado.ultimoCliqueEm = Date.now();
    const pedido = Object.assign({}, molde.base);
    pedido[molde.campo] = slot;
    if ('ballId' in pedido) pedido.ballId = bola;
    enviandoScript = true;
    try { socketJogo.send(JSON.stringify(pedido)); } finally { enviandoScript = false; }
    m.lances += 1;
    ultimoLance = { slot: slot, em: Date.now() };
    // Desconta ja: o proximo `estado` corrige. Evita lancar sem bola.
    if (estado.bolasPorId[bola] > 0) { estado.bolasPorId[bola] -= 1; estado.bolas = Math.max(0, (estado.bolas || 0) - 1); }
    estado.cliques += 1;
    registrar('lançou ' + nomeBola(bola) + ' em ' + (m.shiny ? '✨ ' : '') + m.nome + (m.lances > 1 ? ' (' + m.lances + 'º)' : ''));
    if (m.lances < CONFIG.maxLances) agendarPorSocket(slot, CONFIG.relancarMs + sortear(0, 70));
    else m.foi = true;
  }

  function lerMensagem(texto, ws) {
    let tipo = texto.slice(0, 40);
    const mt = texto.match(/^\{"t":"([^"]{1,60})"/);
    if (mt) tipo = mt[1];
    const r = estado.wsTipos.get(tipo) || { n: 0, exemplo: '' };
    r.n += 1; r.exemplo = texto.slice(0, 300);
    estado.wsTipos.set(tipo, r);
    if (tipo === 'batalha') socketJogo = ws; // o socket certo e o da batalha
    if (NAO_CHAO.test(texto)) {
      if (ultimoLance && Date.now() - ultimoLance.em < 3000) marcarFoi(ultimoLance.slot);
      return;
    }
    const inventario = /invent|mochila|bag|itens|items/i.test(tipo);
    if (tipo !== 'batalha' && tipo !== 'estado' && tipo !== 'campo' && tipo !== 'welcome' && !inventario && !/captur/i.test(tipo)) return;
    const obj = JSON.parse(texto);
    if (tipo === 'welcome' || tipo === 'estado' || inventario) lerEstoque(obj.estado || obj);
    if (tipo === 'campo') {
      for (const mob of obj.mobs || []) {
        if (Number.isFinite(mob.s)) especies.set(mob.s, { nome: mob.n, shiny: !!mob.sh });
      }
      return;
    }
    if (tipo === 'welcome') tipo = 'estado';
    if (tipo === 'estado') {
      const bolas = (obj.estado || {}).balls;
      if (bolas) {
        for (const id of Object.keys(estado.bolasPorId)) if (bolas[id] === undefined) estado.bolasPorId[id] = 0;
        Object.assign(estado.bolasPorId, bolas);
        estado.bolas = Object.values(estado.bolasPorId).reduce((a, b) => a + (Number(b) || 0), 0);
        pintar(); montarMenusBola();
      }
      return;
    }
    if (tipo === 'batalha') {
      for (const ev of obj.ev || []) {
        if (ev.k === 'spawn' && Number.isFinite(ev.slot)) {
          marcarFoi(ev.slot); // slot renasceu: o caido de antes ja era
          const antes = especies.get(ev.slot) || {};
          especies.set(ev.slot, { nome: ev.nome, shiny: !!(ev.shiny || ev.sh || antes.shiny) });
        } else if (ev.k === 'morte' && ev.quem === 'selvagem') {
          const sp = especies.get(ev.slot) || {};
          registrarMorte(Number(ev.slot), ev.nome || sp.nome, ev.shiny || ev.sh || sp.shiny);
        } else if (/captur|fug|escap|sum|some|desap|despawn|remov|recolh/i.test(ev.k || '')) {
          estado.wsTipos.set('batalha:' + ev.k, { n: 1, exemplo: JSON.stringify(ev).slice(0, 300) });
          if (Number.isFinite(Number(ev.slot))) marcarFoi(Number(ev.slot));
          if (/captur/i.test(ev.k)) { estado.capturas += 1; pintar(); }
        }
      }
      return;
    }
    if (inventario) return;
    // Mensagem propria de captura: se disser o slot, ele saiu do chao.
    for (const k of ['slot', 'alvo', 'target']) if (Number.isFinite(Number(obj[k]))) marcarFoi(Number(obj[k]));
    estado.capturas += 1; pintar();
  }
  const especies = new Map(); // slot -> { nome, shiny } vindo do spawn

  // ------------------------------------------------------------------ loja
  // Formato da compra desconhecido: APRENDE com a sua compra manual. Todo
  // envio do jogo com tipo de loja vira molde; o estoque que SUBIU logo
  // depois (diff do `estado` achatado) diz qual contador aquele item enche.
  const CHAVE_LOJA = 'fzn.autocatch.pi.loja.v1';
  const TIPO_COMPRA = /compr|buy|loja|shop|market|merc|store|purchase/i;
  let loja = {};
  try { loja = JSON.parse(localStorage.getItem(CHAVE_LOJA) || '{}') || {}; } catch (e) { loja = {}; }
  function gravarLoja() { try { localStorage.setItem(CHAVE_LOJA, JSON.stringify(loja)); } catch (e) {} }
  const estoque = {};          // caminho achatado ("balls.1", "itens.pocao") -> quantidade
  const volateis = new Set();  // contadores que mudaram sem compra nenhuma (relogio, XP, ouro...)
  // id do item -> nome. Base fixa (catalogo do jogo, 08/10/2026) e, ao abrir,
  // o catalogo completo de /assets/items.json, o mesmo que o jogo carrega.
  const nomesItens = {
    200: 'Small Potion', 201: 'Great Potion', 202: 'Ultra Potion', 203: 'Hyper Potion',
    204: 'Ultimate Potion', 205: 'Revive', 206: 'Max Revive'
  };
  try {
    fetch('/assets/items.json', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      for (const i of (j && j.items) || []) if (i && i.id !== undefined && typeof i.name === 'string') nomesItens[String(i.id)] = i.name;
      desenharLoja(true);
    }).catch(() => {});
  } catch (e) {}
  let compraPendente = null;   // compra manual esperando o estoque subir
  let ultimaLoja = 0;

  // Estoque de mochila: bolas/itens, nunca relogio, XP, ouro, ids ou timestamps.
  const RE_MOCHILA = /(^|\.)(balls?|bolas?|items?|itens|bag|mochila|invent\w*|potions?|po[cç](ao|oes)|revives?)\./i;
  const RE_NAO_ESTOQUE = /agora|now|time|tempo|^ts$|\.ts$|tick|seq|xp|exp|gold|ouro|coin|moed|dinh|money|hp|lvl|level|nivel|(^|\.)id$|\.k$/i;
  function caminhoDeEstoque(c, v) {
    return RE_MOCHILA.test(c) && !RE_NAO_ESTOQUE.test(c) && !volateis.has(c) &&
      (v === undefined || (Number.isInteger(v) && v >= 0 && v < 1e7));
  }

  function achatar(o, pre, prof, semCompra) {
    if (!o || typeof o !== 'object' || prof > 3) return;
    const chaves = Object.keys(o);
    if (chaves.length > 300) return;
    const nm = o.nome || o.name || o.n;
    const id = o.id !== undefined ? o.id : o.itemId;
    if (typeof nm === 'string' && id !== undefined && !nomesItens[String(id)]) nomesItens[String(id)] = nm;
    for (const k of chaves) {
      const v = o[k], c = pre ? pre + '.' + k : k;
      if (typeof v === 'number' && Number.isFinite(v)) {
        // Mudou sem compra pendente: contador que anda sozinho, nao e estoque.
        if (semCompra && estoque[c] !== undefined && estoque[c] !== v && !/^(balls|items)\./.test(c)) volateis.add(c);
        estoque[c] = v;
      } else if (v && typeof v === 'object') {
        const sub = v.nome || v.name;
        if (typeof sub === 'string' && !nomesItens[k]) nomesItens[k] = sub;
        achatar(v, c, prof + 1, semCompra);
      }
    }
  }

  function lerEstoque(o) {
    const recibosAbertos = Object.values(loja).some((it) => it.recibo);
    achatar(o, '', 0, !compraPendente && !recibosAbertos);
    // v1.14: o jogo so manda as bolas/itens que voce TEM ("balls":{"4":85}).
    // Zerou, a chave some: sem isto o estoque ficava velho ou indefinido e a
    // reposicao nunca disparava (conta que entrou ja sem Ultra Ball).
    for (const grupo of ['balls', 'items']) {
      const g = o && o[grupo];
      if (!g || typeof g !== 'object') continue;
      const falta = (c) => c.indexOf(grupo + '.') === 0 && g[c.slice(grupo.length + 1)] === undefined;
      for (const c of Object.keys(estoque)) if (falta(c)) estoque[c] = 0;
      for (const it of Object.values(loja)) if (it.caminho && falta(it.caminho)) estoque[it.caminho] = 0;
    }
    const p = compraPendente;
    if (p && Date.now() - p.em < 10000) {
      // So contadores de mochila que subiram; prefere o que subiu exatamente
      // a quantidade comprada. Item zerado pode nem existir antes: conta como 0.
      const subiram = Object.keys(estoque).filter((c) => estoque[c] > (p.antes[c] || 0) && caminhoDeEstoque(c, estoque[c]));
      const exato = subiram.filter((c) => estoque[c] - (p.antes[c] || 0) === p.qtd);
      const exatoFora = exato.length ? [] : Object.keys(estoque).filter((c) => !RE_NAO_ESTOQUE.test(c) && !volateis.has(c) &&
        Number.isInteger(estoque[c]) && estoque[c] - (p.antes[c] || 0) === p.qtd);
      const caminho = exato.length === 1 ? exato[0] : (subiram.length === 1 ? subiram[0] : (exatoFora.length === 1 ? exatoFora[0] : null));
      if (caminho) {
        loja[p.chave].caminho = caminho;
        loja[p.chave].nome = loja[p.chave].nomeTela || nomeCaminho(caminho);
        gravarLoja(); compraPendente = null;
        registrar('loja: aprendi ' + loja[p.chave].nome + ' — ajuste piso/teto e ligue');
        desenharLoja();
      }
    } else if (p) compraPendente = null;
    pintarLoja();
  }

  function nomeCaminho(c) {
    const b = c.match(/(?:^|\.)balls\.(\d+)$/);
    if (b) return nomeBola(Number(b[1]));
    const ultimo = c.split('.').pop();
    if (nomesItens[ultimo]) return nomesItens[ultimo];
    const n = Number(ultimo);
    const grupo = (g) => Object.keys(estoque).some((k) => k.indexOf('automation.' + g + '.') === 0 && estoque[k] === n);
    if (/^items\./.test(c) && grupo('reviveIds')) return 'Revive #' + ultimo;
    if (/^items\./.test(c) && grupo('potionIds')) return 'Poção #' + ultimo;
    return /^\d+$/.test(ultimo) ? 'item #' + ultimo : ultimo;
  }

  // Lista de versoes antigas aprendeu relogio/XP como estoque: esquece esses.
  // v1.9: nome "Máx" veio do botao do Market, nao do item.
  for (const chave of Object.keys(loja)) {
    const it = loja[chave];
    if (it && it.base && it.base.t === 'shop.buy' && it.nomeTela && !it.nomeManual) it.nomeTela = '';
    if (!it || !it.caminho || !caminhoDeEstoque(it.caminho)) delete loja[chave];
  }
  gravarLoja();

  // Nome do item pela tela do Market: o card em volta do botao clicado.
  let ultimoCliqueLoja = null;
  // v1.11: so aprende compra com o botao Gravar ligado (desliga apos 1 compra).
  let gravandoLoja = false;
  document.addEventListener('click', (ev) => {
    const alvo = ev.target && ev.target.closest && ev.target.closest('button,[role="button"],a');
    if (!alvo || alvo.closest('.fzn-acpi')) return;
    let el = alvo.parentElement;
    for (let i = 0; i < 5 && el; i++, el = el.parentElement) {
      const linhasTxt = (el.innerText || '').split('\n').map((t) => t.trim())
        .filter((t) => t && t.length < 40 && /[a-zà-ú]{3}/i.test(t) && !/compr|buy|^x?\d|\d+\s*(g|ouro|gold|\$)|pre[çc]o|price|qtd|quant/i.test(t));
      if (linhasTxt.length) { ultimoCliqueLoja = { nome: linhasTxt[0], em: Date.now() }; return; }
    }
  }, true);

  function aprenderCompra(texto) {
    if (!TIPO_COMPRA.test(texto.slice(0, 80))) return;
    let obj;
    try { obj = JSON.parse(texto); } catch (e) { return; }
    if (!obj || typeof obj.t !== 'string' || !TIPO_COMPRA.test(obj.t) || (molde && molde.base && obj.t === molde.base.t)) return;
    const campos = Object.keys(obj).filter((k) => k !== 't');
    const campoQtd = campos.find((k) => typeof obj[k] === 'number' && /^(n|q)$|qt|quant|amount|count|total/i.test(k)) || null;
    const campoItem = campos.find((k) => k !== campoQtd && /item|id|bola|ball|prod|tipo|kind|key/i.test(k)) ||
      campos.find((k) => k !== campoQtd) || null;
    const chave = obj.t + ':' + campos.filter((k) => k !== campoQtd).map((k) => k + '=' + JSON.stringify(obj[k])).join(',');
    const velho = loja[chave] || {};
    gravandoLoja = false;
    const tela = ultimoCliqueLoja && Date.now() - ultimoCliqueLoja.em < 3000 ? ultimoCliqueLoja.nome : '';
    loja[chave] = {
      base: obj, campoQtd: campoQtd, qtdBase: campoQtd ? Number(obj[campoQtd]) || 1 : 1,
      caminho: velho.caminho || null, nomeTela: tela || velho.nomeTela || '',
      nome: tela || velho.nomeTela || velho.nome || ((campoItem ? obj[campoItem] : obj.t) + ''),
      piso: velho.piso || 0, teto: velho.teto || 0, ativo: !!velho.ativo, travado: false
    };
    // Formato conhecido (diagnostico 08/10): {"t":"shop.buy","kind":"ball"|"item","id":N,"qty":N}
    // e o estoque fica em balls.N / items.N do `estado`. Liga direto, sem adivinhar.
    if (obj.t === 'shop.buy' && Number.isFinite(Number(obj.id)) && (obj.kind === 'ball' || obj.kind === 'item')) {
      const it = loja[chave];
      it.caminho = (obj.kind === 'ball' ? 'balls.' : 'items.') + Number(obj.id);
      it.campoQtd = 'qty'; it.qtdBase = 1;
      // O card do Market so tinha rotulos de botao ("Máx"): o nome sai do id.
      if (tela) it.nomeTela = velho.nomeTela || '';
      it.nome = it.nomeTela || nomeCaminho(it.caminho);
      gravarLoja();
      registrar('loja: aprendi ' + it.nome + ' — ajuste piso/teto e ligue');
      desenharLoja(true);
      return;
    }
    gravarLoja();
    compraPendente = { chave: chave, antes: Object.assign({}, estoque), qtd: loja[chave].qtdBase, em: Date.now() };
    registrar('loja: compra vista (' + chave + ') — esperando o estoque subir');
    desenharLoja();
  }

  // Abaixo do piso compra ate o teto, UMA vez; recibo sem o estoque subir trava.
  function cuidarDaLoja() {
    if (estado.modo === 'off' || Date.now() - ultimaLoja < CONFIG.lojaACadaMs) return;
    ultimaLoja = Date.now();
    for (const chave of Object.keys(loja)) {
      const it = loja[chave];
      if (!it.recibo) continue;
      if (estoque[it.caminho] > it.recibo.antes) { delete it.recibo; gravarLoja(); continue; }
      if (Date.now() - it.recibo.em > CONFIG.lojaReciboMs) {
        it.travado = true; delete it.recibo; gravarLoja();
        registrar('loja: TRAVOU ' + it.nome + ' — comprou e o estoque não subiu (ouro? loja fechada?)');
        desenharLoja();
      }
    }
    if (!socketJogo || socketJogo.readyState !== 1) return;
    for (const chave of Object.keys(loja)) {
      const it = loja[chave];
      if (!it.ativo || it.travado || it.recibo || !it.caminho || !(it.teto > 0)) continue;
      const tem = estoque[it.caminho];
      if (!Number.isFinite(tem) || tem >= it.piso) continue;
      const falta = it.teto - tem;
      if (falta <= 0) continue;
      const vezes = it.campoQtd ? 1 : Math.min(20, Math.ceil(falta / it.qtdBase));
      const pedido = Object.assign({}, it.base);
      if (it.campoQtd) pedido[it.campoQtd] = falta;
      it.recibo = { antes: tem, em: Date.now() };
      gravarLoja();
      for (let i = 0; i < vezes; i++) {
        setTimeout(() => {
          if (!socketJogo || socketJogo.readyState !== 1) return;
          enviandoScript = true;
          try { socketJogo.send(JSON.stringify(pedido)); } finally { enviandoScript = false; }
        }, i * 400);
      }
      registrar('loja: comprando ' + (it.campoQtd ? falta : vezes + '×' + it.qtdBase) + ' ' + it.nome + ' (tem ' + tem + ')');
      return; // uma compra por ciclo
    }
  }

  try {
    const WSOrig = window.WebSocket;
    if (WSOrig && !WSOrig.__fznAcpi) {
      const sendOrig = WSOrig.prototype.send;
      WSOrig.prototype.send = function (dados) {
        try {
          if (typeof dados === 'string' && dados.indexOf('"ping"') === -1) {
            enviados.push(dados.slice(0, 200));
            if (enviados.length > 15) enviados.shift();
            if (Date.now() < aprenderAte) aprenderMolde(dados);
            if (dados.indexOf('cliente.economia') !== -1) economiaAtiva = JSON.parse(dados).ativo === true;
            if (!enviandoScript && gravandoLoja) aprenderCompra(dados);
          }
        } catch (e) {}
        return sendOrig.apply(this, arguments);
      };
      const addOrig = WSOrig.prototype.addEventListener;
      const removeOrig = WSOrig.prototype.removeEventListener;
      // O aviso "nao esta mais no chao" nunca chega ao jogo: nao vira toast.
      const engolir = (ev) => typeof ev.data === 'string' && ev.data.length < 400 && NAO_CHAO.test(ev.data);
      const embrulhos = new WeakMap();
      const filtrado = (fn) => {
        if (!fn || (typeof fn !== 'function' && typeof fn.handleEvent !== 'function')) return fn;
        let w = embrulhos.get(fn);
        if (!w) {
          w = function (ev) {
            if (engolir(ev)) return undefined;
            return typeof fn === 'function' ? fn.call(this, ev) : fn.handleEvent(ev);
          };
          embrulhos.set(fn, w);
        }
        return w;
      };
      const Novo = function (...args) {
        const ws = new WSOrig(...args);
        if (!socketJogo || socketJogo.readyState > 1) socketJogo = ws;
        addOrig.call(ws, 'message', (ev) => {
          try { if (typeof ev.data === 'string') lerMensagem(ev.data, ws); } catch (e) {}
        });
        ws.addEventListener = function (tipo, fn, op) {
          return addOrig.call(this, tipo, tipo === 'message' ? filtrado(fn) : fn, op);
        };
        ws.removeEventListener = function (tipo, fn, op) {
          return removeOrig.call(this, tipo, tipo === 'message' && fn ? (embrulhos.get(fn) || fn) : fn, op);
        };
        let onmsg = null, onmsgW = null;
        Object.defineProperty(ws, 'onmessage', {
          configurable: true,
          get() { return onmsg; },
          set(fn) {
            if (onmsgW) removeOrig.call(ws, 'message', onmsgW);
            onmsg = typeof fn === 'function' ? fn : null;
            onmsgW = onmsg ? filtrado(onmsg) : null;
            if (onmsgW) addOrig.call(ws, 'message', onmsgW);
          }
        });
        return ws;
      };
      Novo.prototype = WSOrig.prototype;
      Object.assign(Novo, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3, __fznAcpi: true });
      window.WebSocket = Novo;
    }
  } catch (e) {}

  // Qualquer clique num `.caido` (script ou jogador) arma o aprendizado.
  document.addEventListener('click', (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('.caido')) aprenderAte = Date.now() + 2000;
  }, true);

  // ---------------------------------------------------------- achar o painel
  function painelDireto() {
    return document.querySelector('.caidos');
  }

  function acharTitulo() {
    const direto = document.querySelector('.caidos-titulo');
    if (direto) return direto;
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = it.nextNode())) {
      const t = n.nodeValue;
      if (t && t.length < 60 && TITULO.test(t) && n.parentElement && !n.parentElement.closest('.fzn-acpi')) {
        return n.parentElement;
      }
    }
    // Titulo quebrado em dois nos ("PROXIMIDADE PARA" / "CAPTURAR"):
    for (const el of document.querySelectorAll('h1,h2,h3,h4,header,[class*="title" i],[class*="header" i]')) {
      if (!el.closest('.fzn-acpi') && TITULO.test(el.textContent || '') && (el.textContent || '').length < 80) return el;
    }
    return null;
  }

  function acharPainel(titulo) {
    // Sobe ate o ancestral que contem linhas "Nv N".
    let el = titulo;
    for (let i = 0; i < 8 && el; i++, el = el.parentElement) {
      if (LINHA.test(el.textContent || '') && el.querySelectorAll('*').length > 5) return el;
    }
    return null;
  }

  function linhasDoPainel(painel) {
    const diretas = painel.querySelectorAll('.caidos-lista .caido');
    if (diretas.length) return Array.from(diretas);
    const achadas = new Set();
    const it = document.createTreeWalker(painel, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = it.nextNode())) {
      if (!n.parentElement) continue;
      // "Geodude " e "Nv1" podem estar em spans separados: testa o pai.
      let el = n.parentElement;
      if (!LINHA.test(el.textContent || '')) continue;
      // Sobe ate o elemento cujo pai tem varias linhas irmas: esse e o item.
      while (el.parentElement && el.parentElement !== painel) {
        const irmaos = Array.from(el.parentElement.children).filter((c) => LINHA.test(c.textContent || ''));
        if (irmaos.length > 1) break;
        el = el.parentElement;
      }
      achadas.add(el);
    }
    return Array.from(achadas).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  function botaoTopo(painel, titulo) {
    const cand = painel.querySelectorAll('button,[role="button"],img,[class*="ball" i],[class*="pokeball" i]');
    const tr = titulo.getBoundingClientRect();
    for (const el of cand) {
      if (LINHA.test(el.textContent || '')) continue;
      const r = el.getBoundingClientRect();
      if (r.width && Math.abs((r.top + r.bottom) / 2 - (tr.top + tr.bottom) / 2) < 30 && r.left > tr.left) {
        return el.closest('button,[role="button"]') || el;
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ clique
  function clicar(el) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width * (0.35 + Math.random() * 0.3);
    const y = r.top + r.height * (0.35 + Math.random() * 0.3);
    // Direto no botao: no modo economia o painel esta escondido e
    // elementFromPoint acertaria outra coisa.
    const alvo = el;
    const base = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
    const pb = Object.assign({ pointerId: 1, pointerType: 'mouse', isPrimary: true }, base);
    try { alvo.dispatchEvent(new PointerEvent('pointerover', pb)); } catch (e) {}
    try { alvo.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, pb))); } catch (e) {}
    alvo.dispatchEvent(new MouseEvent('mousedown', Object.assign({ buttons: 1 }, base)));
    try { alvo.dispatchEvent(new PointerEvent('pointerup', pb)); } catch (e) {}
    alvo.dispatchEvent(new MouseEvent('mouseup', base));
    alvo.dispatchEvent(new MouseEvent('click', base));
  }

  function alvoDoClique(linha) {
    if (linha.matches && linha.matches('button')) return linha;
    return linha.querySelector('button,[role="button"]') || linha;
  }

  function nomeLinha(linha) {
    const quem = linha.querySelector && linha.querySelector('.caido-quem');
    return ((quem || linha).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  }

  function ehShiny(linha) {
    return SHINY.test(linha.textContent || '') || SHINY.test(linha.className && String(linha.className)) ||
      !!linha.querySelector('[class*="shiny" i],[alt*="shiny" i],[src*="shiny" i]');
  }

  function agendar(linha) {
    const reg = linhas.get(linha) || { ultimoClique: 0, agendado: false, contado: false, cliques: 0 };
    linhas.set(linha, reg);
    if (reg.agendado || reg.cliques >= CONFIG.maxCliquesCorpo || Date.now() - reg.ultimoClique < CONFIG.reclicarMs) return;
    const shiny = ehShiny(linha);
    if (shiny && !reg.contado) { reg.contado = true; estado.shinies += 1; registrar('SHINY: ' + nomeLinha(linha)); }
    reg.agendado = true;
    const disparar = () => {
      reg.agendado = false;
      if (estado.modo === 'off' || !linha.isConnected) return;
      if (estado.bolas === 0) { registrar('sem Poké Ball — nada lançado'); return; }
      const espera = estado.ultimoCliqueEm + CONFIG.espacoEntreCliquesMs - Date.now();
      if (espera > 0) { reg.agendado = true; setTimeout(disparar, espera + sortear(0, 40)); return; }
      estado.ultimoCliqueEm = reg.ultimoClique = Date.now();
      reg.cliques += 1;
      clicar(alvoDoClique(linha));
      estado.cliques += 1;
      registrar('clicou em ' + nomeLinha(linha));
    };
    setTimeout(disparar, shiny ? sortear(30, 100) : sortear(CONFIG.atrasoMin, CONFIG.atrasoMax));
  }

  function varrer() {
    if (estado.modo === 'off' || !document.body) return;
    lerNomesBola();
    // Molde aprendido: o socket lanca (escolhe a bola). Com a cena ligada a
    // lista tambem e varrida: corpo cuja morte o socket nao viu (ou que
    // esgotou os lances) leva bola a cada `reclicarMs` enquanto estiver la.
    // Na economia a lista congela com botoes velhos: so o socket.
    if (molde && modoEconomia()) return;
    const titulo = acharTitulo();
    const painel = painelDireto() || (titulo && acharPainel(titulo));
    if (!painel) {
      if (estado.painelAchado) { estado.painelAchado = false; registrar('painel de captura sumiu'); }
      return;
    }
    if (!estado.painelAchado) { estado.painelAchado = true; registrar('painel de captura encontrado'); }

    const lista = linhasDoPainel(painel).sort((a, b) => (ehShiny(b) ? 1 : 0) - (ehShiny(a) ? 1 : 0));
    lista.forEach(agendar);

    if (CONFIG.botaoTopo && titulo && lista.length && Date.now() - estado.ultimoTopoEm > CONFIG.botaoTopoACadaMs) {
      const b = botaoTopo(painel, titulo);
      if (b) { estado.ultimoTopoEm = Date.now(); clicar(b); }
    }
  }

  function lerNomesBola() {
    let mudou = false;
    for (const b of document.querySelectorAll('.caidos-bola[title]')) {
      const nome = b.getAttribute('title').split(/\s+—\s+/)[0].trim();
      const img = b.querySelector('img');
      const id = Number(b.getAttribute('data-id') || b.getAttribute('data-ball') || '');
      if (id && nome && estado.nomesBola[id] !== nome) { estado.nomesBola[id] = nome; mudou = true; }
      // Sem id no botao: casa pelo estoque do title com estado.balls.
      // "4.983": tira o separador de milhar antes de comparar com estado.balls.
      const bruto = (b.getAttribute('title').match(/([\d.,]+)\s*$/) || [])[1];
      const qtd = bruto ? Number(bruto.replace(/[.,]/g, '')) : NaN;
      if (!id && nome && Number.isFinite(qtd)) {
        const ids = Object.keys(estado.bolasPorId).filter((k) => Number(estado.bolasPorId[k]) === qtd);
        if (ids.length === 1 && estado.nomesBola[ids[0]] !== nome) { estado.nomesBola[ids[0]] = nome; mudou = true; }
      }
      void img;
    }
    if (mudou) montarMenusBola();
  }

  // ------------------------------------------------------------ diagnostico
  function resumirDom(el, prof, saida) {
    if (!el || prof > 7 || saida.length > 400) return;
    const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join(' ').slice(0, 40);
    const attrs = ['role', 'data-id', 'data-uid', 'title', 'alt', 'src', 'onclick']
      .filter((a) => el.getAttribute && el.getAttribute(a)).map((a) => a + '=' + String(el.getAttribute(a)).slice(0, 50)).join(' ');
    const cursor = getComputedStyle(el).cursor === 'pointer' ? ' [pointer]' : '';
    const react = Object.keys(el).filter((k) => /^__react(Props|EventHandlers)/.test(k))
      .map((k) => Object.keys(el[k] || {}).filter((p) => /^on/.test(p)).join(',')).join('');
    saida.push('  '.repeat(prof) + el.tagName.toLowerCase() + cls + cursor + (attrs ? ' {' + attrs + '}' : '') +
      (react ? ' react:' + react : '') + (txt ? ' "' + txt + '"' : ''));
    for (const c of el.children) resumirDom(c, prof + 1, saida);
  }

  function diagnostico() {
    const titulo = document.body && acharTitulo();
    const painel = painelDireto() || (titulo && acharPainel(titulo));
    const s = ['AUTOCATCH-POKEIDLE v1.9 — diagnóstico ' + new Date().toISOString(), 'url ' + location.href,
      'titulo: ' + (titulo ? titulo.tagName + ' "' + titulo.textContent.trim().slice(0, 50) + '"' : 'NÃO ACHADO'),
      'painel: ' + (painel ? 'ok' : 'NÃO ACHADO'),
      'linhas: ' + (painel ? linhasDoPainel(painel).map(nomeLinha).join(' | ') : '-'),
      'cliques ' + estado.cliques + ' · molde ' + (molde ? JSON.stringify(molde) : 'NÃO APRENDIDO'), '', '--- DOM do painel'];
    if (painel) resumirDom(painel, 0, s);
    s.push('', '--- globais da página');
    const padrao = new Set(Object.getOwnPropertyNames(document.createElement('iframe').contentWindow || {}));
    s.push(Object.getOwnPropertyNames(window).filter((k) => !padrao.has(k) && !/^__FZN|^webkit|^on/.test(k)).slice(0, 80).join(', '));
    s.push('', '--- tipos de mensagem do WebSocket');
    for (const [t, r] of estado.wsTipos) s.push(r.n + '× ' + t + '  ' + r.exemplo.slice(0, 200));
    s.push('', '--- envios do jogo (ultimos)');
    for (const e of enviados) s.push(e);
    s.push('', '--- loja aprendida');
    for (const [k, it] of Object.entries(loja)) {
      s.push(k + ' → ' + (it.caminho || 'estoque ?') + ' tem ' + estoque[it.caminho] + ' piso ' + it.piso + ' teto ' + it.teto +
        (it.ativo ? ' ligado' : ' desligado') + (it.travado ? ' TRAVADO' : '') + '  ' + JSON.stringify(it.base).slice(0, 150));
    }
    s.push('', '--- estoque achatado (mochila)');
    s.push(Object.keys(estoque).filter((c) => /ball|bola|ite|po[cç]|pot|reviv|bag|mochila|invent/i.test(c))
      .slice(0, 60).map((c) => c + '=' + estoque[c]).join(', '));
    const caidos = Array.from(mortos.entries()).filter(([, m]) => !m.foi);
    s.push('', 'no chão agora: ' + caidos.map(([sl, m]) => sl + ':' + m.nome + '×' + m.lances).join(', '));
    return s.join('\n');
  }

  // ---------------------------------------------------------------- painel
  let painel = null, botao = null, linhaInfo = null, linhaLog = null;

  function montarPainel() {
    if (painel || !document.body) return;
    const estilo = document.createElement('style');
    estilo.textContent = [
      '.fzn-acpi{position:fixed;left:12px;bottom:12px;z-index:2147483000;font:12px/1.35 system-ui,Segoe UI,sans-serif;',
      'color:#f2eedc;background:rgba(18,22,30,.94);border:1px solid rgba(120,200,255,.4);border-radius:10px;',
      'padding:9px 11px;min-width:210px;max-width:280px;box-shadow:0 6px 22px rgba(0,0,0,.5);user-select:none}',
      '.fzn-acpi__topo{display:flex;align-items:center;gap:6px;cursor:grab;touch-action:none}',
      '.fzn-acpi__menus{margin-top:7px;display:grid;gap:4px}',
      '.fzn-acpi__menu{display:flex;align-items:center;gap:6px}',
      '.fzn-acpi__menu span{width:58px;color:#cfe3f0}',
      '.fzn-acpi__menu select{flex:1;font:inherit;font-size:11px;color:#f2eedc;background:#2c3544;',
      'border:1px solid rgba(120,200,255,.35);border-radius:6px;padding:2px 4px;cursor:pointer}',
      '.fzn-acpi__nome{font-weight:600;flex:1}',
      '.fzn-acpi__btn{font:inherit;font-weight:700;font-size:11px;border:0;border-radius:999px;padding:4px 10px;cursor:pointer}',
      '.fzn-acpi__btn--off{background:#5b5470;color:#d8d4e8}.fzn-acpi__btn--real{background:#6fe38a;color:#05170a}',
      '.fzn-acpi__diag{background:#2c3544;color:#cfe3f0}',
      '.fzn-acpi__info{margin-top:6px;font-variant-numeric:tabular-nums;color:#cfe3f0}',
      '.fzn-acpi__log{margin-top:4px;font-size:11px;color:#8fa3b3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.fzn-acpi__loja{margin-top:7px;border-top:1px solid rgba(120,200,255,.2);padding-top:6px;display:grid;gap:4px}',
      '.fzn-acpi__loja b{color:#cfe3f0;font-size:11px}',
      '.fzn-acpi__dica{font-size:11px;color:#8fa3b3}',
      '.fzn-acpi__item{display:flex;align-items:center;gap:4px;font-size:11px}',
      '.fzn-acpi__lojacab{display:flex;align-items:center;justify-content:space-between;gap:6px}',
      '.fzn-acpi__gravar{font:inherit;font-size:11px;border:0;border-radius:5px;background:#2c3544;color:#cfe3f0;cursor:pointer;padding:1px 7px}',
      '.fzn-acpi__gravar--on{background:#b3261e;color:#fff}',
      '.fzn-acpi__item span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.fzn-acpi__item input[type=number]{width:44px;font:inherit;color:#f2eedc;background:#2c3544;',
      'border:1px solid rgba(120,200,255,.35);border-radius:5px;padding:1px 3px}',
      '.fzn-acpi__item button{font:inherit;border:0;border-radius:5px;background:#2c3544;color:#cfe3f0;cursor:pointer;padding:1px 5px}',
      '.fzn-acpi__trava{color:#ffb38a}'
    ].join('');
    document.head.appendChild(estilo);

    painel = document.createElement('div');
    painel.className = 'fzn-acpi';
    const topo = document.createElement('div');
    topo.className = 'fzn-acpi__topo';
    const nome = document.createElement('span');
    nome.className = 'fzn-acpi__nome';
    nome.textContent = '◓ Auto catch';
    botao = document.createElement('button');
    botao.type = 'button';
    botao.addEventListener('click', () => trocarModo());
    const diag = document.createElement('button');
    diag.type = 'button';
    diag.className = 'fzn-acpi__btn fzn-acpi__diag';
    diag.textContent = 'diagnóstico';
    diag.title = 'Copia a estrutura do painel de captura para colar na conversa';
    diag.addEventListener('click', async () => {
      const txt = diagnostico();
      try { await navigator.clipboard.writeText(txt); registrar('diagnóstico copiado (' + txt.length + ' caracteres)'); }
      catch (e) {
        const ta = document.createElement('textarea');
        ta.value = txt; ta.style.cssText = 'position:fixed;left:-9999px';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand && document.execCommand('copy');
        ta.remove();
        if (ok) { registrar('diagnóstico copiado (' + txt.length + ' caracteres)'); return; }
        console.log(txt); registrar('não copiou — o diagnóstico está no console (F12)'); }
    });
    topo.append(nome, botao, diag);
    linhaInfo = document.createElement('div');
    linhaInfo.className = 'fzn-acpi__info';
    linhaLog = document.createElement('div');
    linhaLog.className = 'fzn-acpi__log';
    const menus = document.createElement('div');
    menus.className = 'fzn-acpi__menus';
    menuNormal = criarMenu(menus, 'Normal', 'normal');
    menuShiny = criarMenu(menus, '✨ Shiny', 'shiny');
    lojaBox = document.createElement('div');
    lojaBox.className = 'fzn-acpi__loja';
    painel.append(topo, menus, linhaInfo, linhaLog, lojaBox);
    desenharLoja();
    document.body.appendChild(painel);
    fznEncolhivel(painel, 'fzn-encolhido-autocatch-pokeidle');

    topo.title = 'Arraste para mover';
    tornarArrastavel(topo);
    aplicarPosicao(lerPosicao());
    window.addEventListener('resize', () => { const p = lerPosicao(); if (p) guardarPosicao(aplicarPosicao(p)); });
    montarMenusBola();
    pintar();
  }

  // ------------------------------------------------------- painel da loja
  let lojaBox = null;
  const temSpans = new Map(); // chave -> span com o estoque atual

  function desenharLoja(forcar) {
    if (!lojaBox || (!forcar && lojaBox.contains(document.activeElement))) return;
    lojaBox.textContent = '';
    temSpans.clear();
    const titulo = document.createElement('b');
    titulo.textContent = 'Loja — reposição (piso → teto)';
    const gravar = document.createElement('button');
    gravar.type = 'button';
    gravar.className = 'fzn-acpi__gravar' + (gravandoLoja ? ' fzn-acpi__gravar--on' : '');
    gravar.textContent = gravandoLoja ? '■ Gravando…' : '● Gravar';
    gravar.title = gravandoLoja ? 'compre o item no Market agora (clique para cancelar)' : 'ligue e compre 1 item no Market para adicioná-lo';
    // pointerdown: o jogo pode engolir o click (mesmo caso do botao ×).
    gravar.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      gravandoLoja = !gravandoLoja;
      registrar(gravandoLoja ? 'loja: gravando — compre o item no Market' : 'loja: gravação cancelada');
      setTimeout(() => desenharLoja(true), 0);
    });
    gravar.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
    const cab = document.createElement('div');
    cab.className = 'fzn-acpi__lojacab';
    cab.append(titulo, gravar);
    lojaBox.appendChild(cab);
    const chaves = Object.keys(loja);
    if (!chaves.length) {
      const d = document.createElement('div');
      d.className = 'fzn-acpi__dica';
      d.textContent = 'Clique em ● Gravar e compre 1 item (bola, poção, revive) no Market: o script aprende a compra.';
      lojaBox.appendChild(d);
      return;
    }
    for (const chave of chaves) {
      const it = loja[chave];
      if (it.caminho) it.nome = it.nomeTela || nomeCaminho(it.caminho);
      const linha = document.createElement('div');
      linha.className = 'fzn-acpi__item';
      const ativo = document.createElement('input');
      ativo.type = 'checkbox'; ativo.checked = !!it.ativo; ativo.title = 'repor este item';
      const nome = document.createElement('span');
      nome.textContent = it.nome;
      nome.title = chave + (it.caminho ? ' · estoque ' + it.caminho : ' · estoque não identificado: compre de novo');
      if (it.travado) { nome.className = 'fzn-acpi__trava'; nome.textContent = '⚠ ' + it.nome; nome.title += ' · TRAVADO (mexa no piso/teto para liberar)'; }
      const tem = document.createElement('span');
      tem.style.flex = '0 0 auto';
      temSpans.set(chave, tem);
      const num = (v, dica) => {
        const i = document.createElement('input');
        i.type = 'number'; i.min = '0'; i.value = String(v || 0); i.title = dica;
        return i;
      };
      const piso = num(it.piso, 'piso: abaixo disso compra');
      const teto = num(it.teto, 'teto: compra até chegar aqui');
      const salvar = () => {
        it.piso = Math.max(0, Math.floor(Number(piso.value) || 0));
        it.teto = Math.max(it.piso, Math.floor(Number(teto.value) || 0));
        it.ativo = ativo.checked; it.travado = false; delete it.recibo;
        gravarLoja();
      };
      for (const el of [ativo, piso, teto]) el.addEventListener('change', () => { salvar(); desenharLoja(); });
      nome.addEventListener('dblclick', () => {
        const novo = prompt('Nome deste item:', it.nome);
        if (novo && novo.trim()) { it.nomeTela = novo.trim().slice(0, 30); it.nomeManual = true; gravarLoja(); desenharLoja(true); }
      });
      nome.title += ' · duplo clique para renomear';
      const x = document.createElement('button');
      x.type = 'button'; x.textContent = '×'; x.title = 'esquecer este item';
      // pointerdown (e nao click): o jogo pode engolir o click antes de
      // chegar no botao; o item era apagado so no recarregar da pagina.
      const esquecer = (ev) => {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        if (!loja[chave]) return;
        delete loja[chave];
        if (compraPendente && compraPendente.chave === chave) compraPendente = null;
        gravarLoja(); linha.remove(); temSpans.delete(chave);
        registrar('loja: item removido');
        setTimeout(() => desenharLoja(true), 0);
      };
      x.addEventListener('pointerdown', esquecer);
      x.addEventListener('click', esquecer);
      linha.append(ativo, nome, tem, piso, teto, x);
      lojaBox.appendChild(linha);
    }
    pintarLoja();
  }

  function pintarLoja() {
    for (const [chave, span] of temSpans) {
      const it = loja[chave];
      const v = it && it.caminho ? estoque[it.caminho] : undefined;
      span.textContent = v === undefined ? '?' : String(v);
    }
  }

  // Reserva: se o aviso "nao esta mais no chao" nascer na tela (clique num
  // `.caido` velho), some antes de ser visto.
  function esconderAviso() {
    new MutationObserver((lista) => {
      for (const m of lista) {
        for (const n of m.addedNodes) {
          const el = n.nodeType === 1 ? n : n.parentElement;
          if (!el || el.closest('.fzn-acpi')) continue;
          const t = el.textContent || '';
          if (t.length < 120 && NAO_CHAO.test(t)) el.style.setProperty('display', 'none', 'important');
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ------------------------------------------------------- menus de bola
  let menuNormal = null, menuShiny = null;

  function criarMenu(pai, rotulo, chave) {
    const linha = document.createElement('label');
    linha.className = 'fzn-acpi__menu';
    const txt = document.createElement('span');
    txt.textContent = rotulo;
    const sel = document.createElement('select');
    sel.addEventListener('change', () => {
      escolha[chave] = Number(sel.value);
      gravarEscolha();
      registrar(rotulo + ' → ' + nomeBola(escolha[chave]));
    });
    linha.append(txt, sel);
    pai.appendChild(linha);
    return sel;
  }

  function montarMenusBola() {
    if (!menuNormal) return;
    // Bolas conhecidas: as do estoque, as nomeadas e as ja escolhidas.
    const ids = new Set(Object.keys(estado.bolasPorId).map(Number));
    Object.keys(estado.nomesBola).forEach((k) => ids.add(Number(k)));
    ids.add(Number(escolha.normal)); ids.add(Number(escolha.shiny));
    const ordem = Array.from(ids).filter((n) => n > 0).sort((a, b) => a - b);
    for (const [sel, chave] of [[menuNormal, 'normal'], [menuShiny, 'shiny']]) {
      if (document.activeElement === sel) continue; // nao fecha o menu aberto
      sel.textContent = '';
      for (const id of ordem) {
        const op = document.createElement('option');
        op.value = String(id);
        const qtd = estado.bolasPorId[id];
        op.textContent = nomeBola(id) + (qtd === undefined ? '' : ' (' + qtd + ')');
        sel.appendChild(op);
      }
      sel.value = String(escolha[chave]);
    }
  }

  // ------------------------------------------------------------ arrastar
  const CHAVE_POSICAO = 'fzn.autocatch.pi.posicao';
  function lerPosicao() {
    try {
      const p = JSON.parse(localStorage.getItem(CHAVE_POSICAO) || 'null');
      return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
    } catch (e) { return null; }
  }
  function guardarPosicao(p) {
    try { if (p) localStorage.setItem(CHAVE_POSICAO, JSON.stringify(p)); } catch (e) {}
  }
  // Presa dentro da janela: nunca some da tela.
  function aplicarPosicao(p) {
    if (!p || !painel) return null;
    const x = Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth - painel.offsetWidth));
    const y = Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - painel.offsetHeight));
    Object.assign(painel.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    return { x: x, y: y };
  }
  function tornarArrastavel(alca) {
    let apertado = false, dx = 0, dy = 0;
    alca.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || (ev.target.closest && ev.target.closest('button,select'))) return;
      const r = painel.getBoundingClientRect();
      dx = ev.clientX - r.left; dy = ev.clientY - r.top;
      apertado = true;
      alca.style.cursor = 'grabbing';
      try { alca.setPointerCapture(ev.pointerId); } catch (e) {}
      ev.preventDefault();
    });
    alca.addEventListener('pointermove', (ev) => {
      if (apertado) aplicarPosicao({ x: ev.clientX - dx, y: ev.clientY - dy });
    });
    const soltar = (ev) => {
      if (!apertado) return;
      apertado = false;
      alca.style.cursor = '';
      try { alca.releasePointerCapture(ev.pointerId); } catch (e) {}
      const r = painel.getBoundingClientRect();
      guardarPosicao(aplicarPosicao({ x: r.left, y: r.top }));
    };
    alca.addEventListener('pointerup', soltar);
    alca.addEventListener('pointercancel', soltar);
  }

  function pintar() {
    if (!botao) return;
    botao.textContent = ROTULO[estado.modo];
    botao.className = 'fzn-acpi__btn fzn-acpi__btn--' + estado.modo;
    linhaInfo.textContent = (estado.painelAchado ? 'painel ok' : 'procurando painel…') +
      ' · lances ' + estado.cliques + ' · ✨' + estado.shinies +
      (estado.bolas === null ? '' : ' · bolas ' + estado.bolas) +
      (molde ? ' · arremesso ok' : ' · ligue a cena 1x p/ aprender');
    linhaLog.textContent = linhaLog.title = estado.ultimaLinha;
  }

  function trocarModo(v) {
    estado.modo = MODOS.indexOf(v) !== -1 ? v : (estado.modo === 'off' ? 'real' : 'off');
    try { localStorage.setItem(CHAVE_MODO, estado.modo); } catch (e) {}
    registrar(ROTULO[estado.modo]);
    return estado.modo;
  }

  // Console: __FZN_AC_PI_DIAG__() · __FZN_AC_PI_MODO__('off'|'real')
  window.__FZN_AC_PI_DIAG__ = () => { const t = diagnostico(); console.log(t); return t; };
  window.__FZN_AC_PI_MODO__ = (v) => trocarModo(v);

  function iniciar() {
    montarPainel();
    registrar('carregado — ' + ROTULO[estado.modo]);
    esconderAviso();
    setInterval(varrer, CONFIG.varreduraMs);
    setInterval(() => { try { cuidarDaLoja(); } catch (e) { registrar('loja: erro ' + e.message); } }, 1000);
  }
  if (document.body) iniciar();
  else document.addEventListener('DOMContentLoaded', iniciar, { once: true });
})();
