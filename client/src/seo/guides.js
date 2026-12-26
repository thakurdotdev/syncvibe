export const GUIDES = [
  {
    path: '/listen-to-music-together',
    label: 'Your first room',
    title: 'Listen to music together online',
    keywords: 'listen to music together online, free music room, synced playback',
    description:
      'Start a free SyncVibe room for two. Pick a song, share the room code and listen in sync from separate browsers or Android phones.',
    heading: 'From a song to a room',
    steps: [
      [
        'Choose the first track',
        'Sign in and open Rooms to create a room. Already listening to something you love? Turn the current song into a room instead.',
      ],
      [
        'Share the code',
        'Send your friend the room code. If you’re sitting together, show them the QR code to scan. They can join from their browser without installing the app.',
      ],
      [
        'Press play once',
        'Wait for your friend to join, then start the song. The room keeps both players in sync, so your friend doesn’t need to count down or press play too.',
      ],
    ],
    question: 'What can we do on the free plan?',
    answer:
      'Two people can listen together, react to songs and keep up to three tracks in the room queue. When a track leaves the queue, there’s space for another pick.',
  },
  {
    path: '/listen-to-music-with-friends',
    label: 'Group listening',
    title: 'Listen to music with friends',
    keywords: 'listen to music with friends, group listening, shared music queue',
    description:
      'Build a shared queue with friends. Choose who controls playback, appoint a co-host and let listeners vote to skip a song.',
    heading: 'Hosting a group session',
    steps: [
      [
        'Choose who hosts',
        'Room limits follow the person who creates the room. For a group of three to ten, have a friend with Pro start the room. Everyone else can join on Free.',
      ],
      [
        'Set the controls',
        'Let everyone control playback for an open session. For a party, switch to host-only controls and make a friend a co-host so they can take over while you’re away.',
      ],
      [
        'Take requests',
        'Use room chat to collect song ideas in a Pro room. Add the picks to the queue in turn. Anyone can vote to skip the current song, even when playback is host-only.',
      ],
    ],
    question: 'Does a skip vote carry over?',
    answer:
      'No. Each vote belongs to the current song. When the next track starts, everyone gets a fresh vote.',
  },
  {
    path: '/sync-music-across-devices',
    label: 'Device sync',
    title: 'Sync music across devices',
    keywords: 'sync music across devices, Android and web playback, Play here',
    description:
      'Use a SyncVibe room to listen with someone on another device. To move your own music from a laptop to your phone, use Play here.',
    heading: 'Which device should play?',
    steps: [
      [
        'Two people, two players',
        'Sign in with separate accounts and join the same room. Each device plays its own audio and follows the room’s position. Adjust the volume locally on each device.',
      ],
      [
        'One person, a new device',
        'Sign in to the same account on your phone and laptop. Open the device picker on the device you want to hear and select Play here to move playback.',
      ],
      [
        'After a connection drops',
        'Check that you’re still in the same room and that your device is online. Give the player a moment to catch up before moving the progress bar, since seeking can change playback for everyone.',
      ],
    ],
    question: 'How does SyncVibe correct a delay?',
    answer:
      'Each player checks its position against the room clock. It adjusts playback speed slightly for small differences and jumps to the right point for larger gaps.',
  },
  {
    path: '/long-distance-music-listening',
    label: 'Long-distance listening',
    title: 'Listen together from miles apart',
    keywords: 'long-distance music listening, remote listening session, music with friends online',
    description:
      'Plan a long-distance listening session for two. Share a room code, trade song picks and hear the same part of the song from different places.',
    heading: 'A three-song listening date',
    steps: [
      [
        'Pick an opener',
        'Choose a song tied to a memory you share. Create a room and send the code in a direct message so your friend can join when they’re ready.',
      ],
      [
        'Trade discoveries',
        'Take turns choosing a song the other person hasn’t heard. With the opener and one pick each, the whole session fits in a free room’s three-song queue.',
      ],
      [
        'Listen for a moment',
        'Give your friend a cue, like “listen for the harmony after the second chorus.” React when it lands. If one of you needs a break, pause the room so you can resume together.',
      ],
    ],
    question: 'What if my friend joins halfway through?',
    answer:
      'They join at the room’s current position. If you want to hear the opening together, the host can move the song back to the start.',
  },
  {
    path: '/android-music-app',
    label: 'Android playback',
    title: 'Use SyncVibe on Android',
    keywords: 'SyncVibe Android music app, background playback, Android APK',
    description:
      'Listen with the screen off, control music from notifications and join friends on the web with the SyncVibe Android music app.',
    heading: 'From download to playback',
    steps: [
      [
        'Get the signed APK',
        'Open the Android download page on a phone running Android 8.0 or later. Download the latest APK and open it. If Android asks, allow installation from that browser.',
      ],
      [
        'Join from your phone',
        'Sign in and enter a friend’s room code, or start your own room. Friends on a laptop or iPhone can join in a browser.',
      ],
      [
        'Lock the screen',
        'Start a track and turn off the display. Music keeps playing in the background. Use the playback notification to pause or skip when you have control of the room.',
      ],
    ],
    question: 'Where can I check a release?',
    answer:
      'The release history lists previous builds, release notes and SHA-256 checksums. Use the download page for the latest APK.',
  },
];
