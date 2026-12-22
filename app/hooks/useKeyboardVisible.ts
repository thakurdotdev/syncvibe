import { keyboardVisibility } from '@/lib/keyboardVisibility';
import { WindowKeyboard } from '@/modules/window-keyboard';
import { usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Keyboard, Platform, TextInput } from 'react-native';
import { KeyboardController, KeyboardEvents } from 'react-native-keyboard-controller';

async function readWindow() {
  if (WindowKeyboard) return WindowKeyboard.isVisible();
  // Builds without the Android module can still discard a stale show after leaving an input.
  return !!TextInput.State.currentlyFocusedInput() && KeyboardController.isVisible();
}

// The room's bottom inset and the app-wide deck must agree, even on the first frame.
let visible = Keyboard.isVisible();
const listeners = new Set<() => void>();
const snapshot = () => visible;
const publish = (next: boolean) => {
  if (next === visible) return;
  visible = next;
  listeners.forEach((listener) => listener());
};
const state = keyboardVisibility(readWindow, publish, visible);
const refresh = () => {
  if (Platform.OS === 'android' && AppState.currentState === 'active') state.afterTransition();
};

function observe() {
  if (Platform.OS !== 'android') {
    return [
      Keyboard.addListener('keyboardWillShow', () => publish(true)),
      Keyboard.addListener('keyboardWillHide', () => publish(false)),
    ];
  }
  return [
    Keyboard.addListener('keyboardDidShow', () => {
      if (AppState.currentState === 'active') state.event(true);
    }),
    Keyboard.addListener('keyboardDidHide', () => state.event(false)),
    KeyboardEvents.addListener('keyboardDidHide', refresh),
    AppState.addEventListener('focus', refresh),
    AppState.addEventListener('change', (next) => {
      if (next === 'active') state.afterTransition();
      else state.dispose();
    }),
  ];
}

let subscriptions: ReturnType<typeof observe> = [];
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    subscriptions = observe();
    if (Platform.OS !== 'android') publish(Keyboard.isVisible());
    else if (!Keyboard.isVisible()) state.event(false);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      state.dispose();
      subscriptions.forEach((sub) => sub.remove());
      subscriptions = [];
    }
  };
}
const inactive = () => () => {};
export function useKeyboardVisible(enabled = true) {
  const path = usePathname();
  const current = useSyncExternalStore(enabled ? subscribe : inactive, snapshot);
  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, path]);
  return current;
}
