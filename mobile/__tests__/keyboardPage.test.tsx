import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useAnimatedKeyboard } from 'react-native-reanimated';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
}));

// Android 15, where the page has to follow the keyboard by itself.
Platform.OS = 'android';
Object.defineProperty(Platform, 'Version', { value: 35 });
const { KeyboardPage } =
  require('../src/components/KeyboardPage') as typeof import('../src/components/KeyboardPage');
const { Composer } =
  require('../src/components/RoomChat') as typeof import('../src/components/RoomChat');

const bottomOf = (height: number) => {
  jest.mocked(useAnimatedKeyboard).mockReturnValue({
    height: { value: height },
  } as ReturnType<typeof useAnimatedKeyboard>);
  let page: ReactTestRenderer;
  act(() => {
    page = create(
      <KeyboardPage>
        <Composer submit={() => {}} />
        <Text>page</Text>
      </KeyboardPage>,
    );
  });
  const paddings = page!.root
    .findAllByType(View)
    .map(view => StyleSheet.flatten(view.props.style)?.paddingBottom)
    .filter(value => value !== undefined);
  act(() => page!.unmount());
  return paddings;
};

test('the page rises with the keyboard and stops above the message box', () => {
  // [the page, the message box]: the box keeps its room for the navigation bar.
  expect(bottomOf(0)).toEqual([0, 34]);
  expect(bottomOf(20)).toEqual([0, 34]);
  expect(bottomOf(60)).toEqual([36, 34]);
  expect(bottomOf(324)).toEqual([300, 34]);
});
