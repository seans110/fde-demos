-- Collapse CRM accounts that are the same organisation entered more than once.
-- Two accounts are the same when normalised name, normalised address and zip agree.
-- If any copy says "customer", the organisation is a customer.

with accounts as (

    select * from {{ ref('stg_crm_accounts') }}

),

grouped as (

    select
        min(account_id)                 as crm_entity_id,
        name_key,
        address_key,
        zip_code,
        min(account_name)               as account_name,
        max(website_domain)             as website_domain,
        count(*)                        as source_account_count,
        min(created_date)               as first_created_date,
        max(case when crm_status = 'customer' then 1 else 0 end) as is_customer_flag,
        min(case crm_status
                when 'customer' then 1
                when 'prospect' then 2
                else 3
            end)                        as status_rank
    from accounts
    group by name_key, address_key, zip_code

)

select
    crm_entity_id,
    name_key,
    address_key,
    zip_code,
    account_name,
    website_domain,
    source_account_count,
    first_created_date,
    is_customer_flag = 1                as is_current_customer,
    case status_rank
        when 1 then 'customer'
        when 2 then 'prospect'
        else 'churned'
    end                                 as crm_status
from grouped
