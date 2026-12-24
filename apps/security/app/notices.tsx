import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { dateTimeAr } from '@alghadeer/shared';
import { useSession } from '@/session';
import { rpc } from '@/supabase';
import { useTheme } from '@/theme';
import { Button, Card, Screen, T } from '@/ui';
export default function Notices() {
  const { t } = useTheme(), r = useRouter(), { alerts } = useSession(), qc = useQueryClient(), unread = alerts.some((a) => !a.read_at);
  useEffect(() => { if (unread) void rpc('mark_notifications_read').then(() => setTimeout(() => void qc.invalidateQueries({ queryKey: ['alerts'] }), 1500)).catch(() => {}); }, [unread, qc]);
  return <Screen title="التنبيهات">{!alerts.length ? <T center color={t.muted}>لا تنبيهات.</T> : alerts.map((a) => <Card key={a.id} style={!a.read_at ? { borderColor: t.gold, borderWidth: 2 } : undefined}><T w="b">{a.title}</T><T>{a.body}</T><T size={13} color={t.muted}>{dateTimeAr(a.created_at)}</T>{(a.link === '/walkin' || a.link === '/shift') && <Button title="فتح" variant="ghost" onPress={() => r.push(a.link as '/walkin')} />}</Card>)}</Screen>;
}
