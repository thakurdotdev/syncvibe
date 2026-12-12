import { HEADER_HEIGHT, TabHeader } from '@/components/ui/AppHeader';
import { useIsFocused } from 'expo-router';
import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type HeaderProps = ComponentProps<typeof TabHeader>;
const PublishHeader = createContext<((props: HeaderProps | null) => void) | null>(null);

export function TabHeaderHost({ children }: { children: ReactNode }) {
  const { top } = useSafeAreaInsets();
  const [header, setHeader] = useState<HeaderProps | null>(null);
  return (
    <PublishHeader.Provider value={setHeader}>
      {children}
      {header && (
        <View style={[styles.overlay, { top }]}>
          <TabHeader {...header} />
        </View>
      )}
    </PublishHeader.Provider>
  );
}

// Each scene owns its list and callbacks. Only the focused scene can update the shared
// bar. Keep the last configuration during a stack push, when every tab loses focus.
export const TabHeaderSlot = memo(function TabHeaderSlot(
  props: HeaderProps & { hidden?: boolean }
) {
  const publish = useContext(PublishHeader);
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) publish?.(props.hidden ? null : props);
  }, [focused, props, publish]);
  if (props.hidden) return null;
  return <View style={styles.space} />;
});

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 0, right: 0, zIndex: 1 },
  space: { height: HEADER_HEIGHT },
});
