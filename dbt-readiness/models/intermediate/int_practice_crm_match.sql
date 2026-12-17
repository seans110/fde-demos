-- Which practices are already in the CRM. One row per matched practice.
-- Match on website domain first, then on normalised name + address + zip
-- (covers CRM rows with no website). A customer match always wins.

with practices as (

    select * from {{ ref('stg_practices') }}

),

crm as (

    select * from {{ ref('int_crm_accounts_deduped') }}

),

domain_matches as (

    select
        p.practice_id,
        c.crm_entity_id,
        c.crm_status,
        c.is_current_customer,
        c.source_account_count,
        'website_domain' as match_method,
        1                as match_rank
    from practices p
    inner join crm c
        on p.website_domain = c.website_domain

),

name_address_matches as (

    select
        p.practice_id,
        c.crm_entity_id,
        c.crm_status,
        c.is_current_customer,
        c.source_account_count,
        'name_address' as match_method,
        2              as match_rank
    from practices p
    inner join crm c
        on  p.name_key    = c.name_key
        and p.address_key = c.address_key
        and p.zip_code    = c.zip_code

),

all_matches as (

    select * from domain_matches
    union all
    select * from name_address_matches

),

best_match as (

    select *
    from all_matches
    qualify row_number() over (
        partition by practice_id
        order by
            case when is_current_customer then 0 else 1 end,
            match_rank,
            crm_entity_id
    ) = 1

)

select
    practice_id,
    crm_entity_id,
    crm_status,
    is_current_customer,
    source_account_count,
    match_method
from best_match
