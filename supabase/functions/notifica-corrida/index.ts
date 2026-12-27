// =====================================================================
// Edge Function: notificar-corrida
// Caminho no repositório: supabase/functions/notificar-corrida/index.ts
// Chamada pelo banco (trigger trg_notificar_corrida) quando nasce uma
// corrida 'buscando'. Envia Web Push a todos os motoboys ONLINE e ATIVOS.
//
// Secrets necessários (Edge Functions > Secrets):
//   WEBHOOK_SECRET      mesmo valor usado no SQL (etapa9_push.sql)
//   VAPID_PUBLIC_KEY    chave pública (a mesma de supabase.js)
//   VAPID_PRIVATE_KEY   chave privada (NUNCA no front-end nem no git)
//   VAPID_SUBJECT       ex.: mailto:seu@email.com
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem automaticamente.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const PAGAMENTO: Record<string, string> = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  // só o nosso banco conhece o segredo
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return json({ erro: "não autorizado" }, 403);
  }

  const { corrida_id } = await req.json().catch(() => ({}));
  if (!corrida_id) return json({ erro: "corrida_id ausente" }, 400);

  const { data: corrida } = await supabase
    .from("corridas")
    .select("id, status, endereco_coleta, valor_motoboy, forma_pagamento_motoboy")
    .eq("id", corrida_id)
    .single();
  if (!corrida || corrida.status !== "buscando") return json({ enviados: 0, motivo: "corrida indisponível" });

  const { data: motoboys } = await supabase
    .from("perfis").select("id")
    .eq("tipo", "motoboy").eq("ativo", true).eq("status_online", true);
  const ids = (motoboys ?? []).map((m) => m.id);
  if (!ids.length) return json({ enviados: 0, motivo: "sem motoboys online" });

  const { data: inscricoes } = await supabase
    .from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", ids);
  if (!inscricoes?.length) return json({ enviados: 0, motivo: "sem inscrições" });

  const valor = Number(corrida.valor_motoboy).toFixed(2).replace(".", ",");
  const payload = JSON.stringify({
    titulo: "🏍️ Nova corrida disponível",
    corpo: `Coleta: ${corrida.endereco_coleta} · R$ ${valor} via ${PAGAMENTO[corrida.forma_pagamento_motoboy] ?? ""}`,
    url: "motoboy.html",
    tag: "corrida-" + corrida.id,
  });

  let enviados = 0;
  const mortos: string[] = [];
  await Promise.allSettled(inscricoes.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 120, urgency: "high" },
      );
      enviados++;
    } catch (e) {
      // 404/410 = aparelho desinstalou ou revogou: limpa a inscrição
      if (e?.statusCode === 404 || e?.statusCode === 410) mortos.push(s.id);
    }
  }));

  if (mortos.length) await supabase.from("push_subscriptions").delete().in("id", mortos);
  return json({ enviados, removidos: mortos.length });
});
