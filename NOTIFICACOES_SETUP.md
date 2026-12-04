# Guia de Configuração, Deploy e Testes — Sistema de Notificações Kaya Mundi

Este documento detalha tudo o que precisa ser configurado no **Supabase**, **Firebase (FCM)**, **Apple (APNs)**, **Capacitor** e **Meta WhatsApp Business Cloud API** para ativar o sistema completo de notificações em produção.

---

## 1. Arquitetura Baseada em Eventos

```text
Painel Administrativo / Aplicativo
              |
              v
           Supabase (PostgreSQL + RLS + Triggers)
              |
              v
     INSERT em `public.notifications`
        |                          |
        v                          v
Supabase Realtime          Database Webhook
(In-app instantâneo)               |
                                   v
                    Edge Function `dispatch-notification`
                             |            |
                             v            v
                      Push (FCM/APNs)  WhatsApp (Meta Cloud API)
                             |            |
                             v            v
                          Cliente      Cliente
```

- **Resiliência:** A notificação é gravada em `public.notifications` antes dos envios externos. Falha no WhatsApp nunca bloqueia o app ou o Push; falha no Push nunca bloqueia o WhatsApp.
- **Anti-duplicidade:** `notifications.event_key` (UNIQUE) impede notificações repetidas no banco, e `notification_deliveries (notification_id, channel)` (UNIQUE) impede envios repetidos em Push e WhatsApp.

---

## 2. Banco de Dados (Supabase SQL)

1. Acesse o **SQL Editor** do projeto Supabase.
2. Garanta que `supabase-schema.sql` já foi executado (tabela `profiles`).
3. Execute o script completo [supabase-notifications-schema.sql](supabase-notifications-schema.sql).
   - Se o schema já estava aplicado antes das notificações automáticas de pacotes, execute também [supabase-package-notifications.sql](supabase-package-notifications.sql).
4. Para definir um usuário como administrador (para testar alterações de status e pacotes):
   ```sql
   update public.profiles
   set role = 'admin'
   where email = 'admin@kayamundi.com';
   ```

---

## 3. Supabase Edge Functions e Variáveis de Ambiente

### Deploy das Edge Functions

```bash
supabase login
supabase link --project-ref SEU_PROJECT_REF

supabase functions deploy dispatch-notification --no-verify-jwt
supabase functions deploy update-trip-status
supabase functions deploy notify-new-package
```

> **Nota:** `dispatch-notification` usa `--no-verify-jwt` para aceitar o Database Webhook do Supabase, porém exige o cabeçalho secreto `x-webhook-secret` (validado contra `NOTIFICATION_WEBHOOK_SECRET`) ou `SUPABASE_SERVICE_ROLE_KEY`.

### Variáveis de Ambiente (Supabase Secrets)

Configure via CLI (`supabase secrets set CHAVE=valor`) ou no painel **Edge Functions > Secrets**:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `NOTIFICATION_WEBHOOK_SECRET` | Sim | Segredo compartilhado entre o Database Webhook e `dispatch-notification` |
| `FIREBASE_PROJECT_ID` | Push | ID do projeto no Firebase Console |
| `FIREBASE_CLIENT_EMAIL` | Push | E-mail da Service Account (`firebase-adminsdk-...`) |
| `FIREBASE_PRIVATE_KEY` | Push | Chave privada PEM da Service Account (com `\n` preservados) |
| `VAPID_PUBLIC_KEY` | Web Push | Chave pública VAPID (também vai no frontend/Vercel) |
| `VAPID_PRIVATE_KEY` | Web Push | Chave privada VAPID (apenas nas Supabase Secrets) |
| `VAPID_SUBJECT` | Web Push | Contato exigido pelo protocolo (`mailto:...` ou `https://...`) |
| `WHATSAPP_ACCESS_TOKEN` | WhatsApp | Token permanente de System User da Meta |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp | Phone Number ID do WhatsApp Business |
| `WHATSAPP_API_VERSION` | WhatsApp | Versão da Graph API (ex.: `v21.0`) |
| `WHATSAPP_TEMPLATE_LANG` | WhatsApp | Idioma dos modelos (padrão: `pt_BR`) |
| `WHATSAPP_TEMPLATE_TRIP_PENDING` | WhatsApp | Nome do template aprovado para solicitação recebida |
| `WHATSAPP_TEMPLATE_TRIP_REVIEWING` | WhatsApp | Nome do template aprovado para viagem em análise |
| `WHATSAPP_TEMPLATE_TRIP_APPROVED` | WhatsApp | Nome do template aprovado para viagem aprovada |
| `WHATSAPP_TEMPLATE_TRIP_REJECTED` | WhatsApp | Nome do template aprovado para solicitação recusada |
| `WHATSAPP_TEMPLATE_NEW_PACKAGE` | WhatsApp | Nome do template aprovado para novo pacote |

### Database Webhook no Supabase

No painel do Supabase, vá em **Database > Webhooks > Create a new hook**:
- **Name:** `on-notification-created`
- **Table:** `public.notifications`
- **Events:** `INSERT`
- **Type:** `HTTP Request`
- **Method:** `POST`
- **URL:** `https://SEU_PROJECT_REF.supabase.co/functions/v1/dispatch-notification`
- **HTTP Headers:**
  - `Content-Type`: `application/json`
  - `x-webhook-secret`: `<MESMO_VALOR_DE_NOTIFICATION_WEBHOOK_SECRET>`

---

## 4. Push no Celular (Firebase FCM + APNs + Capacitor)

Como o Kaya Mundi atual é HTML/CSS/JS, notificações push nativas confiáveis em **Android e iOS** (inclusive com o app fechado) exigem empacotamento com **Capacitor** (`@capacitor/push-notifications`):

1. Instale as dependências e crie os projetos nativos:
   ```bash
   npm install
   npx cap add android
   npx cap add ios
   npx cap sync
   ```
2. **Android (Firebase Cloud Messaging):**
   - Crie um projeto no Firebase Console e adicione o app Android com `applicationId` `com.kayamundi.app`.
   - Baixe o `google-services.json` e coloque em `android/app/google-services.json`.
   - Em **Configurações do Projeto > Contas de Serviço**, gere uma nova chave privada JSON e extraia `project_id`, `client_email` e `private_key` para as Secrets do Supabase.
3. **iOS (APNs + Firebase):**
   - No Apple Developer Portal, crie uma chave **APNs Auth Key (`.p8`)** e anote o **Key ID** e **Team ID**.
   - No Firebase Console > **Cloud Messaging > Apple app configuration**, faça upload da chave `.p8` (assim o FCM envia automaticamente via APNs para o iOS).
   - No Xcode (`npx cap open ios`), habilite a capability **Push Notifications** e **Background Modes > Remote notifications**.
4. **Testes em dispositivos reais:** O envio de push nativo só pode ser considerado validado após testes em dispositivos físicos Android e iOS (o simulador iOS não recebe push APNs remoto).

---

## 4.1 Web Push (PWA — navegador, Android e iOS instalado)

O Web Push é independente do FCM: ele usa VAPID e a subscription do navegador. Funciona em:

- Chrome/Edge/Firefox no desktop e Android;
- Safari/iOS 16.4+ **somente com o PWA instalado na tela de início**;
- requer HTTPS (localhost é aceito para testes).

### 1. Gerar as chaves VAPID

```bash
npm run vapid:generate
```

O comando cria `.vapid-keys.json` (ignorado pelo Git) e imprime a chave pública.

### 2. Configurar os secrets no Supabase

Via CLI (requer Supabase CLI instalado e autenticado):

```bash
supabase secrets set \
  VAPID_PUBLIC_KEY="<publicKey>" \
  VAPID_PRIVATE_KEY="<privateKey>" \
  VAPID_SUBJECT="mailto:contato@kayamundi.com"
```

Ou pelo painel: **Project Settings → Edge Functions → Secrets** e cadastre as três variáveis.

> **Importante:** `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` precisam ser do mesmo par. Se você rodar `npm run vapid:generate -- --force`, todas as subscriptions existentes deixam de funcionar e os clientes precisam ativar o push novamente.

### 3. Configurar a chave pública no frontend

- **Vercel:** adicione a variável `VAPID_PUBLIC_KEY` com o mesmo `publicKey`.
- **Local:** preencha `vapidPublicKey` em `supabase-config.js` (ou rode o build da Vercel).

### 4. Deploy da função

```bash
supabase functions deploy dispatch-notification --no-verify-jwt
```

### 5. Testar

1. Abra o app instalado como PWA (ou localhost).
2. Entre na conta e abra **Perfil → Notificações** ou a **Central de notificações**.
3. Toque em **Ativar** e permita as notificações no navegador.
4. Confirme que a subscription apareceu em `public.device_tokens` com `platform = 'web'`.
5. Gere uma notificação (ex.: altere o status de uma viagem pelo admin) e feche o app. A notificação deve aparecer na tela do dispositivo.
6. Se não aparecer, confira `notification_deliveries` (canal `push`) e os logs da Edge Function `dispatch-notification`.

> Observação: o Database Webhook em `public.notifications` (INSERT) continua sendo obrigatório para disparar a Edge Function. O Web Push não substitui esse webhook.

---

## 5. WhatsApp Business Platform (Cloud API — Meta)

1. Crie um app no **Meta for Developers** com o produto **WhatsApp**.
2. Vincule sua conta **WhatsApp Business (WABA)** e um número verificado.
3. Crie um **System User** no Meta Business Manager com permissão `whatsapp_business_messaging` e gere um token permanente (`WHATSAPP_ACCESS_TOKEN`).
4. Cadastre e aguarde a aprovação dos **5 modelos de mensagem (Templates)** em `pt_BR` com 2 variáveis (`{{1}}` = primeiro nome, `{{2}}` = destino ou pacote):
   - `kaya_trip_pending`: *"Olá {{1}}! Recebemos sua solicitação de viagem para {{2}}. Nossa equipe está analisando as informações e em breve teremos novidades."*
   - `kaya_trip_reviewing`: *"Olá {{1}}! Sua solicitação para {{2}} entrou em análise pela equipe Kaya Mundi. Avisaremos assim que houver atualização."*
   - `kaya_trip_approved`: *"Ótima notícia, {{1}}! Sua viagem para {{2}} foi aprovada pela equipe Kaya Mundi. Acesse o aplicativo para conferir os detalhes."*
   - `kaya_trip_rejected`: *"Olá {{1}}, há uma atualização sobre sua solicitação para {{2}}. Entre em contato com nossa equipe pelo aplicativo para mais informações."*
   - `kaya_new_package`: *"Olá {{1}}! Novo pacote disponível na Kaya Mundi: {{2}}. Acesse o aplicativo para conhecer todos os detalhes."*

---

## 6. Matriz de Testes (Cenários 1 a 14)

| # | Cenário | Como validar |
| --- | --- | --- |
| 1–2 | Cliente solicita viagem e recebe notificação in-app | Logar como cliente, enviar reserva em um destino. Conferir `trip_requests` (`pending`) e `notifications` (`Solicitação recebida!`). |
| 3–7 | Admin altera status (`reviewing`, `approved`, `rejected`) | Chamar `POST /functions/v1/update-trip-status` com JWT de um usuário `role = 'admin'`. Conferir atualização em tempo real na Central de Notificações e em *Minhas viagens*. |
| 8–9 | Novo pacote publicado / pacote alterado | Inserir pacote `status = 'published'` em `travel_packages` (o trigger `on_travel_package_notify` notifica todos os clientes automaticamente). Alterar título/descrição de um pacote publicado e conferir a notificação `package_updated`. O endpoint `notify-new-package` continua disponível para reenvio manual de pacotes antigos. |
| 10 | Marcar como lida / todas como lidas | Clicar na notificação ou em "Marcar todas" e confirmar persistência após recarregar. |
| 11 | Isolamento entre clientes (RLS) | Tentar consultar/atualizar `notifications` de outro `user_id` via API com JWT de outro cliente; deve retornar vazio/erro. |
| 12–13 | Isolamento de falhas Push/WhatsApp | Remover temporariamente credencial de um canal e verificar que o outro canal e a notificação in-app funcionam normalmente (`notification_deliveries` registra `failed`/`skipped` sem travar). |
| 14 | Anti-duplicidade | Reenviar o mesmo webhook para `dispatch-notification` ou repetir `update-trip-status` com o mesmo status; nenhum registro ou envio duplicado deve ocorrer. |
