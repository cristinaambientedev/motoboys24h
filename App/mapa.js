// =====================================================
// mapa.js - Mapa ao vivo (Leaflet + OpenStreetMap, sem chave de API)
// Requer o Leaflet carregado antes (já incluído nas telas).
// =====================================================

// Cria o mapa dentro do elemento com o id informado
function criarMapa(idEl) {
  if (!window.L || !document.getElementById(idEl)) return null;
  const map = L.map(idEl).setView([-15.78, -47.93], 4); // visão do Brasil até haver pontos
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);
  return { map, camada: L.layerGroup().addTo(map), qtd: 0 };
}

function iconeEmoji(emoji) {
  return L.divIcon({
    html: `<div style="font-size:24px;line-height:28px;text-align:center">${emoji}</div>`,
    className: 'pin',
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

// pontos = [{ lat, lng, icone: '🏍️', titulo: 'texto' }]
// Pontos sem coordenada são ignorados. O mapa só se ajusta sozinho
// quando surgem os primeiros pontos (depois respeita o zoom do usuário).
function desenharPontos(m, pontos) {
  if (!m) return;
  m.camada.clearLayers();

  const validos = pontos.filter((p) => p.lat != null && p.lng != null);
  validos.forEach((p) => {
    const marcador = L.marker([p.lat, p.lng], { icon: iconeEmoji(p.icone), title: p.titulo });
    const texto = document.createElement('div');
    texto.textContent = p.titulo;           // textContent evita HTML injetado
    marcador.bindPopup(texto);
    marcador.addTo(m.camada);
  });

  if (validos.length && m.qtd === 0) {
    m.map.fitBounds(validos.map((p) => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 });
  }
  m.qtd = validos.length;
}
