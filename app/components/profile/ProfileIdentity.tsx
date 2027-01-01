import { useExtras } from './CreatorSettings';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
  useReducedMotion,
} from 'react-native-reanimated';
import { useEffect } from 'react';
import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { BUTTON_PRESS_SCALE } from '@/lib/motion';
import { fonts } from '@/theme/typography';
import { getOptimizedImageUrl } from '@/utils/Cloudinary';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';

type User = {
  userid: number;
  name?: string;
  username?: string;
  email?: string;
  profilepic?: string;
  verified?: boolean;
  isFounder?: boolean;
};

/** Long names step down a size (then cut off) rather than wrap under the photo. */
const nameSize = (name: string) => (name.length <= 16 ? 25 : name.length <= 22 ? 22 : 20);

/**
 * Who you are, in one row: your photo (tap to change it), then your name, handle and email.
 * Editing is the header's action, so nothing here competes with the name.
 */
export const ProfileIdentity = memo(function ProfileIdentity({
  user,
  onChangePhoto,
}: {
  user: User;
  onChangePhoto: () => void;
}) {
  const { colors } = useTheme();
  const { data } = useExtras(user.userid);
  const progress = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    progress.set(
      !reduced && data?.motion ? withRepeat(withTiming(1, { duration: 1800 }), -1, true) : 0
    );
    return () => cancelAnimation(progress);
  }, [progress, reduced, data?.motion]);
  const motion = data?.motion;
  const photoStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: motion === 'Float' ? -5 * progress.get() : 0 },
      { scale: motion === 'Pulse' ? 1 + 0.06 * progress.get() : 1 },
    ],
  }));
  const name = user.name?.trim() || 'You';
  const fontSize = nameSize(name);

  return (
    <View
      style={[
        styles.row,
        data?.theme
          ? {
              paddingVertical: 16,
              borderRadius: 22,
              overflow: 'hidden',
              backgroundColor: colors.card,
            }
          : null,
      ]}
    >
      {data?.theme === 'Spotlight' && (
        <View
          pointerEvents='none'
          style={{
            position: 'absolute',
            width: 180,
            height: 180,
            borderRadius: 90,
            left: -30,
            backgroundColor: colors.raised,
          }}
        />
      )}
      {data?.theme === 'Stripes' &&
        Array.from({ length: 24 }, (_, i) => (
          <View
            pointerEvents='none'
            key={i}
            style={{
              position: 'absolute',
              height: 500,
              width: 12,
              left: i * 30 - 70,
              transform: [{ rotate: '32deg' }],
              backgroundColor: colors.foreground,
              opacity: 0.05,
            }}
          />
        ))}
      <Animated.View style={photoStyle}>
        <PressableScale
          onPress={onChangePhoto}
          scaleTo={BUTTON_PRESS_SCALE}
          accessibilityRole='button'
          accessibilityLabel='Change profile photo'
          style={styles.avatarWrap}
        >
          {user.profilepic ? (
            <CachedImage
              source={{ uri: getOptimizedImageUrl(user.profilepic) }}
              style={[styles.avatar, { backgroundColor: colors.raised }]}
            />
          ) : (
            <View style={[styles.avatar, styles.center, { backgroundColor: colors.raised }]}>
              <Ionicons name='person' size={30} color={colors.mutedForeground} />
            </View>
          )}
          <View
            style={[
              styles.camera,
              { backgroundColor: colors.primary, borderColor: colors.background },
            ]}
          >
            <Feather name='camera' size={12} color={colors.primaryForeground} />
          </View>
        </PressableScale>
      </Animated.View>

      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text
            style={[
              styles.name,
              { color: colors.foreground, fontSize, lineHeight: Math.round(fontSize * 1.15) },
            ]}
            numberOfLines={1}
            accessibilityRole='header'
          >
            {name}
          </Text>
          {user.verified && (
            <MaterialCommunityIcons
              name='check-decagram'
              size={17}
              color={colors.foreground}
              accessibilityLabel='Verified'
            />
          )}
        </View>
        {data?.pro && (
          <Text
            style={{
              color: colors.primaryForeground,
              backgroundColor: colors.primary,
              alignSelf: 'flex-start',
              borderRadius: 12,
              paddingHorizontal: 10,
              paddingVertical: 3,
              fontWeight: '700',
            }}
          >
            Pro
          </Text>
        )}
        {data?.title ? <Text style={{ color: colors.foreground }}>{data.title}</Text> : null}
        {user.isFounder && (
          <Text
            style={{
              color: colors.foreground,
              fontWeight: '700',
              backgroundColor: colors.raised,
              borderRadius: 12,
              paddingHorizontal: 10,
              paddingVertical: 3,
              alignSelf: 'flex-start',
            }}
          >
            Founder
          </Text>
        )}
        {user.username ? (
          <Text style={[styles.handle, { color: colors.foreground }]} numberOfLines={1}>
            @{user.username}
          </Text>
        ) : null}
        {user.email ? (
          <Text style={[styles.email, { color: colors.mutedForeground }]} numberOfLines={1}>
            {user.email}
          </Text>
        ) : null}
      </View>
    </View>
  );
});

const AVATAR = 76;
const CAMERA = 26;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16 },
  center: { alignItems: 'center', justifyContent: 'center' },
  avatarWrap: { width: AVATAR, height: AVATAR },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  camera: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: CAMERA,
    height: CAMERA,
    borderRadius: CAMERA / 2,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  name: { fontFamily: fonts.displayHeavy, letterSpacing: -0.8, flexShrink: 1 },
  handle: { fontSize: 14, fontWeight: '500', marginTop: 4 },
  email: { fontSize: 13.5, marginTop: 1 },
});
