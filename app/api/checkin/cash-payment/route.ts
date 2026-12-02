import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const CASH_PROOF_BUCKET = 'guest-cash-proofs';
const SIGNED_URL_EXPIRES_SEC = 180;

const EARLY_FEES: Record<string, number> = { '16:00': 10000, '15:00': 20000, '14:00': 40000, '13:00': 60000 };
const LATE_FEES: Record<string, number> = { '12:00': 10000, '13:00': 20000, '14:00': 40000, '15:00': 60000 };

async function isAuthorizedAdmin(): Promise<boolean> {
    const cookieStore = await cookies();
    const role = cookieStore.get('auth_role')?.value;
    return role === 'admin' || role === 'manager';
}

export async function GET(request: NextRequest) {
    try {
        if (!(await isAuthorizedAdmin())) {
            return NextResponse.json({ success: false, message: '관리자 권한이 필요합니다.' }, { status: 403 });
        }

        const bookingId = Number(request.nextUrl.searchParams.get('bookingId'));
        if (!bookingId || isNaN(bookingId)) {
            return NextResponse.json({ success: false, message: '유효한 bookingId가 필요합니다.' }, { status: 400 });
        }

        const { data: rows, error } = await supabase
            .from('checkin_logs')
            .select('id, metadata, created_at')
            .eq('booking_id', bookingId)
            .eq('event_type', 'CASH_PAYMENT_VERIFIED')
            .order('created_at', { ascending: false });

        if (error) {
            return NextResponse.json({ success: false, message: '조회 실패' }, { status: 500 });
        }

        const records = await Promise.all(
            (rows || []).map(async (row: any) => {
                const meta = (row.metadata || {}) as Record<string, any>;
                const paths: string[] = Array.isArray(meta.proofPaths) ? meta.proofPaths : [];
                const images = (
                    await Promise.all(
                        paths.map(async (p) => {
                            const { data } = await supabase.storage
                                .from(CASH_PROOF_BUCKET)
                                .createSignedUrl(p, SIGNED_URL_EXPIRES_SEC);
                            return data?.signedUrl ? { path: p, signedUrl: data.signedUrl } : null;
                        })
                    )
                ).filter(Boolean);

                return {
                    id: row.id,
                    paymentType: meta.paymentType || 'early',
                    targetTime: meta.targetTime || '',
                    expectedAmount: Number(meta.expectedAmount || 0),
                    detectedAmount: Number(meta.detectedAmount || 0),
                    verifiedBy: meta.verifiedBy || 'AI',
                    verifiedAt: meta.verifiedAt || row.created_at,
                    images,
                };
            })
        );

        return NextResponse.json({ success: true, records });
    } catch (err) {
        console.error('[API /api/checkin/cash-payment GET] Error:', err);
        return NextResponse.json({ success: false, message: '서버 오류' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        if (!(await isAuthorizedAdmin())) {
            return NextResponse.json({ success: false, message: '관리자 권한이 필요합니다.' }, { status: 403 });
        }

        const body = await request.json();
        const bookingId = Number(body?.bookingId);
        const paymentType = body?.paymentType === 'late' ? 'late' : 'early';
        const targetTime = String(body?.targetTime || '').trim();
        const expectedAmount = (paymentType === 'early' ? EARLY_FEES : LATE_FEES)[targetTime];

        if (!bookingId || isNaN(bookingId) || !expectedAmount) {
            return NextResponse.json({ success: false, message: '유효하지 않은 요청입니다.' }, { status: 400 });
        }

        const verifiedAt = new Date().toISOString();
        const { error } = await supabase.from('checkin_logs').insert({
            event_type: 'CASH_PAYMENT_VERIFIED',
            booking_id: bookingId,
            property_name: body?.propertyName || null,
            unit_key: body?.unitKey || null,
            input_guest_name: body?.guestName || null,
            status_code: 'SUCCESS',
            metadata: {
                paymentType,
                targetTime,
                expectedAmount,
                detectedAmount: expectedAmount,
                proofPaths: [],
                verifiedBy: 'ADMIN_MANUAL',
                verifiedAt,
            },
        });

        if (error) {
            return NextResponse.json({ success: false, message: error.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, paymentType, targetTime, expectedAmount });
    } catch (err) {
        console.error('[API /api/checkin/cash-payment POST] Error:', err);
        return NextResponse.json({ success: false, message: '서버 오류' }, { status: 500 });
    }
}
