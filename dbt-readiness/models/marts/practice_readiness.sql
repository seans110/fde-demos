-- Who should sales call first. One row per practice that is NOT a current customer,
-- with a 0-100 readiness score, a tier, and the top three reasons in plain English.
-- All weights, caps and thresholds come from vars in dbt_project.yml.

{% set w = var('readiness_weights') %}
{% set cap = var('signal_caps') %}
{% set fit = var('provider_fit_range') %}
{% set tiers = var('tier_thresholds') %}
{% set window = var('signal_window_days') %}
{% set max_points =
      w.job_posting * cap.job_posting
    + w.new_location * cap.new_location
    + w.review_wait_time * cap.review_wait_time
    + w.review_billing * cap.review_billing
    + w.ehr_contract_ending + w.legacy_ehr + w.provider_fit %}

with practices as (

    select * from {{ ref('stg_practices') }}

),

signals as (

    select * from {{ ref('int_practice_recent_signals') }}

),

crm as (

    select * from {{ ref('int_practice_crm_match') }}

),

eligible as (

    select
        p.*,
        s.job_postings,
        s.new_locations,
        s.wait_time_reviews,
        s.billing_reviews,
        s.total_recent_signals,
        s.last_signal_date,
        s.ehr_contract_end_date,
        s.days_until_ehr_contract_end,
        c.crm_status
    from practices p
    inner join signals s on p.practice_id = s.practice_id
    left join crm c      on p.practice_id = c.practice_id
    where coalesce(c.is_current_customer, false) = false

),

-- one row per practice per thing that earned points
reasons as (

    select
        practice_id,
        1 as reason_order,
        least(job_postings, {{ cap.job_posting }}) * {{ w.job_posting }} as points,
        'Posted ' || cast(job_postings as varchar)
            || case when job_postings = 1 then ' job opening' else ' job openings' end
            || ' in the last {{ window }} days' as reason
    from eligible
    where job_postings > 0

    union all

    select
        practice_id,
        2,
        least(new_locations, {{ cap.new_location }}) * {{ w.new_location }},
        'Opened ' || cast(new_locations as varchar)
            || case when new_locations = 1 then ' new location' else ' new locations' end
            || ' in the last {{ window }} days'
    from eligible
    where new_locations > 0

    union all

    select
        practice_id,
        3,
        least(wait_time_reviews, {{ cap.review_wait_time }}) * {{ w.review_wait_time }},
        cast(wait_time_reviews as varchar)
            || case when wait_time_reviews = 1 then ' recent review complains' else ' recent reviews complain' end
            || ' about wait times'
    from eligible
    where wait_time_reviews > 0

    union all

    select
        practice_id,
        4,
        least(billing_reviews, {{ cap.review_billing }}) * {{ w.review_billing }},
        cast(billing_reviews as varchar)
            || case when billing_reviews = 1 then ' recent review complains' else ' recent reviews complain' end
            || ' about billing'
    from eligible
    where billing_reviews > 0

    union all

    select
        practice_id,
        5,
        {{ w.ehr_contract_ending }},
        coalesce(ehr_vendor, 'EHR') || ' contract ends in '
            || cast(days_until_ehr_contract_end as varchar) || ' days ('
            || cast(ehr_contract_end_date as varchar) || ')'
    from eligible
    where ehr_contract_end_date is not null

    union all

    select
        practice_id,
        6,
        {{ w.legacy_ehr }},
        case
            when ehr_vendor = 'Paper records' then 'Still on paper records, no EHR to migrate from'
            else 'Runs on a legacy system (' || ehr_vendor || ')'
        end
    from eligible
    where ehr_vendor in (
        {%- for v in var('legacy_ehr_vendors') %}'{{ v }}'{% if not loop.last %}, {% endif %}{% endfor -%}
    )

    union all

    select
        practice_id,
        7,
        {{ w.provider_fit }},
        'Right size for us: ' || cast(providers as varchar) || ' providers'
    from eligible
    where providers between {{ fit.min }} and {{ fit.max }}

),

ranked as (

    select
        *,
        row_number() over (partition by practice_id order by points desc, reason_order) as reason_rank
    from reasons

),

scored as (

    select
        practice_id,
        sum(points)                                     as raw_points,
        max(case when reason_rank = 1 then reason end)  as reason_1,
        max(case when reason_rank = 2 then reason end)  as reason_2,
        max(case when reason_rank = 3 then reason end)  as reason_3
    from ranked
    group by practice_id

),

final as (

    select
        e.practice_id,
        e.practice_name,
        e.specialty,
        e.city,
        e.state,
        e.providers,
        e.founded_year,
        e.ehr_vendor,
        e.website_domain                                            as website,
        cast(round(100.0 * coalesce(s.raw_points, 0) / {{ max_points }}) as integer) as readiness_score,
        coalesce(s.reason_1, 'No recent buying signals')            as reason_1,
        s.reason_2,
        s.reason_3,
        e.job_postings,
        e.new_locations,
        e.wait_time_reviews,
        e.billing_reviews,
        e.ehr_contract_end_date,
        e.last_signal_date,
        coalesce(e.crm_status, 'not in crm')                        as crm_status,
        {{ as_of_date() }}                                          as scored_as_of
    from eligible e
    left join scored s on e.practice_id = s.practice_id

)

select
    practice_id,
    practice_name,
    specialty,
    city,
    state,
    providers,
    founded_year,
    ehr_vendor,
    website,
    readiness_score,
    case
        when readiness_score >= {{ tiers.hot }} then 'Hot'
        when readiness_score >= {{ tiers.warm }} then 'Warm'
        else 'Cold'
    end                                                             as tier,
    reason_1 || coalesce('; ' || reason_2, '') || coalesce('; ' || reason_3, '') as top_reasons,
    reason_1,
    reason_2,
    reason_3,
    job_postings,
    new_locations,
    wait_time_reviews,
    billing_reviews,
    ehr_contract_end_date,
    last_signal_date,
    crm_status,
    scored_as_of
from final
