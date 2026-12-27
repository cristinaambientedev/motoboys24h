// =====================================================
// admin.js - Painel Admin (usa supabase.js)
// Só funciona para usuários com tipo = 'admin' (RLS da Etapa 1).
// =====================================================
const STATUS = {
  buscando: 'Buscando', aceita: 'Aceita', em_rota: 'Em rota',
  concluida: 'Concluída', cancelada: 'Cancelada'
};
const PAGAMENTO = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };
const ATIVAS = ['buscando', 'aceita', 'em_rota'];

const $ = (id) => document.getElementById(id);
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');
const arred = (n) => Math.round(n * 100) / 100;
const soma = (lista, campo) => lista.reduce((s, x) => s + Number(x[campo] || 0), 0);

let perfis = [];
let corridas = [];
let abaAtual = 'resumo';
let mapa = null;

function desenharMapaAdmin() {
  if (!mapa) return;
  const pts = perfis.filter((p) => p.tipo === 'motoboy' && p.status_online && p.ativo)
    .map((m) => ({ lat: m.latitude, lng: m.longitude, icone: '🏍️', titulo: m.nome }));
  corridas.filter((c) => ATIVAS.includes(c.status)).forEach((c) => {
    if (c.lat_coleta != null) pts.push({ lat: c.lat_coleta, lng: c.lng_coleta, icone: '📍', titulo: `${nomeDe(c.empresa_id)}: ${c.endereco_coleta}` });
    if (c.lat_entrega != null) pts.push({ lat: c.lat_entrega, lng: c.lng_entrega, icone: '🏁', titulo: `Entrega: ${c.endereco_entrega}` });
  });
  desenharPontos(mapa, pts);
}

function mostrar(texto, tipo = 'erro') {
  const el = $('msg');
  el.textContent = texto;
  el.className = tipo;
  if (texto) setTimeout(() => { if (el.textContent === texto) el.textContent = ''; }, 5000);
}

function lerNumero(texto) {
  if (texto === null) return null;
  const n = parseFloat(String(texto).trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const nomeDe = (id) => (perfis.find((p) => p.id === id) || {}).nome || '—';

// ---------- Carregar dados ----------
async function carregar() {
  const [p, c] = await Promise.all([
    db.from('perfis').select('*').in('tipo', ['empresa', 'motoboy']).order('nome'),
    db.from('corridas').select('*').order('criada_em', { ascending: false }).limit(200)
  ]);
  if (p.error || c.error) return mostrar('Erro ao carregar dados.');
  perfis = p.data;
  corridas = c.data;
  renderTudo();
}

function renderTudo() {
  renderResumo();
  renderEmpresas();
  renderMotoboys();
  renderCorridas();
  desenharMapaAdmin();
}

// ---------- Resumo ----------
function renderResumo() {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const empresas = perfis.filter((p) => p.tipo === 'empresa');
  const motos = perfis.filter((p) => p.tipo === 'motoboy');
  const concluidasHoje = corridas.filter((c) => c.status === 'concluida' &&
    c.concluida_em && new Date(c.concluida_em) >= hoje);

  const itens = [
    ['Corridas hoje', corridas.filter((c) => new Date(c.criada_em) >= hoje).length],
    ['Em andamento', corridas.filter((c) => ATIVAS.includes(c.status)).length],
    ['Taxas hoje', brl(soma(concluidasHoje, 'taxa_app'))],
    ['Fatura a receber', brl(soma(empresas.filter((e) => e.modelo_cobranca === 'faturado'), 'fatura_atual'))],
    ['Saldo pré-pago total', brl(soma(empresas.filter((e) => e.modelo_cobranca === 'prepago'), 'saldo_prepago'))],
    ['Motoboys online', `${motos.filter((m) => m.status_online && m.ativo).length} / ${motos.length}`],
    ['Motoboys pendentes', motos.filter((m) => !m.ativo).length],
    ['Empresas', empresas.length]
  ];
  $('resumo').innerHTML = itens.map(([t, v]) =>
    `<div class="card"><small class="mut">${esc(t)}</small><div class="grande">${esc(v)}</div></div>`).join('');
}

// ---------- Filtro de busca ----------
function passaBusca(p) {
  const q = $('busca').value.trim().toLowerCase();
  if (!q) return true;
  return String(p.nome).toLowerCase().includes(q) || soDigitos(p.telefone).includes(soDigitos(q) || '§');
}

// ---------- Empresas ----------
function renderEmpresas() {
  const lista = perfis.filter((p) => p.tipo === 'empresa' && passaBusca(p));
  $('lista-empresas').innerHTML = lista.length ? lista.map((e) => {
    const faturado = e.modelo_cobranca === 'faturado';
    return `
      <li>
        <div class="topo-corrida">
          <strong>${esc(e.nome)}</strong>
          <span class="badge ${e.ativo ? 's-concluida' : 's-cancelada'}">${e.ativo ? 'Ativa' : 'Inativa'}</span>
        </div>
        <p class="mut">${esc(e.telefone)} · ${faturado ? 'Faturado (pós-pago)' : 'Pré-pago'}</p>
        <p>${faturado
          ? `Fatura: <strong>${brl(e.fatura_atual)}</strong> de ${brl(e.limite_fatura)}`
          : `Saldo: <strong>${brl(e.saldo_prepago)}</strong>`}</p>
        <div class="acoes">
          ${faturado
            ? `<button class="btn-sec ok" data-acao="zerar" data-id="${esc(e.id)}" type="button">Zerar fatura</button>
               <button class="btn-sec" data-acao="limite" data-id="${esc(e.id)}" type="button">Limite</button>`
            : `<button class="btn-sec ok" data-acao="saldo" data-id="${esc(e.id)}" type="button">+ Saldo</button>`}
          <button class="btn-sec" data-acao="modelo" data-id="${esc(e.id)}" type="button">Mudar p/ ${faturado ? 'pré-pago' : 'faturado'}</button>
          <button class="btn-sec perigo" data-acao="ativo" data-id="${esc(e.id)}" type="button">${e.ativo ? 'Desativar' : 'Ativar'}</button>
        </div>
      </li>`;
  }).join('') : '<li class="vazio">Nenhuma empresa encontrada.</li>';
}

// ---------- Motoboys (pendentes primeiro) ----------
function renderMotoboys() {
  const lista = perfis.filter((p) => p.tipo === 'motoboy' && passaBusca(p))
    .sort((a, b) => Number(a.ativo) - Number(b.ativo));
  $('lista-motoboys').innerHTML = lista.length ? lista.map((m) => `
      <li class="${m.ativo ? '' : 'pendente'}">
        <div class="topo-corrida">
          <strong>${esc(m.nome)}</strong>
          <div class="badges">
            <span class="badge ${m.status_online ? 's-concluida' : ''}">${m.status_online ? 'Online' : 'Offline'}</span>
            <span class="badge ${m.ativo ? 's-aceita' : 's-buscando'}">${m.ativo ? 'Ativo' : 'Pendente'}</span>
          </div>
        </div>
        <p class="mut"><a href="tel:${soDigitos(m.telefone)}">${esc(m.telefone)}</a></p>
        <div class="acoes">
          ${m.ativo
            ? `<button class="btn-sec perigo" data-acao="ativo" data-id="${esc(m.id)}" type="button">Desativar</button>`
            : `<button class="btn-sec ok" data-acao="ativo" data-id="${esc(m.id)}" type="button">Aprovar</button>`}
        </div>
      </li>`).join('') : '<li class="vazio">Nenhum motoboy encontrado.</li>';
}

// ---------- Corridas ----------
function renderCorridas() {
  const filtro = $('filtro-status').value;
  const lista = corridas.filter((c) => !filtro || c.status === filtro).slice(0, 50);
  $('lista-corridas').innerHTML = lista.length ? lista.map((c) => `
      <li>
        <div class="topo-corrida">
          <span class="badge s-${esc(c.status)}">${esc(STATUS[c.status])}</span>
          <strong>${brl(c.total_empresa)}</strong>
        </div>
        <p>🏢 ${esc(nomeDe(c.empresa_id))} → 🏍️ ${c.motoboy_id ? esc(nomeDe(c.motoboy_id)) : 'sem motoboy'}</p>
        <p>📍 ${esc(c.endereco_coleta)}</p>
        <p>🏁 ${esc(c.endereco_entrega)}</p>
        <p class="mut">Motoboy ${brl(c.valor_motoboy)} (${esc(PAGAMENTO[c.forma_pagamento_motoboy])}) · Taxa ${brl(c.taxa_app)}${c.cobrada ? ' · cobrada' : ''}</p>
        <p class="mut">${esc(new Date(c.criada_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}</p>
        ${ATIVAS.includes(c.status)
          ? `<div class="acoes"><button class="btn-sec perigo" data-acao="cancelar" data-id="${esc(c.id)}" type="button">Cancelar corrida</button></div>` : ''}
      </li>`).join('') : '<li class="vazio">Nenhuma corrida.</li>';
}
$('filtro-status').addEventListener('change', renderCorridas);
$('busca').addEventListener('input', () => { renderEmpresas(); renderMotoboys(); });

// ---------- Ações ----------
// 'travar' garante que ninguém mudou o valor enquanto você editava
async function salvarPerfil(id, campos, travar) {
  let q = db.from('perfis').update(campos).eq('id', id);
  Object.entries(travar || {}).forEach(([k, v]) => { q = q.eq(k, v); });
  const { data, error } = await q.select();
  if (error) mostrar(error.message);
  else if (!data.length) mostrar('Os dados mudaram enquanto você editava. Tente de novo.');
  else mostrar('Salvo ✓', 'ok');
  carregar();
}

async function executarAcao(acao, id) {
  const p = perfis.find((x) => x.id === id);

  if (acao === 'cancelar') {
    if (!confirm('Cancelar esta corrida?')) return;
    const { data, error } = await db.from('corridas').update({ status: 'cancelada' })
      .eq('id', id).in('status', ATIVAS).select();
    if (error) mostrar(error.message);
    else if (!data.length) mostrar('A corrida já foi finalizada.');
    else mostrar('Corrida cancelada.', 'ok');
    return carregar();
  }
  if (!p) return;

  if (acao === 'saldo') {
    const v = lerNumero(prompt(`Quanto adicionar ao saldo de ${p.nome}?\n(use - para remover)`, ''));
    if (v === null || v === 0) return;
    const novo = arred(Number(p.saldo_prepago) + v);
    if (!confirm(`Saldo de ${p.nome}: ${brl(p.saldo_prepago)} → ${brl(novo)}. Confirmar?`)) return;
    return salvarPerfil(id, { saldo_prepago: novo }, { saldo_prepago: p.saldo_prepago });
  }
  if (acao === 'zerar') {
    if (!confirm(`Zerar a fatura de ${p.nome} (${brl(p.fatura_atual)})?\nFaça isso só depois de receber o pagamento.`)) return;
    return salvarPerfil(id, { fatura_atual: 0 }, { fatura_atual: p.fatura_atual });
  }
  if (acao === 'limite') {
    const v = lerNumero(prompt(`Novo limite de fatura para ${p.nome} (atual: ${brl(p.limite_fatura)}):`, ''));
    if (v === null || v < 0) return;
    return salvarPerfil(id, { limite_fatura: arred(v) });
  }
  if (acao === 'modelo') {
    const novo = p.modelo_cobranca === 'faturado' ? 'prepago' : 'faturado';
    if (!confirm(`Mudar ${p.nome} para ${novo === 'faturado' ? 'FATURADO (pós-pago)' : 'PRÉ-PAGO'}?\nSaldo e fatura atuais não são alterados.`)) return;
    return salvarPerfil(id, { modelo_cobranca: novo });
  }
  if (acao === 'ativo') {
    const novo = !p.ativo;
    if (!novo && !confirm(`Desativar ${p.nome}? A pessoa não conseguirá mais usar o app.`)) return;
    // desativar também tira o motoboy do ar
    const campos = novo ? { ativo: true } : { ativo: false, status_online: false };
    return salvarPerfil(id, campos);
  }
}

document.querySelector('main').addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-acao]');
  if (btn) executarAcao(btn.dataset.acao, btn.dataset.id);
});

// ---------- Abas ----------
$('abas').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-aba]');
  if (!b) return;
  abaAtual = b.dataset.aba;
  document.querySelectorAll('#abas button').forEach((x) => x.classList.toggle('ativo', x === b));
  ['resumo', 'empresas', 'motoboys', 'corridas', 'mapa'].forEach((a) => { $('aba-' + a).hidden = a !== abaAtual; });
  $('busca').hidden = !(abaAtual === 'empresas' || abaAtual === 'motoboys');
  if (abaAtual === 'mapa') {
    if (!mapa) mapa = criarMapa('mapa');   // cria só quando a aba fica visível
    setTimeout(() => { if (mapa) { mapa.map.invalidateSize(); desenharMapaAdmin(); } }, 60);
  }
});

$('btn-sair').onclick = sair;

// ---------- Início ----------
let timer = null;
function recarregarDepois() {
  clearTimeout(timer);
  timer = setTimeout(carregar, 800);
}

(async () => {
  const admin = await exigirLogin(['admin']);
  if (!admin) return;
  $('ola').textContent = 'Olá, ' + admin.nome;
  await carregar();

  db.channel('painel-admin')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'corridas' }, recarregarDepois)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'perfis' }, recarregarDepois)
    .subscribe();

  setInterval(carregar, 60000);
})();
