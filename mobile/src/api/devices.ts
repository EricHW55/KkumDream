import { requestJson } from './httpClient';

type DevicePlatform = 'android' | 'ios';

type DeviceTokenPayload = {
  platform: DevicePlatform;
  token: string;
};

// Device requests run one at a time, so a stalled one must not block the rest.
const DEVICE_REQUEST_TIMEOUT_MS = 20000;

export function registerDeviceToken(
  payload: DeviceTokenPayload & { notificationTypes: string[] },
  token: string,
) {
  return requestJson('/devices', {
    method: 'POST',
    timeoutMs: DEVICE_REQUEST_TIMEOUT_MS,
    token,
    body: JSON.stringify(payload),
  });
}

export function unregisterDeviceToken(
  payload: DeviceTokenPayload,
  token: string,
) {
  return requestJson<{ ok: boolean }>('/devices/unregister', {
    method: 'POST',
    timeoutMs: DEVICE_REQUEST_TIMEOUT_MS,
    token,
    body: JSON.stringify(payload),
  });
}
