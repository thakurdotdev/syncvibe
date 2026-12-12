import QRScannerScreen from '@/app/qr-scanner';
import { CreateOrJoinModal } from '@/components/music/group/CreateOrJoinModal';
import { GlobalSoundAnimation } from '@/components/music/group/GlobalSoundAnimation';
import { InviteNotification } from '@/components/music/group/InviteNotification';
import { QRCodeModal } from '@/components/music/group/QRCodeModal';
import { QueueSheet } from '@/components/music/group/QueueSheet';
import { RoomScreen } from '@/components/music/room/RoomScreen';
import { RoomsWelcome } from '@/components/music/room/RoomsWelcome';
import { useMyRooms } from '@/components/music/room/useMyRooms';
import { TabHeaderSlot } from '@/components/shell/TabHeaderHost';
import { useTopBarScroll } from '@/components/ui/AppHeader';
import { ConfirmSheet } from '@/components/ui/ConfirmSheet';
import { TabLoading } from '@/components/ui/TabLoading';
import { TabSafeAreaView } from '@/components/ui/TabSafeAreaView';
import { startRoomFromMusic } from '@/lib/roomSeed';
import { useGroupMusic } from '@/context/GroupMusicContext';
import { useChat } from '@/context/SocketContext';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { useGroupInviteStore } from '@/stores/groupMusic/groupInviteStore';
import { useGroupSessionStore } from '@/stores/groupMusic/groupSessionStore';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, Text, View } from 'react-native';

function Reconnecting() {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
      <Text style={[styles.centerText, { color: colors.mutedForeground }]}>
        Reconnecting to your room…
      </Text>
    </View>
  );
}

/** Rooms tab: welcome, reconnecting, or the live room, plus the sheets rooms use. */
export default function RoomsTab() {
  const { createGroup, joinGroup, leaveGroup, openSavedRoom } = useGroupMusic();
  const { user } = useUser();

  const currentGroup = useGroupSessionStore((s) => s.currentGroup);
  const isRejoining = useGroupSessionStore((s) => s.isRejoining);
  const isGroupModalOpen = useGroupSessionStore((s) => s.isGroupModalOpen);
  const groupModalName = useGroupSessionStore((s) => s.groupModalName);
  const isQueueOpen = useGroupSessionStore((s) => s.isQueueOpen);
  const { socket } = useChat();
  const myRooms = useMyRooms(socket, currentGroup?.id);
  const topBar = useTopBarScroll();

  const [showQr, setShowQr] = useState(false);
  const [modalTab, setModalTab] = useState<'create' | 'join'>('create');

  const openModal = useCallback((tab: 'create' | 'join') => {
    setModalTab(tab);
    useGroupSessionStore.setState({ isGroupModalOpen: true, groupModalName: null });
  }, []);
  const [scanning, setScanning] = useState(false);

  const openInvite = useGroupInviteStore((s) => s.requestInviteFocus);
  const openQr = useCallback(() => setShowQr(true), []);

  const shareCode = useCallback(() => {
    if (!currentGroup?.id) return;
    Share.share({
      message: `Join my room "${currentGroup.name}" on SyncVibe. Room code: ${currentGroup.id}`,
    }).catch(() => {});
  }, [currentGroup]);

  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const confirmLeave = useCallback(() => setConfirmingLeave(true), []);
  // The room ended (or you were removed) while the question was open: nothing left to leave.
  if (confirmingLeave && !currentGroup) setConfirmingLeave(false);

  // Signed out only for a moment: the auth gate sends you to sign in.
  if (!user) return <TabLoading title='Rooms' />;

  if (scanning) {
    return (
      <>
        <TabHeaderSlot hidden />
        <QRScannerScreen
          onScanComplete={(code) => {
            joinGroup(code);
            setScanning(false);
          }}
          onClose={() => {
            setScanning(false);
            useGroupSessionStore.setState({ isGroupModalOpen: false });
          }}
        />
      </>
    );
  }

  return (
    <View style={styles.root}>
      <TabSafeAreaView edges={['top']} style={styles.root}>
        <TabHeaderSlot
          hidden={Boolean(currentGroup)}
          title='Rooms'
          scrollY={topBar.scrollY}
          onTitlePress={topBar.scrollToTop}
        />
        <InviteNotification />

        {currentGroup ? (
          <RoomScreen
            onInvite={openInvite}
            onShowQr={openQr}
            onShare={shareCode}
            onLeave={confirmLeave}
          />
        ) : isRejoining ? (
          <Reconnecting />
        ) : (
          <RoomsWelcome
            scroll={topBar}
            myRooms={myRooms.rooms}
            onJoinRoom={joinGroup}
            onAskRoom={myRooms.ask}
            onDismissRoom={myRooms.dismiss}
            onStart={() => openModal('create')}
            onStartFromMusic={() => startRoomFromMusic(user?.name)}
            onJoin={() => openModal('join')}
            onScan={() => setScanning(true)}
            onOpenSavedRoom={openSavedRoom}
          />
        )}

        {isGroupModalOpen && (
          <CreateOrJoinModal
            isOpen
            initialTab={groupModalName !== null ? 'create' : modalTab}
            initialName={groupModalName ?? ''}
            onClose={() =>
              useGroupSessionStore.setState({ isGroupModalOpen: false, groupModalName: null })
            }
            onCreateGroup={createGroup}
            onJoinGroup={joinGroup}
            onScanQRCode={() => setScanning(true)}
          />
        )}

        {/* Other screens can still open the full-screen queue (e.g. "add to room"). */}
        {isQueueOpen && <QueueSheet />}

        {currentGroup?.qrCode && (
          <QRCodeModal
            isOpen={showQr}
            onClose={() => setShowQr(false)}
            qrCode={currentGroup.qrCode}
          />
        )}

        <GlobalSoundAnimation currentUserId={user?.userid} />

        <ConfirmSheet
          isVisible={confirmingLeave}
          onClose={() => setConfirmingLeave(false)}
          onConfirm={leaveGroup}
          icon='log-out'
          destructive
          title='Leave room?'
          description={`You'll stop listening along in ${currentGroup?.name || 'this room'}.`}
          confirmLabel='Leave'
          cancelLabel='Stay'
        />
      </TabSafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  centerText: { fontSize: 14 },
});
