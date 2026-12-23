// مصدر واحد لألوان الهوية في الموبايل والويب
export const colors = {
  navy: '#102D49', navySoft: '#2A4A63', gold: '#C49A55', goldInk: '#7A5A22', bg: '#F5F7FA', card: '#FFFFFF', line: '#DFE5EA', text: '#102D49', muted: '#5B6B7A',
  available: '#238B60', reserved: '#D5A83C', sold: '#B85040', blocked: '#7C8894', danger: '#A63D2F', success: '#1D7A53', warningInk: '#7D5B0C',
} as const;
export type PropertyStatus = 'available' | 'reserved' | 'sold' | 'blocked';
export const statusColor: Record<PropertyStatus, string> = { available: colors.available, reserved: colors.reserved, sold: colors.sold, blocked: colors.blocked };
export const DEMO_PROJECT_ID = '00000000-0000-4000-8000-000000000001';
