"""Generate synthetic seed CSVs for the dbt-readiness project.

Everything here is made up. Output is deterministic (fixed random seed and a
fixed "as of" date) so the committed CSVs and the dbt results are reproducible.

    ../.venv/bin/python scripts/generate_seeds.py
"""

import csv
import random
from datetime import date, timedelta
from pathlib import Path

AS_OF = date(2026, 12, 17)  # keep in sync with var `as_of_date` in dbt_project.yml
N_PRACTICES = 5000
SEEDS = Path(__file__).resolve().parent.parent / "seeds"

rng = random.Random(42)

STATES = (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT "
    "NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
).split()

CITIES = (
    "Springfield Franklin Clinton Greenville Fairview Salem Madison Georgetown Arlington "
    "Ashland Burlington Manchester Oxford Clayton Jackson Milton Auburn Dayton Lexington "
    "Riverside Cleveland Hudson Kingston Newport Oakland Winchester Dover Centerville "
    "Bristol Marion Lebanon Florence Troy Hamilton Monroe Chester Columbia Lancaster"
).split()

PREFIXES = (
    "Maplewood Cedar Riverbend Lakeside Summit Harbor Prairie Stonebridge Willow Oakmont "
    "Brookside Highland Meadow Pinecrest Northgate Southpoint Eastside Westfield Valley "
    "Heritage Liberty Pioneer Beacon Cornerstone Evergreen Sunrise Bluegrass Redwood "
    "Foothills Coastal Midtown Parkview Crossroads Gateway Keystone Lighthouse Magnolia "
    "Sycamore Timberline Clearwater Silverlake Greenfield Hillcrest Ironwood Juniper "
    "Kingsway Longview Millbrook Newbridge Orchard Quail Ridgeline Sandstone Thornton "
    "Union Vista Windmill Aspen Birchwood Canyon Dogwood Elmhurst Foxglove Glenview "
    "Hawthorne Larkspur Morningside Oakridge Peachtree Rosewood Sagebrush Tamarack "
    "Sullivan Ramirez Okafor Nguyen Patel Kowalski Andersen Romero Bennett Castillo "
    "Delgado Ellison Fitzgerald Goldberg Hoffman Iverson Jacobs Kim Lindqvist Moreno "
    "Nakamura Obrien Petrov Quinn Rosario Schwartz Tanaka Underwood Vasquez Whitfield "
    "Yamamoto Zimmerman Abbott Blackwell Chandra Donovan Eriksen Flores Gallagher Huang"
).split()

SPECIALTIES = {
    "Family Medicine": "Family Medicine",
    "Internal Medicine": "Internal Medicine",
    "Pediatrics": "Pediatrics",
    "Dermatology": "Dermatology",
    "Orthopedics": "Orthopedics",
    "Cardiology": "Cardiology",
    "Gastroenterology": "Gastroenterology",
    "OB-GYN": "Women's Health",
    "Ophthalmology": "Eye Care",
    "Urology": "Urology",
    "ENT": "Ear, Nose and Throat",
    "Neurology": "Neurology",
    "Physical Therapy": "Physical Therapy",
    "Behavioral Health": "Behavioral Health",
    "Urgent Care": "Urgent Care",
}
SUFFIXES = ["Associates", "Clinic", "Group", "Partners", "Center", "Physicians", "Specialists", "Practice"]

# Illustrative vendor labels only. The last two are the "legacy" bucket used by
# var `legacy_ehr_vendors`.
EHR_VENDORS = [
    ("Epic", 14), ("athenahealth", 18), ("eClinicalWorks", 16), ("NextGen", 12),
    ("AdvancedMD", 9), ("Kareo", 8), ("Practice Fusion", 7), ("DrChrono", 5),
    ("In-house system", 5), ("Paper records", 6),
]

STREETS = "Oak Maple Main Elm Washington Lake Hill Park Pine Cedar Church Walnut Chestnut Spruce Mill River".split()
STREET_TYPES = ["Street", "Avenue", "Boulevard", "Road", "Drive"]
OWNERS = ["A. Rivera", "J. Chen", "M. Osei", "P. Novak", "S. Haddad", "T. Brooks"]


def weighted(pairs):
    return rng.choices([p[0] for p in pairs], weights=[p[1] for p in pairs])[0]


def poisson(lam):
    # Knuth; fine for the small rates used here.
    limit, k, p = pow(2.718281828459045, -lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def slugify(name):
    return "".join(ch for ch in name.lower() if ch.isalnum())


def messy_website(domain):
    return rng.choice([
        f"https://www.{domain}", f"https://{domain}", f"http://www.{domain}/",
        f"www.{domain}", domain, f"https://www.{domain}/contact", domain.upper(),
    ])


def name_variant(name):
    v = name
    if rng.random() < 0.5:
        v = v.replace(" and ", " & ")
    v += rng.choice(["", ", LLC", " LLC", ", P.C.", " Inc.", ", PLLC"])
    if rng.random() < 0.3:
        v = v.upper()
    if rng.random() < 0.2:
        v = "  " + v.replace(" ", "  ", 1)
    return v


def address_variant(addr):
    v = addr
    for long, short in [("Street", "St."), ("Avenue", "Ave"), ("Boulevard", "Blvd."),
                        ("Road", "Rd"), ("Drive", "Dr."), ("Suite", "Ste.")]:
        if rng.random() < 0.7:
            v = v.replace(long, short)
    if rng.random() < 0.4:
        v = v.replace(",", "")
    if rng.random() < 0.3:
        v = v.upper()
    return v


def write(name, header, rows):
    SEEDS.mkdir(exist_ok=True)
    with open(SEEDS / name, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    print(f"{name}: {len(rows):,} rows")


# --------------------------------------------------------------------------
# practices
# --------------------------------------------------------------------------
practices, seen = [], set()
while len(practices) < N_PRACTICES:
    specialty = rng.choice(list(SPECIALTIES))
    name = f"{rng.choice(PREFIXES)} {SPECIALTIES[specialty]} {rng.choice(SUFFIXES)}"
    if name in seen:
        continue
    seen.add(name)
    addr = f"{rng.randint(100, 9999)} {rng.choice(STREETS)} {rng.choice(STREET_TYPES)}"
    if rng.random() < 0.6:
        addr += f", Suite {rng.randint(1, 9) * 100}"
    practices.append({
        "id": 100000 + len(practices),
        "name": name,
        "specialty": specialty,
        "address": addr,
        "city": rng.choice(CITIES),
        "state": rng.choice(STATES),
        "zip": f"{rng.randint(501, 99950):05d}",
        "providers": max(1, min(60, int(rng.lognormvariate(1.6, 0.9)))),
        "founded_year": rng.randint(1965, 2024),
        "ehr_vendor": weighted(EHR_VENDORS),
        "domain": f"{slugify(name)}.example",
        "heat": rng.betavariate(1.2, 4.0),  # latent "how much is going on here"
    })

P_HEADER = ["id", "name", "specialty", "address", "city", "state", "zip",
            "providers", "founded_year", "ehr_vendor", "website"]


def practice_row(p, dirty=True):
    name, state, ehr, site = p["name"], p["state"], p["ehr_vendor"], messy_website(p["domain"])
    if dirty:
        if rng.random() < 0.02:
            name = f"  {name.replace(' ', '  ', 1)} "
        if rng.random() < 0.03:
            state = state.lower()
        if rng.random() < 0.03:
            ehr = ""
        if rng.random() < 0.04:
            site = ""
    return [p["id"], name, p["specialty"], p["address"], p["city"], state, p["zip"],
            p["providers"], p["founded_year"], ehr, site]


practice_rows = [practice_row(p) for p in practices]
practice_rows += [practice_row(p) for p in rng.sample(practices, 40)]  # repeated ids
rng.shuffle(practice_rows)
write("practices.csv", P_HEADER, practice_rows)

# --------------------------------------------------------------------------
# signals
# --------------------------------------------------------------------------
ROLES = ["Medical Assistant", "Front Desk Coordinator", "Billing Specialist", "Nurse Practitioner",
         "Practice Manager", "Physician", "Scheduler", "Revenue Cycle Analyst"]
WAIT = ["Waited over an hour past my appointment time.", "Great doctor but the wait times are brutal.",
        "45 minutes in the waiting room, again.", "Hard to get an appointment and long waits when you do."]
BILLING = ["Got billed twice for the same visit.", "Billing office never returns calls.",
           "Surprise bill months later with no explanation.", "Insurance claim was coded wrong three times."]
SOURCES = {"job_posting": ["Indeed", "LinkedIn", "Practice careers page"],
           "new_location": ["Press release", "State license filing"],
           "review_wait_time": ["Google Reviews", "Healthgrades", "Yelp"],
           "review_billing": ["Google Reviews", "Healthgrades", "Yelp"],
           "ehr_contract_end": ["Sales intel", "Public procurement record"]}

signals = []


def add_signal(pid, stype, sdate, event_date, detail):
    signals.append([f"SIG-{len(signals) + 1:06d}", pid, stype, sdate.isoformat(),
                    event_date.isoformat() if event_date else "", rng.choice(SOURCES[stype]), detail])


def observed(heat):
    # busier practices skew recent
    mode = 20 if heat > 0.4 else 180
    return AS_OF - timedelta(days=int(rng.triangular(0, 365, mode)))


for p in practices:
    h, pid = p["heat"], p["id"]
    for _ in range(poisson(h * 8)):
        add_signal(pid, "job_posting", observed(h), None, f"Hiring: {rng.choice(ROLES)}")
    for _ in range(poisson(h * 1.2)):
        add_signal(pid, "new_location", observed(h), None, f"New office announced in {rng.choice(CITIES)}, {p['state']}")
    for _ in range(poisson(h * 6)):
        add_signal(pid, "review_wait_time", observed(h), None, rng.choice(WAIT))
    for _ in range(poisson(h * 5)):
        add_signal(pid, "review_billing", observed(h), None, rng.choice(BILLING))
    if p["ehr_vendor"] not in ("Paper records", "In-house system") and rng.random() < 0.4:
        ends = AS_OF + timedelta(days=rng.randint(-120, 720))
        add_signal(pid, "ehr_contract_end", AS_OF - timedelta(days=rng.randint(0, 300)), ends,
                   f"{p['ehr_vendor']} contract term ends {ends.isoformat()}")

# mess: inconsistent type casing, a few missing dates, re-delivered rows
for row in rng.sample(signals, 400):
    row[2] = rng.choice([row[2].upper(), f" {row[2]} ", row[2].title()])
for row in rng.sample(signals, 60):
    row[3] = ""
signals += [list(r) for r in rng.sample(signals, 300)]
rng.shuffle(signals)
write("signals.csv", ["signal_id", "practice_id", "signal_type", "signal_date", "event_date", "source", "detail"], signals)

# --------------------------------------------------------------------------
# crm_accounts
# --------------------------------------------------------------------------
crm = []


def add_account(p, status, variant, with_site):
    created = AS_OF - timedelta(days=rng.randint(30, 2000))
    crm.append([
        f"ACC-{len(crm) + 1:05d}",
        name_variant(p["name"]) if variant else p["name"],
        address_variant(p["address"]) if variant else p["address"],
        p["city"], p["state"], p["zip"],
        messy_website(p["domain"]) if with_site else "",
        status, rng.choice(OWNERS), created.isoformat(),
    ])


in_crm = rng.sample(practices, 700)
statuses = ["customer"] * 450 + ["prospect"] * 150 + ["churned"] * 100
for p, status in zip(in_crm, statuses):
    add_account(p, status, variant=rng.random() < 0.4, with_site=rng.random() < 0.85)

# same practice entered twice, spelled differently; sometimes a stale status
for p, status in rng.sample(list(zip(in_crm, statuses)), 130):
    dup_status = "prospect" if status == "customer" and rng.random() < 0.3 else status
    add_account(p, dup_status, variant=True, with_site=rng.random() < 0.5)

# accounts that are not in the practice universe at all
for i in range(60):
    fake = {"name": f"{rng.choice(PREFIXES)} Regional Health System {i}", "city": rng.choice(CITIES),
            "address": f"{rng.randint(1, 999)} Hospital Drive", "state": rng.choice(STATES),
            "zip": f"{rng.randint(501, 99950):05d}", "domain": f"healthsystem{i}.example"}
    add_account(fake, rng.choice(["customer", "prospect"]), variant=False, with_site=True)

for row in rng.sample(crm, 30):
    row[7] = rng.choice([row[7].upper(), row[7].title() + " "])
crm += [list(r) for r in rng.sample(crm, 20)]  # exact re-exports
rng.shuffle(crm)
write("crm_accounts.csv", ["account_id", "account_name", "address", "city", "state", "zip",
                           "website", "status", "owner", "created_at"], crm)
