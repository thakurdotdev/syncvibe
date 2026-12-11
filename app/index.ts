// Android can deliver notification actions and playback events before the UI mounts.
import { registerNotificationActionTask } from './lib/notificationActions';
import './service';
import 'expo-router/entry';

void registerNotificationActionTask();
