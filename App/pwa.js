// =====================================================
// pwa.js - registra o service worker e oferece "Instalar app"
// Carregue em todas as páginas (já incluído nas 3 telas).
// =====================================================
(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  const jaInstalado = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (jaInstalado) return;

  const CHAVE = 'pwa-aviso-dispensado';
  const dispensado = () => { try { return localStorage.getItem(CHAVE) === '1'; } catch (e) { return false; } };
  const dispensar = () => { try { localStorage.setItem(CHAVE, '1'); } catch (e) {} };

  function mostrarAviso(texto, textoBotao, aoClicar) {
    if (dispensado() || document.getElementById('pwa-aviso')) return;

    const box = document.createElement('div');
    box.id = 'pwa-aviso';
    box.style.cssText =
      'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
      'z-index:99;display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:14px;' +
      'background:#1a1d24;border:1px solid #ff7a1a;color:#f2f4f8;font:14px system-ui,sans-serif;' +
      'box-shadow:0 6px 24px rgba(0,0,0,.5)';

    const t = document.createElement('span');
    t.style.flex = '1';
    t.textContent = texto;
    box.appendChild(t);

    if (textoBotao) {
      const b = document.createElement('button');
      b.textContent = textoBotao;
      b.style.cssText = 'padding:9px 14px;border:0;border-radius:9px;background:#ff7a1a;color:#fff;font-weight:700;font-size:14px';
      b.onclick = () => { aoClicar(); box.remove(); };
      box.appendChild(b);
    }

    const x = document.createElement('button');
    x.textContent = '✕';
    x.setAttribute('aria-label', 'Fechar');
    x.style.cssText = 'border:0;background:transparent;color:#9aa3b2;font-size:18px;padding:4px';
    x.onclick = () => { dispensar(); box.remove(); };
    box.appendChild(x);

    document.body.appendChild(box);
  }

  // Android / Chrome / Edge: botão que abre a instalação
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    mostrarAviso('Instale o Motoboys24h na tela inicial.', 'Instalar', () => {
      ev.prompt();
    });
  });

  // iPhone / iPad (Safari não tem botão automático)
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (ios) {
    window.addEventListener('load', () => {
      mostrarAviso('Para instalar: toque em Compartilhar e depois em "Adicionar à Tela de Início".');
    });
  }
})();
