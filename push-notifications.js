/**
 * Módulo de Notificações Push — Kaya Mundi
 *
 * Estratégia multiplataforma:
 * 1. App Nativo (Android / iOS via Capacitor): utiliza @capacitor/push-notifications
 *    integrado ao Firebase Cloud Messaging (FCM) no Android e APNs no iOS.
 * 2. Navegador Web: suporta Web Notifications API quando autorizado pelo usuário.
 */
(function () {
  const Auth = window.KayaAuth;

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

  window.KayaPush = {
    isNative() {
      return Boolean(getCapacitorPushPlugin());
    },

    getPlatform() {
      return getNativePlatform();
    },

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

      if (typeof Notification !== 'undefined') {
        try {
          const result = await Notification.requestPermission();
          return { granted: result === 'granted', platform: 'web', reason: result };
        } catch (_) {
          return { granted: false, reason: 'error' };
        }
      }

      return { granted: false, reason: 'unsupported' };
    },

    async initForUser(userId, { onForegroundNotification, onNotificationTap } = {}) {
      if (!userId) return;
      if (initializedForUserId === userId) return;
      initializedForUserId = userId;

      const plugin = getCapacitorPushPlugin();
      if (!plugin) {
        // Em ambiente web puro, não disparamos popup automático sem interação do usuário.
        return;
      }

      if (!listenersBound) {
        listenersBound = true;

        // Token registrado ou renovado pelo FCM / APNs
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

        // Push recebido com o app aberto
        plugin.addListener('pushNotificationReceived', (notification) => {
          if (typeof onForegroundNotification === 'function') {
            onForegroundNotification(notification);
          }
        });

        // Usuário tocou na notificação na barra do celular
        plugin.addListener('pushNotificationActionPerformed', (action) => {
          if (typeof onNotificationTap === 'function') {
            onNotificationTap(action);
          }
        });
      }

      await this.requestPermissionAndRegister(userId);
    },

    async clearForUser(userId) {
      if (currentToken && userId) {
        await Auth.deactivateDeviceToken(userId, currentToken);
      }
      initializedForUserId = null;
      currentToken = null;
    }
  };
})();
