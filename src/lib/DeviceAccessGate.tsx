import { Text, View } from './themedNative';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { Button, styles } from './ui';

const backgroundLimitMs = 30_000;

export function leaveLockedAccountPage() {
  if (router.canGoBack()) router.back();
  else router.replace('/account');
}

export function DeviceAccessGate({ label, children, autoPrompt = true, fullScreen = false, onCancel }: {
  label: string; children: ReactNode; autoPrompt?: boolean; fullScreen?: boolean; onCancel?: () => void;
}) {
  if (Platform.OS === 'web') return children;
  return <NativeAccessGate label={label} autoPrompt={autoPrompt} fullScreen={fullScreen} onCancel={onCancel}>{children}</NativeAccessGate>;
}

function NativeAccessGate({ label, children, autoPrompt, fullScreen, onCancel }: {
  label: string; children: ReactNode; autoPrompt: boolean; fullScreen: boolean; onCancel?: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [unlocked, setUnlocked] = useState(false);
  const [opened, setOpened] = useState(false);
  const [attempted, setAttempted] = useState(!autoPrompt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const pending = useRef(false);
  const backgroundSince = useRef<number | null>(null);
  const invalidate = useCallback(() => { generation.current++; }, []);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setForeground(AppState.currentState === 'active');
    return () => {
      invalidate();
      setFocused(false);
      setUnlocked(false);
      setAttempted(!autoPrompt);
      setError('');
    };
  }, [autoPrompt, invalidate]));

  useEffect(() => {
    const change = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        backgroundSince.current ??= performance.now();
        setForeground(false);
        return;
      }
      if (!pending.current && backgroundSince.current !== null && performance.now() - backgroundSince.current >= backgroundLimitMs) {
        invalidate();
        setUnlocked(false);
        setAttempted(!autoPrompt);
        setError('');
      }
      backgroundSince.current = null;
      setForeground(true);
    });
    return () => {
      invalidate();
      change.remove();
    };
  }, [autoPrompt, invalidate]);

  const unlock = useCallback(async () => {
    if (pending.current || !focused || AppState.currentState !== 'active') return;
    const attempt = generation.current;
    pending.current = true;
    setAttempted(true);
    setBusy(true);
    setError('');
    try {
      const auth = await import('expo-local-authentication');
      if (attempt !== generation.current || AppState.currentState !== 'active') return;
      const enrolled = await auth.getEnrolledLevelAsync();
      if (attempt !== generation.current || AppState.currentState !== 'active') return;
      if (enrolled === auth.SecurityLevel.NONE) {
        setError('Set up a screen lock in your phone settings, then try again.');
        return;
      }
      const result = await auth.authenticateAsync({
        promptMessage: 'Unlock ' + label,
        promptDescription: 'Verify it’s you to continue in RSS Foods.',
        cancelLabel: 'Cancel',
        fallbackLabel: 'Use passcode',
        disableDeviceFallback: false,
        biometricsSecurityLevel: 'strong',
      });
      if (attempt !== generation.current) return;
      if (result.success) {
        setOpened(true);
        setUnlocked(true);
      } else if (result.error === 'user_cancel') {
        onCancel?.();
      } else if (!['system_cancel', 'app_cancel', 'user_fallback'].includes(result.error)) {
        setError(result.error === 'passcode_not_set' || result.error === 'not_enrolled'
          ? 'Set up a screen lock in your phone settings, then try again.'
          : 'Your phone couldn’t verify you. Try unlocking again.');
      }
    } catch {
      if (attempt === generation.current) setError('Device authentication isn’t available right now. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [focused, label, onCancel]);

  useEffect(() => {
    if (!focused || !foreground || attempted || busy || unlocked) return;
    const timer = setTimeout(() => void unlock(), 150);
    return () => clearTimeout(timer);
  }, [focused, foreground, attempted, busy, unlocked, unlock]);

  const visible = focused && foreground && unlocked;
  return <View style={fullScreen && gate.fullScreen}>
    {opened ? <View style={visible ? (fullScreen ? gate.fullScreen : undefined) : gate.hidden}
      accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>{children}</View> : null}
    {!visible ? <View style={fullScreen ? gate.screenLock : undefined}>
      <View style={[styles.card, gate.card]}>
        <Ionicons name="lock-closed-outline" color="#853d0e" size={25} />
        <Text accessibilityRole="header" style={styles.label}>{label} is locked</Text>
        <Text style={styles.body}>Use your phone’s biometrics or screen lock to continue.</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Button title={busy ? 'Waiting for your phone…' : 'Unlock ' + label.toLowerCase()} disabled={busy || !foreground}
          action={() => void unlock()} />
      </View>
    </View> : null}
  </View>;
}

const gate = StyleSheet.create({
  fullScreen: { flex: 1, backgroundColor: 'white' },
  hidden: { display: 'none' },
  screenLock: { flex: 1, padding: 16, justifyContent: 'center' },
  card: { backgroundColor: '#fff7ef' },
});
