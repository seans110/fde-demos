-- One row per signal. Types are lower-cased, dates are typed, re-delivered
-- rows are dropped, and signals with no usable date are excluded.

with source as (

    select * from {{ ref('signals') }}

),

cleaned as (

    select
        trim(signal_id)                                    as signal_id,
        cast(practice_id as integer)                       as practice_id,
        lower(trim(signal_type))                           as signal_type,
        try_cast(nullif(trim(signal_date), '') as date)    as signal_date,  -- when we saw it
        try_cast(nullif(trim(event_date), '') as date)     as event_date,   -- e.g. contract end date
        trim(source)                                       as signal_source,
        trim(detail)                                       as detail
    from source

),

deduped as (

    select *
    from cleaned
    where signal_date is not null
    qualify row_number() over (partition by signal_id order by signal_date) = 1

)

select * from deduped
