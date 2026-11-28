import { useState } from 'react';
import { StyleSheet, Text, View, ActivityIndicator } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import Animated, { FadeIn } from 'react-native-reanimated';
import { EASE_OUT } from '@/lib/motion';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Camera, ImageIcon, Check } from '@/components/ui/icons';
import { useUser } from '@/context/UserContext';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import useApi from '@/utils/hooks/useApi';
import { Button } from '@/components/ui/button';
import { getOptimizedImageUrl, uploadToCloudinary } from '@/utils/Cloudinary';
import { StackHeader } from '@/components/ui/AppHeader';

const CONTENT_ENTER = FadeIn.duration(200).easing(EASE_OUT);

export default function UpdateProfilePictureScreen() {
  const { user, setUser } = useUser();
  const { colors } = useTheme();
  const { toast } = useToast();
  const api = useApi();

  const [selectedUri, setSelectedUri] = useState<string | null>(null);
  const [fileDetails, setFileDetails] = useState<{ name: string; type: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handlePickImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        toast('Allow photo access to pick a profile picture.', { type: 'error' });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        setSelectedUri(asset.uri);
        setFileDetails({
          name: asset.fileName || 'profile.jpg',
          type: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (error) {
      console.error(error);
      toast("Couldn't open your photos. Try again.", { type: 'error' });
    }
  };

  const handleTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        toast('Allow camera access to take a profile picture.', { type: 'error' });
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        setSelectedUri(asset.uri);
        setFileDetails({
          name: asset.fileName || 'camera.jpg',
          type: asset.mimeType || 'image/jpeg',
        });
      }
    } catch (error) {
      console.error(error);
      toast("Couldn't open the camera. Try again.", { type: 'error' });
    }
  };

  const handleSave = async () => {
    if (!selectedUri || !fileDetails) return;

    setIsUploading(true);

    try {
      const secureUrl = await uploadToCloudinary(
        api,
        selectedUri,
        fileDetails.name,
        fileDetails.type,
        'profile'
      );

      const response = await api.post('/api/update-profilepic', {
        profilepic: secureUrl,
      });

      if (response.status === 200) {
        setUser((prev) => (prev ? { ...prev, profilepic: response.data.profilepic } : null));
        toast('Profile picture updated', { type: 'success' });
        router.back();
      }
    } catch (error: any) {
      console.error(error);
      const message = error.response?.data?.message || "Couldn't update your photo. Try again.";
      toast(message, { type: 'error' });
    } finally {
      setIsUploading(false);
    }
  };

  const imageSourceUri = selectedUri || getOptimizedImageUrl(user?.profilepic);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StackHeader title='Profile picture' />
      <View style={styles.container}>
        <Animated.View entering={CONTENT_ENTER} style={styles.content}>
          <View style={styles.imageContainer}>
            {imageSourceUri ? (
              <CachedImage
                source={{ uri: imageSourceUri }}
                style={[styles.avatar, { borderColor: colors.border }]}
              />
            ) : (
              <View
                style={[
                  styles.avatarFallback,
                  { backgroundColor: colors.secondary, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.avatarFallbackText, { color: colors.mutedForeground }]}>
                  {user?.name?.charAt(0).toUpperCase() || 'U'}
                </Text>
              </View>
            )}

            {isUploading && (
              <View style={styles.loaderOverlay}>
                <ActivityIndicator size='large' color={colors.primary} />
              </View>
            )}
          </View>

          <Text style={[styles.title, { color: colors.foreground }]}>Your photo</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Pick one from your gallery or take a new one. Friends see it in chats and rooms.
          </Text>

          <View style={styles.pickerButtons}>
            <Button
              variant='outline'
              style={styles.pickerButton}
              onPress={handlePickImage}
              disabled={isUploading}
              icon={<ImageIcon size={18} color={colors.primary} />}
            >
              Gallery
            </Button>

            <Button
              variant='outline'
              style={styles.pickerButton}
              onPress={handleTakePhoto}
              disabled={isUploading}
              icon={<Camera size={18} color={colors.primary} />}
            >
              Camera
            </Button>
          </View>

          <View style={styles.actionContainer}>
            <Button
              variant='default'
              style={styles.saveButton}
              onPress={handleSave}
              disabled={!selectedUri || isUploading}
              isLoading={isUploading}
              icon={<Check size={18} color={colors.primaryForeground} />}
            >
              Save photo
            </Button>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  content: {
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
  },
  imageContainer: {
    position: 'relative',
    marginBottom: 28,
  },
  avatar: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 4,
  },
  avatarFallback: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    fontSize: 72,
    fontWeight: '700',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 32,
    paddingHorizontal: 16,
  },
  pickerButtons: {
    flexDirection: 'row',
    gap: 16,
    width: '100%',
    marginBottom: 32,
  },
  pickerButton: {
    flex: 1,
    borderRadius: 14,
    height: 48,
  },
  actionContainer: {
    width: '100%',
  },
  saveButton: {
    width: '100%',
    borderRadius: 14,
    height: 52,
  },
});
