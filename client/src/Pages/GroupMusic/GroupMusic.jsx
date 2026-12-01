import { useSocket } from '@/Context/ChatContext';
import { useProfile } from '@/Context/Context';
import { useGroupMusic } from '@/Context/GroupMusicContext';
import { AnimatePresence, motion } from 'framer-motion';
import { memo, useCallback, useState } from 'react';
import { openStartRoom } from '@/lib/roomSeed';
import { useGroupSessionStore } from '@/stores/groupMusic/sessionStore';
import '../Music/music.css';
import GlobalSoundAnimation from './GlobalSoundAnimation';
import GroupModal from './GroupModal';
import { useMyRooms } from './hooks/useMyRooms';
import { useRoomUi } from './hooks/useRoomUi';
import ArtworkBackdrop from './player/ArtworkBackdrop';
import QRCodeDialog from './QRCodeDialog';
import QRScanner from './QRScanner';
import ReconnectingView from './room/ReconnectingView';
import RoomView from './room/RoomView';
import { getSongImage } from './utils/song';
import WelcomeView from './WelcomeView';
import { VIEW } from '@/lib/motion';

const VIEW_TRANSITION = VIEW;

/**
 * /rooms — fills the layout's content area exactly (no page scroll).
 * Shows the welcome screen, a reconnecting state, or the active room.
 */
const GroupMusic = () => {
  const { user } = useProfile();
  const {
    currentGroup,
    currentSong,
    isRejoining,
    isGroupModalOpen,
    setIsGroupModalOpen,
    createGroup,
    joinGroup,
    openSavedRoom,
  } = useGroupMusic();

  const { socket } = useSocket();
  const myRooms = useMyRooms(socket, currentGroup?.id);

  const [isQrCodeOpen, setIsQrCodeOpen] = useState(false);
  const [modalDefaultTab, setModalDefaultTab] = useState('join');
  // Set when the form opens from your music (lib/roomSeed.js): the name it starts with.
  const groupModalName = useGroupSessionStore((s) => s.groupModalName);

  const openGroupModal = useCallback(
    (tab = 'join') => {
      setModalDefaultTab(tab);
      useGroupSessionStore.setState({ groupModalName: null });
      setIsGroupModalOpen(true);
    },
    [setIsGroupModalOpen]
  );
  const openStartFromMusic = useCallback(() => openStartRoom(user?.name), [user?.name]);
  const closeGroupModal = useCallback(
    () => useGroupSessionStore.setState({ isGroupModalOpen: false, groupModalName: null }),
    []
  );
  const openInvite = useRoomUi((s) => s.requestInviteFocus);
  const openQrCode = useCallback(() => setIsQrCodeOpen(true), []);
  const closeQrCode = useCallback(() => setIsQrCodeOpen(false), []);
  const [isScanning, setIsScanning] = useState(false);
  const openScanner = useCallback(() => setIsScanning(true), []);
  const closeScanner = useCallback(() => setIsScanning(false), []);

  const view = currentGroup ? 'room' : isRejoining ? 'reconnecting' : 'welcome';

  return (
    <div className='relative h-full overflow-hidden'>
      {currentGroup && (
        <ArtworkBackdrop imageUrl={getSongImage(currentSong, 'large')} intensity={0.18} />
      )}

      <div className='relative h-full p-2 md:p-3 lg:px-4 lg:pb-4 lg:pt-2'>
        <AnimatePresence mode='wait' initial={false}>
          <motion.div key={view} {...VIEW_TRANSITION} className='h-full'>
            {view === 'room' && <RoomView onInvite={openInvite} onShowQrCode={openQrCode} />}
            {view === 'reconnecting' && <ReconnectingView />}
            {view === 'welcome' && (
              <div className='h-full overflow-y-auto overscroll-contain'>
                <WelcomeView
                  onOpenModal={openGroupModal}
                  onStartFromMusic={openStartFromMusic}
                  onScan={openScanner}
                  myRooms={myRooms.rooms}
                  onJoinRoom={joinGroup}
                  onAskRoom={myRooms.ask}
                  onDismissRoom={myRooms.dismiss}
                  onOpenSavedRoom={openSavedRoom}
                />
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {isGroupModalOpen && (
        <GroupModal
          isOpen={isGroupModalOpen}
          onClose={closeGroupModal}
          onCreateGroup={createGroup}
          onJoinGroup={joinGroup}
          defaultTab={groupModalName !== null ? 'create' : modalDefaultTab}
          defaultName={groupModalName ?? ''}
        />
      )}

      {isQrCodeOpen && (
        <QRCodeDialog isOpen={isQrCodeOpen} onClose={closeQrCode} group={currentGroup} />
      )}

      {isScanning && <QRScanner isOpen onClose={closeScanner} onScan={joinGroup} />}

      <GlobalSoundAnimation currentUserId={user?.userid} />
    </div>
  );
};

export default memo(GroupMusic);
