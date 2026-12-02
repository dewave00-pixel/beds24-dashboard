'use client';

import React, { useState, useMemo } from 'react';
import { PROPERTY_GROUPS } from '../../config';
import type { PromoAdCampaignItem } from '../../api/promotions/route';
import {
    DailyCalendarCellMetric,
    formatCampaignBadgeText,
    getChannelDisplayName,
    isCampaignActiveOnDate,
} from '../../utils/promotionAnalytics';

interface PromotionCalendarViewProps {
    yearMonth: string; // 'YYYY-MM'
    onChangeYearMonth: (nextMonth: string) => void;
    todayStr: string;
    dailyMetrics: DailyCalendarCellMetric[];
    campaigns: PromoAdCampaignItem[];
    propertyFilter: string;
    onEditCampaign: (c: PromoAdCampaignItem) => void;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function shiftYearMonth(ym: string, delta: number): string {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function PromotionCalendarView({
    yearMonth,
    onChangeYearMonth,
    todayStr,
    dailyMetrics,
    campaigns,
    propertyFilter,
    onEditCampaign,
}: PromotionCalendarViewProps) {
    const [calendarStyle, setCalendarStyle] = useState<'month' | 'timeline'>('month');
    const [selectedDateStr, setSelectedDateStr] = useState<string>(
        todayStr.startsWith(yearMonth) ? todayStr : `${yearMonth}-01`
    );

    const selectedCell = useMemo(
        () => dailyMetrics.find((m) => m.dateStr === selectedDateStr) || dailyMetrics[0] || null,
        [dailyMetrics, selectedDateStr]
    );

    const leadingEmptySlots = useMemo(() => {
        if (dailyMetrics.length === 0) return 0;
        return dailyMetrics[0].dayOfWeek;
    }, [dailyMetrics]);

    const visibleProperties = useMemo(() => {
        if (propertyFilter === 'all') return PROPERTY_GROUPS.map((g) => g.name);
        return [propertyFilter];
    }, [propertyFilter]);

    const getOccColorClass = (occ: number) => {
        if (occ >= 80) return 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
        if (occ >= 50) return 'bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800';
        if (occ >= 20) return 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
        return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
    };

    return (
        <div className="flex flex-col gap-4">
            {/* 상단 컨트롤 바 */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-gray-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => onChangeYearMonth(shiftYearMonth(yearMonth, -1))}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 cursor-pointer"
                    >
                        ◀ 이전 달
                    </button>
                    <span className="text-sm md:text-base font-black text-gray-900 dark:text-slate-100 font-mono px-2">
                        {yearMonth}
                    </span>
                    <button
                        type="button"
                        onClick={() => onChangeYearMonth(shiftYearMonth(yearMonth, 1))}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 cursor-pointer"
                    >
                        다음 달 ▶
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const thisYm = todayStr.slice(0, 7);
                            onChangeYearMonth(thisYm);
                            setSelectedDateStr(todayStr);
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 cursor-pointer"
                    >
                        오늘
                    </button>
                </div>

                {/* 뷰 모드 전환: 월간 달력 vs 숙소별 간트 타임라인 */}
                <div className="flex items-center gap-1 bg-gray-100 dark:bg-slate-800 p-1 rounded-lg">
                    <button
                        type="button"
                        onClick={() => setCalendarStyle('month')}
                        className={`px-3 py-1 rounded-md text-xs font-black transition cursor-pointer ${
                            calendarStyle === 'month'
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-2xs'
                                : 'text-gray-600 dark:text-slate-400'
                        }`}
                    >
                        📅 월간 달력
                    </button>
                    <button
                        type="button"
                        onClick={() => setCalendarStyle('timeline')}
                        className={`px-3 py-1 rounded-md text-xs font-black transition cursor-pointer ${
                            calendarStyle === 'timeline'
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-2xs'
                                : 'text-gray-600 dark:text-slate-400'
                        }`}
                    >
                        📊 숙소별 타임라인
                    </button>
                </div>
            </div>

            {/* 범례 */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-gray-600 dark:text-slate-400 px-1">
                <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" /> 프로모션 (% 할인)
                </span>
                <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs bg-orange-500 inline-block" /> 유료광고 (CPC/CPB/부스터)
                </span>
                <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> 가동률 80%+
                </span>
                <span className="text-gray-400">· 날짜를 클릭하면 하단에 해당 일자 캠페인·실적 상세가 열립니다.</span>
            </div>

            {calendarStyle === 'month' ? (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-800 overflow-x-auto">
                    <div className="min-w-[700px]">
                        {/* 요일 헤더 */}
                        <div className="grid grid-cols-7 border-b border-gray-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                            {WEEKDAYS.map((w, i) => (
                                <div
                                    key={w}
                                    className={`py-2 text-center text-xs font-black ${
                                        i === 0
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : i === 6
                                              ? 'text-blue-600 dark:text-blue-400'
                                              : 'text-gray-600 dark:text-slate-300'
                                    }`}
                                >
                                    {w}
                                </div>
                            ))}
                        </div>

                        {/* 날짜 그리드 */}
                        <div className="grid grid-cols-7">
                            {Array.from({ length: leadingEmptySlots }).map((_, idx) => (
                                <div
                                    key={`empty-${idx}`}
                                    className="min-h-[112px] border-b border-r border-gray-100 dark:border-slate-800/70 bg-slate-50/40 dark:bg-slate-950/30"
                                />
                            ))}

                            {dailyMetrics.map((cell) => {
                                const isToday = cell.dateStr === todayStr;
                                const isSelected = cell.dateStr === selectedDateStr;
                                return (
                                    <button
                                        key={cell.dateStr}
                                        type="button"
                                        onClick={() => setSelectedDateStr(cell.dateStr)}
                                        className={`min-h-[116px] p-1.5 border-b border-r border-gray-100 dark:border-slate-800/80 text-left flex flex-col justify-between transition cursor-pointer ${
                                            isSelected
                                                ? 'bg-blue-50/70 dark:bg-blue-950/40 ring-2 ring-inset ring-blue-500'
                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                        }`}
                                    >
                                        {/* 날짜 + 가동률 배지 */}
                                        <div className="flex items-center justify-between gap-1 w-full">
                                            <span
                                                className={`text-xs font-black px-1.5 py-0.5 rounded ${
                                                    isToday
                                                        ? 'bg-blue-600 text-white'
                                                        : cell.dayOfWeek === 0
                                                          ? 'text-rose-600 dark:text-rose-400'
                                                          : cell.dayOfWeek === 6
                                                            ? 'text-blue-600 dark:text-blue-400'
                                                            : 'text-gray-800 dark:text-slate-200'
                                                }`}
                                            >
                                                {cell.dayNum}
                                            </span>
                                            <span
                                                className={`text-[10px] font-black px-1.5 py-0.5 rounded border font-mono ${getOccColorClass(
                                                    cell.occupancyPct
                                                )}`}
                                            >
                                                {cell.occupancyPct}%
                                            </span>
                                        </div>

                                        {/* 활성 프로모션 / 광고 배지 */}
                                        <div className="flex flex-col gap-0.5 my-1 w-full">
                                            {cell.activePromotions.slice(0, 2).map((p) => (
                                                <div
                                                    key={p.id}
                                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 truncate"
                                                    title={`${p.title} (${getChannelDisplayName(p.apiSourceId)})`}
                                                >
                                                    🏷️ {formatCampaignBadgeText(p)}
                                                </div>
                                            ))}
                                            {cell.activeAds.slice(0, 2).map((a) => (
                                                <div
                                                    key={a.id}
                                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-900/60 text-orange-800 dark:text-orange-200 truncate"
                                                    title={`${a.title} (${getChannelDisplayName(a.apiSourceId)})`}
                                                >
                                                    📣 {formatCampaignBadgeText(a)}
                                                </div>
                                            ))}
                                            {cell.activePromotions.length + cell.activeAds.length > 4 && (
                                                <span className="text-[9px] font-bold text-gray-500 dark:text-slate-400 pl-1">
                                                    +{cell.activePromotions.length + cell.activeAds.length - 4}개 더보기
                                                </span>
                                            )}
                                        </div>

                                        {/* 하단: ADR & Pick-up */}
                                        <div className="flex items-center justify-between text-[10px] font-mono text-gray-500 dark:text-slate-400 w-full pt-1 border-t border-gray-100 dark:border-slate-800/60">
                                            <span>
                                                {cell.avgAdr > 0
                                                    ? `${Math.round(cell.avgAdr / 1000)}k`
                                                    : '-'}
                                            </span>
                                            {cell.pickupCount > 0 && (
                                                <span className="text-emerald-600 dark:text-emerald-400 font-black">
                                                    +{cell.pickupNights}박
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ) : (
                /* 숙소별 간트 타임라인 뷰 */
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[900px]">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-gray-200 dark:border-slate-700">
                                <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-left font-black text-gray-700 dark:text-slate-200 w-28 border-r border-gray-200 dark:border-slate-700">
                                    숙소 / 지표
                                </th>
                                {dailyMetrics.map((m) => (
                                    <th
                                        key={m.dateStr}
                                        onClick={() => setSelectedDateStr(m.dateStr)}
                                        className={`px-1 py-1.5 text-center font-mono cursor-pointer border-r border-gray-100 dark:border-slate-800 ${
                                            m.dateStr === todayStr
                                                ? 'bg-blue-600 text-white'
                                                : m.dateStr === selectedDateStr
                                                  ? 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200'
                                                  : m.dayOfWeek === 0
                                                    ? 'text-rose-500'
                                                    : m.dayOfWeek === 6
                                                      ? 'text-blue-500'
                                                      : 'text-gray-600 dark:text-slate-300'
                                        }`}
                                    >
                                        <div className="text-[11px] font-black">{m.dayNum}</div>
                                        <div className="text-[9px] opacity-80">{WEEKDAYS[m.dayOfWeek]}</div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {/* 전체/필터 가동률 행 */}
                            <tr className="border-b border-gray-200 dark:border-slate-800">
                                <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2 font-black text-gray-800 dark:text-slate-200 border-r border-gray-200 dark:border-slate-700">
                                    가동률 %
                                </td>
                                {dailyMetrics.map((m) => (
                                    <td
                                        key={`occ-${m.dateStr}`}
                                        onClick={() => setSelectedDateStr(m.dateStr)}
                                        className="p-0.5 text-center border-r border-gray-100 dark:border-slate-800 cursor-pointer"
                                    >
                                        <div
                                            className={`py-1 rounded text-[10px] font-black font-mono ${getOccColorClass(
                                                m.occupancyPct
                                            )}`}
                                        >
                                            {m.occupancyPct}
                                        </div>
                                    </td>
                                ))}
                            </tr>

                            {/* 숙소별 프로모션/광고 간트 행 */}
                            {visibleProperties.map((propName) => {
                                const propCampaigns = campaigns.filter(
                                    (c) => c.propertyName === 'all' || c.propertyName === propName
                                );
                                return (
                                    <tr
                                        key={propName}
                                        className="border-b border-gray-100 dark:border-slate-800/80"
                                    >
                                        <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-2.5 font-black text-gray-900 dark:text-slate-100 border-r border-gray-200 dark:border-slate-700">
                                            {propName}
                                        </td>
                                        {dailyMetrics.map((m) => {
                                            const dayPromos = propCampaigns.filter(
                                                (c) =>
                                                    c.campaignKind === 'promotion' &&
                                                    isCampaignActiveOnDate(c, m.dateStr)
                                            );
                                            const dayAds = propCampaigns.filter(
                                                (c) =>
                                                    c.campaignKind === 'ad' &&
                                                    isCampaignActiveOnDate(c, m.dateStr)
                                            );
                                            return (
                                                <td
                                                    key={`${propName}-${m.dateStr}`}
                                                    onClick={() => setSelectedDateStr(m.dateStr)}
                                                    className="p-0.5 text-center border-r border-gray-100 dark:border-slate-800 cursor-pointer align-middle"
                                                >
                                                    <div className="flex flex-col gap-0.5 items-center">
                                                        {dayPromos.length > 0 && (
                                                            <span
                                                                className="w-full py-0.5 rounded bg-blue-500 text-white text-[9px] font-black"
                                                                title={dayPromos.map((p) => p.title).join(', ')}
                                                            >
                                                                P{dayPromos.length}
                                                            </span>
                                                        )}
                                                        {dayAds.length > 0 && (
                                                            <span
                                                                className="w-full py-0.5 rounded bg-orange-500 text-white text-[9px] font-black"
                                                                title={dayAds.map((a) => a.title).join(', ')}
                                                            >
                                                                A{dayAds.length}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* 선택 날짜 상세 패널 */}
            {selectedCell && (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-800 p-4 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-gray-900 dark:text-slate-100 font-mono">
                                📌 {selectedCell.dateStr} ({WEEKDAYS[selectedCell.dayOfWeek]}) 상세 현황
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                            <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono">
                                가동률 {selectedCell.occupancyPct}% ({selectedCell.occupiedUnits}/{selectedCell.totalUnits}실)
                            </span>
                            <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-mono">
                                평균 ADR ₩{selectedCell.avgAdr.toLocaleString()}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono">
                                당일 Pick-up {selectedCell.pickupCount}건 ({selectedCell.pickupNights}박)
                            </span>
                            {selectedCell.dayAdChargeAmount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 font-mono">
                                    당일 광고지출 ₩{selectedCell.dayAdChargeAmount.toLocaleString()}
                                </span>
                            )}
                        </div>
                    </div>

                    {selectedCell.activePromotions.length === 0 && selectedCell.activeAds.length === 0 ? (
                        <p className="text-xs text-gray-500 dark:text-slate-400 font-medium py-2">
                            이 날짜에 적용 중인 프로모션이나 유료광고가 없습니다.
                        </p>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {[...selectedCell.activePromotions, ...selectedCell.activeAds].map((c) => (
                                <div
                                    key={c.id}
                                    onClick={() => onEditCampaign(c)}
                                    className="p-3 rounded-lg border border-gray-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 hover:border-blue-400 transition cursor-pointer flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                            <span
                                                className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                                                    c.campaignKind === 'promotion'
                                                        ? 'bg-blue-600 text-white'
                                                        : 'bg-orange-600 text-white'
                                                }`}
                                            >
                                                {formatCampaignBadgeText(c)}
                                            </span>
                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-200 dark:bg-slate-700 text-gray-700 dark:text-slate-200">
                                                {c.propertyName === 'all' ? '전체 숙소' : c.propertyName}
                                            </span>
                                            <span className="text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                {getChannelDisplayName(c.apiSourceId)}
                                            </span>
                                        </div>
                                        <div className="text-xs font-black text-gray-900 dark:text-slate-100 truncate">
                                            {c.title}
                                        </div>
                                        <div className="text-[11px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">
                                            {c.startDate} ~ {c.endDate || '상시 진행'}
                                        </div>
                                    </div>
                                    <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                                        수정 ›
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
