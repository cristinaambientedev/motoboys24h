// =====================================================
// empresa.js - Painel da Empresa (usa supabase.js)
// =====================================================
const TAXA_APP = 1.5; // apenas para exibir; o valor real é definido pelo banco
const STATUS = {
  buscando: 'Buscando motoboy', aceita: 'Aceita', em_rota: 'Em rota',
  concluida: 'Concluída', cancelada: 'Cancelada'
};
const PAGAMENTO = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };

const $ = (id) => document.getElementById(id);
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

let perfil = null;
let coordsColeta = null; // { lat, lng } quando usar GPS
let mapa = null;
let motoboysOnline = [];
let motoboysCorridas = {};
let corridasMapa = [];

function mostrar(texto, tipo = 'erro') {
  const el = $('msg');
  el.textContent = texto;
  el.className = tipo;
  if (texto) setTimeout(() => { if (el.textContent === texto) el.textContent = ''; }, 5000);
}

// ---------- Cobrança ----------
async function carregarPerfil() {
  const { data } = await db.from('perfis').select('*').eq('id', perfil.id).single();
  if (data) perfil = data;

  $('ola').textContent = 'Olá, ' + perfil.nome;
  const valor = $('cobranca-valor');
  valor.classList.remove('neg');

  if (perfil.modelo_cobranca === 'faturado') {
    $('cobranca-titulo').textContent = 'Fatura atual (pós-pago)';
    valor.textContent = brl(perfil.fatura_atual);
    $('cobranca-info').textContent = 'Limite: ' + brl(perfil.limite_fatura);
  } else {
    $('cobranca-titulo').textContent = 'Saldo pré-pago';
    valor.textContent = brl(perfil.saldo_prepago);
    if (Number(perfil.saldo_prepago) < TAXA_APP) valor.classList.add('neg');
    $('cobranca-info').textContent = 'Cada corrida concluída desconta a taxa do app.';
  }
}

// ---------- Motoboys online ----------
async function carregarMotoboys() {
  const { data, error } = await db.from('perfis')
    .select('id, nome, telefone, latitude, longitude')
    .eq('tipo', 'motoboy').eq('status_online', true).eq('ativo', true)
    .order('nome');
  if (error) return;

  motoboysOnline = data;
  desenharMapa();
  $('qtd-online').textContent = data.length;
  $('lista-motoboys').innerHTML = data.length
    ? data.map((m) => `<li><p><strong>🏍️ ${esc(m.nome)}</strong></p></li>`).join('')
    : '<li class="vazio">Nenhum motoboy online agora.</li>';
}

// ---------- Mapa ----------
function desenharMapa() {
  if (!mapa) return;
  const pts = motoboysOnline.map((m) => ({ lat: m.latitude, lng: m.longitude, icone: '🏍️', titulo: m.nome }));
  corridasMapa.filter((c) => ['buscando', 'aceita', 'em_rota'].includes(c.status)).forEach((c) => {
    if (c.lat_coleta != null) pts.push({ lat: c.lat_coleta, lng: c.lng_coleta, icone: '📍', titulo: 'Coleta: ' + c.endereco_coleta });
    if (c.lat_entrega != null) pts.push({ lat: c.lat_entrega, lng: c.lng_entrega, icone: '🏁', titulo: 'Entrega: ' + c.endereco_entrega });
    const m = motoboysCorridas[c.motoboy_id];
    if (m && !motoboysOnline.some((o) => o.id === m.id)) {
      pts.push({ lat: m.latitude, lng: m.longitude, icone: '🏍️', titulo: m.nome + ' (na sua corrida)' });
    }
  });
  desenharPontos(mapa, pts);
}

// ---------- Corridas ----------
async function carregarCorridas() {
  const { data: corridas, error } = await db.from('corridas')
    .select('*').eq('empresa_id', perfil.id)
    .order('criada_em', { ascending: false }).limit(30);
  if (error) return mostrar('Erro ao carregar corridas.');

  // nomes dos motoboys das corridas
  const ids = [...new Set(corridas.map((c) => c.motoboy_id).filter(Boolean))];
  let nomes = {};
  if (ids.length) {
    const { data: mots } = await db.from('perfis').select('id, nome, telefone, latitude, longitude').in('id', ids);
    (mots || []).forEach((m) => { nomes[m.id] = m; });
  }
  motoboysCorridas = nomes;
  corridasMapa = corridas;
  desenharMapa();

  $('lista-corridas').innerHTML = corridas.length
    ? corridas.map((c) => cartaoCorrida(c, nomes[c.motoboy_id])).join('')
    : '<li class="vazio">Você ainda não criou corridas.</li>';
}

function cartaoCorrida(c, mot) {
  const data = new Date(c.criada_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const podeCancelar = c.status === 'buscando' || c.status === 'aceita';
  return `
    <li>
      <div class="topo-corrida">
        <span class="badge s-${esc(c.status)}">${esc(STATUS[c.status])}</span>
        <strong>${brl(c.total_empresa)}</strong>
      </div>
      <p>📍 ${esc(c.endereco_coleta)}</p>
      <p>🏁 ${esc(c.endereco_entrega)}</p>
      <p class="mut">Motoboy: ${brl(c.valor_motoboy)} via ${esc(PAGAMENTO[c.forma_pagamento_motoboy])} · Taxa app: ${brl(c.taxa_app)}</p>
      ${mot ? `<p>🏍️ ${esc(mot.nome)} · <a href="tel:${soDigitos(mot.telefone)}">${esc(mot.telefone)}</a></p>` : ''}
      <p class="mut">${esc(data)}</p>
      ${podeCancelar ? `<button class="btn-sec perigo" data-cancelar="${esc(c.id)}" type="button">Cancelar corrida</button>` : ''}
    </li>`;
}

$('lista-corridas').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-cancelar]');
  if (!btn) return;
  if (!confirm('Cancelar esta corrida?')) return;

  btn.disabled = true;
  const { error } = await db.from('corridas')
    .update({ status: 'cancelada' }).eq('id', btn.dataset.cancelar);
  if (error) { btn.disabled = false; return mostrar(error.message); }
  mostrar('Corrida cancelada.', 'ok');
  carregarCorridas();
});

// ---------- Nova corrida ----------
function lerValor() {
  const v = parseFloat($('valor').value.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? v : null;
}

function atualizarResumo() {
  const v = lerValor();
  $('resumo').textContent = v === null ? '' :
    `Total da corrida: ${brl(v + TAXA_APP)} (motoboy ${brl(v)} + taxa do app ${brl(TAXA_APP)})`;
}
$('valor').addEventListener('input', atualizarResumo);

$('btn-gps').addEventListener('click', () => {
  if (!navigator.geolocation) return mostrar('Seu aparelho não suporta localização.');
  $('btn-gps').textContent = 'Buscando localização...';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      coordsColeta = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('btn-gps').textContent = '📍 Localização anexada ✓';
      if (!$('coleta').value.trim()) $('coleta').value = 'Minha localização atual';
    },
    () => {
      $('btn-gps').textContent = '📍 Usar minha localização como coleta';
      mostrar('Não foi possível obter a localização.');
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

// Se o endereço for digitado de novo, a coordenada antiga não vale mais
$('coleta').addEventListener('input', () => {
  if (coordsColeta) {
    coordsColeta = null;
    $('btn-gps').textContent = '📍 Usar minha localização como coleta';
  }
});

$('form-corrida').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const valor = lerValor();
  if (valor === null) return mostrar('Informe um valor válido para o motoboy.');

  const btn = ev.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  // converte os endereços em coordenadas (a coleta por GPS já tem coordenada)
  btn.textContent = 'Localizando endereços...';
  const coleta = coordsColeta || await geocodificar($('coleta').value.trim());
  const entrega = await geocodificar($('entrega').value.trim());
  btn.textContent = 'Enviando...';

  // taxa_app e total_empresa são definidos pelo banco (trigger da Etapa 1)
  const { error } = await db.from('corridas').insert({
    empresa_id: perfil.id,
    endereco_coleta: $('coleta').value.trim(),
    endereco_entrega: $('entrega').value.trim(),
    lat_coleta: coleta ? coleta.lat : null,
    lng_coleta: coleta ? coleta.lng : null,
    lat_entrega: entrega ? entrega.lat : null,
    lng_entrega: entrega ? entrega.lng : null,
    valor_motoboy: valor,
    forma_pagamento_motoboy: $('pagamento').value
  });

  btn.disabled = false;
  btn.textContent = 'Chamar motoboy';
  if (error) return mostrar(error.message);

  ev.target.reset();
  coordsColeta = null;
  $('btn-gps').textContent = '📍 Usar minha localização como coleta';
  atualizarResumo();
  if (coleta && entrega) {
    mostrar('Corrida criada! Procurando motoboy...', 'ok');
  } else {
    mostrar('Corrida criada, mas um endereço não foi localizado no mapa. Use rua, número, bairro e cidade.');
  }
  carregarCorridas();
});

// ---------- Atualização em tempo real ----------
let timer = null;
function atualizarTudo() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    carregarPerfil();
    carregarMotoboys();
    carregarCorridas();
  }, 600);
}

$('btn-sair').onclick = sair;

(async () => {
  perfil = await exigirLogin(['empresa']);
  if (!perfil) return;
  mapa = criarMapa('mapa');

  await carregarPerfil();
  carregarMotoboys();
  carregarCorridas();

  db.channel('painel-empresa')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'corridas',
         filter: `empresa_id=eq.${perfil.id}` }, atualizarTudo)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'perfis' }, atualizarTudo)
    .subscribe();

  // reforço caso o tempo real falhe (ex.: internet instável)
  setInterval(atualizarTudo, 30000);
})();
