{# Keys used to match the same organisation across sources despite spelling differences. #}

{# "  Oak & Elm Clinic, P.C. " -> "oak and elm clinic" #}
{% macro normalize_name(col) -%}
    {%- set lowered = "replace(lower(" ~ col ~ "), '&', ' and ')" -%}
    {%- set no_punct = regexp_replace_all(lowered, '[^a-z0-9 ]', '') -%}
    {%- set squeezed = "trim(" ~ regexp_replace_all(no_punct, ' +', ' ') ~ ")" -%}
    trim({{ regexp_replace_all(squeezed, ' (llc|pllc|pc|pa|inc)$', '') }})
{%- endmacro %}

{# "12 OAK STREET, Suite 200" and "12 Oak St. Ste. 200" -> "12 oak st ste 200" #}
{% macro normalize_address(col) -%}
    {%- set no_punct = regexp_replace_all("lower(" ~ col ~ ")", '[^a-z0-9 ]', '') -%}
    {%- set padded = "' ' || trim(" ~ regexp_replace_all(no_punct, ' +', ' ') ~ ") || ' '" -%}
    trim(
        replace(replace(replace(replace(replace(replace({{ padded }},
            ' street ', ' st '), ' avenue ', ' ave '), ' boulevard ', ' blvd '),
            ' road ', ' rd '), ' drive ', ' dr '), ' suite ', ' ste ')
    )
{%- endmacro %}

{# "https://www.Example.com/contact" -> "example.com"; blank -> null #}
{% macro website_domain(col) -%}
    nullif(
        split_part(
            replace(replace(replace(lower(trim({{ col }})), 'https://', ''), 'http://', ''), 'www.', ''),
            '/', 1
        ),
        ''
    )
{%- endmacro %}
