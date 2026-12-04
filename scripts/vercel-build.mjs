/**
 * Gera o supabase-config.js em tempo de build na Vercel.
 *
 * Variáveis de ambiente esperadas:
 * - SUPABASE_URL
 * - SUPABASE_ANON_KEY
 * - VAPID_PUBLIC_KEY
 *
 * A chave privada VAPID NÃO entra aqui. Ela fica apenas nas
 * Supabase Secrets da Edge Function.
 */
import { writeFileSync } from 'node:fs';

const cfg = {
  url: process.env.SUPABASE_URL || '',
  anonKey: process.env.SUPABASE_ANON_KEY || '',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || ''
};

const content = `window.KAYA_SUPABASE_CONFIG = ${JSON.stringify(cfg, null, 2)};\n`;

writeFileSync('supabase-config.js', content, 'utf8');

if (!cfg.url || !cfg.anonKey) {
  console.warn('[vercel-build] SUPABASE_URL ou SUPABASE_ANON_KEY ausente.');
}
if (!cfg.vapidPublicKey) {
  console.warn('[vercel-build] VAPID_PUBLIC_KEY ausente: Web Push ficará desativado no frontend.');
}
