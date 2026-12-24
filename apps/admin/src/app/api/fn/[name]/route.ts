// تمرير دوال الخادم عبر نطاق اللوحة نفسه، فلا تعتمد على إعداد CORS في المشروع.
// لا مفتاح خادم هنا: يُمرر توكن المستخدم كما هو والدالة تتحقق من صلاحيته.
const names = ['file-access', 'guard-admin', 'staff-invite'];
export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params, authorization = req.headers.get('authorization');
  if (!names.includes(name)) return Response.json({ message: 'NOT_FOUND' }, { status: 404 });
  if (!authorization) return Response.json({ message: 'UNAUTHORIZED' }, { status: 401 });
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, authorization }, body: await req.text() });
  return new Response(await r.text(), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
