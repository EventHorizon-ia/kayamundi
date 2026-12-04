/**
 * Configuração pública do cliente Supabase para o aplicativo Kaya Mundi.
 *
 * INSTRUÇÕES:
 * 1. Copie este arquivo e renomeie para: supabase-config.js
 * 2. Preencha os valores abaixo com os dados do seu projeto Supabase.
 * 3. NUNCA commite o supabase-config.js — ele já está no .gitignore.
 *
 * IMPORTANTE DE SEGURANÇA:
 * - Utilize APENAS a chave pública (anon / publishable key).
 * - NUNCA insira a chave secreta (service_role) aqui ou no frontend.
 */
window.KAYA_SUPABASE_CONFIG = {
  // Exemplo: 'https://seu-projeto.supabase.co'
  url: '',
  // Chave pública (anon key) — encontrada em Project Settings > API
  anonKey: '',
  // Chave pública VAPID para Web Push — gerada com `npm run vapid:generate`
  vapidPublicKey: ''
};
