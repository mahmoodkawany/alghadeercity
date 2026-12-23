'use client';
import { Button } from './ui';
export const PrintButton = () => <div className="no-print mb-6 flex items-center gap-3"><Button onClick={() => window.print()}>طباعة أو حفظ PDF</Button><span className="text-muted">اختر «حفظ بتنسيق PDF» من نافذة الطباعة.</span></div>;
