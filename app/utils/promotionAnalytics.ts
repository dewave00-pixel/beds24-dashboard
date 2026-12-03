import { Booking, OtaAdCharge } from '../types';
import { ALL_UNITS, PROPERTY_GROUPS } from '../config';
import {
    calculateNetPayout,
    getBookingDateKST,
    getUnitForBooking,
    isRevenueBooking,
} from './bookingUtils';
import { addDaysToDateStr, getKSTTodayStr } from './dateUtils';
import type { PromoAdCampaignItem } from '../api/promotions/route';

export type MetricBasisMode = 'booking' | 'stay';
export type CompareWindowOption = '14d' | '30d' | 'all';
export type StackingMode = 'non_stackable' | 'stackable';

export interface StackingRuleInfo {
    mode: StackingMode;
    effectiveOverridePct: number | null; // 지니어스 중복 등 OTA 콘솔 명시 실효 할인율
    ignoreWarning: boolean;              // 마크업(Multiplier) 반영으로 의도된 고할인(경고 제외)
    label: string;
}

/**
 * 캠페인 note에서 중복 적용 규칙([중복:가능] / [중복:단독]) 및 명시적 실효 할인율([실효할인:49.6%]), 경고 제외([경고제외]) 파싱
 */
export function parseStackingRule(note?: string | null): StackingRuleInfo {
    const raw = note || '';
    const isStackable = raw.includes('[중복:가능]');
    const overrideMatch = raw.match(/\[실효할인:([0-9.]+)%\]/);
    const effectiveOverridePct = overrideMatch ? parseFloat(overrideMatch[1]) : null;
    const ignoreWarning = raw.includes('[경고제외]');
    return {
        mode: isStackable ? 'stackable' : 'non_stackable',
        effectiveOverridePct: Number.isFinite(effectiveOverridePct) ? effectiveOverridePct : null,
        ignoreWarning,
        label: isStackable ? '중복 가능' : '단독(비중복)',
    };
}

/**
 * 동일 OTA 채널 내 활성 프로모션들의 실제 실효 최대 할인율(%)을 복리/단독 규칙에 따라 계산
 * - 단독(non_stackable): 개별 프로모션 중 최고 할인율 1개만 적용
 * - 중복 가능(stackable): 복리 적용 1 - Π(1 - d_i/100)
 * - 최종 실효 최대 할인율 = max(단독 최고치, 중복 가능 복리 합산치)
 */
export function computeChannelEffectiveMaxDiscount(promos: PromoAdCampaignItem[]): number {
    if (!promos.length) return 0;

    let maxStandalone = 0;
    let stackMultiplier = 1;
    let hasStackable = false;

    for (const p of promos) {
        const baseRate = Math.max(0, Math.min(100, Number(p.discountRate) || 0));
        const rule = parseStackingRule(p.note);
        const effRate = rule.effectiveOverridePct !== null ? rule.effectiveOverridePct : baseRate;

        if (rule.mode === 'stackable') {
            hasStackable = true;
            stackMultiplier *= 1 - baseRate / 100;
            if (rule.effectiveOverridePct !== null && rule.effectiveOverridePct > maxStandalone) {
                maxStandalone = rule.effectiveOverridePct;
            }
        } else {
            if (effRate > maxStandalone) {
                maxStandalone = effRate;
            }
        }
    }

    const compoundedStackPct = hasStackable ? (1 - stackMultiplier) * 100 : 0;
    return Math.round(Math.max(maxStandalone, compoundedStackPct) * 10) / 10;
}

export interface OtaOfficialStats {
    periodLabel: string;
    bookingsLabel: string;
    nightsLabel: string;
    revenueLabel: string;
    revenueNum: number;
    cleanNote: string;
}

/**
 * 캠페인 note 내의 [OTA실적:기간|예약 N건|M박|₩금액] 구조화 태그를 파싱합니다.
 */
export function parseOtaOfficialStats(note?: string | null): OtaOfficialStats | null {
    if (!note) return null;
    const match = note.match(/\[OTA실적:([^|]+)\|([^|]+)\|([^|]+)\|([^\]]+)\]/);
    if (!match) return null;
    const revenueRaw = match[4].trim();
    const revenueNum = parseInt(revenueRaw.replace(/[^0-9]/g, ''), 10) || 0;
    const cleanNote = note.replace(match[0], '').trim();
    return {
        periodLabel: match[1].trim(),
        bookingsLabel: match[2].trim(),
        nightsLabel: match[3].trim(),
        revenueLabel: revenueRaw,
        revenueNum,
        cleanNote,
    };
}

export function stripOtaStatsTag(note?: string | null): string {
    if (!note) return '';
    return note
        .replace(/\[OTA실적:[^\]]+\]/g, '')
        .replace(/\[중복:[^\]]+\]/g, '')
        .replace(/\[실효할인:[^\]]+\]/g, '')
        .replace(/\[경고제외\]/g, '')
        .trim();
}

export const PROMO_SUB_TYPE_META: Record<string, { label: string; short: string; icon: string }> = {
    early_bird: { label: '얼리버드 할인', short: '얼리버드', icon: '🐦' },
    last_minute: { label: '라스트미닛 (임박)', short: '임박할인', icon: '⚡' },
    mobile: { label: '모바일 전용 할인', short: '모바일', icon: '📱' },
    genius_member: { label: '멤버/지니어스 할인', short: '멤버/지니어스', icon: '👑' },
    long_stay: { label: '연박 할인 (2박+)', short: '연박할인', icon: '🗓️' },
    seasonal: { label: '시즌/특가 프로모션', short: '시즌특가', icon: '🎉' },
    custom: { label: '기타 프로모션', short: '기타할인', icon: '🏷️' },
};

export const AD_SUB_TYPE_META: Record<string, { label: string; short: string; icon: string }> = {
    cpc: { label: 'CPC (클릭당 과금)', short: 'CPC', icon: '🖱️' },
    cpb: { label: 'CPB (예약당 추가 수수료 %)', short: 'CPB', icon: '📈' },
    sponsored: { label: '상단노출 / 부스터', short: '부스터', icon: '🚀' },
    fixed: { label: '고정 정액 광고', short: '정액제', icon: '💳' },
    custom: { label: '기타 유료광고', short: '기타광고', icon: '📣' },
};

export const OTA_CHANNEL_OPTIONS = [
    { id: 0, name: '전체 / 자체', color: '#64748b' },
    { id: 46, name: 'Airbnb', color: '#16a34a' },
    { id: 19, name: 'Booking.com', color: '#2563eb' },
    { id: 17, name: 'Agoda', color: '#9333ea' },
    { id: 53, name: 'Trip.com', color: '#eab308' },
    { id: 14, name: 'Expedia', color: '#475569' },
];

export const PROPERTY_FILTER_OPTIONS = [
    { key: 'all', label: '전체 숙소' },
    { key: 'WAVE', label: 'WAVE' },
    { key: 'YEONNAM', label: 'YEONNAM' },
    { key: 'Green', label: 'Green' },
    { key: 'Horang', label: 'Horang' },
];

export function getChannelDisplayName(apiSourceId: number): string {
    return OTA_CHANNEL_OPTIONS.find((c) => c.id === Number(apiSourceId))?.name || '전체 / 자체';
}

export function getSubTypeMeta(kind: 'promotion' | 'ad', subType: string) {
    if (kind === 'promotion') {
        return PROMO_SUB_TYPE_META[subType] || PROMO_SUB_TYPE_META.custom;
    }
    return AD_SUB_TYPE_META[subType] || AD_SUB_TYPE_META.custom;
}

export function formatCampaignBadgeText(c: PromoAdCampaignItem): string {
    const sub = getSubTypeMeta(c.campaignKind, c.subType);
    if (c.campaignKind === 'promotion') {
        return c.discountRate !== null ? `${sub.short} -${c.discountRate}%` : sub.short;
    }
    if (c.subType === 'cpb' && c.adRatePct !== null) {
        return `CPB +${c.adRatePct}%`;
    }
    if (c.subType === 'cpc' && c.cpcBidAmount !== null) {
        return `CPC ₩${c.cpcBidAmount.toLocaleString()}`;
    }
    if (c.budgetAmount !== null && c.budgetAmount > 0) {
        return `${sub.short} ₩${Math.round(c.budgetAmount / 10000)}만`;
    }
    return sub.short;
}

function diffDaysUTC(startStr: string, endStr: string): number {
    if (!startStr || !endStr) return 0;
    const [sy, sm, sd] = startStr.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
    return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

function getPropertyUnitCount(propertyName: string, roomId?: number | null): number {
    if (roomId && roomId > 0) {
        return Math.max(1, ALL_UNITS.filter((u) => u.roomId === Number(roomId)).length);
    }
    if (propertyName === 'all') {
        return Math.max(1, ALL_UNITS.length);
    }
    return Math.max(1, ALL_UNITS.filter((u) => u.propName === propertyName).length);
}

function matchesScope(b: Booking, propertyName: string, roomId?: number | null): boolean {
    if (roomId && roomId > 0) {
        return Number(b.roomId) === Number(roomId);
    }
    if (propertyName === 'all') return true;
    const unit = getUnitForBooking(b);
    return unit?.propName === propertyName;
}

export function isCampaignActiveOnDate(c: PromoAdCampaignItem, dateStr: string): boolean {
    if (c.status === 'paused') return false;
    if (dateStr < c.startDate) return false;
    if (c.endDate && dateStr > c.endDate) return false;
    return true;
}

export interface PeriodMetricSnapshot {
    days: number;
    bookingsCount: number;
    channelNights: number;
    totalPropertyNights: number;
    pickupNightsPerDay: number;
    totalPropertyPickupPerDay: number;
    occupancyPct: number;
    adr: number;
    revPar: number;
    netRevenue: number;
    grossRevenue: number;
    adCost: number;
}

export interface CampaignPerformanceReport {
    campaignId: string;
    mode: MetricBasisMode;
    beforePeriod: { start: string; end: string };
    duringPeriod: { start: string; end: string };
    afterPeriod: { start: string; end: string } | null;
    before: PeriodMetricSnapshot;
    during: PeriodMetricSnapshot;
    after: PeriodMetricSnapshot | null;
    occDiffPctPoint: number;        // During - Before (%p)
    adrDiffPct: number;             // %
    revParDiffPct: number;          // %
    channelPickupDiffPct: number;   // %
    propertyPickupDiffPct: number;  // %
    incrementalNetRevenue: number;  // 일평균 증분 매출 * during.days
    estimatedAdCost: number;        // 기간 내 실제 광고비 + CPB 추정치
    roas: number | null;            // (채널 매출 / 광고비) * 100
    verdict: 'good' | 'caution' | 'bad' | 'pending';
    verdictLabel: string;
    insightText: string;
}

function computePeriodSnapshot(
    startDate: string,
    endDate: string,
    campaign: PromoAdCampaignItem,
    bookings: Booking[],
    adCharges: OtaAdCharge[],
    mode: MetricBasisMode,
    includeAdCost: boolean
): PeriodMetricSnapshot {
    const days = Math.max(1, diffDaysUTC(startDate, endDate) + 1);
    const unitCount = getPropertyUnitCount(campaign.propertyName, campaign.roomId);
    const capacityNights = unitCount * days;

    let bookingsCount = 0;
    let channelNights = 0;
    let totalPropertyNights = 0;
    let netRevenue = 0;
    let grossRevenue = 0;
    let totalPropertyNetRevenue = 0;

    for (const b of bookings) {
        if (!isRevenueBooking(b) || !b.arrival || !b.departure) continue;
        if (!matchesScope(b, campaign.propertyName, campaign.roomId)) continue;

        const isChannelMatch =
            campaign.apiSourceId === 0 || Number(b.apiSourceId) === Number(campaign.apiSourceId);
        const totalN = Math.max(1, diffDaysUTC(b.arrival, b.departure));
        const gross = Number(b.price) || 0;
        const net = calculateNetPayout(gross, b.apiSourceId, 0, b.bookingTime, b.roomId, Boolean(b.isChicken));

        if (mode === 'booking') {
            const bookedDate = getBookingDateKST(b.bookingTime, b.arrival);
            if (!bookedDate || bookedDate < startDate || bookedDate > endDate) continue;

            // 투숙 대상 기간 필터가 설정된 프로모션이면 해당 투숙 구간과 겹치는 예약에 가중
            totalPropertyNights += totalN;
            totalPropertyNetRevenue += net;

            if (isChannelMatch) {
                bookingsCount += 1;
                channelNights += totalN;
                netRevenue += net;
                grossRevenue += gross;
            }
        } else {
            // stay 모드: startDate ~ endDate (inclusive) 사이 실제 투숙 박수 겹침 계산
            const rangeEndExclusive = addDaysToDateStr(endDate, 1);
            const overlapStart = b.arrival > startDate ? b.arrival : startDate;
            const overlapEnd = b.departure < rangeEndExclusive ? b.departure : rangeEndExclusive;
            const overlapN = diffDaysUTC(overlapStart, overlapEnd);
            if (overlapN <= 0) continue;

            const ratio = overlapN / totalN;
            const proratedNet = net * ratio;
            const proratedGross = gross * ratio;

            totalPropertyNights += overlapN;
            totalPropertyNetRevenue += proratedNet;

            if (isChannelMatch) {
                bookingsCount += 1;
                channelNights += overlapN;
                netRevenue += proratedNet;
                grossRevenue += proratedGross;
            }
        }
    }

    // 기간 내 광고비 산출 (실제 ota_ad_charges + CPB 추정치)
    let adCost = 0;
    if (includeAdCost && campaign.campaignKind === 'ad') {
        // 1) 실제 광고 충전/지출 원장(ota_ad_charges) 매칭
        for (const ch of adCharges) {
            if (ch.chargeDate < startDate || ch.chargeDate > endDate) continue;
            const channelOk =
                campaign.apiSourceId === 0 || Number(ch.apiSourceId) === Number(campaign.apiSourceId);
            const propOk =
                campaign.propertyName === 'all' ||
                ch.targetProperty === 'all' ||
                ch.targetProperty === campaign.propertyName;
            if (channelOk && propOk) {
                adCost += Number(ch.amount) || 0;
            }
        }
        // 2) CPB(% 추가 수수료)는 실제 충전 원장이 없는 경우 채널 매출 × CPB% 로 추정
        if (adCost === 0 && campaign.subType === 'cpb' && campaign.adRatePct && campaign.adRatePct > 0) {
            adCost = Math.round(grossRevenue * (campaign.adRatePct / 100));
        }
        // 3) 정액제(fixed)는 예산이 있고 원장이 없으면 일할 추정
        if (adCost === 0 && campaign.subType === 'fixed' && campaign.budgetAmount && campaign.budgetAmount > 0) {
            adCost = Math.round((campaign.budgetAmount / 30) * days);
        }
    }

    const occupancyPct =
        capacityNights > 0 ? Math.min(100, Math.round((totalPropertyNights / capacityNights) * 1000) / 10) : 0;
    const targetNightsForAdr = campaign.apiSourceId === 0 ? totalPropertyNights : channelNights;
    const targetRevForAdr = campaign.apiSourceId === 0 ? totalPropertyNetRevenue : netRevenue;
    const adr = targetNightsForAdr > 0 ? Math.round(targetRevForAdr / targetNightsForAdr) : 0;
    const revPar = capacityNights > 0 ? Math.round(totalPropertyNetRevenue / capacityNights) : 0;

    return {
        days,
        bookingsCount,
        channelNights: Math.round(channelNights * 10) / 10,
        totalPropertyNights: Math.round(totalPropertyNights * 10) / 10,
        pickupNightsPerDay: Math.round((channelNights / days) * 100) / 100,
        totalPropertyPickupPerDay: Math.round((totalPropertyNights / days) * 100) / 100,
        occupancyPct,
        adr,
        revPar,
        netRevenue: Math.round(netRevenue),
        grossRevenue: Math.round(grossRevenue),
        adCost: Math.round(adCost),
    };
}

export function evaluateCampaignPerformance(
    campaign: PromoAdCampaignItem,
    bookings: Booking[],
    adCharges: OtaAdCharge[],
    mode: MetricBasisMode,
    windowOption: CompareWindowOption = '14d'
): CampaignPerformanceReport {
    const todayStr = getKSTTodayStr();

    // 투숙 실적 기준에서 stayStartDate가 지정되어 있으면 해당 기간을 우선 사용
    const effectiveStart =
        mode === 'stay' && campaign.stayStartDate ? campaign.stayStartDate : campaign.startDate;
    const rawEnd =
        mode === 'stay' && campaign.stayEndDate
            ? campaign.stayEndDate
            : campaign.endDate || todayStr;
    const cappedEnd = rawEnd > todayStr && mode === 'booking' ? todayStr : rawEnd;

    // 비교 구간 옵션(시작 전후 14일 / 30일 / 전체 기간)에 따라 During 종료일 결정
    let effectiveEnd = cappedEnd;
    if (windowOption === '14d') {
        const plus13 = addDaysToDateStr(effectiveStart, 13);
        if (plus13 < effectiveEnd) effectiveEnd = plus13;
    } else if (windowOption === '30d') {
        const plus29 = addDaysToDateStr(effectiveStart, 29);
        if (plus29 < effectiveEnd) effectiveEnd = plus29;
    }

    const isFuture = effectiveStart > todayStr && mode === 'booking';
    const duringDays = isFuture ? 0 : Math.max(1, diffDaysUTC(effectiveStart, effectiveEnd) + 1);
    const compareSpan =
        windowOption === '14d'
            ? 14
            : windowOption === '30d'
              ? 30
              : Math.min(90, Math.max(7, duringDays || 14));

    const beforeEnd = addDaysToDateStr(effectiveStart, -1);
    const beforeStart = addDaysToDateStr(beforeEnd, -(compareSpan - 1));

    const before = computePeriodSnapshot(beforeStart, beforeEnd, campaign, bookings, adCharges, mode, false);
    const during = isFuture
        ? {
              days: 0,
              bookingsCount: 0,
              channelNights: 0,
              totalPropertyNights: 0,
              pickupNightsPerDay: 0,
              totalPropertyPickupPerDay: 0,
              occupancyPct: 0,
              adr: 0,
              revPar: 0,
              netRevenue: 0,
              grossRevenue: 0,
              adCost: 0,
          }
        : computePeriodSnapshot(effectiveStart, effectiveEnd, campaign, bookings, adCharges, mode, true);

    // 종료된 캠페인이면 종료 직후(After) 동일 기간도 측정
    let afterPeriod: { start: string; end: string } | null = null;
    let after: PeriodMetricSnapshot | null = null;
    if (campaign.endDate && campaign.endDate < todayStr && !isFuture) {
        const afterStart = addDaysToDateStr(campaign.endDate, 1);
        const rawAfterEnd = addDaysToDateStr(afterStart, compareSpan - 1);
        const afterEnd = rawAfterEnd > todayStr ? todayStr : rawAfterEnd;
        if (afterStart <= afterEnd) {
            afterPeriod = { start: afterStart, end: afterEnd };
            after = computePeriodSnapshot(afterStart, afterEnd, campaign, bookings, adCharges, mode, false);
        }
    }

    const occDiffPctPoint = Math.round((during.occupancyPct - before.occupancyPct) * 10) / 10;
    const adrDiffPct =
        before.adr > 0 ? Math.round(((during.adr - before.adr) / before.adr) * 1000) / 10 : 0;
    const revParDiffPct =
        before.revPar > 0 ? Math.round(((during.revPar - before.revPar) / before.revPar) * 1000) / 10 : 0;
    const channelPickupDiffPct =
        before.pickupNightsPerDay > 0
            ? Math.round(((during.pickupNightsPerDay - before.pickupNightsPerDay) / before.pickupNightsPerDay) * 1000) /
              10
            : during.pickupNightsPerDay > 0
              ? 100
              : 0;
    const propertyPickupDiffPct =
        before.totalPropertyPickupPerDay > 0
            ? Math.round(
                  ((during.totalPropertyPickupPerDay - before.totalPropertyPickupPerDay) /
                      before.totalPropertyPickupPerDay) *
                      1000
              ) / 10
            : during.totalPropertyPickupPerDay > 0
              ? 100
              : 0;

    const beforeDailyRev = before.days > 0 ? before.netRevenue / before.days : 0;
    const duringDailyRev = during.days > 0 ? during.netRevenue / during.days : 0;
    const incrementalNetRevenue = Math.round((duringDailyRev - beforeDailyRev) * during.days);
    const estimatedAdCost = during.adCost;
    const roas = estimatedAdCost > 0 ? Math.round((during.netRevenue / estimatedAdCost) * 100) : null;

    let verdict: CampaignPerformanceReport['verdict'] = 'pending';
    let verdictLabel = '데이터 수집 중';
    let insightText = '최소 3일 이상 데이터가 누적되면 가동률·ADR·RevPAR 증감을 자동 판정합니다.';

    if (!isFuture && during.days >= 3) {
        if (revParDiffPct >= 5 || (occDiffPctPoint >= 5 && adrDiffPct >= -8)) {
            verdict = 'good';
            verdictLabel = '효율 우수 (유지/확대 권장)';
            insightText =
                adrDiffPct < 0
                    ? `ADR은 ${adrDiffPct}% 소폭 하락했으나 가동률/유입 상승으로 RevPAR가 +${revParDiffPct}% 개선되었습니다.`
                    : `가동률(${occDiffPctPoint >= 0 ? '+' : ''}${occDiffPctPoint}%p)과 ADR(+${adrDiffPct}%)이 동반 상승했습니다.`;
        } else if (revParDiffPct <= -5 || (occDiffPctPoint <= 0 && adrDiffPct < -3)) {
            verdict = 'bad';
            verdictLabel = '효율 저하 (조건 조정 필요)';
            insightText =
                '할인·광고비 투입 대비 가동률/유입 상승 폭이 부족해 RevPAR가 하락했습니다. 할인율 축소 또는 광고 OFF를 검토하세요.';
        } else {
            verdict = 'caution';
            verdictLabel = '보합 / 관찰 필요';
            insightText =
                '적용 전과 비교해 수익성이 보합 수준입니다. 타 채널 예약 잠식 여부와 7일 이상 추이를 함께 지켜보세요.';
        }
    }

    return {
        campaignId: campaign.id,
        mode,
        beforePeriod: { start: beforeStart, end: beforeEnd },
        duringPeriod: { start: effectiveStart, end: effectiveEnd },
        afterPeriod,
        before,
        during,
        after,
        occDiffPctPoint,
        adrDiffPct,
        revParDiffPct,
        channelPickupDiffPct,
        propertyPickupDiffPct,
        incrementalNetRevenue,
        estimatedAdCost,
        roas,
        verdict,
        verdictLabel,
        insightText,
    };
}

export interface PropertyActiveSummary {
    propertyName: string;
    unitCount: number;
    activePromotions: PromoAdCampaignItem[];
    activeAds: PromoAdCampaignItem[];
    maxStackedDiscountPct: number;
    hasStackWarning: boolean;
    totalCpbAddPct: number;
}

export function buildPropertyActiveMatrix(
    campaigns: PromoAdCampaignItem[],
    todayStr: string
): PropertyActiveSummary[] {
    return PROPERTY_GROUPS.map((group) => {
        const activeList = campaigns.filter(
            (c) =>
                (c.propertyName === 'all' || c.propertyName === group.name) &&
                isCampaignActiveOnDate(c, todayStr)
        );
        const activePromotions = activeList.filter((c) => c.campaignKind === 'promotion');
        const activeAds = activeList.filter((c) => c.campaignKind === 'ad');

        // 채널별 중복/비중복 규칙을 반영한 실제 실효 최대 할인율 계산 (단순 합산 오류 방지)
        const byChannelPromos = new Map<number, PromoAdCampaignItem[]>();
        for (const p of activePromotions) {
            const targetChannels = p.apiSourceId === 0 ? [46, 19, 17, 53, 14] : [p.apiSourceId];
            for (const ch of targetChannels) {
                const list = byChannelPromos.get(ch) || [];
                list.push(p);
                byChannelPromos.set(ch, list);
            }
        }

        let maxStackedDiscountPct = 0;
        let maxWarnableDiscountPct = 0;
        for (const list of byChannelPromos.values()) {
            const eff = computeChannelEffectiveMaxDiscount(list);
            if (eff > maxStackedDiscountPct) {
                maxStackedDiscountPct = eff;
            }
            const warnableList = list.filter((p) => !parseStackingRule(p.note).ignoreWarning);
            const warnEff = computeChannelEffectiveMaxDiscount(warnableList);
            if (warnEff > maxWarnableDiscountPct) {
                maxWarnableDiscountPct = warnEff;
            }
        }

        const totalCpbAddPct =
            Math.round(
                activeAds
                    .filter((a) => a.subType === 'cpb')
                    .reduce((acc, a) => acc + (Number(a.adRatePct) || 0), 0) * 10
            ) / 10;

        return {
            propertyName: group.name,
            unitCount: group.units.length,
            activePromotions,
            activeAds,
            maxStackedDiscountPct,
            hasStackWarning: maxWarnableDiscountPct > 32,
            totalCpbAddPct,
        };
    });
}

export interface DailyCalendarCellMetric {
    dateStr: string;
    dayNum: number;
    dayOfWeek: number; // 0(일) ~ 6(토)
    occupancyPct: number;
    occupiedUnits: number;
    totalUnits: number;
    avgAdr: number;
    pickupCount: number;
    pickupNights: number;
    activePromotions: PromoAdCampaignItem[];
    activeAds: PromoAdCampaignItem[];
    dayAdChargeAmount: number;
}

export function buildMonthlyCalendarMetrics(
    yearMonth: string, // 'YYYY-MM'
    bookings: Booking[],
    campaigns: PromoAdCampaignItem[],
    adCharges: OtaAdCharge[],
    propertyFilter: string = 'all',
    channelFilter: number = 0
): DailyCalendarCellMetric[] {
    const [year, month] = yearMonth.split('-').map(Number);
    if (!year || !month) return [];

    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const totalUnits = getPropertyUnitCount(propertyFilter);

    const filteredCampaigns = campaigns.filter((c) => {
        const propOk = propertyFilter === 'all' || c.propertyName === 'all' || c.propertyName === propertyFilter;
        const chOk = channelFilter === 0 || c.apiSourceId === 0 || Number(c.apiSourceId) === channelFilter;
        return propOk && chOk;
    });

    // 날짜별 인덱싱을 1회 스캔으로 준비
    const occupiedMap = new Map<string, number>();
    const revMap = new Map<string, number>();
    const pickupCountMap = new Map<string, number>();
    const pickupNightsMap = new Map<string, number>();

    const monthStart = `${yearMonth}-01`;
    const monthEnd = `${yearMonth}-${String(daysInMonth).padStart(2, '0')}`;
    const monthEndExclusive = addDaysToDateStr(monthEnd, 1);

    for (const b of bookings) {
        if (!isRevenueBooking(b) || !b.arrival || !b.departure) continue;
        if (!matchesScope(b, propertyFilter)) continue;
        if (channelFilter !== 0 && Number(b.apiSourceId) !== channelFilter) continue;

        const totalN = Math.max(1, diffDaysUTC(b.arrival, b.departure));
        const net = calculateNetPayout(
            Number(b.price) || 0,
            b.apiSourceId,
            0,
            b.bookingTime,
            b.roomId,
            Boolean(b.isChicken)
        );
        const dailyNet = net / totalN;

        // 1) Pick-up (예약 체결일 기준)
        const bookedDate = getBookingDateKST(b.bookingTime, b.arrival);
        if (bookedDate >= monthStart && bookedDate <= monthEnd) {
            pickupCountMap.set(bookedDate, (pickupCountMap.get(bookedDate) || 0) + 1);
            pickupNightsMap.set(bookedDate, (pickupNightsMap.get(bookedDate) || 0) + totalN);
        }

        // 2) 투숙일 점유 (Occupancy & ADR)
        if (b.arrival < monthEndExclusive && b.departure > monthStart) {
            let cur = b.arrival > monthStart ? b.arrival : monthStart;
            const end = b.departure < monthEndExclusive ? b.departure : monthEndExclusive;
            let guard = 0;
            while (cur < end && guard < 40) {
                guard++;
                occupiedMap.set(cur, (occupiedMap.get(cur) || 0) + 1);
                revMap.set(cur, (revMap.get(cur) || 0) + dailyNet);
                cur = addDaysToDateStr(cur, 1);
            }
        }
    }

    const chargeMap = new Map<string, number>();
    for (const ch of adCharges) {
        if (ch.chargeDate < monthStart || ch.chargeDate > monthEnd) continue;
        const propOk = propertyFilter === 'all' || ch.targetProperty === 'all' || ch.targetProperty === propertyFilter;
        const chOk = channelFilter === 0 || Number(ch.apiSourceId) === channelFilter;
        if (propOk && chOk) {
            chargeMap.set(ch.chargeDate, (chargeMap.get(ch.chargeDate) || 0) + (Number(ch.amount) || 0));
        }
    }

    const result: DailyCalendarCellMetric[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${yearMonth}-${String(d).padStart(2, '0')}`;
        const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
        const occupiedUnits = occupiedMap.get(dateStr) || 0;
        const occupancyPct = totalUnits > 0 ? Math.min(100, Math.round((occupiedUnits / totalUnits) * 100)) : 0;
        const dayRev = revMap.get(dateStr) || 0;
        const avgAdr = occupiedUnits > 0 ? Math.round(dayRev / occupiedUnits) : 0;

        const dayActive = filteredCampaigns.filter((c) => isCampaignActiveOnDate(c, dateStr));

        result.push({
            dateStr,
            dayNum: d,
            dayOfWeek: dow,
            occupancyPct,
            occupiedUnits,
            totalUnits,
            avgAdr,
            pickupCount: pickupCountMap.get(dateStr) || 0,
            pickupNights: pickupNightsMap.get(dateStr) || 0,
            activePromotions: dayActive.filter((c) => c.campaignKind === 'promotion'),
            activeAds: dayActive.filter((c) => c.campaignKind === 'ad'),
            dayAdChargeAmount: chargeMap.get(dateStr) || 0,
        });
    }

    return result;
}

export interface OtaChannelSummaryItem {
    apiSourceId: number;
    channelName: string;
    color: string;
    totalCampaigns: number;
    activePromos: number;
    activeAds: number;
    officialPromoRevenue: number;
    avgOccDiffPctPoint: number;
    avgRevParDiffPct: number;
    avgChannelPickupDiffPct: number;
    evaluatedCount: number;
}

export const MAIN_OTA_CHANNELS = [
    { id: 19, name: 'Booking.com', color: '#2563eb' },
    { id: 17, name: 'Agoda', color: '#9333ea' },
    { id: 53, name: 'Trip.com', color: '#eab308' },
    { id: 14, name: 'Expedia', color: '#475569' },
    { id: 46, name: 'Airbnb', color: '#16a34a' },
];

export function buildOtaChannelSummary(
    campaigns: PromoAdCampaignItem[],
    reportsMap: Map<string, CampaignPerformanceReport>
): OtaChannelSummaryItem[] {
    return MAIN_OTA_CHANNELS.filter((ch) =>
        campaigns.some((c) => Number(c.apiSourceId) === ch.id)
    ).map((ch) => {
        const list = campaigns.filter((c) => Number(c.apiSourceId) === ch.id);
        const activePromos = list.filter((c) => c.campaignKind === 'promotion' && c.status === 'active').length;
        const activeAds = list.filter((c) => c.campaignKind === 'ad' && c.status === 'active').length;

        let officialPromoRevenue = 0;
        for (const c of list) {
            const st = parseOtaOfficialStats(c.note);
            if (st) officialPromoRevenue += st.revenueNum;
        }

        const evalReports = list
            .map((c) => reportsMap.get(c.id))
            .filter((r): r is CampaignPerformanceReport => Boolean(r && r.verdict !== 'pending'));

        const avgOcc =
            evalReports.length > 0
                ? Math.round(
                      (evalReports.reduce((s, r) => s + r.occDiffPctPoint, 0) / evalReports.length) * 10
                  ) / 10
                : 0;
        const avgRevPar =
            evalReports.length > 0
                ? Math.round(
                      (evalReports.reduce((s, r) => s + r.revParDiffPct, 0) / evalReports.length) * 10
                  ) / 10
                : 0;
        const avgPickup =
            evalReports.length > 0
                ? Math.round(
                      (evalReports.reduce((s, r) => s + r.channelPickupDiffPct, 0) / evalReports.length) * 10
                  ) / 10
                : 0;

        return {
            apiSourceId: ch.id,
            channelName: ch.name,
            color: ch.color,
            totalCampaigns: list.length,
            activePromos,
            activeAds,
            officialPromoRevenue,
            avgOccDiffPctPoint: avgOcc,
            avgRevParDiffPct: avgRevPar,
            avgChannelPickupDiffPct: avgPickup,
            evaluatedCount: evalReports.length,
        };
    });
}
