-- Fails if any current customer is in the call list.
-- Checked against the staged CRM directly (not the dedupe/match models the mart
-- uses) so a bug in that logic cannot hide a customer.

with customers as (

    select website_domain, name_key, address_key, zip_code
    from {{ ref('stg_crm_accounts') }}
    where crm_status = 'customer'

),

mart as (

    select m.practice_id, p.website_domain, p.name_key, p.address_key, p.zip_code
    from {{ ref('practice_readiness') }} m
    inner join {{ ref('stg_practices') }} p on m.practice_id = p.practice_id

)

select distinct mart.practice_id
from mart
inner join customers c
    on mart.website_domain = c.website_domain
    or (
        mart.name_key = c.name_key
        and mart.address_key = c.address_key
        and mart.zip_code = c.zip_code
    )
