module.exports = {
  assets: ['./src/assets/fonts'],
  dependencies: {
    // Sign in with Apple is offered on iOS only.
    '@invertase/react-native-apple-authentication': {
      platforms: { android: null },
    },
  },
};
