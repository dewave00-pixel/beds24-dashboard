-- 202612020001_create_promo_ad_campaigns.sql
-- 숙소·채널별 프로모션(% 할인) 및 유료광고(CPC/CPB/부스터/정액) 캠페인 관리 및 성과 추적 테이블

CREATE TABLE IF NOT EXISTS public.promo_ad_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_kind TEXT NOT NULL CHECK (campaign_kind IN ('promotion', 'ad')),
    property_name TEXT NOT NULL DEFAULT 'all',          -- 'all', 'WAVE', 'YEONNAM', 'Green', 'Horang'
    room_id INTEGER,                                    -- 선택: 특정 객실 타입만 적용 시
    api_source_id INTEGER NOT NULL DEFAULT 0,           -- 46(Airbnb), 19(Booking), 17(Agoda), 53(Trip), 14(Expedia), 0(전체/자체)
    sub_type TEXT NOT NULL DEFAULT 'custom',            -- promo: early_bird/last_minute/mobile/genius_member/long_stay/seasonal/custom
                                                        -- ad: cpc/cpb/sponsored/fixed/custom
    title TEXT NOT NULL,
    discount_rate NUMERIC(5, 2) CHECK (discount_rate IS NULL OR (discount_rate >= 0 AND discount_rate <= 100)),
    ad_rate_pct NUMERIC(5, 2) CHECK (ad_rate_pct IS NULL OR (ad_rate_pct >= 0 AND ad_rate_pct <= 100)),
    cpc_bid_amount INTEGER CHECK (cpc_bid_amount IS NULL OR cpc_bid_amount >= 0),
    budget_amount INTEGER CHECK (budget_amount IS NULL OR budget_amount >= 0),
    start_date DATE NOT NULL,
    end_date DATE,                                      -- NULL이면 종료일 미정(상시 진행)
    stay_start_date DATE,                               -- 선택: 투숙 대상 시작일
    stay_end_date DATE,                                 -- 선택: 투숙 대상 종료일
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'scheduled', 'paused', 'ended')),
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_promo_ad_campaigns_period
    ON public.promo_ad_campaigns (start_date DESC, end_date);

CREATE INDEX IF NOT EXISTS idx_promo_ad_campaigns_prop_kind
    ON public.promo_ad_campaigns (property_name, campaign_kind, status);

ALTER TABLE public.promo_ad_campaigns ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.promo_ad_campaigns IS
    '숙소·OTA 채널별 프로모션(% 할인) 및 유료광고(CPC/CPB/부스터/정액) 캠페인 이력과 성과 추적용 마스터 테이블';
