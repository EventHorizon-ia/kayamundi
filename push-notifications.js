/**
 * Módulo de Notificações Push — Kaya Mundi
 *
 * Estratégia multiplataforma:
 * 1. App Nativo (Android / iOS via Capacitor): @capacitor/push-notifications + FCM/APNs.
 * 2. Navegador / PWA: Web Push API (VAPID) + Service Worker.
 *
 * No modo web a subscription é salva em `device_tokens` com platform = 'web'.
 * A Edge Function `dispatch-notification` envia o push usando VAPID.
 */
(function () {
  const Auth = window.KayaAuth;
  const cfg = window.KAYA_SUPABASE_CONFIG || {};
  const VAPID_PUBLIC_KEY = String(
    cfg.vapidPublicKey || window.KAYA_VAPID_PUBLIC_KEY || ''
  ).trim();

  let initializedForUserId = null;
  let currentToken = null;
  let listenersBound = false;

  function getCapacitorPushPlugin() {
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) {
      return null;
    }
    return cap.Plugins && cap.Plugins.PushNotifications ? cap.Plugins.PushNotifications : null;
  }

  function getNativePlatform() {
    const cap = window.Capacitor;
    if (!cap || typeof cap.getPlatform !== 'function') return 'web';
    const p = cap.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  }

  function isWebPushSupported() {
    return (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      typeof Notification !== 'undefined'
    );
  }

  function hasVapidKey() {
    return Boolean(VAPID_PUBLIC_KEY);
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function getDeviceId() {
    try {
      const key = 'kaya_device_id';
      let id = localStorage.getItem(key);
      if (!id) {
        id =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        localStorage.setItem(key, id);
      }
      return id;
    } catch (_) {
      return null;
    }
  }

  async function getServiceWorkerRegistration() {
    if (!('serviceWorker' in navigator)) return null;

    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;

    return navigator.serviceWorker.register('./sw.js');
  }

  function subscriptionMatchesKey(subscription, keyBytes) {
    const current = subscription && subscription.options
      ? subscription.options.applicationServerKey
      : null;
    if (!current) return true;

    const currentBytes = new Uint8Array(current);
    if (currentBytes.length !== keyBytes.length) return false;
    for (let i = 0; i < currentBytes.length; i += 1) {
      if (currentBytes[i] !== keyBytes[i]) return false;
    }
    return true;
  }

  function serializeSubscription(subscription) {
    return JSON.stringify(
      typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription
    );
  }

  async function subscribeWebPush(userId) {
    if (!userId) return { granted: false, reason: 'unauthenticated' };
    if (!isWebPushSupported()) return { granted: false, reason: 'unsupported' };
    if (!VAPID_PUBLIC_KEY) return { granted: false, reason: 'not-configured' };
    if (Notification.permission === 'denied') return { granted: false, reason: 'denied' };

    if (Notification.permission !== 'granted') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        return { granted: false, reason: permission };
      }
    }

    const registration = await getServiceWorkerRegistration();
    if (!registration) return { granted: false, reason: 'no-service-worker' };

    // Garante que o Service Worker já está ativo antes de assinar o push.
    const readyRegistration = await navigator.serviceWorker.ready;
    const pushRegistration = readyRegistration || registration;

    const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    let subscription = await pushRegistration.pushManager.getSubscription();

    if (subscription && !subscriptionMatchesKey(subscription, applicationServerKey)) {
      try {
        await subscription.unsubscribe();
      } catch (_) {
        // ignora falha ao remover subscription antiga
      }
      subscription = null;
    }

    if (!subscription) {
      subscription = await pushRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey
      });
    }

    const token = serializeSubscription(subscription);

    if (currentToken && currentToken !== token) {
      try {
        await Auth.deactivateDeviceToken(userId, currentToken);
      } catch (_) {
        // não bloqueia a nova subscription
      }
    }

    currentToken = token;
    const saved = await Auth.registerDeviceToken(userId, {
      token,
      platform: 'web',
      deviceId: getDeviceId()
    });

    if (saved === false) {
      return { granted: false, reason: 'storage-error', token };
    }

    return { granted: true, platform: 'web', token };
  }

  async function disableWebPush(userId) {
    if (!isWebPushSupported()) return { disabled: false };

    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = registration
        ? await registration.pushManager.getSubscription()
        : null;

      if (subscription) {
        const token = serializeSubscription(subscription);
        if (userId) await Auth.deactivateDeviceToken(userId, token);
        await subscription.unsubscribe();
        if (currentToken === token) currentToken = null;
        return { disabled: true };
      }

      if (currentToken && userId) {
        await Auth.deactivateDeviceToken(userId, currentToken);
        currentToken = null;
      }
      return { disabled: true };
    } catch (err) {
      console.warn('[KayaPush] Erro ao desativar Web Push:', err);
      return { disabled: false };
    }
  }

  window.KayaPush = {
    isNative() {
      return Boolean(getCapacitorPushPlugin());
    },

    getPlatform() {
      return getNativePlatform();
    },

    isWebPushSupported,

    hasVapidKey,

    async getPermissionStatus() {
      const plugin = getCapacitorPushPlugin();
      if (plugin) {
        try {
          const status = await plugin.checkPermissions();
          return status.receive; // 'granted' | 'denied' | 'prompt'
        } catch (_) {
          return 'prompt';
        }
      }

      if (typeof Notification !== 'undefined') {
        return Notification.permission; // 'granted' | 'denied' | 'default'
      }
      return 'unsupported';
    },

    async requestPermissionAndRegister(userId) {
      if (!userId) return { granted: false, reason: 'unauthenticated' };

      const plugin = getCapacitorPushPlugin();
      if (plugin) {
        try {
          let perm = await plugin.checkPermissions();
          if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
            perm = await plugin.requestPermissions();
          }
          if (perm.receive !== 'granted') {
            return { granted: false, reason: 'denied' };
          }
          await plugin.register();
          return { granted: true, platform: getNativePlatform() };
        } catch (err) {
          console.warn('[KayaPush] Erro ao solicitar permissão nativa:', err);
          return { granted: false, reason: 'error' };
        }
      }

      try {
        return await subscribeWebPush(userId);
      } catch (err) {
        console.warn('[KayaPush] Erro ao ativar Web Push:', err);
        return { granted: false, reason: 'error', error: err.message };
      }
    },

    async enableWebPush(userId) {
      try {
        return await subscribeWebPush(userId);
      } catch (err) {
        console.warn('[KayaPush] Erro ao ativar Web Push:', err);
        return { granted: false, reason: 'error', error: err.message };
      }
    },

    async resubscribeWebPush(userId) {
      if (!userId || !isWebPushSupported()) return;
      if (Notification.permission !== 'granted') return;

      try {
        await subscribeWebPush(userId);
      } catch (err) {
        console.warn('[KayaPush] Erro ao renovar subscription Web Push:', err);
      }
    },

    async disableWebPush(userId) {
      return disableWebPush(userId);
    },

    async initForUser(userId, { onForegroundNotification, onNotificationTap, pushOptIn = true } = {}) {
      if (!userId) return;
      if (initializedForUserId === userId) return;
      initializedForUserId = userId;

      const plugin = getCapacitorPushPlugin();
      if (!plugin) {
        // No navegador não abrimos prompt automaticamente: permissão só por ação do usuário.
        // Se a permissão já foi concedida antes E o cliente mantém o opt-in ativo,
        // garantimos a subscription silenciosamente.
        if (
          pushOptIn !== false &&
          isWebPushSupported() &&
          Notification.permission === 'granted' &&
          VAPID_PUBLIC_KEY
        ) {
          subscribeWebPush(userId).catch((err) => {
            console.warn('[KayaPush] Falha ao sincronizar Web Push:', err);
          });
        }
        return;
      }

      if (!listenersBound) {
        listenersBound = true;

        plugin.addListener('registration', async (tokenObj) => {
          const token = tokenObj && tokenObj.value ? tokenObj.value : null;
          if (!token || !initializedForUserId) return;
          currentToken = token;
          await Auth.registerDeviceToken(initializedForUserId, {
            token,
            platform: getNativePlatform()
          });
        });

        plugin.addListener('registrationError', (err) => {
          console.warn('[KayaPush] Falha ao registrar dispositivo para push:', err);
        });

        plugin.addListener('pushNotificationReceived', (notification) => {
          if (typeof onForegroundNotification === 'function') {
            onForegroundNotification(notification);
          }
        });

        plugin.addListener('pushNotificationActionPerformed', (action) => {
          if (typeof onNotificationTap === 'function') {
            onNotificationTap(action);
          }
        });
      }

      await this.requestPermissionAndRegister(userId);
    },

    async clearForUser(userId) {
      if (userId) {
        let tokenToDeactivate = currentToken;

        // Mesmo após recarregar a página, a subscription do navegador continua
        // existindo. Desativamos o token correspondente para o usuário que saiu.
        if (!tokenToDeactivate && isWebPushSupported()) {
          try {
            const registration = await navigator.serviceWorker.getRegistration();
            const subscription = registration
              ? await registration.pushManager.getSubscription()
              : null;
            if (subscription) tokenToDeactivate = serializeSubscription(subscription);
          } catch (_) {
            // ignora
          }
        }

        if (tokenToDeactivate) {
          try {
            await Auth.deactivateDeviceToken(userId, tokenToDeactivate);
          } catch (err) {
            console.warn('[KayaPush] Erro ao desativar token do usuário:', err);
          }
        }
      }

      initializedForUserId = null;
      currentToken = null;
    }
  };
})();
