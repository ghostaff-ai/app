// The app's first file. A silent push wakes a closed app with no screen, so what it runs is set up here, as the
// code loads, and not in a component (pushClient.ts, clearReadPushes). Its name is the web build's (finish-web-build.mjs).
import 'expo-router/entry';
import { clearReadPushes } from './lib/push/pushClient';

clearReadPushes();
