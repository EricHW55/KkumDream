/* eslint-env jest */

import 'react-native-gesture-handler/jestSetup';

jest.mock('react-native-mmkv', () => {
  const stores = new Map();

  return {
    createMMKV: ({ id = 'default' } = {}) => {
      const store = stores.get(id) ?? new Map();
      stores.set(id, store);

      return {
        getString: key => store.get(key),
        getNumber: key => store.get(key),
        getBoolean: key => store.get(key),
        contains: key => store.has(key),
        set: (key, value) => store.set(key, value),
        remove: key => store.delete(key),
      };
    },
  };
});

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(() => Promise.resolve(true)),
    signIn: jest.fn(() =>
      Promise.resolve({
        type: 'success',
        data: { idToken: 'mock-google-id-token' },
      }),
    ),
    signOut: jest.fn(() => Promise.resolve(null)),
  },
}));

jest.mock('@invertase/react-native-apple-authentication', () => {
  const AppleButton = () => null;
  AppleButton.Style = { WHITE_OUTLINE: 'WhiteOutline' };
  AppleButton.Type = { CONTINUE: 'Continue' };
  return {
    AppleButton,
    appleAuth: {
      isSupported: true,
      Error: { CANCELED: '1001' },
      Operation: { LOGIN: 1 },
      Scope: { EMAIL: 0, FULL_NAME: 1 },
      performRequest: jest.fn(),
    },
  };
});

jest.mock('@react-native-firebase/messaging', () => {
  const messaging = jest.fn(() => ({
    getToken: jest.fn(() => Promise.resolve('mock-fcm-token')),
    onTokenRefresh: jest.fn(() => jest.fn()),
    registerDeviceForRemoteMessages: jest.fn(() => Promise.resolve()),
    requestPermission: jest.fn(() => Promise.resolve(1)),
  }));
  messaging.AuthorizationStatus = {
    AUTHORIZED: 1,
    PROVISIONAL: 2,
  };
  return messaging;
});

jest.mock('react-native-reanimated', () => {
  const ReactNative = require('react-native');

  return {
    __esModule: true,
    default: {
      View: ReactNative.View,
      Text: ReactNative.Text,
      Image: ReactNative.Image,
      ScrollView: ReactNative.ScrollView,
      createAnimatedComponent: (component) => component,
    },
    useAnimatedStyle: (updater) => updater(),
    useSharedValue: (value) => require('react').useRef({ value }).current,
    useAnimatedScrollHandler: (onScroll) => (event) => onScroll(event.nativeEvent),
    useAnimatedReaction: jest.fn(),
    withRepeat: (value) => value,
    withSpring: (value) => value,
    withTiming: (value, _config, onFinish) => {
      onFinish?.(true);
      return value;
    },
    Easing: { in: (fn) => fn, out: (fn) => fn, cubic: (t) => t ** 3 },
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn, ...args) => fn(...args),
}));

// Keep the app smoke test isolated from native stores, devices and external APIs.
jest.mock('react-native-iap', () => ({
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  finishTransaction: jest.fn(async () => undefined),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  getAvailablePurchases: jest.fn(async () => []),
  fetchProducts: jest.fn(async () => []),
}));

jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn() }));
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: jest.fn() }));
jest.mock('react-native-device-info', () => ({ getVersion: () => '1.0.0' }));
jest.mock('sp-react-native-in-app-updates', () =>
  jest.fn(() => ({
    checkNeedsUpdate: jest.fn(async () => ({ shouldUpdate: false })),
  })),
);
