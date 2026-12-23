import { cssInterop } from 'nativewind';
import { Animated, Platform } from 'react-native';

// On a phone an Animated.View's className reaches the View inside it, which NativeWind styles. The web's
// Animated.View drops it, so what a class places stayed where it fell: the arrow behind each message
// (SwipeToReply) took 32 points of the chat between one and the next. Registered, the web styles it too.
if (Platform.OS === 'web') cssInterop(Animated.View, { className: 'style' });
