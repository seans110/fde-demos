-- Signal counts per practice. One row per practice, zeros included.
--   * job postings, new locations and reviews: seen in the last `signal_window_days`
--   * EHR contract: the next end date falling in the coming `ehr_renewal_window_days`
--     (it is a future event, so it is windowed forward, not back)

{% set as_of = as_of_date() %}
{% set window_start = dbt.dateadd('day', -1 * var('signal_window_days'), as_of) %}
{% set renewal_end = dbt.dateadd('day', var('ehr_renewal_window_days'), as_of) %}

with practices as (

    select practice_id from {{ ref('stg_practices') }}

),

signals as (

    select * from {{ ref('stg_signals') }}

),

recent as (

    select
        practice_id,
        count(case when signal_type = 'job_posting' then 1 end)       as job_postings,
        count(case when signal_type = 'new_location' then 1 end)      as new_locations,
        count(case when signal_type = 'review_wait_time' then 1 end)  as wait_time_reviews,
        count(case when signal_type = 'review_billing' then 1 end)    as billing_reviews,
        max(signal_date)                                              as last_signal_date
    from signals
    where signal_type <> 'ehr_contract_end'
      and signal_date > {{ window_start }}
      and signal_date <= {{ as_of }}
    group by practice_id

),

ehr as (

    select
        practice_id,
        min(event_date) as ehr_contract_end_date
    from signals
    where signal_type = 'ehr_contract_end'
      and signal_date <= {{ as_of }}
      and event_date >= {{ as_of }}
      and event_date <= {{ renewal_end }}
    group by practice_id

)

select
    p.practice_id,
    coalesce(r.job_postings, 0)       as job_postings,
    coalesce(r.new_locations, 0)      as new_locations,
    coalesce(r.wait_time_reviews, 0)  as wait_time_reviews,
    coalesce(r.billing_reviews, 0)    as billing_reviews,
    coalesce(r.job_postings, 0) + coalesce(r.new_locations, 0)
        + coalesce(r.wait_time_reviews, 0) + coalesce(r.billing_reviews, 0) as total_recent_signals,
    r.last_signal_date,
    e.ehr_contract_end_date,
    {{ dbt.datediff(as_of, 'e.ehr_contract_end_date', 'day') }} as days_until_ehr_contract_end
from practices p
left join recent r on p.practice_id = r.practice_id
left join ehr e    on p.practice_id = e.practice_id
