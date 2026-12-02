'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import AppSidebar from '../components/layout/AppSidebar';
import { useAuth } from '../hooks/useAuth';
import { Booking, OtaAdCharge } from '../types';
import { getKSTTodayStr } from '../utils/dateUtils';
import type { CampaignKind, CampaignStatus, PromoAdCampaignItem } from '../api/promotions/route';
import {
    buildMonthlyCalendarMetrics,
    buildOtaChannelSummary,
    buildPropertyActiveMatrix,
    CampaignPerformanceReport,
    CompareWindowOption,
    evaluateCampaignPerformance,
    formatCampaignBadgeText,
    getChannelDisplayName,
    MAIN_OTA_CHANNELS,
    MetricBasisMode,
    OTA_CHANNEL_OPTIONS,
    PROPERTY_FILTER_OPTIONS,
} from '../utils/promotionAnalytics';
import CampaignFormModal, { CampaignFormSubmitData } from '../components/promotions/CampaignFormModal';
import PromotionCalendarView from '../components/promotions/PromotionCalendarView';
import CampaignPerformanceView from '../components/promotions/CampaignPerformanceView';

type SubTab = 'summary' | 'calendar' | 'performance';

function PromotionsSkeleton() {
    return (
        <div className="flex flex-col gap-4 animate-pulse">
            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-center gap-3">
                <div className="w-5 h-5 rounded-full border-2 border-blue-600 border-t-transparent animate-spin shrink-0" />
                <span className="text-xs font-black text-blue-800 dark:text-blue-200">
                    프로모션·유료광고 캠페인 및 예약 성과 데이터를 불러오는 중입니다...
                </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((i) => (
                    <div
                        key={i}
                        className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 p-4"
                    >
                        <div className="h-3 w-24 bg-gray-200 dark:bg-slate-800 rounded mb-3" />
                        <div className="h-6 w-32 bg-gray-200 dark:bg-slate-800 rounded" />
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((i) => (
                    <div
                        key={i}
                        className="h-44 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 p-4"
                    />
                ))}
            </div>
        </div>
    );
}

export default function PromotionsPage() {
    const auth = useAuth();
    const todayStr = useMemo(() => getKSTTodayStr(), []);
    const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

    // 데이터 상태
    const [loading, setLoading] = useState(true);
    const [tableReady, setTableReady] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [campaigns, setCampaigns] = useState<PromoAdCampaignItem[]>([]);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [adCharges, setAdCharges] = useState<OtaAdCharge[]>([]);

    // 필터 & 뷰 상태
    const [activeTab, setActiveTab] = useState<SubTab>('summary');
    const [propertyFilter, setPropertyFilter] = useState<string>('all');
    const [channelFilter, setChannelFilter] = useState<number>(0);
    const [metricMode, setMetricMode] = useState<MetricBasisMode>('booking');
    const [compareWindow, setCompareWindow] = useState<CompareWindowOption>('14d');
    const [yearMonth, setYearMonth] = useState<string>(() => todayStr.slice(0, 7));

    // 모달 상태
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingCampaign, setEditingCampaign] = useState<PromoAdCampaignItem | null>(null);
    const [defaultFormKind, setDefaultFormKind] = useState<CampaignKind>('promotion');

    // 광고비 원장 빠른 입력 상태
    const [showChargeForm, setShowChargeForm] = useState(false);
    const [chargeChannel, setChargeChannel] = useState<number>(53);
    const [chargeProperty, setChargeProperty] = useState<string>('all');
    const [chargeDate, setChargeDate] = useState<string>(todayStr);
    const [chargeAmount, setChargeAmount] = useState<string>('');
    const [chargeMethod, setChargeMethod] = useState<'settlement_deduction' | 'card'>('settlement_deduction');
    const [chargeNote, setChargeNote] = useState<string>('');
    const [isSavingCharge, setIsSavingCharge] = useState(false);

    const fetchAll = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const startAdRange = `${todayStr.slice(0, 4)}-01-01`;
            const endAdRange = `${todayStr.slice(0, 4)}-12-31`;

            const [promoRes, resvRes, adsRes] = await Promise.all([
                fetch('/api/promotions', { cache: 'no-store' }),
                fetch('/api/reservations?scope=analytics', { cache: 'no-store' }),
                fetch(`/api/analytics/ads?startDate=${startAdRange}&endDate=${endAdRange}`, {
                    cache: 'no-store',
                }),
            ]);

            const promoJson = await promoRes.json();
            if (!promoRes.ok || !promoJson.success) {
                throw new Error(promoJson.error || '프로모션 데이터를 불러오지 못했습니다.');
            }
            setTableReady(promoJson.tableReady !== false);
            setCampaigns(Array.isArray(promoJson.campaigns) ? promoJson.campaigns : []);

            const resvJson = await resvRes.json();
            if (resvJson.success && Array.isArray(resvJson.data)) {
                setBookings(resvJson.data);
            }

            const adsJson = await adsRes.json();
            if (adsJson.success && Array.isArray(adsJson.charges)) {
                setAdCharges(adsJson.charges);
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : '데이터를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setLoading(false);
        }
    }, [todayStr]);

    useEffect(() => {
        if (!auth.isAdmin) return;
        const timer = setTimeout(() => {
            void fetchAll();
        }, 0);
        return () => clearTimeout(timer);
    }, [auth.isAdmin, fetchAll]);

    // 필터 적용된 캠페인 목록
    const filteredCampaigns = useMemo(() => {
        return campaigns.filter((c) => {
            const propOk =
                propertyFilter === 'all' || c.propertyName === 'all' || c.propertyName === propertyFilter;
            const chOk = channelFilter === 0 || c.apiSourceId === 0 || Number(c.apiSourceId) === channelFilter;
            return propOk && chOk;
        });
    }, [campaigns, propertyFilter, channelFilter]);

    // 전체 캠페인 성과 리포트 계산 (OTA 요약 카드 + 필터 뷰 공용)
    const allReportsMap = useMemo(() => {
        const map = new Map<string, CampaignPerformanceReport>();
        for (const c of campaigns) {
            map.set(c.id, evaluateCampaignPerformance(c, bookings, adCharges, metricMode, compareWindow));
        }
        return map;
    }, [campaigns, bookings, adCharges, metricMode, compareWindow]);

    const reportsMap = useMemo(() => {
        const map = new Map<string, CampaignPerformanceReport>();
        for (const c of filteredCampaigns) {
            const rep = allReportsMap.get(c.id);
            if (rep) map.set(c.id, rep);
        }
        return map;
    }, [filteredCampaigns, allReportsMap]);

    // OTA 채널별 현황·성과 요약 (전체 캠페인 기준, 숙소 필터 반영)
    const otaChannelSummary = useMemo(() => {
        const propScoped = campaigns.filter(
            (c) => propertyFilter === 'all' || c.propertyName === 'all' || c.propertyName === propertyFilter
        );
        return buildOtaChannelSummary(propScoped, allReportsMap);
    }, [campaigns, propertyFilter, allReportsMap]);

    // 숙소별 현재 활성 프로모션·광고 매트릭스 (선택한 OTA 채널 필터 반영)
    const propertyMatrix = useMemo(
        () => buildPropertyActiveMatrix(filteredCampaigns, todayStr),
        [filteredCampaigns, todayStr]
    );

    // 월간 캘린더 일자별 지표
    const monthlyCalendarMetrics = useMemo(
        () =>
            buildMonthlyCalendarMetrics(
                yearMonth,
                bookings,
                campaigns,
                adCharges,
                propertyFilter,
                channelFilter
            ),
        [yearMonth, bookings, campaigns, adCharges, propertyFilter, channelFilter]
    );

    // 상단 KPI 요약 집계
    const kpiSummary = useMemo(() => {
        const activePromos = filteredCampaigns.filter(
            (c) => c.campaignKind === 'promotion' && c.status === 'active'
        );
        const activeAds = filteredCampaigns.filter(
            (c) => c.campaignKind === 'ad' && c.status === 'active'
        );

        const thisYm = todayStr.slice(0, 7);
        const monthAdSpend = adCharges
            .filter((ch) => {
                if (!ch.chargeDate.startsWith(thisYm)) return false;
                const propOk =
                    propertyFilter === 'all' ||
                    ch.targetProperty === 'all' ||
                    ch.targetProperty === propertyFilter;
                const chOk = channelFilter === 0 || Number(ch.apiSourceId) === channelFilter;
                return propOk && chOk;
            })
            .reduce((sum, ch) => sum + (Number(ch.amount) || 0), 0);

        const evaluated = Array.from(reportsMap.values()).filter((r) => r.verdict !== 'pending');
        const avgOccDiff =
            evaluated.length > 0
                ? Math.round(
                      (evaluated.reduce((s, r) => s + r.occDiffPctPoint, 0) / evaluated.length) * 10
                  ) / 10
                : 0;
        const avgRevParDiff =
            evaluated.length > 0
                ? Math.round(
                      (evaluated.reduce((s, r) => s + r.revParDiffPct, 0) / evaluated.length) * 10
                  ) / 10
                : 0;
        const avgAdrDiff =
            evaluated.length > 0
                ? Math.round(
                      (evaluated.reduce((s, r) => s + r.adrDiffPct, 0) / evaluated.length) * 10
                  ) / 10
                : 0;

        return {
            activePromoCount: activePromos.length,
            activeAdCount: activeAds.length,
            monthAdSpend,
            evaluatedCount: evaluated.length,
            avgOccDiff,
            avgRevParDiff,
            avgAdrDiff,
        };
    }, [filteredCampaigns, adCharges, todayStr, propertyFilter, channelFilter, reportsMap]);

    // 캠페인 생성 / 수정 핸들러
    const handleSaveCampaign = async (
        data: CampaignFormSubmitData
    ): Promise<{ success: boolean; error?: string }> => {
        const isEdit = Boolean(data.id);
        const res = await fetch('/api/promotions', {
            method: isEdit ? 'PATCH' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
            return { success: false, error: json.error || '저장에 실패했습니다.' };
        }
        await fetchAll();
        return { success: true };
    };

    const handleQuickStatusChange = async (c: PromoAdCampaignItem, nextStatus: CampaignStatus) => {
        const res = await fetch('/api/promotions', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: c.id,
                quickStatusOnly: true,
                status: nextStatus,
                endDate: nextStatus === 'ended' && !c.endDate ? todayStr : c.endDate,
            }),
        });
        if (res.ok) {
            await fetchAll();
        }
    };

    const handleDeleteCampaign = async (id: string) => {
        const res = await fetch(`/api/promotions?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
        if (res.ok) {
            await fetchAll();
        }
    };

    const handleAddAdCharge = async (e: React.FormEvent) => {
        e.preventDefault();
        const amt = Number(chargeAmount.replace(/[^0-9]/g, ''));
        if (!amt || amt <= 0) return;
        setIsSavingCharge(true);
        try {
            const res = await fetch('/api/analytics/ads', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    apiSourceId: chargeChannel,
                    chargeDate,
                    amount: amt,
                    paymentMethod: chargeMethod,
                    targetProperty: chargeProperty,
                    note: chargeNote.trim(),
                }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                setChargeAmount('');
                setChargeNote('');
                setShowChargeForm(false);
                await fetchAll();
            } else {
                alert(json.error || '광고비 지출 등록에 실패했습니다.');
            }
        } finally {
            setIsSavingCharge(false);
        }
    };

    if (!auth.loading && !auth.isAdmin) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-slate-950 p-6">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-8 max-w-md text-center">
                    <div className="text-3xl mb-3">🔒</div>
                    <h1 className="text-base font-black text-gray-900 dark:text-slate-100">
                        최고관리자 전용 페이지
                    </h1>
                    <p className="text-xs text-gray-500 dark:text-slate-400 mt-1.5">
                        프로모션 및 유료광고 성과 추적은 최고관리자(admin) 계정으로만 이용할 수 있습니다.
                    </p>
                    <Link
                        href="/"
                        className="inline-block mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-black"
                    >
                        스케줄 달력으로 돌아가기
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-h-screen bg-gray-100 dark:bg-slate-950 transition-colors duration-200">
            <AppSidebar
                isMobileOpen={isMobileSidebarOpen}
                onCloseMobile={() => setIsMobileSidebarOpen(false)}
            />

            <div className="flex-1 flex flex-col min-w-0">
                {/* 상단 헤더 */}
                <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-gray-200 dark:border-slate-800 px-3 md:px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <button
                                type="button"
                                onClick={() => setIsMobileSidebarOpen(true)}
                                className="md:hidden p-2 rounded-lg bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200"
                                aria-label="메뉴 열기"
                            >
                                ☰
                            </button>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h1 className="text-base md:text-lg font-black text-gray-900 dark:text-slate-100">
                                        📣 프로모션 · 유료광고 관리
                                    </h1>
                                    <span className="hidden sm:inline-block text-[10px] font-black px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/70 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800">
                                        성과 추적 & 캘린더
                                    </span>
                                </div>
                                <p className="text-[11px] text-gray-500 dark:text-slate-400 font-medium">
                                    숙소·채널별 프로모션(% 할인) 및 CPC·CPB 광고 집행 이력과 가동률·ADR·RevPAR 성과를 누적 추적합니다.
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingCampaign(null);
                                    setDefaultFormKind('promotion');
                                    setIsFormOpen(true);
                                }}
                                className="px-3 py-1.5 rounded-lg text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition cursor-pointer"
                            >
                                + 프로모션 등록
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingCampaign(null);
                                    setDefaultFormKind('ad');
                                    setIsFormOpen(true);
                                }}
                                className="px-3 py-1.5 rounded-lg text-xs font-black bg-orange-600 hover:bg-orange-700 text-white shadow-sm transition cursor-pointer"
                            >
                                + 유료광고 등록
                            </button>
                        </div>
                    </div>

                    {/* 필터 & 서브 탭 바 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-gray-100 dark:border-slate-800">
                        {/* 3개 뷰 탭 */}
                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-slate-800 p-1 rounded-xl">
                            {(
                                [
                                    { id: 'summary', label: '📊 대시보드 요약' },
                                    { id: 'calendar', label: '📅 달력 / 타임라인' },
                                    { id: 'performance', label: '🎯 성과 추적' },
                                ] as { id: SubTab; label: string }[]
                            ).map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setActiveTab(t.id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                        activeTab === t.id
                                            ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-2xs'
                                            : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>

                        {/* 숙소 + 새로고침 */}
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={propertyFilter}
                                onChange={(e) => setPropertyFilter(e.target.value)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-200"
                            >
                                {PROPERTY_FILTER_OPTIONS.map((p) => (
                                    <option key={p.key} value={p.key}>
                                        🏢 {p.label}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={fetchAll}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 cursor-pointer"
                                title="데이터 새로고침"
                            >
                                🔄
                            </button>
                        </div>
                    </div>

                    {/* 🌐 OTA 채널별 빠른 분류 칩 바 */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5 pt-2 border-t border-gray-100 dark:border-slate-800/80">
                        <button
                            type="button"
                            onClick={() => setChannelFilter(0)}
                            className={`px-3 py-1 rounded-full text-xs font-black transition cursor-pointer border ${
                                channelFilter === 0
                                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                                    : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'
                            }`}
                        >
                            🌐 전체 OTA ({campaigns.length})
                        </button>
                        {MAIN_OTA_CHANNELS.map((ch) => {
                            const cnt = campaigns.filter((c) => Number(c.apiSourceId) === ch.id).length;
                            if (cnt === 0) return null;
                            const isSelected = channelFilter === ch.id;
                            return (
                                <button
                                    key={ch.id}
                                    type="button"
                                    onClick={() => setChannelFilter(isSelected ? 0 : ch.id)}
                                    className={`px-3 py-1 rounded-full text-xs font-black transition cursor-pointer border flex items-center gap-1.5 ${
                                        isSelected
                                            ? 'text-white border-transparent shadow-xs'
                                            : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
                                    }`}
                                    style={isSelected ? { backgroundColor: ch.color } : undefined}
                                >
                                    <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: isSelected ? '#ffffff' : ch.color }}
                                    />
                                    <span>{ch.name}</span>
                                    <span className="opacity-80 font-mono">({cnt})</span>
                                </button>
                            );
                        })}
                    </div>
                </header>

                {/* 본문 */}
                <main className="p-3 md:p-5 flex-1 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
                    {error && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-bold">
                            🚨 {error}
                        </div>
                    )}

                    {!loading && !tableReady && (
                        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs leading-relaxed font-bold">
                            ⚠️ <code className="font-mono">promo_ad_campaigns</code> 테이블이 아직 Supabase에 생성되지
                            않았습니다. Supabase SQL Editor에서{' '}
                            <code className="font-mono">202612020001_create_promo_ad_campaigns.sql</code> 마이그레이션을
                            실행해 주세요.
                        </div>
                    )}

                    {loading && bookings.length === 0 ? (
                        <PromotionsSkeleton />
                    ) : (
                        <>
                            {activeTab === 'summary' && (
                                <div className="flex flex-col gap-5">
                                    {/* 1. 상단 4대 KPI 카드 */}
                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4">
                                            <div className="text-[11px] font-bold text-gray-500 dark:text-slate-400">
                                                현재 활성 캠페인
                                            </div>
                                            <div className="text-xl font-black text-gray-900 dark:text-slate-100 mt-1 font-mono">
                                                {kpiSummary.activePromoCount + kpiSummary.activeAdCount}건
                                            </div>
                                            <div className="flex items-center gap-2 mt-1.5 text-[11px] font-bold">
                                                <span className="text-blue-600 dark:text-blue-400">
                                                    프로모션 {kpiSummary.activePromoCount}
                                                </span>
                                                <span className="text-gray-300 dark:text-slate-700">|</span>
                                                <span className="text-orange-600 dark:text-orange-400">
                                                    유료광고 {kpiSummary.activeAdCount}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4">
                                            <div className="text-[11px] font-bold text-gray-500 dark:text-slate-400">
                                                이번 달 실지출 광고비 ({todayStr.slice(0, 7)})
                                            </div>
                                            <div className="text-xl font-black text-orange-600 dark:text-orange-400 mt-1 font-mono">
                                                ₩{kpiSummary.monthAdSpend.toLocaleString()}
                                            </div>
                                            <div className="text-[11px] text-gray-500 dark:text-slate-400 mt-1.5 font-medium">
                                                ota_ad_charges 원장 실시간 연동
                                            </div>
                                        </div>

                                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4">
                                            <div className="text-[11px] font-bold text-gray-500 dark:text-slate-400">
                                                캠페인 적용 평균 가동률 변화
                                            </div>
                                            <div
                                                className={`text-xl font-black mt-1 font-mono ${
                                                    kpiSummary.avgOccDiff >= 0
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-rose-600 dark:text-rose-400'
                                                }`}
                                            >
                                                {kpiSummary.avgOccDiff >= 0 ? '+' : ''}
                                                {kpiSummary.avgOccDiff}%p
                                            </div>
                                            <div className="text-[11px] text-gray-500 dark:text-slate-400 mt-1.5 font-medium">
                                                판정 완료 캠페인 {kpiSummary.evaluatedCount}건 기준
                                            </div>
                                        </div>

                                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4">
                                            <div className="text-[11px] font-bold text-gray-500 dark:text-slate-400">
                                                평균 ADR / RevPAR 변화
                                            </div>
                                            <div className="flex items-baseline gap-2 mt-1 font-mono">
                                                <span
                                                    className={`text-lg font-black ${
                                                        kpiSummary.avgRevParDiff >= 0
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-rose-600 dark:text-rose-400'
                                                    }`}
                                                >
                                                    RevPAR {kpiSummary.avgRevParDiff >= 0 ? '+' : ''}
                                                    {kpiSummary.avgRevParDiff}%
                                                </span>
                                            </div>
                                            <div className="text-[11px] text-gray-500 dark:text-slate-400 mt-1.5 font-mono">
                                                ADR {kpiSummary.avgAdrDiff >= 0 ? '+' : ''}
                                                {kpiSummary.avgAdrDiff}% ({metricMode === 'booking' ? '예약유입' : '투숙실적'})
                                            </div>
                                        </div>
                                    </div>

                                    {/* 1.5 OTA 채널별 프로모션·광고 요약 카드 */}
                                    {otaChannelSummary.length > 0 && (
                                        <section className="flex flex-col gap-2.5">
                                            <div className="flex items-center justify-between">
                                                <h2 className="text-sm font-black text-gray-900 dark:text-slate-100">
                                                    🌐 OTA 채널별 프로모션 · 광고 현황 (클릭하여 채널별 필터)
                                                </h2>
                                                <span className="text-[11px] text-gray-500 dark:text-slate-400 font-medium">
                                                    OTA 콘솔 공식 프로모션 매출 합계 + 시작일 전후 평균 변화
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                                {otaChannelSummary.map((ota) => {
                                                    const isSelected = channelFilter === ota.apiSourceId;
                                                    return (
                                                        <button
                                                            key={ota.apiSourceId}
                                                            type="button"
                                                            onClick={() =>
                                                                setChannelFilter(isSelected ? 0 : ota.apiSourceId)
                                                            }
                                                            className={`text-left p-4 rounded-2xl border transition cursor-pointer flex flex-col gap-2 ${
                                                                isSelected
                                                                    ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-500 ring-2 ring-blue-500/30'
                                                                    : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-800 hover:border-blue-400'
                                                            }`}
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <div className="flex items-center gap-2">
                                                                    <span
                                                                        className="w-3 h-3 rounded-full shrink-0"
                                                                        style={{ backgroundColor: ota.color }}
                                                                    />
                                                                    <span className="text-sm font-black text-gray-900 dark:text-slate-100">
                                                                        {ota.channelName}
                                                                    </span>
                                                                </div>
                                                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300">
                                                                    프로모션 {ota.activePromos} · 광고 {ota.activeAds}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-baseline justify-between pt-1">
                                                                <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                    OTA 공식 프로모션 매출
                                                                </span>
                                                                <span className="text-sm font-black font-mono text-indigo-700 dark:text-indigo-300">
                                                                    {ota.officialPromoRevenue > 0
                                                                        ? `₩${Math.round(ota.officialPromoRevenue / 10000).toLocaleString()}만`
                                                                        : '-'}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center justify-between text-[11px] font-mono pt-1.5 border-t border-gray-100 dark:border-slate-800">
                                                                <span
                                                                    className={
                                                                        ota.avgOccDiffPctPoint >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400 font-black'
                                                                            : 'text-rose-600 dark:text-rose-400 font-black'
                                                                    }
                                                                >
                                                                    가동률 {ota.avgOccDiffPctPoint >= 0 ? '+' : ''}
                                                                    {ota.avgOccDiffPctPoint}%p
                                                                </span>
                                                                <span
                                                                    className={
                                                                        ota.avgRevParDiffPct >= 0
                                                                            ? 'text-emerald-600 dark:text-emerald-400 font-black'
                                                                            : 'text-rose-600 dark:text-rose-400 font-black'
                                                                    }
                                                                >
                                                                    RevPAR {ota.avgRevParDiffPct >= 0 ? '+' : ''}
                                                                    {ota.avgRevParDiffPct}%
                                                                </span>
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {/* 2. 숙소별 현재 프로모션·광고 현황 매트릭스 */}
                                    <section className="flex flex-col gap-2.5">
                                        <div className="flex items-center justify-between">
                                            <h2 className="text-sm font-black text-gray-900 dark:text-slate-100">
                                                🏢 숙소별 현재 적용 중인 프로모션 · 유료광고 현황
                                            </h2>
                                            <span className="text-[11px] text-gray-500 dark:text-slate-400 font-medium">
                                                오늘({todayStr}) 기준 · 중복/비중복 복리 규칙 반영 (30% 초과 시 주의 배지)
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                            {propertyMatrix.map((prop) => (
                                                <div
                                                    key={prop.propertyName}
                                                    className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4 flex flex-col gap-3"
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-sm font-black text-gray-900 dark:text-slate-100">
                                                                {prop.propertyName}
                                                            </span>
                                                            <span className="text-[11px] font-bold text-gray-400">
                                                                ({prop.unitCount}개 호실)
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            {prop.maxStackedDiscountPct > 0 && (
                                                                <span
                                                                    className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                                                        prop.hasStackWarning
                                                                            ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                                                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                                                    }`}
                                                                >
                                                                    {prop.hasStackWarning
                                                                        ? `⚠️ 실효 최대 ${prop.maxStackedDiscountPct}% (30% 초과)`
                                                                        : `✅ 실효 최대 ${prop.maxStackedDiscountPct}%`}
                                                                </span>
                                                            )}
                                                            {prop.totalCpbAddPct > 0 && (
                                                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300 border border-orange-300 dark:border-orange-800">
                                                                    CPB +{prop.totalCpbAddPct}%
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* 활성 프로모션 목록 */}
                                                    <div className="flex flex-col gap-1.5">
                                                        <span className="text-[11px] font-black text-blue-700 dark:text-blue-400">
                                                            🏷️ 진행 중 프로모션 ({prop.activePromotions.length})
                                                        </span>
                                                        {prop.activePromotions.length === 0 ? (
                                                            <span className="text-[11px] text-gray-400">
                                                                적용 중인 프로모션 없음
                                                            </span>
                                                        ) : (
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {prop.activePromotions.map((p) => (
                                                                    <button
                                                                        key={p.id}
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditingCampaign(p);
                                                                            setIsFormOpen(true);
                                                                        }}
                                                                        className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 text-[11px] font-bold text-blue-900 dark:text-blue-200 cursor-pointer text-left"
                                                                    >
                                                                        [{getChannelDisplayName(p.apiSourceId)}]{' '}
                                                                        {formatCampaignBadgeText(p)} · {p.title}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* 활성 유료광고 목록 */}
                                                    <div className="flex flex-col gap-1.5 pt-2 border-t border-gray-100 dark:border-slate-800">
                                                        <span className="text-[11px] font-black text-orange-700 dark:text-orange-400">
                                                            📣 진행 중 유료광고 ({prop.activeAds.length})
                                                        </span>
                                                        {prop.activeAds.length === 0 ? (
                                                            <span className="text-[11px] text-gray-400">
                                                                집행 중인 유료광고 없음
                                                            </span>
                                                        ) : (
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {prop.activeAds.map((a) => (
                                                                    <button
                                                                        key={a.id}
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditingCampaign(a);
                                                                            setIsFormOpen(true);
                                                                        }}
                                                                        className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/60 dark:hover:bg-orange-900/60 border border-orange-200 dark:border-orange-800 text-[11px] font-bold text-orange-900 dark:text-orange-200 cursor-pointer text-left"
                                                                    >
                                                                        [{getChannelDisplayName(a.apiSourceId)}]{' '}
                                                                        {formatCampaignBadgeText(a)} · {a.title}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    {/* 3. 실제 광고비 지출 원장 (ota_ad_charges 연동 빠른 기록) */}
                                    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-4 flex flex-col gap-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <h2 className="text-sm font-black text-gray-900 dark:text-slate-100">
                                                    💳 실제 광고비 충전·결제 원장 (CPC / 정액 지출)
                                                </h2>
                                                <p className="text-[11px] text-gray-500 dark:text-slate-400">
                                                    매출/통계 탭의 광고비 원장(`ota_ad_charges`)과 실시간으로 동기화되어 ROAS 계산에 자동 반영됩니다.
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setShowChargeForm((v) => !v)}
                                                className="px-3 py-1.5 rounded-lg text-xs font-black bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
                                            >
                                                {showChargeForm ? '닫기' : '+ 광고비 지출 기록'}
                                            </button>
                                        </div>

                                        {showChargeForm && (
                                            <form
                                                onSubmit={handleAddAdCharge}
                                                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end"
                                            >
                                                <div>
                                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                                        채널
                                                    </label>
                                                    <select
                                                        value={chargeChannel}
                                                        onChange={(e) => setChargeChannel(Number(e.target.value))}
                                                        className="w-full min-h-[36px] px-2 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    >
                                                        {OTA_CHANNEL_OPTIONS.filter((c) => c.id !== 0).map((c) => (
                                                            <option key={c.id} value={c.id}>
                                                                {c.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                                        숙소
                                                    </label>
                                                    <select
                                                        value={chargeProperty}
                                                        onChange={(e) => setChargeProperty(e.target.value)}
                                                        className="w-full min-h-[36px] px-2 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    >
                                                        {PROPERTY_FILTER_OPTIONS.map((p) => (
                                                            <option key={p.key} value={p.key}>
                                                                {p.label}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                                        결제일
                                                    </label>
                                                    <input
                                                        type="date"
                                                        required
                                                        value={chargeDate}
                                                        onChange={(e) => setChargeDate(e.target.value)}
                                                        className="w-full min-h-[36px] px-2 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                                        금액 (원)
                                                    </label>
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        required
                                                        placeholder="100000"
                                                        value={chargeAmount}
                                                        onChange={(e) =>
                                                            setChargeAmount(e.target.value.replace(/[^0-9]/g, ''))
                                                        }
                                                        className="w-full min-h-[36px] px-2 text-xs font-black font-mono rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                                        결제 방식
                                                    </label>
                                                    <select
                                                        value={chargeMethod}
                                                        onChange={(e) =>
                                                            setChargeMethod(
                                                                e.target.value as 'settlement_deduction' | 'card'
                                                            )
                                                        }
                                                        className="w-full min-h-[36px] px-2 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    >
                                                        <option value="settlement_deduction">정산금 차감</option>
                                                        <option value="card">카드 직접 결제</option>
                                                    </select>
                                                </div>
                                                <button
                                                    type="submit"
                                                    disabled={isSavingCharge}
                                                    className="min-h-[36px] px-3 rounded-md bg-orange-600 hover:bg-orange-700 text-white text-xs font-black cursor-pointer disabled:opacity-40"
                                                >
                                                    {isSavingCharge ? '저장중...' : '저장'}
                                                </button>
                                                <div className="sm:col-span-6">
                                                    <input
                                                        type="text"
                                                        placeholder="메모 (예: 트립닷컴 CPC 12월 1차 선충전)"
                                                        value={chargeNote}
                                                        onChange={(e) => setChargeNote(e.target.value)}
                                                        className="w-full min-h-[34px] px-2.5 text-xs rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                                                    />
                                                </div>
                                            </form>
                                        )}

                                        {adCharges.length === 0 ? (
                                            <p className="text-xs text-gray-400 py-2">
                                                올해 등록된 광고비 지출 내역이 없습니다.
                                            </p>
                                        ) : (
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-xs text-left border-collapse">
                                                    <thead>
                                                        <tr className="border-b border-gray-200 dark:border-slate-800 text-[11px] text-gray-500 dark:text-slate-400">
                                                            <th className="py-2 pr-3 font-bold">결제일</th>
                                                            <th className="py-2 pr-3 font-bold">채널</th>
                                                            <th className="py-2 pr-3 font-bold">숙소</th>
                                                            <th className="py-2 pr-3 font-bold">방식</th>
                                                            <th className="py-2 pr-3 font-bold text-right">금액</th>
                                                            <th className="py-2 font-bold">메모</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {adCharges.slice(0, 8).map((ch) => (
                                                            <tr
                                                                key={ch.id}
                                                                className="border-b border-gray-100 dark:border-slate-800/70"
                                                            >
                                                                <td className="py-2 pr-3 font-mono font-bold text-gray-700 dark:text-slate-300">
                                                                    {ch.chargeDate}
                                                                </td>
                                                                <td className="py-2 pr-3 font-bold text-gray-900 dark:text-slate-100">
                                                                    {ch.channelName}
                                                                </td>
                                                                <td className="py-2 pr-3 text-gray-600 dark:text-slate-300">
                                                                    {ch.targetProperty === 'all'
                                                                        ? '전체'
                                                                        : ch.targetProperty}
                                                                </td>
                                                                <td className="py-2 pr-3">
                                                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300">
                                                                        {ch.paymentMethod === 'card'
                                                                            ? '카드결제'
                                                                            : '정산차감'}
                                                                    </span>
                                                                </td>
                                                                <td className="py-2 pr-3 text-right font-mono font-black text-orange-600 dark:text-orange-400">
                                                                    ₩{Number(ch.amount).toLocaleString()}
                                                                </td>
                                                                <td className="py-2 text-gray-500 dark:text-slate-400 truncate max-w-[220px]">
                                                                    {ch.note || '-'}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </section>
                                </div>
                            )}

                            {activeTab === 'calendar' && (
                                <PromotionCalendarView
                                    yearMonth={yearMonth}
                                    onChangeYearMonth={setYearMonth}
                                    todayStr={todayStr}
                                    dailyMetrics={monthlyCalendarMetrics}
                                    campaigns={filteredCampaigns}
                                    propertyFilter={propertyFilter}
                                    onEditCampaign={(c) => {
                                        setEditingCampaign(c);
                                        setIsFormOpen(true);
                                    }}
                                />
                            )}

                            {activeTab === 'performance' && (
                                <CampaignPerformanceView
                                    campaigns={filteredCampaigns}
                                    reportsMap={reportsMap}
                                    metricMode={metricMode}
                                    onChangeMetricMode={setMetricMode}
                                    compareWindow={compareWindow}
                                    onChangeCompareWindow={setCompareWindow}
                                    onEditCampaign={(c) => {
                                        setEditingCampaign(c);
                                        setIsFormOpen(true);
                                    }}
                                    onQuickStatusChange={handleQuickStatusChange}
                                    onDeleteCampaign={handleDeleteCampaign}
                                />
                            )}
                        </>
                    )}
                </main>
            </div>

            {isFormOpen && (
                <CampaignFormModal
                    initialCampaign={editingCampaign}
                    defaultKind={defaultFormKind}
                    onClose={() => {
                        setIsFormOpen(false);
                        setEditingCampaign(null);
                    }}
                    onSubmit={handleSaveCampaign}
                />
            )}
        </div>
    );
}
