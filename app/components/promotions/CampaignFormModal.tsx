'use client';

import React, { useState, useMemo } from 'react';
import { ROOM_TYPES } from '../../config';
import { getKSTTodayStr } from '../../utils/dateUtils';
import type { CampaignKind, CampaignStatus, PromoAdCampaignItem } from '../../api/promotions/route';
import {
    AD_SUB_TYPE_META,
    OTA_CHANNEL_OPTIONS,
    parseStackingRule,
    PROMO_SUB_TYPE_META,
    PROPERTY_FILTER_OPTIONS,
    StackingMode,
    stripOtaStatsTag,
} from '../../utils/promotionAnalytics';

export interface CampaignFormSubmitData {
    id?: string;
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
}

interface CampaignFormModalProps {
    initialCampaign?: PromoAdCampaignItem | null;
    defaultKind?: CampaignKind;
    onClose: () => void;
    onSubmit: (data: CampaignFormSubmitData) => Promise<{ success: boolean; error?: string }>;
}

export default function CampaignFormModal({
    initialCampaign,
    defaultKind = 'promotion',
    onClose,
    onSubmit,
}: CampaignFormModalProps) {
    const todayStr = useMemo(() => getKSTTodayStr(), []);
    const isEdit = Boolean(initialCampaign);

    const [campaignKind, setCampaignKind] = useState<CampaignKind>(
        initialCampaign?.campaignKind || defaultKind
    );
    const [propertyName, setPropertyName] = useState<string>(
        initialCampaign?.propertyName || 'all'
    );
    const [roomId, setRoomId] = useState<string>(
        initialCampaign?.roomId ? String(initialCampaign.roomId) : ''
    );
    const [apiSourceId, setApiSourceId] = useState<number>(
        initialCampaign?.apiSourceId ?? 19
    );
    const [subType, setSubType] = useState<string>(
        initialCampaign?.subType || (defaultKind === 'ad' ? 'cpb' : 'mobile')
    );
    const [title, setTitle] = useState<string>(initialCampaign?.title || '');
    const [discountRate, setDiscountRate] = useState<string>(
        initialCampaign?.discountRate !== null && initialCampaign?.discountRate !== undefined
            ? String(initialCampaign.discountRate)
            : ''
    );
    const [adRatePct, setAdRatePct] = useState<string>(
        initialCampaign?.adRatePct !== null && initialCampaign?.adRatePct !== undefined
            ? String(initialCampaign.adRatePct)
            : ''
    );
    const [cpcBidAmount, setCpcBidAmount] = useState<string>(
        initialCampaign?.cpcBidAmount !== null && initialCampaign?.cpcBidAmount !== undefined
            ? String(initialCampaign.cpcBidAmount)
            : ''
    );
    const [budgetAmount, setBudgetAmount] = useState<string>(
        initialCampaign?.budgetAmount !== null && initialCampaign?.budgetAmount !== undefined
            ? String(initialCampaign.budgetAmount)
            : ''
    );
    const [startDate, setStartDate] = useState<string>(initialCampaign?.startDate || todayStr);
    const [endDate, setEndDate] = useState<string>(initialCampaign?.endDate || '');
    const [stayStartDate, setStayStartDate] = useState<string>(initialCampaign?.stayStartDate || '');
    const [stayEndDate, setStayEndDate] = useState<string>(initialCampaign?.stayEndDate || '');
    const [status, setStatus] = useState<CampaignStatus>(initialCampaign?.status || 'active');
    const [stackingMode, setStackingMode] = useState<StackingMode>(
        () => parseStackingRule(initialCampaign?.note).mode
    );
    const [note, setNote] = useState<string>(() => stripOtaStatsTag(initialCampaign?.note));

    const [isSaving, setIsSaving] = useState<boolean>(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const availableRooms = useMemo(() => {
        if (propertyName === 'all') return [];
        return ROOM_TYPES.filter((r) => r.propName === propertyName);
    }, [propertyName]);

    const subTypeOptions = useMemo(() => {
        const meta = campaignKind === 'promotion' ? PROMO_SUB_TYPE_META : AD_SUB_TYPE_META;
        return Object.entries(meta).map(([key, val]) => ({ key, ...val }));
    }, [campaignKind]);

    const handleKindSwitch = (nextKind: CampaignKind) => {
        setCampaignKind(nextKind);
        if (nextKind === 'promotion') {
            if (!PROMO_SUB_TYPE_META[subType]) setSubType('mobile');
        } else {
            if (!AD_SUB_TYPE_META[subType]) setSubType('cpb');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        if (!title.trim()) {
            setErrorMsg('캠페인 제목을 입력해 주세요.');
            return;
        }
        if (!startDate) {
            setErrorMsg('적용 시작일을 입력해 주세요.');
            return;
        }
        if (endDate && endDate < startDate) {
            setErrorMsg('종료일은 시작일 이후여야 합니다.');
            return;
        }

        setIsSaving(true);
        try {
            // 기존 [OTA실적:...] / [실효할인:...] / [경고제외] 메타 태그는 보존하면서 [중복:가능/단독] 태그 반영
            const preservedMetaTags = (initialCampaign?.note || '')
                .match(/\[(OTA실적|실효할인):[^\]]+\]|\[경고제외\]/g)
                ?.join(' ') || '';
            const stackTag =
                campaignKind === 'promotion'
                    ? stackingMode === 'stackable'
                        ? '[중복:가능]'
                        : '[중복:단독]'
                    : '';
            const finalNote = [note.trim(), stackTag, preservedMetaTags].filter(Boolean).join(' ');

            const res = await onSubmit({
                id: initialCampaign?.id,
                campaignKind,
                propertyName,
                roomId: roomId ? Number(roomId) : null,
                apiSourceId,
                subType,
                title: title.trim(),
                discountRate:
                    campaignKind === 'promotion' && discountRate !== '' ? Number(discountRate) : null,
                adRatePct:
                    campaignKind === 'ad' && subType === 'cpb' && adRatePct !== ''
                        ? Number(adRatePct)
                        : null,
                cpcBidAmount:
                    campaignKind === 'ad' && subType === 'cpc' && cpcBidAmount !== ''
                        ? Number(cpcBidAmount)
                        : null,
                budgetAmount:
                    campaignKind === 'ad' && budgetAmount !== '' ? Number(budgetAmount) : null,
                startDate,
                endDate: endDate || null,
                stayStartDate: stayStartDate || null,
                stayEndDate: stayEndDate || null,
                status,
                note: finalNote,
            });

            if (res.success) {
                onClose();
            } else {
                setErrorMsg(res.error || '저장에 실패했습니다.');
            }
        } catch (err: unknown) {
            setErrorMsg(err instanceof Error ? err.message : '네트워크 오류가 발생했습니다.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
            onClick={() => !isSaving && onClose()}
        >
            <div
                className="w-full max-w-xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* 헤더 */}
                <div className="px-5 py-3.5 border-b border-gray-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70 shrink-0">
                    <div>
                        <h2 className="text-sm md:text-base font-black text-gray-900 dark:text-slate-100">
                            {isEdit ? '✏️ 프로모션/유료광고 수정' : '📣 새 프로모션 / 유료광고 등록'}
                        </h2>
                        <p className="text-[11px] text-gray-500 dark:text-slate-400 font-medium">
                            등록된 캠페인은 달력·요약·Before/During/After 성과 추적에 자동 반영됩니다.
                        </p>
                    </div>
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={onClose}
                        className="px-2.5 py-1 rounded-md text-xs font-bold bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-gray-700 dark:text-slate-200 cursor-pointer"
                    >
                        닫기 ✖
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 md:p-5 overflow-y-auto flex-1 flex flex-col gap-3.5">
                    {errorMsg && (
                        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold">
                            🚨 {errorMsg}
                        </div>
                    )}

                    {/* 구분 토글: 프로모션 vs 유료광고 */}
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={() => handleKindSwitch('promotion')}
                            className={`py-2.5 px-3 rounded-xl text-xs font-black border transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                campaignKind === 'promotion'
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                    : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
                            }`}
                        >
                            <span>🏷️</span>
                            <span>프로모션 (% 할인)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleKindSwitch('ad')}
                            className={`py-2.5 px-3 rounded-xl text-xs font-black border transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                campaignKind === 'ad'
                                    ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                                    : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700'
                            }`}
                        >
                            <span>📣</span>
                            <span>유료광고 (CPC / CPB 등)</span>
                        </button>
                    </div>

                    {/* 숙소 & 객실 & OTA 채널 */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                            <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                                대상 숙소
                            </label>
                            <select
                                value={propertyName}
                                onChange={(e) => {
                                    setPropertyName(e.target.value);
                                    setRoomId('');
                                }}
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                            >
                                {PROPERTY_FILTER_OPTIONS.map((p) => (
                                    <option key={p.key} value={p.key}>
                                        {p.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                                세부 객실 타입 (선택)
                            </label>
                            <select
                                value={roomId}
                                disabled={availableRooms.length === 0}
                                onChange={(e) => setRoomId(e.target.value)}
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 disabled:opacity-50"
                            >
                                <option value="">전체 객실 타입</option>
                                {availableRooms.map((rt) => (
                                    <option key={rt.roomId} value={rt.roomId}>
                                        {rt.displayName}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                                OTA 채널
                            </label>
                            <select
                                value={apiSourceId}
                                onChange={(e) => setApiSourceId(Number(e.target.value))}
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                            >
                                {OTA_CHANNEL_OPTIONS.map((ch) => (
                                    <option key={ch.id} value={ch.id}>
                                        {ch.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* 세부 유형 및 제목 */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                            <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                                {campaignKind === 'promotion' ? '프로모션 종류' : '유료광고 방식'}
                            </label>
                            <select
                                value={subType}
                                onChange={(e) => setSubType(e.target.value)}
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                            >
                                {subTypeOptions.map((opt) => (
                                    <option key={opt.key} value={opt.key}>
                                        {opt.icon} {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                                상태
                            </label>
                            <select
                                value={status}
                                onChange={(e) => setStatus(e.target.value as CampaignStatus)}
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                            >
                                <option value="active">🟢 진행중</option>
                                <option value="scheduled">🔵 예정</option>
                                <option value="paused">⏸️ 일시중지</option>
                                <option value="ended">⚫ 종료</option>
                            </select>
                        </div>
                    </div>

                    <div>
                        <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                            캠페인명 *
                        </label>
                        <input
                            type="text"
                            required
                            placeholder={
                                campaignKind === 'promotion'
                                    ? '예: 부킹닷컴 모바일 10% + 임박 특가'
                                    : '예: 트립닷컴 CPC 350원 상단노출 / 부킹닷컴 비저빌리티 부스터 +5%'
                            }
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            className="w-full min-h-[38px] px-3 py-1.5 text-xs font-bold rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                        />
                    </div>

                    {/* 동적 수치 입력 (할인율 % / CPB % / CPC 단가 / 예산) */}
                    {campaignKind === 'promotion' ? (
                        <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] font-black text-blue-900 dark:text-blue-200 mb-1">
                                    할인율 (%)
                                </label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        step="0.5"
                                        min={0}
                                        max={100}
                                        placeholder="예: 10"
                                        value={discountRate}
                                        onChange={(e) => setDiscountRate(e.target.value)}
                                        className="w-28 min-h-[38px] px-3 py-1.5 text-sm font-black font-mono rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                    <span className="text-xs font-bold text-blue-800 dark:text-blue-300">% 할인</span>
                                </div>
                            </div>
                            <div>
                                <label className="block text-[11px] font-black text-blue-900 dark:text-blue-200 mb-1">
                                    타 프로모션 중복 적용 여부
                                </label>
                                <select
                                    value={stackingMode}
                                    onChange={(e) => setStackingMode(e.target.value as StackingMode)}
                                    className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-bold rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                >
                                    <option value="non_stackable">단독 적용 (비중복 · 최고 1개만 적용)</option>
                                    <option value="stackable">중복 가능 (타 프로모션과 복리 합산)</option>
                                </select>
                            </div>
                        </div>
                    ) : (
                        <div className="p-3 rounded-xl bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800/60 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {subType === 'cpb' && (
                                <div>
                                    <label className="block text-[11px] font-black text-orange-900 dark:text-orange-200 mb-1">
                                        CPB 추가 수수료율 (%)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.5"
                                        min={0}
                                        max={100}
                                        placeholder="예: 3 또는 5"
                                        value={adRatePct}
                                        onChange={(e) => setAdRatePct(e.target.value)}
                                        className="w-full min-h-[38px] px-3 py-1.5 text-sm font-black font-mono rounded-lg border border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                            )}
                            {subType === 'cpc' && (
                                <div>
                                    <label className="block text-[11px] font-black text-orange-900 dark:text-orange-200 mb-1">
                                        CPC 클릭당 입찰 단가 (원)
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        placeholder="예: 350"
                                        value={cpcBidAmount}
                                        onChange={(e) => setCpcBidAmount(e.target.value)}
                                        className="w-full min-h-[38px] px-3 py-1.5 text-sm font-black font-mono rounded-lg border border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                            )}
                            <div>
                                <label className="block text-[11px] font-black text-orange-900 dark:text-orange-200 mb-1">
                                    월 예산 / 정액 금액 (원, 선택)
                                </label>
                                <input
                                    type="number"
                                    min={0}
                                    placeholder="예: 300000"
                                    value={budgetAmount}
                                    onChange={(e) => setBudgetAmount(e.target.value)}
                                    className="w-full min-h-[38px] px-3 py-1.5 text-sm font-black font-mono rounded-lg border border-orange-300 dark:border-orange-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                />
                            </div>
                        </div>
                    )}

                    {/* 적용 기간 (예약 접수 기간) & 투숙 대상 기간 */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700/80 flex flex-col gap-2">
                            <span className="text-[11px] font-black text-gray-800 dark:text-slate-200">
                                📅 캠페인 적용 기간 (필수)
                            </span>
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">시작일 *</label>
                                    <input
                                        type="date"
                                        required
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="w-full min-h-[36px] px-2 py-1 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">
                                        종료일 (비우면 상시)
                                    </label>
                                    <input
                                        type="date"
                                        min={startDate}
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="w-full min-h-[36px] px-2 py-1 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700/80 flex flex-col gap-2">
                            <span className="text-[11px] font-black text-gray-800 dark:text-slate-200">
                                🛏️ 투숙 대상 기간 (선택)
                            </span>
                            <div className="grid grid-cols-2 gap-1.5">
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">투숙 시작</label>
                                    <input
                                        type="date"
                                        value={stayStartDate}
                                        onChange={(e) => setStayStartDate(e.target.value)}
                                        className="w-full min-h-[36px] px-2 py-1 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 mb-0.5">투숙 종료</label>
                                    <input
                                        type="date"
                                        min={stayStartDate || undefined}
                                        value={stayEndDate}
                                        onChange={(e) => setStayEndDate(e.target.value)}
                                        className="w-full min-h-[36px] px-2 py-1 text-xs font-bold rounded-md border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 메모 */}
                    <div>
                        <label className="block text-[11px] font-bold text-gray-600 dark:text-slate-400 mb-1">
                            조건 및 메모 (선택)
                        </label>
                        <textarea
                            rows={2}
                            placeholder="예: 최소 2박 이상 조건, 지니어스 중복 가능, 비수기 주중 공실 방어 목적"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-medium rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 resize-none"
                        />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-200 dark:border-slate-800">
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={onClose}
                            className="min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-bold bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-gray-800 dark:text-slate-200 cursor-pointer"
                        >
                            취소
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving}
                            className={`min-h-[38px] px-5 py-1.5 rounded-lg text-xs font-black text-white shadow-sm transition cursor-pointer disabled:opacity-40 ${
                                campaignKind === 'promotion'
                                    ? 'bg-blue-600 hover:bg-blue-700'
                                    : 'bg-orange-600 hover:bg-orange-700'
                            }`}
                        >
                            {isSaving ? '저장 중...' : isEdit ? '수정 저장' : '캠페인 등록'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
