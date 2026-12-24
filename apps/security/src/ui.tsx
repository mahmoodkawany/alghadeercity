import { useRouter } from 'expo-router';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { status, useTheme } from './theme';
export const font = { r: 'IBMPlexSansArabic_400Regular', m: 'IBMPlexSansArabic_500Medium', b: 'IBMPlexSansArabic_700Bold' };
export function T({ children, size = 16, w = 'r', color, style, center, selectable, alert }: { children: ReactNode; size?: number; w?: keyof typeof font; color?: string; style?: StyleProp<TextStyle>; center?: boolean; selectable?: boolean; alert?: boolean }) {
  const { t } = useTheme();
  return <Text accessibilityRole={alert ? 'alert' : undefined} selectable={selectable} maxFontSizeMultiplier={1.5} style={[{ fontFamily: font[w], fontSize: size, lineHeight: size * 1.6, color: color ?? t.text, writingDirection: 'rtl', textAlign: center ? 'center' : Platform.OS === 'web' ? 'right' : 'left' }, style]}>{children}</Text>;
}
export function Button({ title, onPress, variant = 'gold', busy, disabled, icon: I, big }: { title: string; onPress: () => void; variant?: 'gold' | 'green' | 'red' | 'ghost'; busy?: boolean; disabled?: boolean; icon?: LucideIcon; big?: boolean }) {
  const { t } = useTheme(), off = disabled || busy, [bg, fg, bd] = variant === 'gold' ? [t.gold, t.onGold, t.gold] : variant === 'green' ? [status.green, '#fff', status.green] : variant === 'red' ? [status.red, '#fff', status.red] : [t.card, t.text, t.line];
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress} style={({ pressed }) => ({ minHeight: big ? 96 : 58, borderRadius: 16, backgroundColor: bg, borderWidth: 1.5, borderColor: bd, flexDirection: big ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, opacity: off ? 0.45 : pressed ? 0.8 : 1 })}>{busy ? <ActivityIndicator color={fg} /> : <>{I && <I size={big ? 34 : 21} color={fg} />}<T w="b" size={big ? 21 : 17} color={fg}>{title}</T></>}</Pressable>;
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) { const { t } = useTheme(); return <View style={[{ backgroundColor: t.card, borderRadius: 18, borderWidth: 1, borderColor: t.line, padding: 16, gap: 8 }, style]}>{children}</View>; }
export function Row({ k, v }: { k: string; v: ReactNode }) { const { t } = useTheme(); return <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 4 }}><T color={t.muted}>{k}</T>{typeof v === 'string' || typeof v === 'number' ? <T w="b" style={{ flexShrink: 1 }}>{v}</T> : v}</View>; }
export function Input({ label, ltr, right, ...p }: TextInputProps & { label: string; ltr?: boolean; right?: ReactNode }) {
  const { t } = useTheme();
  return <View style={{ gap: 6 }}><T w="m">{label}</T><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><TextInput accessibilityLabel={label} placeholderTextColor={t.muted} {...p} style={[{ flex: 1, minWidth: 0, minHeight: 58, borderRadius: 14, borderWidth: 1.5, borderColor: t.line, backgroundColor: t.field, color: t.text, paddingHorizontal: 14, paddingVertical: 10, fontFamily: font.r, fontSize: 18, textAlign: ltr ? 'left' : 'right', writingDirection: ltr ? 'ltr' : 'rtl' }, p.multiline && { minHeight: 110, textAlignVertical: 'top' }]} />{right}</View></View>;
}
export function Chip({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) { const { t } = useTheme(); return <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} hitSlop={6} style={{ borderRadius: 22, borderWidth: 1.5, borderColor: on ? t.gold : t.line, backgroundColor: on ? t.gold : t.card, paddingHorizontal: 16, paddingVertical: 8 }}><T size={15} w="m" color={on ? t.onGold : t.text}>{title}</T></Pressable>; }
export function Note({ children, tone = 'yellow' }: { children: ReactNode; tone?: keyof typeof status }) { return <View style={{ backgroundColor: status[tone], borderRadius: 14, padding: 14 }}><T w="m" color="#fff" alert={tone === 'red'}>{children}</T></View>; }
export function Loading() { const { t } = useTheme(); return <ActivityIndicator size="large" color={t.gold} style={{ padding: 40 }} />; }
export function Screen({ title, children, back = true, refresh, right }: { title: string; children: ReactNode; back?: boolean; refresh?: () => void; right?: ReactNode }) {
  const { t } = useTheme(), r = useRouter(), i = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: t.bg }}>
    <View style={{ paddingTop: i.top + 10, paddingBottom: 12, paddingHorizontal: 16, backgroundColor: t.head, borderBottomWidth: 2, borderColor: t.gold, flexDirection: 'row', alignItems: 'center', gap: 12 }}>{back && <Pressable accessibilityRole="button" accessibilityLabel="رجوع" hitSlop={10} onPress={() => (r.canGoBack() ? r.back() : r.replace('/'))} style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: '#ffffff1c', alignItems: 'center', justifyContent: 'center' }}><ChevronRight size={22} color="#fff" /></Pressable>}<T w="b" size={19} color="#fff" style={{ flex: 1 }}>{title}</T>{right}</View>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 + i.bottom }} refreshControl={refresh ? <RefreshControl refreshing={false} onRefresh={refresh} /> : undefined}>{children}</ScrollView></KeyboardAvoidingView></View>;
}
