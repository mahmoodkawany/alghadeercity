import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useTheme } from '@/theme';
import { Button, Card, Input, Screen, T } from '@/ui';
export default function Scan() {
  const { t } = useTheme(), r = useRouter(), [perm, request] = useCameraPermissions(), [code, setCode] = useState(''), [torch, setTorch] = useState(false), [active, setActive] = useState(true), lock = useRef(false);
  useFocusEffect(useCallback(() => { lock.current = false; setActive(true); return () => setActive(false); }, []));
  const open = (input: string) => { if (lock.current) return; lock.current = true; r.replace({ pathname: '/result', params: { input, k: String(Date.now()) } }); };
  return <Screen title="مسح رمز التصريح">
    {Platform.OS !== 'web' && (!perm?.granted ? <Card><T>يحتاج المسح إلى إذن الكاميرا.</T><Button title="السماح بالكاميرا" onPress={() => void request()} /></Card> : <><View style={{ height: 380, borderRadius: 20, overflow: 'hidden', borderWidth: 3, borderColor: t.gold, backgroundColor: '#000' }}>{active && <CameraView style={{ flex: 1 }} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => open(data)} />}</View><Button title={torch ? 'إطفاء الإضاءة' : 'تشغيل الإضاءة'} variant="ghost" onPress={() => setTorch(!torch)} /></>)}
    <Card style={{ gap: 12 }}><Input label="أو اكتب رقم التصريح" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} placeholder="رقم التصريح من البطاقة" ltr onSubmitEditing={() => code.trim() && open(code.trim())} /><Button title="تحقق" disabled={code.trim().length < 4} onPress={() => open(code.trim())} /></Card>
  </Screen>;
}
