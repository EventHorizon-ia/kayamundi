/**
 * Configuração pública do cliente Supabase para o aplicativo Kaya Mundi.
 *
 * IMPORTANTE DE SEGURANÇA:
 * - Utilize APENAS a chave pública (anon / publishable key) do seu projeto Supabase.
 * - NUNCA insira a chave secreta (service_role) neste arquivo ou no código do aplicativo.
 * - A segurança dos dados é garantida pelo Row Level Security (RLS) configurado em `supabase-schema.sql`.
 */
window.KAYA_SUPABASE_CONFIG = {
  // Exemplo: 'https://seu-projeto.supabase.co'
  url: 'https://bcpexfuzvuhjzgeizahr.supabase.co',
  // Exemplo: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
  anonKey: 'sb_publishable_MJ7hBHHwRDhRCxbtNa4Stg_pyRav7Bt'
};
