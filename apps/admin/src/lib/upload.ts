import { uuid } from '@alghadeer/shared';
import { rpc, supabase } from './supabase';
const ext: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export async function uploadDocument(project: string, file: File, o: { category: string; title: string; contract?: string; document?: string }) {
  if (!ext[file.type]) throw new Error('FILE_TYPE_NOT_ALLOWED'); if (file.size > 25 * 1024 * 1024) throw new Error('FILE_TOO_LARGE');
  const path = `${project}/${uuid()}.${ext[file.type]}`, { error } = await supabase.storage.from('documents').upload(path, file, { contentType: file.type }); if (error) throw error;
  return rpc('save_document', { p_project: project, p_document: o.document ?? null, p_category: o.category, p_title: o.title, p_path: path, p_contract: o.contract ?? null });
}
