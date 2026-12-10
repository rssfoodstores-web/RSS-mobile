import { forwardRef, type ComponentRef } from 'react';
import {
  Pressable as NativePressable, ScrollView as NativeScrollView, StyleSheet, Text as NativeText,
  TextInput as NativeTextInput, View as NativeView,
  type PressableProps, type ScrollViewProps, type StyleProp, type TextInputProps, type TextProps, type ViewProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView as NativeSafeAreaView, type SafeAreaViewProps } from 'react-native-safe-area-context';
import { useAppTheme } from './appTheme';

const namedColors: Record<string, string> = { white: '#ffffff', black: '#000000' };
const brandButtonText = '#24150a';

function darkColor(value: unknown, property: string) {
  if (typeof value !== 'string') return value;
  const hex = (namedColors[value] ?? value).toLowerCase();
  if (hex === brandButtonText || !/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(hex)) return value;
  const rgb = (hex.length === 4 ? hex.slice(1).split('').map((digit) => digit.repeat(2)).join('') : hex.slice(1))
    .match(/../g)!.map((part) => Number.parseInt(part, 16));
  const [red, green, blue] = rgb;
  const brightness = red * .299 + green * .587 + blue * .114;
  const spread = Math.max(...rgb) - Math.min(...rgb);
  if (property === 'color') {
    if (hex === '#1a1a1a' || brightness < 85 && spread < 32) return '#f5edf7';
    if (brightness < 135 && red > green * 2 && blue > 20 && red > blue * 2) return '#ffaaa4';
    if (brightness < 110 && red > green + 27) return '#ffb778';
    if (brightness < 110 && green > red + 16) return '#9be4b6';
    return brightness < 150 ? '#cbbbd0' : value;
  }
  if (property.startsWith('border')) return brightness > 150 ? '#493e50' : value;
  if (brightness > 234 && spread < 16) return '#211c26';
  if (brightness > 186) return red > green + 15 ? '#3b2826' : '#302638';
  return value;
}

function darkStyle<T extends ViewStyle>(style: StyleProp<T>): StyleProp<T> {
  const flat = StyleSheet.flatten(style);
  if (!flat) return style;
  const patch: Record<string, unknown> = {};
  for (const [property, value] of Object.entries(flat)) {
    if (property === 'color' || property === 'backgroundColor' || /^border.*Color$/.test(property)) {
      const color = darkColor(value, property);
      if (color !== value) patch[property] = color;
    }
  }
  return [style, patch as T];
}


export const Text = forwardRef<ComponentRef<typeof NativeText>, TextProps>(function ThemedText({ style, ...props }, ref) {
  const { mode, colors } = useAppTheme();
  return <NativeText {...props} ref={ref} style={mode === 'dark' ? [{ color: colors.text }, darkStyle(style)] : style} />;
});

export const View = forwardRef<ComponentRef<typeof NativeView>, ViewProps>(function ThemedView({ style, ...props }, ref) {
  const { mode } = useAppTheme();
  return <NativeView {...props} ref={ref} style={mode === 'dark' ? darkStyle(style) : style} />;
});

export const SafeAreaView = forwardRef<ComponentRef<typeof NativeSafeAreaView>, SafeAreaViewProps>(function ThemedSafeAreaView({ style, ...props }, ref) {
  const { mode } = useAppTheme();
  return <NativeSafeAreaView {...props} ref={ref} style={mode === 'dark' ? darkStyle(style) : style} />;
});

export const ScrollView = forwardRef<ComponentRef<typeof NativeScrollView>, ScrollViewProps>(function ThemedScrollView({ style, contentContainerStyle, ...props }, ref) {
  const { mode } = useAppTheme();
  return <NativeScrollView {...props} ref={ref} style={mode === 'dark' ? darkStyle(style) : style}
    contentContainerStyle={mode === 'dark' ? darkStyle(contentContainerStyle) : contentContainerStyle} />;
});

export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, TextInputProps>(function ThemedTextInput({ style, placeholderTextColor, ...props }, ref) {
  const { mode, colors } = useAppTheme();
  return <NativeTextInput {...props} ref={ref} style={mode === 'dark' ? [{ color: colors.text }, darkStyle(style)] : style}
    keyboardAppearance={mode} placeholderTextColor={mode === 'dark' ? colors.muted : placeholderTextColor} />;
});

export const Pressable = forwardRef<ComponentRef<typeof NativePressable>, PressableProps>(function ThemedPressable({ style, ...props }, ref) {
  const { mode } = useAppTheme();
  const themedStyle = mode !== 'dark' ? style
    : typeof style === 'function' ? (state: Parameters<typeof style>[0]) => darkStyle<ViewStyle>(style(state)) : darkStyle(style);
  return <NativePressable {...props} ref={ref} style={themedStyle} />;
});
