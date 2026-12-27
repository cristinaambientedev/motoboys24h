// =====================================================
// geocode.js - Endereço -> coordenadas (Nominatim / OpenStreetMap, grátis)
// Regras do Nominatim: no máximo 1 consulta por segundo e só quando
// o usuário aciona a ação (sem autocompletar a cada tecla).
// Retorna { lat, lng, rotulo } ou null se não encontrar.
// Dica para o usuário: informar "rua, número, bairro, cidade".
// =====================================================
const GEO_INTERVALO_MS = 1100;
let geoUltimaConsulta = 0;
const geoCache = new Map();

async function geocodificar(endereco) {
  const q = String(endereco || '').trim();
  if (q.length < 5) return null;

  const chave = q.toLowerCase();
  if (geoCache.has(chave)) return geoCache.get(chave);

  // cache entre visitas (só guarda acertos)
  try {
    const salvo = JSON.parse(localStorage.getItem('geo:' + chave) || 'null');
    if (salvo) { geoCache.set(chave, salvo); return salvo; }
  } catch (e) {}

  // respeita o limite de 1 consulta por segundo
  const espera = geoUltimaConsulta + GEO_INTERVALO_MS - Date.now();
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  geoUltimaConsulta = Date.now();

  try {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1'
      + '&countrycodes=br&accept-language=pt-BR&q=' + encodeURIComponent(q);
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) return null;

    const lista = await resp.json();
    if (!lista.length) return null;

    const resultado = {
      lat: parseFloat(lista[0].lat),
      lng: parseFloat(lista[0].lon),
      rotulo: lista[0].display_name
    };
    geoCache.set(chave, resultado);
    try { localStorage.setItem('geo:' + chave, JSON.stringify(resultado)); } catch (e) {}
    return resultado;
  } catch (e) {
    return null;
  }
}
