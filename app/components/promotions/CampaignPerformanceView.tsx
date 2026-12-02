'use client';

import React, { useState, useMemo } from 'react';
import type { CampaignStatus, PromoAdCampaignItem } from '../../api/promotions/route';
import {
    CampaignPerformanceReport,
    CompareWindowOption,
    formatCampaignBadgeText,
    getChannelDisplayName,
    MAIN_OTA_CHANNELS,
    MetricBasisMode,
    parseOtaOfficialStats,
    parseStackingRule,
    stripOtaStatsTag,
} from '../../utils/promotionAnalytics';

interface CampaignPerformanceViewProps {
    campaigns: PromoAdCampaignItem[];
    reportsMap: Map<string, CampaignPerformanceReport>;
    metricMode: MetricBasisMode;
    onChangeMetricMode: (mode: MetricBasisMode) => void;
    compareWindow: CompareWindowOption;
    onChangeCompareWindow: (w: CompareWindowOption) => void;
    onEditCampaign: (c: PromoAdCampaignItem) => void;
    onQuickStatusChange: (c: PromoAdCampaignItem, nextStatus: CampaignStatus) => Promise<void>;
    onDeleteCampaign: (id: string) => Promise<void>;
}

const STATUS_BADGE: Record<CampaignStatus, { label: string; cls: string }> = {
    active: {
        label: '🟢 진행중',
        cls: 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    },
    scheduled: {
        label: '🔵 예정',
        cls: 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    },
    paused: {
        label: '⏸️ 일시중지',
        cls: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    },
    ended: {
        label: '⚫ 종료',
        cls: 'bg-gray-200 dark:bg-slate-800 text-gray-700 dark:text-slate-400 border-gray-300 dark:border-slate-700',
    },
};

export default function CampaignPerformanceView({
    campaigns,
    reportsMap,
    metricMode,
    onChangeMetricMode,
    compareWindow,
    onChangeCompareWindow,
    onEditCampaign,
    onQuickStatusChange,
    onDeleteCampaign,
}: CampaignPerformanceViewProps) {
    const [kindFilter, setKindFilter] = useState<'all' | 'promotion' | 'ad'>('all');
    const [statusFilter, setStatusFilter] = useState<'all' | CampaignStatus>('all');
    const [busyId, setBusyId] = useState<string | null>(null);

    const visibleCampaigns = useMemo(
        () =>
            campaigns.filter((c) => {
                if (kindFilter !== 'all' && c.campaignKind !== kindFilter) return false;
                if (statusFilter !== 'all' && c.status !== statusFilter) return false;
                return true;
            }),
        [campaigns, kindFilter, statusFilter]
    );

    // OTA 채널별로 그룹화 (Booking.com -> Agoda -> Trip.com -> Expedia -> Airbnb -> 기타)
    const groupedByOta = useMemo(() => {
        const order = [...MAIN_OTA_CHANNELS, { id: 0, name: '전체 / 자체', color: '#64748b' }];
        const groups: {
            channelId: number;
            channelName: string;
            color: string;
            items: PromoAdCampaignItem[];
        }[] = [];

        for (const ch of order) {
            const items = visibleCampaigns
                .filter((c) => Number(c.apiSourceId) === ch.id)
                .sort((a, b) => a.propertyName.localeCompare(b.propertyName));
            if (items.length > 0) {
                groups.push({
                    channelId: ch.id,
                    channelName: ch.name,
                    color: ch.color,
                    items,
                });
            }
        }
        return groups;
    }, [visibleCampaigns]);

    const formatSigned = (val: number, suffix: string) => {
        if (val > 0) return `+${val}${suffix}`;
        if (val < 0) return `${val}${suffix}`;
        return `0${suffix}`;
    };

    const getVerdictStyle = (v: CampaignPerformanceReport['verdict']) => {
        if (v === 'good')
            return 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800';
        if (v === 'bad')
            return 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800';
        if (v === 'caution')
            return 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800';
        return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700';
    };

    return (
        <div className="flex flex-col gap-4">
            {/* 상단 필터 + 비교 구간 + 기준 토글 */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'promotion', 'ad'] as const).map((k) => (
                        <button
                            key={k}
                            type="button"
                            onClick={() => setKindFilter(k)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                kindFilter === k
                                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                    : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-400 hover:bg-gray-200 dark:hover:bg-slate-700'
                            }`}
                        >
                            {k === 'all' ? '전체' : k === 'promotion' ? '🏷️ 프로모션' : '📣 유료광고'}
                        </button>
                    ))}
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as 'all' | CampaignStatus)}
                        className="ml-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-200"
                    >
                        <option value="all">모든 상태</option>
                        <option value="active">진행중</option>
                        <option value="scheduled">예정</option>
                        <option value="paused">일시중지</option>
                        <option value="ended">종료</option>
                    </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* 시작일 기준 비교 구간 토글 */}
                    <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                        {(
                            [
                                { id: '14d', label: '전후 14일' },
                                { id: '30d', label: '전후 30일' },
                                { id: 'all', label: '전체 기간' },
                            ] as { id: CompareWindowOption; label: string }[]
                        ).map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangeCompareWindow(opt.id)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-black transition cursor-pointer ${
                                    compareWindow === opt.id
                                        ? 'bg-indigo-600 text-white shadow-2xs'
                                        : 'text-gray-600 dark:text-slate-400'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {/* 예약 유입 기준 vs 투숙 실적 기준 토글 */}
                    <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                        <button
                            type="button"
                            onClick={() => onChangeMetricMode('booking')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-black transition cursor-pointer ${
                                metricMode === 'booking'
                                    ? 'bg-blue-600 text-white shadow-2xs'
                                    : 'text-gray-600 dark:text-slate-400'
                            }`}
                        >
                            📥 예약 유입
                        </button>
                        <button
                            type="button"
                            onClick={() => onChangeMetricMode('stay')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-black transition cursor-pointer ${
                                metricMode === 'stay'
                                    ? 'bg-blue-600 text-white shadow-2xs'
                                    : 'text-gray-600 dark:text-slate-400'
                            }`}
                        >
                            🛏️ 투숙 실적
                        </button>
                    </div>
                </div>
            </div>

            {groupedByOta.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-dashed border-gray-300 dark:border-slate-700 p-10 text-center">
                    <div className="text-2xl mb-2">📊</div>
                    <p className="text-sm font-black text-gray-800 dark:text-slate-200">
                        조건에 맞는 프로모션·유료광고 캠페인이 없습니다.
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-6">
                    {groupedByOta.map((group) => (
                        <section key={group.channelId} className="flex flex-col gap-3">
                            {/* OTA 섹션 헤더 */}
                            <div className="flex items-center justify-between px-1 pb-1 border-b-2 border-gray-200 dark:border-slate-800">
                                <div className="flex items-center gap-2">
                                    <span
                                        className="w-3 h-3 rounded-full shrink-0"
                                        style={{ backgroundColor: group.color }}
                                    />
                                    <h3 className="text-sm md:text-base font-black text-gray-900 dark:text-slate-100">
                                        {group.channelName}
                                    </h3>
                                    <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-gray-200 dark:bg-slate-800 text-gray-700 dark:text-slate-300">
                                        {group.items.length}건
                                    </span>
                                </div>
                                <span className="text-[11px] font-bold text-gray-500 dark:text-slate-400">
                                    숙소별 시작일 기준 전후 성과 + OTA 공식 실적
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-3.5">
                                {group.items.map((c) => {
                                    const report = reportsMap.get(c.id);
                                    const statusInfo = STATUS_BADGE[c.status];
                                    const isBusy = busyId === c.id;
                                    const officialStats = parseOtaOfficialStats(c.note);
                                    const cleanMemo = stripOtaStatsTag(c.note);

                                    return (
                                        <div
                                            key={c.id}
                                            className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4 md:p-5 shadow-2xs flex flex-col gap-3"
                                        >
                                            {/* 카드 상단 헤더 */}
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <div className="flex flex-col gap-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900">
                                                            🏢 {c.propertyName === 'all' ? '전체 숙소' : c.propertyName}
                                                        </span>
                                                        <span
                                                            className={`text-[11px] font-black px-2 py-0.5 rounded-md text-white ${
                                                                c.campaignKind === 'promotion'
                                                                    ? 'bg-blue-600'
                                                                    : 'bg-orange-600'
                                                            }`}
                                                        >
                                                            {c.campaignKind === 'promotion' ? '🏷️ ' : '📣 '}
                                                            {formatCampaignBadgeText(c)}
                                                        </span>
                                                        <span
                                                            className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${statusInfo.cls}`}
                                                        >
                                                            {statusInfo.label}
                                                        </span>
                                                        {c.campaignKind === 'promotion' && (() => {
                                                            const st = parseStackingRule(c.note);
                                                            return (
                                                                <span
                                                                    className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                                                        st.mode === 'stackable'
                                                                            ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                                                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                                    }`}
                                                                >
                                                                    {st.mode === 'stackable' ? '🔗 중복 가능' : '1️⃣ 단독(비중복)'}
                                                                    {st.effectiveOverridePct !== null
                                                                        ? ` · 실효 ${st.effectiveOverridePct}%`
                                                                        : ''}
                                                                </span>
                                                            );
                                                        })()}
                                                        {report && (
                                                            <span
                                                                className={`text-[11px] font-black px-2 py-0.5 rounded-md border ${getVerdictStyle(
                                                                    report.verdict
                                                                )}`}
                                                            >
                                                                {report.verdictLabel}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <h4 className="text-sm md:text-base font-black text-gray-900 dark:text-slate-100 mt-0.5">
                                                        {c.title}
                                                    </h4>

                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-500 dark:text-slate-400 font-mono">
                                                        <span>
                                                            적용: {c.startDate} ~ {c.endDate || '상시 진행'}
                                                        </span>
                                                        {(c.stayStartDate || c.stayEndDate) && (
                                                            <span className="text-blue-600 dark:text-blue-400 font-bold">
                                                                투숙 대상: {c.stayStartDate || '-'} ~{' '}
                                                                {c.stayEndDate || '-'}
                                                            </span>
                                                        )}
                                                        {cleanMemo && (
                                                            <span className="font-sans text-gray-600 dark:text-slate-300">
                                                                · {cleanMemo}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* 우측 빠른 액션 버튼 */}
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {c.status === 'active' ? (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={async () => {
                                                                setBusyId(c.id);
                                                                await onQuickStatusChange(c, 'paused');
                                                                setBusyId(null);
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 cursor-pointer"
                                                        >
                                                            중지
                                                        </button>
                                                    ) : c.status !== 'ended' ? (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={async () => {
                                                                setBusyId(c.id);
                                                                await onQuickStatusChange(c, 'active');
                                                                setBusyId(null);
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-pointer"
                                                        >
                                                            재개
                                                        </button>
                                                    ) : null}
                                                    {c.status !== 'ended' && (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={async () => {
                                                                setBusyId(c.id);
                                                                await onQuickStatusChange(c, 'ended');
                                                                setBusyId(null);
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 text-gray-700 dark:text-slate-300 cursor-pointer"
                                                        >
                                                            종료
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => onEditCampaign(c)}
                                                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 cursor-pointer"
                                                    >
                                                        수정
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isBusy}
                                                        onClick={async () => {
                                                            if (!confirm(`"${c.title}" 캠페인을 삭제하시겠습니까?`)) return;
                                                            setBusyId(c.id);
                                                            await onDeleteCampaign(c.id);
                                                            setBusyId(null);
                                                        }}
                                                        className="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                                                    >
                                                        삭제
                                                    </button>
                                                </div>
                                            </div>

                                            {/* 🏆 OTA 파트너 콘솔 공식 실적 배너 (Ego 연동 데이터) */}
                                            {officialStats && (
                                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-xs">
                                                    <div className="flex items-center gap-2 font-black text-indigo-900 dark:text-indigo-200">
                                                        <span>🏆</span>
                                                        <span>
                                                            {getChannelDisplayName(c.apiSourceId)} 공식 프로모션 실적 (
                                                            {officialStats.periodLabel})
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-3 font-mono font-black text-indigo-800 dark:text-indigo-200">
                                                        <span>{officialStats.bookingsLabel}</span>
                                                        <span>·</span>
                                                        <span>{officialStats.nightsLabel}</span>
                                                        <span>·</span>
                                                        <span className="text-emerald-700 dark:text-emerald-300">
                                                            {officialStats.revenueLabel}
                                                        </span>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Before / During / After 핵심 지표 그리드 (우리 DB 실시간 계산) */}
                                            {report && (
                                                <>
                                                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700/70">
                                                            <div className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                가동률 ({metricMode === 'booking' ? '유입환산' : '실투숙'})
                                                            </div>
                                                            <div className="flex items-baseline gap-1.5 mt-1">
                                                                <span className="text-base font-black font-mono text-gray-900 dark:text-slate-100">
                                                                    {report.during.occupancyPct}%
                                                                </span>
                                                                <span
                                                                    className={`text-xs font-black font-mono ${
                                                                        report.occDiffPctPoint >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                                            : 'text-rose-600 dark:text-rose-400'
                                                                    }`}
                                                                >
                                                                    {formatSigned(report.occDiffPctPoint, '%p')}
                                                                </span>
                                                            </div>
                                                            <div className="text-[10px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                                                전 {report.before.occupancyPct}%
                                                                {report.after ? ` · 후 ${report.after.occupancyPct}%` : ''}
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700/70">
                                                            <div className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                일평균 유입 (채널 / 전체)
                                                            </div>
                                                            <div className="flex items-baseline gap-1.5 mt-1">
                                                                <span className="text-base font-black font-mono text-gray-900 dark:text-slate-100">
                                                                    {report.during.pickupNightsPerDay}박
                                                                </span>
                                                                <span
                                                                    className={`text-xs font-black font-mono ${
                                                                        report.channelPickupDiffPct >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                                            : 'text-rose-600 dark:text-rose-400'
                                                                    }`}
                                                                >
                                                                    {formatSigned(report.channelPickupDiffPct, '%')}
                                                                </span>
                                                            </div>
                                                            <div className="text-[10px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                                                숙소전체 {report.during.totalPropertyPickupPerDay}박/일 (
                                                                {formatSigned(report.propertyPickupDiffPct, '%')})
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700/70">
                                                            <div className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                실수령 ADR (박당 단가)
                                                            </div>
                                                            <div className="flex items-baseline gap-1.5 mt-1">
                                                                <span className="text-base font-black font-mono text-gray-900 dark:text-slate-100">
                                                                    ₩{report.during.adr.toLocaleString()}
                                                                </span>
                                                                <span
                                                                    className={`text-xs font-black font-mono ${
                                                                        report.adrDiffPct >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                                            : 'text-rose-600 dark:text-rose-400'
                                                                    }`}
                                                                >
                                                                    {formatSigned(report.adrDiffPct, '%')}
                                                                </span>
                                                            </div>
                                                            <div className="text-[10px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                                                전 ₩{report.before.adr.toLocaleString()}
                                                                {report.after ? ` · 후 ₩${report.after.adr.toLocaleString()}` : ''}
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700/70">
                                                            <div className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                RevPAR (객실당 일수익)
                                                            </div>
                                                            <div className="flex items-baseline gap-1.5 mt-1">
                                                                <span className="text-base font-black font-mono text-gray-900 dark:text-slate-100">
                                                                    ₩{report.during.revPar.toLocaleString()}
                                                                </span>
                                                                <span
                                                                    className={`text-xs font-black font-mono ${
                                                                        report.revParDiffPct >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                                            : 'text-rose-600 dark:text-rose-400'
                                                                    }`}
                                                                >
                                                                    {formatSigned(report.revParDiffPct, '%')}
                                                                </span>
                                                            </div>
                                                            <div className="text-[10px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                                                전 ₩{report.before.revPar.toLocaleString()}
                                                            </div>
                                                        </div>

                                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700/70 col-span-2 lg:col-span-1">
                                                            <div className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                {c.campaignKind === 'ad' ? '광고비 / ROAS' : '기간 채널 실매출'}
                                                            </div>
                                                            {c.campaignKind === 'ad' ? (
                                                                <>
                                                                    <div className="flex items-baseline gap-1.5 mt-1">
                                                                        <span className="text-base font-black font-mono text-orange-600 dark:text-orange-400">
                                                                            {report.roas !== null ? `${report.roas}%` : '-'}
                                                                        </span>
                                                                        <span className="text-[10px] font-bold text-gray-500">
                                                                            ROAS
                                                                        </span>
                                                                    </div>
                                                                    <div className="text-[10px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                                                        광고비 ₩{report.estimatedAdCost.toLocaleString()} / 매출 ₩
                                                                        {Math.round(report.during.netRevenue / 10000).toLocaleString()}만
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <div className="text-base font-black font-mono text-gray-900 dark:text-slate-100 mt-1">
                                                                        ₩
                                                                        {Math.round(
                                                                            report.during.netRevenue / 10000
                                                                        ).toLocaleString()}
                                                                        만 ({report.during.bookingsCount}건)
                                                                    </div>
                                                                    <div
                                                                        className={`text-[10px] font-black font-mono mt-0.5 ${
                                                                            report.incrementalNetRevenue >= 0
                                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                                : 'text-rose-600 dark:text-rose-400'
                                                                        }`}
                                                                    >
                                                                        증분 {report.incrementalNetRevenue >= 0 ? '+' : ''}₩
                                                                        {report.incrementalNetRevenue.toLocaleString()}
                                                                    </div>
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="text-[11px] font-medium text-gray-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-800/40 px-3 py-2 rounded-lg border border-gray-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                                                        <span>💡 {report.insightText}</span>
                                                        <span className="text-[10px] font-mono text-gray-400">
                                                            비교구간: 전({report.beforePeriod.start}~{report.beforePeriod.end}) vs
                                                            중({report.duringPeriod.start}~{report.duringPeriod.end},{' '}
                                                            {report.during.days}일)
                                                        </span>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
