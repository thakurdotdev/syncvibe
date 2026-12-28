const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = function withShareTargets(config) {
  withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    activity['meta-data'] = [
      ...(activity['meta-data'] ?? []).filter(
        (entry) => entry.$['android:name'] !== 'android.app.shortcuts'
      ),
      { $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/chat_shortcuts' } },
    ];
    return mod;
  });
  // Each build variant generates MainActivity in a different package.
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const dir = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, 'chat_shortcuts.xml'),
        `<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <share-target android:targetClass="${mod.android.package}.MainActivity">
    <data android:mimeType="*/*" />
    <category android:name="syncvibe.category.CHAT" />
  </share-target>
</shortcuts>
`
      );
      return mod;
    },
  ]);
};
