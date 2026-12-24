import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
// هوية أمنية: كحلي غامق وذهبي، وألوان الحالة ثابتة في الوضعين
const dark = { dark: true, bg: '#081726', card: '#10263D', line: '#274663', text: '#F2F6FA', muted: '#A9BCCF', gold: '#E0B469', onGold: '#0B1F33', head: '#0B1F33', field: '#0C1E31' };
const light = { dark: false, bg: '#F3F5F8', card: '#FFFFFF', line: '#D5DDE6', text: '#0B1F33', muted: '#56687A', gold: '#C79A4B', onGold: '#0B1F33', head: '#0B1F33', field: '#FFFFFF' };
export const status = { green: '#13804A', red: '#B8321F', yellow: '#8A6100' };
export type Theme = typeof dark;
const C = createContext<{ t: Theme; toggle: () => void }>({ t: dark, toggle: () => {} });
export const useTheme = () => useContext(C);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, set] = useState(true);
  useEffect(() => { void AsyncStorage.getItem('theme').then((v) => v && set(v === 'dark')); }, []);
  return <C value={{ t: isDark ? dark : light, toggle: () => { set(!isDark); void AsyncStorage.setItem('theme', isDark ? 'light' : 'dark'); } }}>{children}</C>;
}
