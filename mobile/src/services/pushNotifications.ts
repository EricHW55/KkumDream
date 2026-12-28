import messaging from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';

import { registerDeviceToken, unregisterDeviceToken } from '../api/devices';
import { getEnabledServerPushTypes } from '../store/settingsStore';

let tokenRefreshUnsubscribe: (() => void) | null = null;
let lastRequest: Promise<unknown> = Promise.resolve();

// Quick toggles must reach the server in order, or an older setting could win.
function runInOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = lastRequest.then(task);
  lastRequest = result.catch(() => undefined);
  return result;
}

export function registerPushToken(appToken: string) {
  return runInOrder(() => register(appToken));
}

export function unregisterPushToken(appToken: string) {
  return runInOrder(() => unregister(appToken));
}

async function register(appToken: string) {
  const fcmToken = await getFcmToken();
  if (!fcmToken) {
    return null;
  }

  await sendRegistration(fcmToken, appToken);
  watchTokenRefresh(appToken);
  return fcmToken;
}

async function unregister(appToken: string) {
  stopWatchingTokenRefresh();
  try {
    const fcmToken = await messaging().getToken();
    if (!fcmToken) {
      return;
    }
    await unregisterDeviceToken(
      { platform: getPlatform(), token: fcmToken },
      appToken,
    );
  } catch {
    // Logout should not be blocked by Firebase availability.
  }
}

export function stopWatchingTokenRefresh() {
  tokenRefreshUnsubscribe?.();
  tokenRefreshUnsubscribe = null;
}

async function getFcmToken() {
  try {
    const hasPermission = await requestNotificationPermission();
    if (!hasPermission) {
      return null;
    }
    if (Platform.OS === 'ios') {
      await messaging().registerDeviceForRemoteMessages();
    }
    return await messaging().getToken();
  } catch {
    return null;
  }
}

async function requestNotificationPermission() {
  if (Platform.OS === 'android') {
    const version =
      typeof Platform.Version === 'number'
        ? Platform.Version
        : Number.parseInt(String(Platform.Version), 10);
    if (version < 33) {
      return true;
    }

    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  }

  const authorizationStatus = await messaging().requestPermission();
  return (
    authorizationStatus === messaging.AuthorizationStatus.AUTHORIZED ||
    authorizationStatus === messaging.AuthorizationStatus.PROVISIONAL
  );
}

function watchTokenRefresh(appToken: string) {
  if (tokenRefreshUnsubscribe) {
    return;
  }

  tokenRefreshUnsubscribe = messaging().onTokenRefresh(nextToken => {
    runInOrder(() => sendRegistration(nextToken, appToken)).catch(
      () => undefined,
    );
  });
}

function sendRegistration(fcmToken: string, appToken: string) {
  return registerDeviceToken(
    {
      platform: getPlatform(),
      token: fcmToken,
      notificationTypes: getEnabledServerPushTypes(),
    },
    appToken,
  );
}

function getPlatform() {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}
