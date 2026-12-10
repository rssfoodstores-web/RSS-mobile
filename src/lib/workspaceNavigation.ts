import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler } from 'react-native';

export const workspaceNames = {
  rider: 'Rider',
  merchant: 'Merchant',
  agent: 'Agent',
} as const;

export type WorkspaceRole = keyof typeof workspaceNames;

export function workspaceRole(value: unknown): WorkspaceRole | undefined {
  return typeof value === 'string' && Object.hasOwn(workspaceNames, value)
    ? value as WorkspaceRole
    : undefined;
}

export function workspaceRoute(role?: WorkspaceRole) {
  return role ? { pathname: '/role-dashboard' as const, params: { role } } : '/account' as const;
}

export function useWorkspaceBack(onBack: () => void, enabled = true) {
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [enabled, onBack]));
}

export function useWorkspaceSections<Section extends string>(initial: Section) {
  const [history, setHistory] = useState<Section[]>([initial]);
  const section = history[history.length - 1];
  function open(next: Section) {
    setHistory((previous) => {
      if (previous[previous.length - 1] === next) return previous;
      return next === initial ? [initial] : [...previous, next];
    });
  }
  function back() {
    setHistory((previous) => previous.length > 1 ? previous.slice(0, -1) : previous);
  }
  return { section, open, back, previous: history[history.length - 2] };
}
