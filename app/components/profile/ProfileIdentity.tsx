import { type ThemeColors } from '@/theme/color';
import { router } from 'expo-router';
import { useExtras, type ProfileStyle } from './CreatorSettings';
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

export function ProfileIdentity({
  user,
  onChangePhoto,
}: {
  user: User;
  onChangePhoto: () => void;
}) {
  const { data } = useExtras(user.userid);
  const { colors } = useTheme();
  return (
    <View style={{ gap: 12, paddingHorizontal: 16 }}>
      <ProfileCard user={user} data={data} colors={colors} onChangePhoto={onChangePhoto} />
      <View style={{ backgroundColor: colors.card, borderRadius: 20, paddingHorizontal: 16 }}>
        <PressableScale
          accessibilityRole='button'
          accessibilityHint='Open your week in music'
          scaleTo={BUTTON_PRESS_SCALE}
          onPress={() => router.push('/recap')}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 }}>
            <Feather name='bar-chart-2' size={20} color={colors.foreground} />
            <Text
              style={{
                flex: 1,
                fontSize: 16,
                fontFamily: fonts.displayHeavy,
                color: colors.foreground,
              }}
            >
              Listening
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 13 }}>
              {data ? 'Last 30 days' : 'Your week'}
            </Text>
            <Feather name='chevron-right' size={17} color={colors.mutedForeground} />
          </View>
          {data && (
            <View style={{ flexDirection: 'row', paddingBottom: 16 }}>
              {['Minutes', 'Plays', 'Songs'].map((label, i) => (
                <View
                  key={label}
                  style={{
                    alignItems: 'center',
                    flex: 1,
                    borderLeftColor: colors.hairline,
                    borderLeftWidth: i ? 1 : 0,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{
                      fontSize: 21,
                      fontFamily: fonts.displayHeavy,
                      color: colors.foreground,
                    }}
                  >
                    {[data.minutes, data.plays, data.tracks][i].toLocaleString()}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{label}</Text>
                </View>
              ))}
            </View>
          )}
        </PressableScale>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            borderTopWidth: StyleSheet.hairlineWidth,
            borderColor: colors.hairline,
          }}
        >
          {(
            [
              { name: 'Liked songs', icon: 'heart', href: '/liked' },
              { name: 'History', icon: 'time-outline', href: '/song-history' },
            ] as const
          ).map(({ name, icon, href }, i) => (
            <PressableScale
              key={name}
              accessibilityRole='button'
              scaleTo={BUTTON_PRESS_SCALE}
              style={{ flex: 1, minHeight: 50, justifyContent: 'center' }}
              onPress={() => router.push(href)}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  borderLeftWidth: i ? StyleSheet.hairlineWidth : 0,
                  borderColor: colors.hairline,
                }}
              >
                <Ionicons name={icon} size={19} color={colors.foreground} />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    flexShrink: 1,
                    color: colors.foreground,
                  }}
                >
                  {name}
                </Text>
              </View>
            </PressableScale>
          ))}
        </View>
      </View>
    </View>
  );
}
export const ProfileCard = memo(function ProfileCard({
  user,
  data,
  colors,
  onChangePhoto,
}: {
  user: User;
  data?: ProfileStyle;
  colors: ThemeColors;
  onChangePhoto?: () => void;
}) {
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
    <View style={{ borderRadius: 22, overflow: 'hidden', backgroundColor: colors.card }}>
      {data?.cover ? (
        <CachedImage
          source={{ uri: data.cover.image }}
          style={{ width: '100%', aspectRatio: 2.35 }}
        />
      ) : (
        <View style={{ width: '100%', aspectRatio: 2.35, backgroundColor: colors.raised }} />
      )}
      <View style={{ paddingHorizontal: 16, paddingBottom: 18 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <Animated.View
            style={[
              photoStyle,
              {
                marginTop: -42,
                borderRadius: 60,
                padding: 3,
                backgroundColor: colors.card,
                borderColor: data?.frame ? data.cover?.accent : colors.card,
                borderWidth: data?.frame === 'Double' ? 4 : 2,
              },
            ]}
          >
            <PressableScale
              disabled={!onChangePhoto}
              onPress={onChangePhoto}
              scaleTo={BUTTON_PRESS_SCALE}
              accessibilityRole='button'
              accessibilityLabel='Change profile photo'
              style={styles.avatarWrap}
            >
              {user.profilepic ? (
                <CachedImage
                  source={{ uri: getOptimizedImageUrl(user.profilepic) }}
                  style={[
                    styles.avatar,
                    {
                      backgroundColor: colors.raised,
                      borderWidth: data?.frame === 'Double' ? 2 : 0,
                      borderColor: data?.cover?.accent,
                    },
                  ]}
                />
              ) : (
                <View style={[styles.avatar, styles.center, { backgroundColor: colors.raised }]}>
                  <Ionicons name='person' size={30} color={colors.mutedForeground} />
                </View>
              )}
              {onChangePhoto && (
                <View
                  style={[
                    styles.camera,
                    { backgroundColor: colors.primary, borderColor: colors.background },
                  ]}
                >
                  <Feather name='camera' size={12} color={colors.primaryForeground} />
                </View>
              )}
            </PressableScale>
          </Animated.View>

          {onChangePhoto && (
            <PressableScale
              accessibilityRole='button'
              style={{
                paddingHorizontal: 14,
                paddingVertical: 9,
                borderWidth: 1,
                borderColor: colors.hairline,
                borderRadius: 20,
              }}
              onPress={() => router.push('/profile-design')}
            >
              <Text style={{ color: colors.foreground, fontWeight: '600' }}>Customize</Text>
            </PressableScale>
          )}
        </View>
        <View>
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 }}>
            <Text style={{ color: colors.mutedForeground, flexShrink: 1 }} numberOfLines={1}>
              @{user.username}
              {user.isFounder ? ' · Founder' : ''}
            </Text>
            {data?.pro && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: colors.foreground,
                  paddingVertical: 3,
                  paddingHorizontal: 7,
                  borderRadius: 6,
                }}
              >
                <Feather
                  name='activity'
                  color={data.cover?.accent || colors.background}
                  size={13}
                />
                <Text style={{ fontWeight: '800', fontSize: 10, color: colors.background }}>
                  PRO
                </Text>
              </View>
            )}
          </View>
          {!!data?.title && (
            <Text style={{ marginTop: 5, color: colors.foreground }}>{data.title}</Text>
          )}
        </View>
      </View>
    </View>
  );
});
const AVATAR = 76;
const CAMERA = 26;

const styles = StyleSheet.create({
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
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  name: { fontFamily: fonts.displayHeavy, letterSpacing: -0.8, flexShrink: 1 },
});
