// =====================================================
// motoboy.js - Painel do Motoboy (usa supabase.js)
// =====================================================
const STATUS = {
  buscando: 'Disponível', aceita: 'Aceita', em_rota: 'Em rota',
  concluida: 'Concluída', cancelada: 'Cancelada'
};
const PAGAMENTO = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };

const $ = (id) => document.getElementById(id);
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

let perfil = null;
let online = false;
let watchId = null;
let ultimaPos = null;        // { lat, lng }
let ultimoEnvio = 0;         // controle para não enviar GPS toda hora
let wakeLock = null;
let disponiveis = [];
let qtdAnterior = null;      // para vibrar quando chegar corrida nova
let mapa = null;
let ativasMapa = [];

function mostrar(texto, tipo = 'erro') {
  const el = $('msg');
  el.textContent = texto;
  el.className = tipo;
  if (texto) setTimeout(() => { if (el.textContent === texto) el.textContent = ''; }, 5000);
}

// ---------- Utilidades ----------
function distanciaKm(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function linkMapa(endereco, lat, lng) {
  const destino = lat != null && lng != null ? `${lat},${lng}` : encodeURIComponent(endereco);
  return `https://www.google.com/maps/dir/?api=1&destination=${destino}`;
}

// ---------- Online / GPS ----------
function renderOnline() {
  const b = $('btn-online');
  b.classList.toggle('ligado', online);
  b.textContent = online ? '🟢 Você está ONLINE (toque para sair)' : 'Ficar online';
  if (!online) $('gps-status').textContent = 'Offline: você não recebe corridas novas.';
}

function iniciarGps() {
  if (watchId !== null) return;
  if (!navigator.geolocation) {
    $('gps-status').textContent = 'Seu aparelho não suporta GPS.';
    return;
  }
  $('gps-status').textContent = 'Buscando sinal de GPS...';
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const primeira = !ultimaPos;
      ultimaPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('gps-status').textContent = 'GPS ativo ✓ Mantenha esta tela aberta.';
      if (primeira) renderDisponiveis();
      desenharMapa();

      // envia a posição no máximo a cada 15 segundos
      const agora = Date.now();
      if (agora - ultimoEnvio > 15000) {
        ultimoEnvio = agora;
        db.from('perfis')
          .update({ latitude: ultimaPos.lat, longitude: ultimaPos.lng })
          .eq('id', perfil.id).then(() => {});
      }
    },
    () => { $('gps-status').textContent = '⚠️ Ative a localização do aparelho e permita no navegador.'; },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
}

function pararGps() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  ultimaPos = null;
}

async function pedirWakeLock() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
}
function soltarWakeLock() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

async function definirOnline(valor) {
  const btn = $('btn-online');
  btn.disabled = true;
  const { error } = await db.from('perfis').update({ status_online: valor }).eq('id', perfil.id);
  btn.disabled = false;
  if (error) return mostrar(error.message);

  online = valor;
  renderOnline();
  if (online) { iniciarGps(); pedirWakeLock(); } else { pararGps(); soltarWakeLock(); }
  carregarDisponiveis();
}
$('btn-online').onclick = () => definirOnline(!online);

// ---------- Notificações push ----------
async function atualizarPush() {
  const b = $('btn-push'), s = $('push-status');
  if (!pushSuportado()) {
    b.hidden = true;
    s.textContent = 'Avisos com o app fechado: use o Chrome (Android) ou instale o app na Tela de Início (iPhone).';
    return;
  }
  const ativo = await pushAtivo();
  b.textContent = ativo ? '🔔 Avisos ativados (toque para desativar)' : '🔔 Ativar avisos de corrida';
  s.textContent = ativo ? 'Você recebe corridas novas mesmo com o app fechado, enquanto estiver ONLINE.' : '';
}

$('btn-push').onclick = async () => {
  const b = $('btn-push');
  b.disabled = true;
  try {
    if (await pushAtivo()) await desativarPush(); else await ativarPush();
  } catch (e) {
    mostrar(e.message || 'Não foi possível alterar os avisos.');
  }
  b.disabled = false;
  atualizarPush();
};

// ---------- Mapa ----------
function desenharMapa() {
  if (!mapa) return;
  const pts = [];
  if (ultimaPos) pts.push({ lat: ultimaPos.lat, lng: ultimaPos.lng, icone: '🧭', titulo: 'Você está aqui' });
  disponiveis.forEach((c) => {
    if (c.lat_coleta != null) pts.push({ lat: c.lat_coleta, lng: c.lng_coleta, icone: '📍', titulo: 'Disponível: ' + c.endereco_coleta });
  });
  ativasMapa.forEach((c) => {
    if (c.lat_coleta != null) pts.push({ lat: c.lat_coleta, lng: c.lng_coleta, icone: '📦', titulo: 'Sua coleta: ' + c.endereco_coleta });
    if (c.lat_entrega != null) pts.push({ lat: c.lat_entrega, lng: c.lng_entrega, icone: '🏁', titulo: 'Sua entrega: ' + c.endereco_entrega });
  });
  desenharPontos(mapa, pts);
}

// ---------- Corridas disponíveis ----------
async function carregarDisponiveis() {
  if (!online) {
    disponiveis = [];
    qtdAnterior = null;
    renderDisponiveis();
    desenharMapa();
    return;
  }
  const { data, error } = await db.from('corridas').select('*')
    .eq('status', 'buscando').is('motoboy_id', null)
    .order('criada_em', { ascending: true });
  if (error) return;

  if (qtdAnterior !== null && data.length > qtdAnterior && navigator.vibrate) {
    navigator.vibrate([200, 100, 200]);
  }
  qtdAnterior = data.length;
  disponiveis = data;
  renderDisponiveis();
  desenharMapa();
}

function renderDisponiveis() {
  $('qtd-disp').textContent = disponiveis.length;
  const ul = $('lista-disponiveis');
  if (!online) { ul.innerHTML = '<li class="vazio">Fique online para ver corridas.</li>'; return; }
  if (!disponiveis.length) { ul.innerHTML = '<li class="vazio">Nenhuma corrida disponível agora.</li>'; return; }

  ul.innerHTML = disponiveis.map((c) => {
    let dist = '';
    if (ultimaPos && c.lat_coleta != null && c.lng_coleta != null) {
      const km = distanciaKm(ultimaPos, { lat: c.lat_coleta, lng: c.lng_coleta });
      dist = `<p class="mut">📏 Coleta a ${km.toFixed(1).replace('.', ',')} km de você</p>`;
    }
    if (c.lat_coleta != null && c.lat_entrega != null) {
      const kmTrecho = distanciaKm({ lat: c.lat_coleta, lng: c.lng_coleta }, { lat: c.lat_entrega, lng: c.lng_entrega });
      dist += `<p class="mut">🛣️ Coleta → entrega: ~${kmTrecho.toFixed(1).replace('.', ',')} km em linha reta</p>`;
    }
    return `
      <li class="destaque">
        <div class="topo-corrida">
          <span class="valor-recebe">${brl(c.valor_motoboy)}</span>
          <span class="badge">${esc(PAGAMENTO[c.forma_pagamento_motoboy])}</span>
        </div>
        <p>📍 ${esc(c.endereco_coleta)}</p>
        <p>🏁 ${esc(c.endereco_entrega)}</p>
        ${dist}
        <button class="btn-acao" data-aceitar="${esc(c.id)}" type="button">Aceitar corrida</button>
      </li>`;
  }).join('');
}

$('lista-disponiveis').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-aceitar]');
  if (!btn) return;
  btn.disabled = true;

  // só aceita se ainda estiver livre (evita dois motoboys na mesma corrida)
  const { data, error } = await db.from('corridas')
    .update({ status: 'aceita', motoboy_id: perfil.id })
    .eq('id', btn.dataset.aceitar).eq('status', 'buscando').is('motoboy_id', null)
    .select();

  if (error) mostrar(error.message);
  else if (!data.length) mostrar('Essa corrida não está mais disponível.');
  else mostrar('Corrida aceita! Siga para a coleta.', 'ok');
  atualizarTudo(true);
});

// ---------- Corridas em andamento ----------
async function carregarAtivas() {
  const { data, error } = await db.from('corridas').select('*')
    .eq('motoboy_id', perfil.id).in('status', ['aceita', 'em_rota'])
    .order('criada_em', { ascending: true });
  if (error) return;

  ativasMapa = data;
  desenharMapa();

  const ids = [...new Set(data.map((c) => c.empresa_id))];
  const empresas = {};
  if (ids.length) {
    const { data: emps } = await db.from('perfis').select('id, nome, telefone').in('id', ids);
    (emps || []).forEach((e) => { empresas[e.id] = e; });
  }

  $('lista-ativas').innerHTML = data.length
    ? data.map((c) => cartaoAtiva(c, empresas[c.empresa_id])).join('')
    : '<li class="vazio">Nenhuma corrida em andamento.</li>';
}

function cartaoAtiva(c, emp) {
  const iniciar = c.status === 'aceita';
  return `
    <li class="destaque">
      <div class="topo-corrida">
        <span class="badge s-${esc(c.status)}">${esc(STATUS[c.status])}</span>
        <span class="valor-recebe">${brl(c.valor_motoboy)}</span>
      </div>
      <p class="mut">Receber via ${esc(PAGAMENTO[c.forma_pagamento_motoboy])}</p>
      <p>📍 ${esc(c.endereco_coleta)}
        <a class="mapa" target="_blank" rel="noopener" href="${linkMapa(c.endereco_coleta, c.lat_coleta, c.lng_coleta)}">Abrir mapa</a></p>
      <p>🏁 ${esc(c.endereco_entrega)}
        <a class="mapa" target="_blank" rel="noopener" href="${linkMapa(c.endereco_entrega, c.lat_entrega, c.lng_entrega)}">Abrir mapa</a></p>
      ${emp ? `<p>🏢 ${esc(emp.nome)} · <a href="tel:${soDigitos(emp.telefone)}">${esc(emp.telefone)}</a></p>` : ''}
      <button class="btn-acao ${iniciar ? '' : 'verde'}" type="button"
        data-id="${esc(c.id)}" data-de="${esc(c.status)}" data-para="${iniciar ? 'em_rota' : 'concluida'}">
        ${iniciar ? 'Iniciar rota 🚀' : 'Concluir entrega ✅'}
      </button>
    </li>`;
}

$('lista-ativas').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-para]');
  if (!btn) return;
  if (btn.dataset.para === 'concluida' && !confirm('Confirmar que a entrega foi concluída?')) return;

  btn.disabled = true;
  const { data, error } = await db.from('corridas')
    .update({ status: btn.dataset.para })
    .eq('id', btn.dataset.id).eq('motoboy_id', perfil.id).eq('status', btn.dataset.de)
    .select();

  if (error) mostrar(error.message);
  else if (!data.length) mostrar('Esta corrida foi alterada ou cancelada pela empresa.');
  else mostrar(btn.dataset.para === 'concluida' ? 'Entrega concluída! 🎉' : 'Rota iniciada.', 'ok');
  atualizarTudo(true);
});

// ---------- Histórico e ganhos ----------
async function carregarHistorico() {
  const { data, error } = await db.from('corridas').select('*')
    .eq('motoboy_id', perfil.id).in('status', ['concluida', 'cancelada'])
    .order('criada_em', { ascending: false }).limit(50);
  if (error) return;

  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const deHoje = data.filter((c) => c.status === 'concluida' &&
    c.concluida_em && new Date(c.concluida_em) >= hoje);
  $('ganhos').textContent = brl(deHoje.reduce((s, c) => s + Number(c.valor_motoboy), 0));
  $('qtd-hoje').textContent = `${deHoje.length} ${deHoje.length === 1 ? 'entrega concluída' : 'entregas concluídas'}`;

  $('lista-historico').innerHTML = data.length
    ? data.slice(0, 15).map((c) => `
      <li>
        <div class="topo-corrida">
          <span class="badge s-${esc(c.status)}">${esc(STATUS[c.status])}</span>
          <strong>${brl(c.valor_motoboy)}</strong>
        </div>
        <p>🏁 ${esc(c.endereco_entrega)}</p>
        <p class="mut">${esc(new Date(c.criada_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))} · ${esc(PAGAMENTO[c.forma_pagamento_motoboy])}</p>
      </li>`).join('')
    : '<li class="vazio">Sem corridas ainda.</li>';
}

// ---------- Atualização geral / tempo real ----------
let timer = null;
function atualizarTudo(imediato = false) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    carregarDisponiveis();
    carregarAtivas();
    carregarHistorico();
  }, imediato === true ? 0 : 600);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (online) pedirWakeLock();
    atualizarTudo(true);
  }
});

// Fica offline antes de sair da conta
$('btn-sair').onclick = async () => {
  await db.from('perfis').update({ status_online: false }).eq('id', perfil.id);
  sair();
};

(async () => {
  perfil = await exigirLogin(['motoboy']);
  if (!perfil) return;
  mapa = criarMapa('mapa');
  atualizarPush();

  $('ola').textContent = 'Olá, ' + perfil.nome;
  online = perfil.status_online;
  renderOnline();
  if (online) { iniciarGps(); pedirWakeLock(); }
  atualizarTudo(true);

  // RLS garante que cada motoboy só recebe o que pode ver
  db.channel('painel-motoboy')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'corridas' }, () => atualizarTudo())
    .subscribe();

  setInterval(() => atualizarTudo(), 20000); // reforço caso o tempo real falhe
})();
