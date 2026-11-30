import { DECK_CLEARANCE } from '@/components/music/UnifiedBottomDeck';
import { HeaderOrb, StackHeader } from '@/components/ui/AppHeader';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/context/ThemeContext';
import { CONTENT_IN } from '@/lib/motion';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

/**
 * Scans a room's QR code. Shown in place of the Rooms tab (not pushed), so it brings its own
 * header; the bottom bar stays over the lower part of the camera, and the frame sits above it.
 */
const QRScannerScreen = ({
  onScanComplete,
  onClose,
}: {
  onScanComplete: (data: string) => void;
  onClose: () => void;
}) => {
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [scannedData, setScannedData] = useState<string | null>(null);
  // The camera reports the same code many times a second; the first one wins.
  const scannedRef = useRef(false);
  const asked = useRef(false);

  // You tapped Scan to get here, so ask straight away rather than behind another button.
  useEffect(() => {
    if (!permission || permission.granted || asked.current || !permission.canAskAgain) return;
    asked.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  const handleBarCodeScanned = ({ data }: { data: string }) => {
    if (scannedRef.current) return;
    scannedRef.current = true;
    setTorch(false);
    setScannedData(data);
  };

  const resetScanner = () => {
    scannedRef.current = false;
    setScannedData(null);
  };

  const header = (
    <StackHeader
      title={scannedData ? 'Room code found' : 'Scan a room code'}
      onBack={onClose}
      right={
        permission?.granted && !scannedData ? (
          <HeaderOrb
            icon={torch ? 'flash' : 'flash-outline'}
            label={torch ? 'Turn off the flashlight' : 'Turn on the flashlight'}
            onPress={() => setTorch((on) => !on)}
          />
        ) : undefined
      }
    />
  );

  if (!permission) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {header}
        <ActivityIndicator style={styles.loading} color={colors.mutedForeground} />
      </View>
    );
  }

  if (!permission.granted) {
    const blocked = !permission.canAskAgain;
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {header}
        <Animated.View entering={CONTENT_IN} style={styles.message}>
          <Ionicons name='camera-outline' size={40} color={colors.mutedForeground} />
          <Text style={[styles.title, { color: colors.foreground }]}>Camera needed</Text>
          <Text style={[styles.text, { color: colors.mutedForeground }]}>
            {blocked
              ? 'Camera access is off for SyncVibe. Turn it on in Settings to scan a room code.'
              : 'SyncVibe uses the camera only to read the code, and only while this is open.'}
          </Text>
          <View style={styles.actions}>
            <Button
              size='lg'
              onPress={blocked ? () => void Linking.openSettings() : () => void requestPermission()}
            >
              {blocked ? 'Open Settings' : 'Allow camera'}
            </Button>
            <Button size='lg' variant='ghost' onPress={onClose}>
              Not now
            </Button>
          </View>
        </Animated.View>
      </View>
    );
  }

  if (scannedData) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {header}
        <Animated.View entering={CONTENT_IN} style={styles.message}>
          <Ionicons name='checkmark-circle' size={56} color={colors.foreground} />
          <Text style={[styles.title, { color: colors.foreground }]}>Ready to join</Text>
          <Text style={[styles.text, { color: colors.mutedForeground }]}>
            Join the room to listen along with everyone in it.
          </Text>
          <View style={styles.actions}>
            <Button
              size='lg'
              onPress={() => {
                onScanComplete(scannedData);
                onClose();
              }}
            >
              Join room
            </Button>
            <Button size='lg' variant='ghost' onPress={resetScanner}>
              Scan again
            </Button>
          </View>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {header}
      <View style={styles.cameraWrap}>
        <CameraView
          style={StyleSheet.absoluteFill}
          onBarcodeScanned={handleBarCodeScanned}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          enableTorch={torch}
          facing='back'
        />
        {/* The frame is centred in the part of the camera the bottom bar leaves clear. */}
        <View style={[styles.overlay, { paddingBottom: DECK_CLEARANCE }]} pointerEvents='none'>
          <View style={styles.frame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
          <Text style={styles.hint}>Point at the QR code on the host&apos;s screen</Text>
        </View>
      </View>
    </View>
  );
};

const FRAME = 240;
const CORNER = 34;

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { marginTop: 48 },
  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingBottom: 48,
    gap: 10,
  },
  title: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, marginTop: 6 },
  text: { fontSize: 14.5, lineHeight: 20, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 22 },
  cameraWrap: {
    flex: 1,
    marginTop: 8,
    marginHorizontal: 12,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  frame: { width: FRAME, height: FRAME },
  // On the camera image, so white whatever the theme.
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#fff' },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 18,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 18,
  },
  hint: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
});

export default QRScannerScreen;
