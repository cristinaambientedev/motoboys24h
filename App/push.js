// =====================================================
// push.js - Inscrição em notificações push (Web Push / VAPID)
// Requer supabase.js (db e VAPID_PUBLIC_KEY) e o service worker (sw.js).
// iPhone: só funciona com o app instalado na Tela de Início (iOS 16.4+).
// =====================================================
function pushSuportado() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function chaveParaBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bruto = atob(b64);
  return Uint8Array.from([...bruto].map((c) => c.charCodeAt(0)));
}

// true se este aparelho já está inscrito e com permissão
async function pushAtivo() {
  if (!pushSuportado() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  return !!(await reg.pushManager.getSubscription());
}

async function ativarPush() {
  if (!pushSuportado()) {
    throw new Error('Este navegador não suporta notificações. No iPhone, instale o app na Tela de Início.');
  }
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') throw new Error('Permissão de notificação negada nas configurações.');

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: chaveParaBytes(VAPID_PUBLIC_KEY)
    });
  }

  const dados = sub.toJSON();
  const { error } = await db.rpc('registrar_push', {
    p_endpoint: dados.endpoint,
    p_p256dh: dados.keys.p256dh,
    p_auth: dados.keys.auth
  });
  if (error) throw error;
}

async function desativarPush() {
  if (!pushSuportado()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await db.rpc('remover_push', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}
