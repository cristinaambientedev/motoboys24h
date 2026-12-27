// =====================================================
// auth.js - Login e cadastro (usa supabase.js)
// =====================================================
const $ = (id) => document.getElementById(id);
const msg = $('msg');

function mostrar(texto, tipo = 'erro') {
  msg.textContent = texto;
  msg.className = tipo;
}

function traduzirErro(e) {
  const m = (e.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (m.includes('already registered')) return 'Este e-mail já está cadastrado.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (m.includes('password')) return 'A senha deve ter no mínimo 6 caracteres.';
  if (m.includes('rate limit')) return 'Muitas tentativas. Aguarde um pouco.';
  return 'Erro: ' + e.message;
}

// Alterna entre as abas Entrar / Cadastrar
function trocarAba(aba) {
  const login = aba === 'login';
  $('form-login').hidden = !login;
  $('form-cadastro').hidden = login;
  $('tab-login').classList.toggle('ativo', login);
  $('tab-cadastro').classList.toggle('ativo', !login);
  mostrar('');
}
$('tab-login').onclick = () => trocarAba('login');
$('tab-cadastro').onclick = () => trocarAba('cadastro');

// Desabilita o botão enquanto processa
async function comCarregamento(form, texto, tarefa) {
  const btn = form.querySelector('button[type="submit"]');
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = texto;
  try {
    await tarefa();
  } catch (e) {
    mostrar(traduzirErro(e));
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

// Busca o perfil e manda para o painel correto
async function entrarNoPainel() {
  const perfil = await obterPerfil();
  if (!perfil) {
    await db.auth.signOut();
    throw new Error('Perfil não encontrado. Tente novamente.');
  }
  if (!perfil.ativo) {
    await db.auth.signOut();
    mostrar('Conta aguardando aprovação ou desativada. Fale com o suporte.');
    return;
  }
  irParaPainel(perfil.tipo);
}

// LOGIN
$('form-login').addEventListener('submit', (ev) => {
  ev.preventDefault();
  comCarregamento(ev.target, 'Entrando...', async () => {
    mostrar('');
    const { error } = await db.auth.signInWithPassword({
      email: $('login-email').value.trim(),
      password: $('login-senha').value
    });
    if (error) throw error;
    await entrarNoPainel();
  });
});

// CADASTRO
$('form-cadastro').addEventListener('submit', (ev) => {
  ev.preventDefault();
  comCarregamento(ev.target, 'Criando conta...', async () => {
    mostrar('');
    const telefone = $('cad-telefone').value.trim();
    if (telefone.replace(/\D/g, '').length < 10) {
      throw new Error('Informe um telefone válido com DDD.');
    }

    // nome, telefone e tipo vão para o trigger que cria o perfil (Etapa 1)
    const { data, error } = await db.auth.signUp({
      email: $('cad-email').value.trim(),
      password: $('cad-senha').value,
      options: {
        data: {
          nome: $('cad-nome').value.trim(),
          telefone,
          tipo: $('cad-tipo').value
        }
      }
    });
    if (error) throw error;

    if (data.session) {
      await entrarNoPainel();
    } else {
      // Projeto exige confirmação de e-mail
      mostrar('Conta criada! Confirme seu e-mail e depois entre.', 'ok');
      trocarAba('login');
      mostrar('Conta criada! Confirme seu e-mail e depois entre.', 'ok');
    }
  });
});

// Se já estiver logado, vai direto ao painel
(async () => {
  if (await obterPerfil()) {
    entrarNoPainel().catch(() => {});
  }
})();
