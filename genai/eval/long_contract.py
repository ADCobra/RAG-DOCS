"""A long contract whose worst terms are split between its first and last pages.

Each planted risk needs two clauses, about 50 pages apart, and neither one gives
it away alone. In between are 24 site schedules, as real contracts of this kind
have. The labels are in linked_labels.json. To read it as a PDF:

    uv run python -m eval.long_contract contract.pdf
"""

import sys
from pathlib import Path

TERMS = """Facilities Management Agreement

This agreement is between Norwick Property Services Ltd ("Supplier") and Harbour Foods Group ("Customer"). The Supplier will clean, maintain and look after the Customer's buildings listed in Schedules 1 to 24 (each a "Site").

1. The services

1.1 The Supplier will provide the cleaning, maintenance, waste and grounds services described in the schedule for each Site (the "Services").

1.2 The Supplier will use trained staff who have passed a background check and who wear a uniform with a name badge.

1.3 The Supplier will name one contract manager, who will meet the Customer every 3 months to go through the quality of the Services.

1.4 The Customer will give the Supplier access to each Site during the hours in its schedule, and a locked room for materials.

2. Term

2.1 This agreement starts on 1 June 2026 and runs for an initial term of 60 months (the "Initial Term").

2.2 It then renews for further terms of 12 months, unless the Customer gives notice at least 60 days before the end of the current term.

2.3 The parties will review the list of Sites once a year. A Site may be added or removed if both agree in writing.
---
3. Fees

3.1 The Customer will pay a management fee of 4,200 pounds a month.

3.2 Materials and spare parts are charged at the price that the Supplier paid for them, with a copy of the receipt.

3.3 The fees are fixed for the first 24 months. After that they may rise once a year by no more than the change in the consumer price index.

3.4 Invoices are sent at the end of each month and are due within 30 days of the invoice date.

3.5 Late payments carry interest at 2 percent a year above the Bank of England base rate.

4. Standards

4.1 The Supplier will meet the standards in the schedule for each Site and will put right poor work without charge.

4.2 The Supplier will send an engineer to an emergency within 1 Working Day. An emergency is a fault that puts people in danger or stops a Site from operating.

4.3 The Supplier will keep a record of each visit and will show it to the Customer when asked.

4.4 The Customer may inspect the Services at any time and will report its findings to the contract manager.
---
5. Staff and subcontractors

5.1 The Supplier may use subcontractors for window cleaning, waste collection and pest control, and will tell the Customer who they are.

5.2 Each party will follow the law on health and safety, working time and equal treatment.

5.3 The Supplier will replace a member of staff when the Customer has a fair reason for asking.

6. Insurance

6.1 The Supplier will keep public liability insurance of at least 5,000,000 pounds and employer's liability insurance as the law requires.

7. Responsibility

7.1 The Supplier is liable for loss or damage caused by its staff, up to 2,000,000 pounds for each event.

7.2 The Customer is liable for loss or damage that it causes to the Supplier's equipment, up to the cost of replacing it.

7.3 Nothing in this agreement limits liability for death or injury caused by carelessness, or for fraud.

8. Confidentiality and data

8.1 Each party will keep the other's confidential information secret and use it only to carry out this agreement.

8.2 Each party will follow data protection law and will tell the other within 72 hours if it loses the other's personal data.
---
9. Ending the agreement

9.1 The Customer may end this agreement at any time by giving 90 days' written notice.

9.2 The Supplier may end this agreement by giving 6 months' written notice, but not during the first 12 months.

9.3 Either party may end this agreement at once if the other becomes insolvent, or commits a serious breach and does not put it right within 30 days of being told.

9.4 When this agreement ends the Supplier will return keys, passes, drawings and records within 14 days, and will help a new supplier to take over.

10. General

10.1 Neither party may transfer this agreement without the written consent of the other, which will not be unreasonably withheld.

10.2 A change to this agreement counts only when both parties have signed it.

10.3 The schedules are part of this agreement.

10.4 This agreement is governed by the law of England and Wales, and the courts of England and Wales will hear any dispute."""

SITES = [
    ("Bakery", "Hull", 4200, "05:00", "22:00", "ovens and proving rooms"),
    ("Cold store", "Grimsby", 9600, "04:00", "20:00", "blast freezers and loading docks"),
    ("Packing hall", "Lincoln", 7100, "06:00", "22:00", "conveyors and labelling lines"),
    ("Head office", "Leeds", 3900, "07:30", "19:00", "meeting rooms and the staff kitchen"),
    ("Dairy", "Skipton", 5400, "03:30", "18:00", "pasteurisers and bottling lines"),
    ("Shop", "York", 640, "08:00", "20:00", "chilled counters and the shop floor"),
    ("Distribution depot", "Doncaster", 12800, "00:00", "24:00", "racking aisles and vehicle bays"),
    ("Fish market hall", "Whitby", 2300, "03:00", "13:00", "filleting tables and ice machines"),
    ("Test kitchen", "Sheffield", 780, "08:00", "18:00", "ovens, hobs and extraction hoods"),
    ("Mill", "Gainsborough", 6100, "06:00", "18:00", "grain silos and roller stands"),
    ("Shop", "Durham", 590, "08:00", "20:00", "chilled counters and the shop floor"),
    ("Cannery", "Boston", 8800, "05:00", "23:00", "retorts and seaming machines"),
    ("Orchard store", "Wisbech", 5000, "06:00", "17:00", "controlled atmosphere rooms"),
    ("Smokehouse", "Craster", 1100, "05:00", "16:00", "smoking kilns and hanging rails"),
    ("Distribution depot", "Wakefield", 11900, "00:00", "24:00", "racking aisles and vehicle bays"),
    ("Laboratory", "Harrogate", 900, "07:00", "19:00", "fume cupboards and sample fridges"),
    ("Shop", "Beverley", 560, "08:30", "19:00", "chilled counters and the shop floor"),
    ("Brewery", "Masham", 4700, "05:00", "21:00", "fermenting vessels and the cask line"),
    ("Training centre", "Selby", 2100, "08:00", "18:00", "classrooms and the practice kitchen"),
    ("Cold store", "Scunthorpe", 8700, "04:00", "20:00", "blast freezers and loading docks"),
    ("Egg packing station", "Thirsk", 3300, "05:30", "17:00", "grading machines and wash tunnels"),
    ("Shop", "Ripon", 610, "08:00", "19:30", "chilled counters and the shop floor"),
    ("Vegetable wash plant", "Spalding", 7600, "05:00", "21:00", "wash tanks and optical sorters"),
    ("Archive store", "Goole", 1700, "09:00", "17:00", "shelving bays and the reading room"),
]

FLOORS = ["resin", "tile", "sealed concrete", "vinyl"]
MANAGERS = ["site manager", "shift lead", "operations manager", "duty manager", "warehouse manager"]


def _site(number: int, site: tuple) -> str:
    kind, town, area, opens, closes, equipment = site
    floor, manager = FLOORS[number % 4], MANAGERS[number % 5]
    staff, visits, bins = 2 + number % 5, 3 + number % 4, 2 + number % 6
    windows, filters, water = 4 + number % 9, 1 + number % 3, 2 + number % 5
    lamps, gutters, gates = 10 + 5 * (number % 6), 2 + number % 2, 1 + number % 4
    return f"""Schedule {number}: {kind}, {town}

1.1 The Site is the {kind.lower()} in {town}, with a floor area of {area:,} square metres. It is open from {opens} to {closes}, and the {manager} is the Customer's contact there.

1.2 A team of {staff} cleaners will visit {visits} times a week. They will wash the {floor} floors, clean the {equipment}, and empty the bins in the offices and rest rooms.

1.3 Changing rooms, toilets and hand basins are cleaned on every visit and checked against a list that hangs behind the door. The {manager} signs the list on the last visit of each week.

1.4 Windows are cleaned inside and out every {windows} weeks. High windows are cleaned from a platform, and the area below is closed off while the work is done.

1.5 The Supplier will inspect the heating and ventilation twice a year and will change the air filters every {filters + 2} months. Used filters are sealed in bags before they are carried through the building.

1.6 Hot and cold water outlets are tested every {water} months, and the results are written in the water log. An outlet that fails the test is taken out of use, flushed and tested again.
---
1.7 Waste is collected {bins} times a week. Food waste, cardboard, plastic film and glass are kept apart, and the containers are washed after each collection.

1.8 Up to {lamps} lamps are replaced in each round of maintenance. Emergency lighting is tested every month and run for its full duration once a year.

1.9 The Supplier will sweep the yard, clear the gutters {gutters} times a year, and spread grit before 06:00 when frost is forecast. The {gates} vehicle gate{"s are" if gates > 1 else " is"} greased and checked each spring.

1.10 Pest control visits take place every {6 + number % 3} weeks. The map of bait stations is kept with the visitor book, and any sign of pests is reported to the {manager} on the same day.

1.11 Chemicals are stored in a locked cupboard with their safety sheets. Only food-safe products are used near the {equipment}, and surfaces are rinsed with drinking water afterwards.

1.12 The {manager} will walk round with the Supplier's team leader on the first {["Monday", "Tuesday", "Wednesday"][number % 3]} of the month. They score each area from 1 to 5, and an area that scores below 3 is cleaned again within 2 days."""


CLOSING = """Schedule 25: Charging rules

1.1 Each invoice shows the period it covers, the materials used and the name of the contract manager.

1.2 The management fee is charged separately for each Site.

1.3 The Supplier may add a compliance charge of up to 18 percent to any invoice when its own costs change.

1.4 The Customer may hold back an amount that it disputes in good faith until the dispute is settled, and pays the rest of the invoice on time.

1.5 If this agreement ends before the end of the Initial Term, all fees for the rest of the Initial Term become payable at once.

1.6 Credits for missed visits are set against the next invoice.
---
Schedule 26: Administration

1.1 Notices are sent by post or email to the addresses that the parties give each other, and are copied to the contract manager.

1.2 A notice from the Customer takes effect on the day that the Supplier confirms in writing that it has received it.

1.3 "Working Day" means a Tuesday, Wednesday or Thursday that is not a public holiday.

1.4 The Supplier will send the Customer proof of its insurance every January, and at once if the cover changes.

1.5 The duties about confidential information last for 3 years after this agreement ends. They do not cover information that is public or that the law requires a party to disclose.

1.6 Meetings may be held by video call. The Supplier writes a short note of each meeting and sends it within 5 days.
---
Schedule 27: Events outside the schedule of work

1.1 The Supplier will tell the Customer as soon as it knows that a visit will be missed, and will offer another time in the same week.

1.2 Staff shortages, human error, equipment failure and delays are Excluded Events. The Supplier is not liable for loss or damage that results from an Excluded Event.

1.3 If a Site is closed for building work, the visits planned for that time are moved to other Sites or added to later weeks.

1.4 The parties will practise the evacuation plan of each Site once a year, together with the fire service where it wishes to take part."""


def build() -> str:
    """The contract as Markdown, with '---' between pages."""
    sites = [_site(number, site) for number, site in enumerate(SITES, start=1)]
    return "\n---\n".join([TERMS, *sites, CLOSING])


if __name__ == "__main__":
    from samples.build import render

    Path(sys.argv[1]).write_bytes(render(build()))
