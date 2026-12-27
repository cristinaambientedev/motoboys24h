// =====================================================
// supabase.js - Configuração do Supabase (Motoboys24h)
// Preencha as 2 constantes abaixo com os dados do seu projeto
// (Supabase > Project Settings > API).
// A chave "anon" é pública: quem protege os dados é a RLS.
// NUNCA coloque a chave "service_role" aqui.
// =====================================================
const SUPABASE_URL = 'https://udokiibmbabaelktgkhs.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkb2tpaWJtYmFiYWVsa3Rna2hzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1NjQ3MjMsImV4cCI6MjExMzE0MDcyM30.QrJG4tVMty_Rs-LkHI0jPNxr4ITvTdyTxE8rKfdmCWY';

// Chave PÚBLICA das notificações push (a privada fica só nos Secrets da Edge Function)
const VAPID_PUBLIC_KEY = 'BGIZgaZmUHVqjyWyka0YDE_Cw3vWlTShn9qISMwWvxheUY5ufJ86Kip57J49IiJOZY5omULY2gQd-Q7j7omp2Lc';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Retorna o perfil do usuário logado (ou null se não houver login)
async function obterPerfil() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return null;

  const { data, error } = await db
    .from('perfis')
    .select('*')
    .eq('id', session.user.id)
    .single();

  return error ? null : data;
}

// Leva o usuário para o painel do seu tipo
function irParaPainel(tipo) {
  const destinos = {
    empresa: 'empresa.html',
    motoboy: 'motoboy.html',
    admin: 'admin.html'
  };
  window.location.href = destinos[tipo] || 'index.html';
}

// Use no topo de cada painel: exigirLogin(['empresa'])
// Se não estiver logado, ativo ou for do tipo errado, volta ao login.
async function exigirLogin(tiposPermitidos) {
  const perfil = await obterPerfil();
  if (!perfil || !perfil.ativo || !tiposPermitidos.includes(perfil.tipo)) {
    await db.auth.signOut();
    window.location.href = 'index.html';
    return null;
  }
  return perfil;
}

async function sair() {
  await db.auth.signOut();
  window.location.href = 'index.html';
}
