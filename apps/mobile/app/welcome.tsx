import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors as c } from '@alghadeer/shared';
import { Button, Logo, T } from '@/ui';
export default function Welcome() { const r = useRouter(), i = useSafeAreaInsets(); return <View style={{ flex: 1, backgroundColor: c.navy, padding: 24, paddingTop: i.top + 40, paddingBottom: i.bottom + 24, justifyContent: 'space-between' }}><Logo light /><View style={{ gap: 12 }}><T w="b" size={32} color="#fff" style={{ lineHeight: 46 }} role="header">اكتشف عقارك القادم</T><T size={16} color="#C9D4DD">استكشف مخطط المدينة، اختر عقارك، وتابع معاملاتك المالية من مكان واحد.</T></View><View style={{ gap: 12 }}><Button title="الدخول برقم الهاتف" variant="gold" onPress={() => r.push('/login')} /><Button title="استكشف كزائر" variant="ghost" onPress={() => r.replace('/map')} /></View></View>; }
