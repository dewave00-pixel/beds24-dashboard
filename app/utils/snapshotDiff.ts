import { ROOM_TYPES } from '../config';

export interface SnapshotComparableRow {
    snapshot_date: string;
    target_date: string;
    lead_days: number;
    room_id: number;
    price: number;
    min_stay: number;
    num_avail: number;
}

export interface LeadBucketDiff {
    key: 'd0_7' | 'd8_15' | 'd16_30' | 'd31_60' | 'd61_90';
    label: string;
    matchedCount: number;
    prevAvgPrice: number;
    currAvgPrice: number;
    avgDiffWon: number;
    avgDiffPct: number;
    priceUpCount: number;
    priceDownCount: number;
    minStayOpenedCount: number;     // 2+ -> 1박 오픈
    minStayRestrictedCount: number; // 1 -> 2+박 제한
}

export interface PropertySnapshotDiff {
    propName: string;
    matchedCount: number;
    prevAvgPrice: number;
    currAvgPrice: number;
    avgDiffWon: number;
    avgDiffPct: number;
    d16_30DiffPct: number;
    minStayChangedCount: number;
}

export interface SnapshotDiffReport {
    prevDate: string;
    currDate: string;
    matchedCells: number;
    overallPrevAvgPrice: number;
    overallCurrAvgPrice: number;
    overallAvgDiffWon: number;
    overallAvgDiffPct: number;
    priceUpCells: number;
    priceDownCells: number;
    minStayChangedCells: number;
    leadBuckets: LeadBucketDiff[];
    propertyDiffs: PropertySnapshotDiff[];
    isSignificant: boolean;
    detectedPatternTitle: string;
    detectedPatternDetail: string;
    autoEventMarker: string; // 중복 자동 기록 방지용 식별자
}

const LEAD_BUCKETS: {
    key: LeadBucketDiff['key'];
    label: string;
    min: number;
    max: number;
}[] = [
    { key: 'd0_7', label: 'D+0 ~ D+7 (초임박)', min: 0, max: 7 },
    { key: 'd8_15', label: 'D+8 ~ D+15 (단기)', min: 8, max: 15 },
    { key: 'd16_30', label: 'D+16 ~ D+30 (중단기)', min: 16, max: 30 },
    { key: 'd31_60', label: 'D+31 ~ D+60 (중기)', min: 31, max: 60 },
    { key: 'd61_90', label: 'D+61 ~ D+90 (원거리)', min: 61, max: 95 },
];

const ROOM_TO_PROP = new Map<number, string>(
    ROOM_TYPES.map((rt) => [rt.roomId, rt.propName])
);

function getBucketKey(leadDays: number): LeadBucketDiff['key'] | null {
    for (const b of LEAD_BUCKETS) {
        if (leadDays >= b.min && leadDays <= b.max) return b.key;
    }
    return null;
}

/**
 * 직전 스냅샷(prevRows)과 최신 스냅샷(currRows)의 동일 (room_id, target_date) 셀을 대조하여
 * 리드타임 구간별·건물별 가격 및 최소박수(min_stay) 변동을 자동 감지합니다.
 */
export function computeSnapshotDiff(
    prevRows: SnapshotComparableRow[],
    currRows: SnapshotComparableRow[]
): SnapshotDiffReport | null {
    if (!prevRows.length || !currRows.length) return null;

    const prevDate = prevRows[0].snapshot_date;
    const currDate = currRows[0].snapshot_date;
    if (!prevDate || !currDate || prevDate === currDate) return null;

    const prevMap = new Map<string, SnapshotComparableRow>();
    for (const r of prevRows) {
        prevMap.set(`${r.room_id}_${r.target_date}`, r);
    }

    const bucketAcc = new Map<
        LeadBucketDiff['key'],
        {
            count: number;
            prevSum: number;
            currSum: number;
            up: number;
            down: number;
            opened: number;
            restricted: number;
        }
    >();
    for (const b of LEAD_BUCKETS) {
        bucketAcc.set(b.key, {
            count: 0,
            prevSum: 0,
            currSum: 0,
            up: 0,
            down: 0,
            opened: 0,
            restricted: 0,
        });
    }

    const propAcc = new Map<
        string,
        {
            count: number;
            prevSum: number;
            currSum: number;
            d16PrevSum: number;
            d16CurrSum: number;
            minStayChanged: number;
        }
    >();

    let matchedCells = 0;
    let totalPrevSum = 0;
    let totalCurrSum = 0;
    let priceUpCells = 0;
    let priceDownCells = 0;
    let minStayChangedCells = 0;

    for (const curr of currRows) {
        const prev = prevMap.get(`${curr.room_id}_${curr.target_date}`);
        if (!prev) continue;

        const prevPrice = Number(prev.price) || 0;
        const currPrice = Number(curr.price) || 0;
        // 둘 다 0원이면 가격 미설정 셀이므로 제외
        if (prevPrice <= 0 && currPrice <= 0) continue;

        matchedCells++;
        totalPrevSum += prevPrice;
        totalCurrSum += currPrice;

        const diff = currPrice - prevPrice;
        // 1% 또는 1,000원 이상 변동을 유의미한 셀 변동으로 집계
        const isUp = diff >= 1000 && (prevPrice === 0 || diff / prevPrice >= 0.01);
        const isDown = diff <= -1000 && (prevPrice === 0 || Math.abs(diff) / prevPrice >= 0.01);
        if (isUp) priceUpCells++;
        if (isDown) priceDownCells++;

        const prevMin = Math.max(1, Number(prev.min_stay) || 1);
        const currMin = Math.max(1, Number(curr.min_stay) || 1);
        const minChanged = prevMin !== currMin;
        if (minChanged) minStayChangedCells++;

        const bKey = getBucketKey(Number(curr.lead_days) || 0);
        if (bKey) {
            const acc = bucketAcc.get(bKey)!;
            acc.count++;
            acc.prevSum += prevPrice;
            acc.currSum += currPrice;
            if (isUp) acc.up++;
            if (isDown) acc.down++;
            if (prevMin > 1 && currMin === 1) acc.opened++;
            if (prevMin === 1 && currMin > 1) acc.restricted++;
        }

        const propName = ROOM_TO_PROP.get(Number(curr.room_id)) || '기타';
        const pAcc = propAcc.get(propName) || {
            count: 0,
            prevSum: 0,
            currSum: 0,
            d16PrevSum: 0,
            d16CurrSum: 0,
            minStayChanged: 0,
        };
        pAcc.count++;
        pAcc.prevSum += prevPrice;
        pAcc.currSum += currPrice;
        if (bKey === 'd16_30') {
            pAcc.d16PrevSum += prevPrice;
            pAcc.d16CurrSum += currPrice;
        }
        if (minChanged) pAcc.minStayChanged++;
        propAcc.set(propName, pAcc);
    }

    if (matchedCells === 0) return null;

    const leadBuckets: LeadBucketDiff[] = LEAD_BUCKETS.map((b) => {
        const acc = bucketAcc.get(b.key)!;
        const prevAvg = acc.count > 0 ? Math.round(acc.prevSum / acc.count) : 0;
        const currAvg = acc.count > 0 ? Math.round(acc.currSum / acc.count) : 0;
        const diffWon = currAvg - prevAvg;
        const diffPct = prevAvg > 0 ? Math.round((diffWon / prevAvg) * 1000) / 10 : 0;
        return {
            key: b.key,
            label: b.label,
            matchedCount: acc.count,
            prevAvgPrice: prevAvg,
            currAvgPrice: currAvg,
            avgDiffWon: diffWon,
            avgDiffPct: diffPct,
            priceUpCount: acc.up,
            priceDownCount: acc.down,
            minStayOpenedCount: acc.opened,
            minStayRestrictedCount: acc.restricted,
        };
    });

    const propertyDiffs: PropertySnapshotDiff[] = ['WAVE', 'YEONNAM', 'Green', 'Horang']
        .filter((name) => propAcc.has(name))
        .map((propName) => {
            const p = propAcc.get(propName)!;
            const prevAvg = p.count > 0 ? Math.round(p.prevSum / p.count) : 0;
            const currAvg = p.count > 0 ? Math.round(p.currSum / p.count) : 0;
            const diffWon = currAvg - prevAvg;
            const diffPct = prevAvg > 0 ? Math.round((diffWon / prevAvg) * 1000) / 10 : 0;
            const d16DiffPct =
                p.d16PrevSum > 0
                    ? Math.round(((p.d16CurrSum - p.d16PrevSum) / p.d16PrevSum) * 1000) / 10
                    : 0;
            return {
                propName,
                matchedCount: p.count,
                prevAvgPrice: prevAvg,
                currAvgPrice: currAvg,
                avgDiffWon: diffWon,
                avgDiffPct: diffPct,
                d16_30DiffPct: d16DiffPct,
                minStayChangedCount: p.minStayChanged,
            };
        });

    const overallPrevAvgPrice = Math.round(totalPrevSum / matchedCells);
    const overallCurrAvgPrice = Math.round(totalCurrSum / matchedCells);
    const overallAvgDiffWon = overallCurrAvgPrice - overallPrevAvgPrice;
    const overallAvgDiffPct =
        overallPrevAvgPrice > 0
            ? Math.round((overallAvgDiffWon / overallPrevAvgPrice) * 1000) / 10
            : 0;

    // 유의미한 규칙 변동 판정
    const sigBuckets = leadBuckets.filter(
        (b) => b.matchedCount >= 10 && Math.abs(b.avgDiffPct) >= 3.0
    );
    const isSignificant =
        sigBuckets.length > 0 ||
        Math.abs(overallAvgDiffPct) >= 2.5 ||
        minStayChangedCells >= 5;

    // 패턴 자동 해석
    const d16_30 = leadBuckets.find((b) => b.key === 'd16_30');
    const d8_15 = leadBuckets.find((b) => b.key === 'd8_15');
    const d0_7 = leadBuckets.find((b) => b.key === 'd0_7');

    let detectedPatternTitle = `[자동감지] Beds24 판매가 변동 (${overallAvgDiffPct >= 0 ? '+' : ''}${overallAvgDiffPct}%)`;

    if (d16_30 && d16_30.matchedCount >= 10 && d16_30.avgDiffPct >= 3.0) {
        detectedPatternTitle = `[자동감지] 중단기(D+16~30) 가격 상향 (+${d16_30.avgDiffPct}%) · 임박할인 구간 축소 추정`;
    } else if (d16_30 && d16_30.matchedCount >= 10 && d16_30.avgDiffPct <= -3.0) {
        detectedPatternTitle = `[자동감지] 중단기(D+16~30) 가격 하향 (${d16_30.avgDiffPct}%) · 임박할인 확대 추정`;
    } else if (
        (d0_7 && Math.abs(d0_7.avgDiffPct) >= 3.0) ||
        (d8_15 && Math.abs(d8_15.avgDiffPct) >= 3.0)
    ) {
        const target = d0_7 && Math.abs(d0_7.avgDiffPct) >= Math.abs(d8_15?.avgDiffPct || 0) ? d0_7 : d8_15!;
        detectedPatternTitle = `[자동감지] ${target.label} 가격 ${target.avgDiffPct >= 0 ? '인상' : '인하'} (${target.avgDiffPct >= 0 ? '+' : ''}${target.avgDiffPct}%)`;
    } else if (minStayChangedCells >= 5) {
        detectedPatternTitle = `[자동감지] 최소박수(min_stay) 룰 변경 (${minStayChangedCells}개 객실·일자)`;
    }

    const bucketSummaryStr = leadBuckets
        .filter((b) => b.matchedCount > 0)
        .map(
            (b) =>
                `${b.label.split(' ')[0]}: ${b.avgDiffPct >= 0 ? '+' : ''}${b.avgDiffPct}% (${b.avgDiffWon >= 0 ? '+' : ''}₩${b.avgDiffWon.toLocaleString()})`
        )
        .join(' | ');

    const propSummaryStr = propertyDiffs
        .map((p) => `${p.propName} ${p.avgDiffPct >= 0 ? '+' : ''}${p.avgDiffPct}%`)
        .join(', ');

    const autoEventMarker = `[AUTO_SNAP:${prevDate}->${currDate}]`;
    const detectedPatternDetail = `${autoEventMarker} 비교(${prevDate}→${currDate}, ${matchedCells}개 셀): ${bucketSummaryStr}. 건물별: ${propSummaryStr}${
        minStayChangedCells > 0 ? `. 최소박수 변경 ${minStayChangedCells}건` : ''
    }`;

    return {
        prevDate,
        currDate,
        matchedCells,
        overallPrevAvgPrice,
        overallCurrAvgPrice,
        overallAvgDiffWon,
        overallAvgDiffPct,
        priceUpCells,
        priceDownCells,
        minStayChangedCells,
        leadBuckets,
        propertyDiffs,
        isSignificant,
        detectedPatternTitle,
        detectedPatternDetail,
        autoEventMarker,
    };
}
