-- One row per CRM account id (exact re-exports removed). The same practice can
-- still appear under several account ids here; int_crm_accounts_deduped handles that.

with source as (

    select * from {{ ref('crm_accounts') }}

),

cleaned as (

    select
        trim(account_id)                                      as account_id,
        trim({{ regexp_replace_all('account_name', ' +', ' ') }}) as account_name,
        trim(address)                                         as address,
        trim(city)                                            as city,
        upper(trim(state))                                    as state,
        trim(cast(zip as varchar))                            as zip_code,
        {{ website_domain('website') }}                       as website_domain,
        lower(trim(status))                                   as crm_status,
        trim(owner)                                           as account_owner,
        try_cast(nullif(trim(created_at), '') as date)        as created_date,
        {{ normalize_name('account_name') }}                  as name_key,
        {{ normalize_address('address') }}                    as address_key
    from source
    where account_id is not null

),

deduped as (

    select *
    from cleaned
    qualify row_number() over (partition by account_id order by created_date) = 1

)

select * from deduped
