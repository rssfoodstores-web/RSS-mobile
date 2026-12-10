import { Pressable, ScrollView, Text, TextInput } from './themedNative';
import { StyleSheet, type TextInputProps } from 'react-native';
import type { ComponentRef, PropsWithChildren, Ref } from 'react';

export function Page({ children, scrollRef }: PropsWithChildren<{ scrollRef?: Ref<ComponentRef<typeof ScrollView>> }>) {
  return <ScrollView ref={scrollRef} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">{children}</ScrollView>;
}

export function Field(props: TextInputProps) {
  return <TextInput placeholderTextColor="#665d70" {...props} style={styles.field} />;
}

export function Button({ title, action, disabled, secondary, selected }: {
  title: string; action: () => void; disabled?: boolean; secondary?: boolean; selected?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={selected === undefined ? undefined : { selected }} disabled={disabled} onPress={action}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && styles.dim]}>
      <Text style={secondary ? styles.secondaryText : styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 40 },
  heading: { fontSize: 28, fontWeight: '800', color: '#1a1a1a' },
  label: { fontSize: 17, fontWeight: '700', color: '#1a1a1a' },
  link: { color: '#8a3b05', fontSize: 14, fontWeight: '700' },
  body: { fontSize: 15, color: '#423c4f' },
  error: { color: '#a62520', fontSize: 15 },
  card: { padding: 16, borderRadius: 16, backgroundColor: 'white', gap: 10, borderWidth: 1, borderColor: '#ebdecd' },
  field: { backgroundColor: 'white', borderColor: '#cbbdaa', borderWidth: 1, borderRadius: 12, padding: 14, color: '#1a1a1a' },
  button: { backgroundColor: '#f58220', minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', padding: 10 },
  buttonText: { color: '#24150a', fontWeight: '700', fontSize: 15 },
  google: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderWidth: 1, borderColor: '#dadce0', borderRadius: 24, backgroundColor: 'white' },
  secondary: { backgroundColor: '#fff1e2' },
  secondaryText: { color: '#1a1a1a', fontWeight: '700', fontSize: 15 },
  dim: { opacity: 0.5 },
  image: { width: '100%', height: 170, borderRadius: 10, backgroundColor: '#fff3e3' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
