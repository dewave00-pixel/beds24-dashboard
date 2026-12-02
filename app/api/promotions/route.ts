import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { isMissingStrategyTableError } from '@/app/utils/inventorySnapshot';

export const dynamic = 'force-dynamic';

export type CampaignKind = 'promotion' | 'ad';
export type CampaignStatus = 'active' | 'scheduled' | 'paused' | 'ended';

export interface PromoAdCampaignItem {
    id: string;
    campaignKind: CampaignKind;
    propertyName: string;
    roomId: number | null;
    apiSourceId: number;
    subType: string;
    title: string;
    discountRate: number | null;
    adRatePct: number | null;
    cpcBidAmount: number | null;
    budgetAmount: number | null;
    startDate: string;
    endDate: string | null;
    stayStartDate: string | null;
    stayEndDate: string | null;
    status: CampaignStatus;
    note: string;
    createdAt: string;
    updatedAt: string;
}

const VALID_KINDS: CampaignKind[] = ['promotion', 'ad'];
const VALID_STATUSES: CampaignStatus[] = ['active', 'scheduled', 'paused', 'ended'];
const VALID_PROPERTIES = ['all', 'WAVE', 'YEONNAM', 'Green', 'Horang'];
const VALID_CHANNEL_IDS = [0, 46, 19, 17, 53, 14];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function isAdminRequest(): Promise<boolean> {
    const cookieStore = await cookies();
    return cookieStore.get('auth_role')?.value === 'admin';
}

function forbiddenResponse() {
    return NextResponse.json(
        { success: false, error: '프로모션/광고 관리는 최고관리자(admin)만 접근할 수 있습니다.' },
        { status: 403 }
    );
}

function parseNullableNumber(val: unknown): number | null {
    if (val === '' || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : Number.NaN;
}

function mapRow(row: Record<string, unknown>): PromoAdCampaignItem {
    return {
        id: String(row.id),
        campaignKind: (row.campaign_kind === 'ad' ? 'ad' : 'promotion') as CampaignKind,
        propertyName: String(row.property_name || 'all'),
        roomId: row.room_id !== null && row.room_id !== undefined ? Number(row.room_id) : null,
        apiSourceId: Number(row.api_source_id) || 0,
        subType: String(row.sub_type || 'custom'),
        title: String(row.title || ''),
        discountRate:
            row.discount_rate !== null && row.discount_rate !== undefined
                ? Number(row.discount_rate)
                : null,
        adRatePct:
            row.ad_rate_pct !== null && row.ad_rate_pct !== undefined
                ? Number(row.ad_rate_pct)
                : null,
        cpcBidAmount:
            row.cpc_bid_amount !== null && row.cpc_bid_amount !== undefined
                ? Number(row.cpc_bid_amount)
                : null,
        budgetAmount:
            row.budget_amount !== null && row.budget_amount !== undefined
                ? Number(row.budget_amount)
                : null,
        startDate: String(row.start_date || ''),
        endDate: row.end_date ? String(row.end_date) : null,
        stayStartDate: row.stay_start_date ? String(row.stay_start_date) : null,
        stayEndDate: row.stay_end_date ? String(row.stay_end_date) : null,
        status: (VALID_STATUSES.includes(row.status as CampaignStatus)
            ? row.status
            : 'active') as CampaignStatus,
        note: String(row.note || ''),
        createdAt: String(row.created_at || ''),
        updatedAt: String(row.updated_at || ''),
    };
}

function validateCampaignInput(body: Record<string, unknown>) {
    const campaignKind = String(body.campaignKind || 'promotion') as CampaignKind;
    if (!VALID_KINDS.includes(campaignKind)) {
        return { error: '유효하지 않은 캠페인 구분(promotion/ad)입니다.' };
    }

    const propertyName = String(body.propertyName || 'all').trim();
    if (!VALID_PROPERTIES.includes(propertyName)) {
        return { error: '유효하지 않은 숙소 선택입니다.' };
    }

    const apiSourceId = Number(body.apiSourceId ?? 0);
    if (!Number.isInteger(apiSourceId) || !VALID_CHANNEL_IDS.includes(apiSourceId)) {
        return { error: '유효하지 않은 OTA 채널 선택입니다.' };
    }

    const roomId = parseNullableNumber(body.roomId);
    if (roomId !== null && (!Number.isInteger(roomId) || roomId <= 0)) {
        return { error: '객실 타입(roomId)이 올바르지 않습니다.' };
    }

    const subType = String(body.subType || 'custom').trim().slice(0, 40) || 'custom';
    const title = String(body.title || '').trim().slice(0, 120);
    if (!title) {
        return { error: '캠페인 제목을 입력해 주세요.' };
    }

    const startDate = String(body.startDate || '').trim();
    if (!DATE_REGEX.test(startDate)) {
        return { error: '시작일(YYYY-MM-DD)을 올바르게 입력해 주세요.' };
    }

    const endDateRaw = body.endDate ? String(body.endDate).trim() : '';
    if (endDateRaw && !DATE_REGEX.test(endDateRaw)) {
        return { error: '종료일(YYYY-MM-DD) 형식이 올바르지 않습니다.' };
    }
    if (endDateRaw && endDateRaw < startDate) {
        return { error: '종료일은 시작일 이후여야 합니다.' };
    }

    const stayStartRaw = body.stayStartDate ? String(body.stayStartDate).trim() : '';
    const stayEndRaw = body.stayEndDate ? String(body.stayEndDate).trim() : '';
    if (stayStartRaw && !DATE_REGEX.test(stayStartRaw)) {
        return { error: '투숙 대상 시작일 형식이 올바르지 않습니다.' };
    }
    if (stayEndRaw && !DATE_REGEX.test(stayEndRaw)) {
        return { error: '투숙 대상 종료일 형식이 올바르지 않습니다.' };
    }
    if (stayStartRaw && stayEndRaw && stayEndRaw < stayStartRaw) {
        return { error: '투숙 대상 종료일은 시작일 이후여야 합니다.' };
    }

    const discountRate = parseNullableNumber(body.discountRate);
    if (discountRate !== null && (Number.isNaN(discountRate) || discountRate < 0 || discountRate > 100)) {
        return { error: '할인율(%)은 0~100 사이 숫자여야 합니다.' };
    }

    const adRatePct = parseNullableNumber(body.adRatePct);
    if (adRatePct !== null && (Number.isNaN(adRatePct) || adRatePct < 0 || adRatePct > 100)) {
        return { error: 'CPB 추가 수수료율(%)은 0~100 사이 숫자여야 합니다.' };
    }

    const cpcBidAmount = parseNullableNumber(body.cpcBidAmount);
    if (cpcBidAmount !== null && (Number.isNaN(cpcBidAmount) || cpcBidAmount < 0)) {
        return { error: 'CPC 입찰 단가는 0원 이상이어야 합니다.' };
    }

    const budgetAmount = parseNullableNumber(body.budgetAmount);
    if (budgetAmount !== null && (Number.isNaN(budgetAmount) || budgetAmount < 0)) {
        return { error: '예산/정액 금액은 0원 이상이어야 합니다.' };
    }

    const status = String(body.status || 'active') as CampaignStatus;
    if (!VALID_STATUSES.includes(status)) {
        return { error: '유효하지 않은 상태 값입니다.' };
    }

    const note = String(body.note || '').trim().slice(0, 1000);

    return {
        row: {
            campaign_kind: campaignKind,
            property_name: propertyName,
            room_id: roomId,
            api_source_id: apiSourceId,
            sub_type: subType,
            title,
            discount_rate: discountRate !== null ? Math.round(discountRate * 100) / 100 : null,
            ad_rate_pct: adRatePct !== null ? Math.round(adRatePct * 100) / 100 : null,
            cpc_bid_amount: cpcBidAmount !== null ? Math.round(cpcBidAmount) : null,
            budget_amount: budgetAmount !== null ? Math.round(budgetAmount) : null,
            start_date: startDate,
            end_date: endDateRaw || null,
            stay_start_date: stayStartRaw || null,
            stay_end_date: stayEndRaw || null,
            status,
            note,
        },
    };
}

export async function GET() {
    if (!(await isAdminRequest())) return forbiddenResponse();

    try {
        const { data, error } = await supabase
            .from('promo_ad_campaigns')
            .select('*')
            .order('start_date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(500);

        if (error) {
            if (isMissingStrategyTableError(error)) {
                return NextResponse.json({
                    success: true,
                    tableReady: false,
                    campaigns: [],
                });
            }
            throw error;
        }

        return NextResponse.json({
            success: true,
            tableReady: true,
            campaigns: ((data || []) as Record<string, unknown>[]).map(mapRow),
        });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '프로모션/광고 조회 실패';
        return NextResponse.json({ success: false, error: msg }, { status: 500 });
    }
}

export async function POST(request: Request) {
    if (!(await isAdminRequest())) return forbiddenResponse();

    try {
        const body = (await request.json()) as Record<string, unknown>;
        const validated = validateCampaignInput(body);
        if ('error' in validated) {
            return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
        }

        const { data, error } = await supabase
            .from('promo_ad_campaigns')
            .insert(validated.row)
            .select('*')
            .single();

        if (error) {
            if (isMissingStrategyTableError(error)) {
                return NextResponse.json(
                    {
                        success: false,
                        tableReady: false,
                        error: 'promo_ad_campaigns 테이블이 아직 생성되지 않았습니다. Supabase SQL Editor에서 202612020001 마이그레이션을 실행해 주세요.',
                    },
                    { status: 400 }
                );
            }
            throw error;
        }

        return NextResponse.json({
            success: true,
            tableReady: true,
            campaign: mapRow(data as Record<string, unknown>),
        });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '프로모션/광고 등록 실패';
        return NextResponse.json({ success: false, error: msg }, { status: 500 });
    }
}

export async function PATCH(request: Request) {
    if (!(await isAdminRequest())) return forbiddenResponse();

    try {
        const body = (await request.json()) as Record<string, unknown>;
        const id = String(body.id || '').trim();
        if (!id) {
            return NextResponse.json({ success: false, error: '수정할 캠페인 ID가 필요합니다.' }, { status: 400 });
        }

        // 상태/종료일만 빠르게 토글하는 경우 지원
        if (body.quickStatusOnly === true) {
            const status = String(body.status || '') as CampaignStatus;
            if (!VALID_STATUSES.includes(status)) {
                return NextResponse.json({ success: false, error: '유효하지 않은 상태 값입니다.' }, { status: 400 });
            }
            const patchObj: Record<string, unknown> = {
                status,
                updated_at: new Date().toISOString(),
            };
            if (body.endDate !== undefined) {
                patchObj.end_date = body.endDate ? String(body.endDate) : null;
            }

            const { data, error } = await supabase
                .from('promo_ad_campaigns')
                .update(patchObj)
                .eq('id', id)
                .select('*')
                .single();

            if (error) throw error;
            return NextResponse.json({
                success: true,
                campaign: mapRow(data as Record<string, unknown>),
            });
        }

        const validated = validateCampaignInput(body);
        if ('error' in validated) {
            return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
        }

        const { data, error } = await supabase
            .from('promo_ad_campaigns')
            .update({
                ...validated.row,
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .select('*')
            .single();

        if (error) throw error;

        return NextResponse.json({
            success: true,
            campaign: mapRow(data as Record<string, unknown>),
        });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '프로모션/광고 수정 실패';
        return NextResponse.json({ success: false, error: msg }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    if (!(await isAdminRequest())) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const id = String(searchParams.get('id') || '').trim();
        if (!id) {
            return NextResponse.json({ success: false, error: '삭제할 캠페인 ID가 필요합니다.' }, { status: 400 });
        }

        const { error } = await supabase.from('promo_ad_campaigns').delete().eq('id', id);
        if (error) throw error;

        return NextResponse.json({ success: true });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '프로모션/광고 삭제 실패';
        return NextResponse.json({ success: false, error: msg }, { status: 500 });
    }
}
