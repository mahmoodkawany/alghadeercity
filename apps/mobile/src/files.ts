import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { uuid } from '@alghadeer/shared';
import { callFunction, rpc, supabase } from './supabase';
export interface Picked { uri: string; mime: string; name: string }
const ext: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const media: Record<string, string> = { ...ext, 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
export async function pick(from: 'camera' | 'library' | 'file'): Promise<Picked | null> {
  if (from === 'file') { const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true }); const a = r.assets?.[0]; return a ? { uri: a.uri, mime: a.mimeType ?? 'application/pdf', name: a.name } : null; }
  if (from === 'camera') { const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) throw new Error('CAMERA_DENIED'); }
  const o: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false }, r = from === 'camera' ? await ImagePicker.launchCameraAsync(o) : await ImagePicker.launchImageLibraryAsync(o), a = r.assets?.[0];
  return a ? { uri: a.uri, mime: a.mimeType ?? 'image/jpeg', name: a.fileName ?? 'صورة' } : null;
}
export async function upload(folder: string, f: Picked): Promise<string> {
  if (!ext[f.mime]) throw new Error('FILE_TYPE_NOT_ALLOWED');
  const bytes = Platform.OS === 'web' ? await (await fetch(f.uri)).arrayBuffer() : await new File(f.uri).arrayBuffer(); if (bytes.byteLength > 10 * 1024 * 1024) throw new Error('FILE_TOO_LARGE');
  const path = `${folder}/${uuid()}.${ext[f.mime]}`, { error } = await supabase.storage.from('verification').upload(path, bytes, { contentType: f.mime }); if (error) throw error; return path;
}
export async function openPrivate(kind: 'verification' | 'document' | 'proof' | 'service', id: string, action: 'view' | 'download' = 'view') { const { url } = await callFunction<{ url: string }>('file-access', { kind, id, action }); await WebBrowser.openBrowserAsync(url); }
/** صور وفيديو لطلب خدمة. من المعرض يمكن اختيار عدة ملفات. */
export async function pickMedia(from: 'photo' | 'video' | 'library'): Promise<Picked[]> {
  if (from !== 'library') { const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) throw new Error('CAMERA_DENIED'); }
  const o: ImagePicker.ImagePickerOptions = { mediaTypes: from === 'photo' ? ['images'] : from === 'video' ? ['videos'] : ['images', 'videos'], quality: 0.6, exif: false, videoMaxDuration: 45, allowsMultipleSelection: from === 'library', selectionLimit: 6 };
  const r = from === 'library' ? await ImagePicker.launchImageLibraryAsync(o) : await ImagePicker.launchCameraAsync(o);
  return (r.assets ?? []).map((a) => { const m = a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg'); if (!media[m]) throw new Error('MEDIA_TYPE'); if ((a.fileSize ?? 0) > 50 * 1024 * 1024) throw new Error('MEDIA_TOO_LARGE'); return { uri: a.uri, mime: m, name: a.type === 'video' ? 'فيديو' : 'صورة' }; });
}
export async function uploadService(uid: string, request: string, f: Picked) {
  const bytes = Platform.OS === 'web' ? await (await fetch(f.uri)).arrayBuffer() : await new File(f.uri).arrayBuffer(); if (bytes.byteLength > 50 * 1024 * 1024) throw new Error('MEDIA_TOO_LARGE');
  const path = `${uid}/${request}/${uuid()}.${media[f.mime]}`, { error } = await supabase.storage.from('services').upload(path, bytes, { contentType: f.mime }); if (error) throw error; await rpc('attach_service_file', { p_request: request, p_path: path, p_phase: 'report' });
}
