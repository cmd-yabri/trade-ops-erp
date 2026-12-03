"""Money of a document line, shared by sales, offers, purchases and their returns.

Lines are stored per base unit (piece). A line typed in packs ("50 cartons at 8.00") keeps the piece price
rounded to 4 places (8 / 24 = 0.3333), and 1200 x 0.3333 = 399.96, not the 400.00 the customer agreed to.
So a packed line is priced per pack: the pack price is whole cents (0.3333 x 24 = 7.9992 -> 8.00, exact for
packs under 100 pieces) and the money is packs x pack price.
"""
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
ONE = Decimal("1")


def line_amount(quantity, unit_price, pack_factor=ONE) -> Decimal:
    quantity, unit_price = Decimal(quantity), Decimal(unit_price)
    factor = Decimal(pack_factor or ONE)
    if factor > ONE:
        pack_price = (unit_price * factor).quantize(CENT, rounding=ROUND_HALF_UP)
        return (quantity / factor * pack_price).quantize(CENT, rounding=ROUND_HALF_UP)
    return (quantity * unit_price).quantize(CENT, rounding=ROUND_HALF_UP)
