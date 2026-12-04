/**
 * Gera um par de chaves VAPID (P-256) para Web Push.
 *
 * Uso:
 *   npm run vapid:generate
 *
 * O arquivo `.vapid-keys.json` é criado na raiz do projeto e já está no .gitignore.
 * A chave pública vai para o frontend (supabase-config.js / Vercel env).
 * A chave privada vai APENAS para as Supabase Secrets.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const { subtle } = webcrypto;

const outputPath = new URL('../.vapid-keys.json', import.meta.url);

if (existsSync(outputPath) && !process.argv.includes('--force')) {
  console.error('Já existe um arquivo .vapid-keys.json.');
  console.error('Gerar novas chaves invalida todas as subscriptions já registradas.');
  console.error('Se realmente quiser trocar as chaves, rode: npm run vapid:generate -- --force');
  process.exit(1);
}

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

const keyPair = await subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' },
  true,
  ['sign', 'verify']
);

const publicKey = new Uint8Array(await subtle.exportKey('raw', keyPair.publicKey));
const privateJwk = await subtle.exportKey('jwk', keyPair.privateKey);

const keys = {
  publicKey: toBase64Url(publicKey),
  privateKey: privateJwk.d,
  subject: 'mailto:contato@kayamundi.com'
};

writeFileSync(outputPath, `${JSON.stringify(keys, null, 2)}\n`, 'utf8');

console.log('Chaves VAPID geradas em .vapid-keys.json');
console.log('');
console.log('VAPID_PUBLIC_KEY (pode ir para o frontend):');
console.log(keys.publicKey);
console.log('');
console.log('Próximos passos:');
console.log('1. Supabase Secrets (nunca commite a privada):');
console.log('   supabase secrets set VAPID_PUBLIC_KEY="<publicKey>" VAPID_PRIVATE_KEY="<privateKey>" VAPID_SUBJECT="mailto:contato@kayamundi.com"');
console.log('2. Vercel: adicione a variável VAPID_PUBLIC_KEY com o mesmo publicKey.');
console.log('3. Local: copie o publicKey para vapidPublicKey em supabase-config.js.');
console.log('4. Deploy: supabase functions deploy dispatch-notification --no-verify-jwt');
