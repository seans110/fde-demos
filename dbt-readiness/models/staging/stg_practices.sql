-- One clean row per practice. The raw file repeats some ids with small
-- differences (blank website, stray spaces), so keep the most complete row.

with source as (

    select * from {{ ref('practices') }}

),

cleaned as (

    select
        cast(id as integer)                                            as practice_id,
        trim({{ regexp_replace_all('name', ' +', ' ') }})              as practice_name,
        trim(specialty)                                                as specialty,
        trim(address)                                                  as address,
        trim(city)                                                     as city,
        upper(trim(state))                                             as state,
        trim(cast(zip as varchar))                                     as zip_code,
        cast(providers as integer)                                     as providers,
        cast(founded_year as integer)                                  as founded_year,
        nullif(trim(ehr_vendor), '')                                   as ehr_vendor,
        {{ website_domain('website') }}                                as website_domain,
        {{ normalize_name('name') }}                                   as name_key,
        {{ normalize_address('address') }}                             as address_key
    from source
    where id is not null

),

deduped as (

    select *
    from cleaned
    qualify row_number() over (
        partition by practice_id
        order by
            case when website_domain is null then 1 else 0 end,
            case when ehr_vendor is null then 1 else 0 end,
            practice_name
    ) = 1

)

select * from deduped
