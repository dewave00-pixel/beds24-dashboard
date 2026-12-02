import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const PASSPORT_BUCKET = 'guest-passports';
const SIGNED_URL_EXPIRES_SEC = 180; // 3분 임시 열람 URL
const RETENTION_DAYS = 30; // 체크아웃 후 30일 보관 정책

async function isAuthorizedAdmin(): Promise<boolean> {
    const cookieStore = await cookies();
    const role = cookieStore.get('auth_role')?.value;
    return role === 'admin' || role === 'manager';
}

/**
 * GET /api/checkin/passport?bookingId=12345
 * 관리자 인증 확인 후 Private 버킷의 여권/신분증 이미지에 대한 3분 임시 Signed URL 발급
 */
export async function GET(request: NextRequest) {
    try {
        if (!(await isAuthorizedAdmin())) {
            return NextResponse.json(
                { success: false, message: '관리자 권한이 필요합니다.' },
                { status: 403 }
            );
        }

        const bookingIdStr = request.nextUrl.searchParams.get('bookingId');
        const bookingId = Number(bookingIdStr);
        if (!bookingId || isNaN(bookingId)) {
            return NextResponse.json(
                { success: false, message: '유효한 bookingId가 필요합니다.' },
                { status: 400 }
            );
        }

        const { data: logRow, error: logError } = await supabase
            .from('checkin_logs')
            .select('metadata, created_at, input_guest_name, input_checkout')
            .eq('booking_id', bookingId)
            .eq('event_type', 'CHECKIN_INFO_SUBMITTED')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (logError) {
            return NextResponse.json(
                { success: false, message: '조회 중 오류가 발생했습니다.' },
                { status: 500 }
            );
        }

        const meta = (logRow?.metadata || {}) as Record<string, any>;
        const paths: string[] = Array.isArray(meta.passportPaths)
            ? meta.passportPaths.filter((p: unknown): p is string => typeof p === 'string' && p.length > 0)
            : [];

        if (paths.length === 0) {
            return NextResponse.json({
                success: true,
                images: [],
                documentType: meta.passportDocumentType || null,
                verified: Boolean(meta.passportVerified),
                submittedAt: logRow?.created_at || null,
                checkOut: logRow?.input_checkout || null,
                expiresInSeconds: SIGNED_URL_EXPIRES_SEC,
            });
        }

        const signedResults = await Promise.all(
            paths.map(async (storagePath) => {
                const { data, error } = await supabase.storage
                    .from(PASSPORT_BUCKET)
                    .createSignedUrl(storagePath, SIGNED_URL_EXPIRES_SEC);

                if (error || !data?.signedUrl) {
                    return null;
                }
                return {
                    path: storagePath,
                    signedUrl: data.signedUrl,
                };
            })
        );

        const images = signedResults.filter((item): item is { path: string; signedUrl: string } => item !== null);

        return NextResponse.json({
            success: true,
            images,
            documentType: meta.passportDocumentType || null,
            verified: Boolean(meta.passportVerified),
            submittedAt: logRow?.created_at || null,
            checkOut: logRow?.input_checkout || null,
            expiresInSeconds: SIGNED_URL_EXPIRES_SEC,
        });
    } catch (err) {
        console.error('[API /api/checkin/passport GET] Error:', err);
        return NextResponse.json(
            { success: false, message: '서버 오류가 발생했습니다.' },
            { status: 500 }
        );
    }
}

/**
 * DELETE /api/checkin/passport
 * - { bookingId }: 특정 예약의 여권/신분증 파일 즉시 파기
 * - { mode: 'cleanup_expired' }: 체크아웃 기준 30일 경과한 여권/신분증 파일 일괄 파기
 */
export async function DELETE(request: NextRequest) {
    try {
        // Cron 비밀키 또는 관리자 쿠키 인증 허용
        const cronSecret = process.env.CRON_SECRET;
        const authHeader = request.headers.get('authorization');
        const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

        if (!isCronAuthorized && !(await isAuthorizedAdmin())) {
            return NextResponse.json(
                { success: false, message: '관리자 권한이 필요합니다.' },
                { status: 403 }
            );
        }

        const body = await request.json().catch(() => ({}));

        // 1. 체크아웃 30일 경과 파일 일괄 파기
        if (body?.mode === 'cleanup_expired') {
            const cutoffDate = new Date();
            cutoffDate.setDate(cutoffDate.getDate() - RETENTION_DAYS);
            const cutoffStr = cutoffDate.toISOString().slice(0, 10); // YYYY-MM-DD

            const { data: expiredLogs, error: queryError } = await supabase
                .from('checkin_logs')
                .select('id, booking_id, metadata, input_checkout')
                .eq('event_type', 'CHECKIN_INFO_SUBMITTED')
                .lt('input_checkout', cutoffStr);

            if (queryError) {
                return NextResponse.json(
                    { success: false, message: '만료 대상 조회에 실패했습니다.' },
                    { status: 500 }
                );
            }

            const pathsToDelete: string[] = [];
            for (const row of expiredLogs || []) {
                const meta = (row.metadata || {}) as Record<string, any>;
                if (Array.isArray(meta.passportPaths)) {
                    for (const p of meta.passportPaths) {
                        if (typeof p === 'string' && p.length > 0) {
                            pathsToDelete.push(p);
                        }
                    }
                }
            }

            const uniquePaths = Array.from(new Set(pathsToDelete));
            if (uniquePaths.length > 0) {
                const { error: removeError } = await supabase.storage
                    .from(PASSPORT_BUCKET)
                    .remove(uniquePaths);

                if (removeError) {
                    console.error('[API /api/checkin/passport DELETE cleanup] Storage remove error:', removeError.message);
                    return NextResponse.json(
                        { success: false, message: '스토리지 파일 삭제에 실패했습니다.' },
                        { status: 500 }
                    );
                }
            }

            return NextResponse.json({
                success: true,
                deletedCount: uniquePaths.length,
                cutoffDate: cutoffStr,
            });
        }

        // 2. 특정 예약 단건 즉시 파기
        const bookingId = Number(body?.bookingId);
        if (!bookingId || isNaN(bookingId)) {
            return NextResponse.json(
                { success: false, message: '유효한 bookingId가 필요합니다.' },
                { status: 400 }
            );
        }

        const { data: rows } = await supabase
            .from('checkin_logs')
            .select('id, metadata')
            .eq('booking_id', bookingId)
            .eq('event_type', 'CHECKIN_INFO_SUBMITTED');

        const pathsToDelete: string[] = [];
        for (const row of rows || []) {
            const meta = (row.metadata || {}) as Record<string, any>;
            if (Array.isArray(meta.passportPaths)) {
                for (const p of meta.passportPaths) {
                    if (typeof p === 'string' && p.length > 0) {
                        pathsToDelete.push(p);
                    }
                }
            }
        }

        const uniquePaths = Array.from(new Set(pathsToDelete));
        if (uniquePaths.length > 0) {
            const { error: removeError } = await supabase.storage
                .from(PASSPORT_BUCKET)
                .remove(uniquePaths);

            if (removeError) {
                return NextResponse.json(
                    { success: false, message: '파일 삭제에 실패했습니다.' },
                    { status: 500 }
                );
            }

            // 메타데이터에서도 삭제된 경로 정리
            for (const row of rows || []) {
                const meta = { ...(row.metadata || {}), passportPaths: [], passportDeletedAt: new Date().toISOString() };
                await supabase.from('checkin_logs').update({ metadata: meta }).eq('id', row.id);
            }
        }

        return NextResponse.json({
            success: true,
            deletedCount: uniquePaths.length,
        });
    } catch (err) {
        console.error('[API /api/checkin/passport DELETE] Error:', err);
        return NextResponse.json(
            { success: false, message: '삭제 처리 중 오류가 발생했습니다.' },
            { status: 500 }
        );
    }
}
