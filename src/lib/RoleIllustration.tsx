import { View } from './themedNative';
import { useEffect } from 'react';
import { AccessibilityInfo, Animated, Easing, useAnimatedValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { ApplicationRole } from './roleApplications';

export function RoleIllustration({ role }: { role: ApplicationRole }) {
  const motion = useAnimatedValue(0);
  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(motion, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(motion, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]), { iterations: 2 });
    function update(reduceMotion: boolean) {
      if (reduceMotion) {
        animation.stop();
        motion.setValue(0);
      } else animation.start();
    }
    let mounted = true;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => { if (mounted) update(reduced); }).catch(() => {});
    return () => { mounted = false; listener.remove(); animation.stop(); };
  }, [motion]);
  const slide = motion.interpolate({ inputRange: [0, 1], outputRange: role === 'rider' ? [-3, 4] : [0, 0] });
  const lift = motion.interpolate({ inputRange: [0, 1], outputRange: [0, role === 'rider' ? -2 : -4] });

  return <View accessible={false} importantForAccessibility="no-hide-descendants"
    style={{ backgroundColor: '#fff1e2', borderRadius: 14, width: 72, height: 56, alignItems: 'center', justifyContent: 'center' }}>
    <Animated.View style={{ transform: [{ translateX: slide }, { translateY: lift }] }}>
      <Svg width={58} height={46} viewBox="0 0 64 50" fill="none">
        {role === 'rider' ? <>
          <Circle cx={16} cy={38} r={8} fill="#fff" stroke="#34221b" strokeWidth={2.4} />
          <Circle cx={49} cy={38} r={8} fill="#fff" stroke="#34221b" strokeWidth={2.4} />
          <Path d="M16 38l13-15 8 15H16l10-1m11 1 7-18h6" stroke="#34221b" strokeWidth={2.4} strokeLinecap="round" />
          <Rect x={7} y={16} width={14} height={11} rx={2} fill="#f58220" stroke="#a53b05" />
          <Path d="M31 17l-7 10 9 4-3 6M31 17l7 6 8-3" stroke="#a53b05" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={35} cy={10} r={5.4} fill="#f58220" />
          <Path d="M34 10h7M5 31H1" stroke="#a53b05" strokeWidth={2} strokeLinecap="round" />
        </> : role === 'merchant' ? <>
          <Path d="M14 22h36v20H14z" fill="#fff" stroke="#34221b" strokeWidth={2.4} />
          <Path d="M12 22l5-12h30l5 12z" fill="#f58220" stroke="#a53b05" strokeWidth={2.4} strokeLinejoin="round" />
          <Path d="M25 11l-2 10m16-10 2 10M24 42V30h10v12m6-12h5" stroke="#34221b" strokeWidth={2.4} strokeLinecap="round" />
        </> : <>
          <Circle cx={21} cy={15} r={6} fill="#f58220" />
          <Circle cx={44} cy={15} r={6} fill="#f58220" />
          <Path d="M10 36v-4a11 11 0 0 1 17-9m27 13v-4a11 11 0 0 0-17-9" stroke="#34221b" strokeWidth={2.4} strokeLinecap="round" />
          <Rect x={23} y={26} width={18} height={15} rx={3} fill="#fff" stroke="#a53b05" strokeWidth={2.4} />
          <Path d="M29 26v5h6v-5" stroke="#a53b05" strokeWidth={2} />
        </>}
      </Svg>
    </Animated.View>
  </View>;
}
