"""Chart of accounts, manual journal entries and fiscal years.

Entries made by the app itself (sales, purchases, payments, expenses ...) are NOT stored: they are derived from
the source documents every time (see engine.py), so editing or deleting a document can never leave the books
behind. Only manual entries and year-closing entries are stored here.
"""
from datetime import date
from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models

ZERO = Decimal("0")


class GLAccount(models.Model):
    ASSET, LIABILITY, EQUITY, INCOME, EXPENSE = "ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"
    TYPES = [(ASSET, "Asset"), (LIABILITY, "Liability"), (EQUITY, "Equity"), (INCOME, "Income"), (EXPENSE, "Expense")]
    DEBIT_TYPES = (ASSET, EXPENSE)  # their normal balance is a debit
    PROFIT_TYPES = (INCOME, EXPENSE)  # these restart from zero every fiscal year

    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=150)
    type = models.CharField(max_length=10, choices=TYPES)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="children")
    # Accounts the app posts to by itself are found by this key, so the owner may rename or recode them.
    system_key = models.CharField(max_length=30, unique=True, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["code"]
        db_table = "gl_account"

    @property
    def debit_normal(self) -> bool:
        return self.type in self.DEBIT_TYPES

    def __str__(self):
        return f"{self.code} {self.name}"


class FiscalYear(models.Model):
    name = models.CharField(max_length=60)
    start = models.DateField()
    end = models.DateField()
    is_closed = models.BooleanField(default=False)
    closed_at = models.DateTimeField(null=True, blank=True)
    # profit (or loss) of the year moved to retained earnings when it was closed
    closing_profit = models.DecimalField(max_digits=16, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ["start"]
        db_table = "gl_fiscal_year"


class JournalEntry(models.Model):
    MANUAL, CLOSING = "MANUAL", "CLOSING"
    date = models.DateField(default=date.today)
    memo = models.CharField(max_length=300)
    kind = models.CharField(max_length=10, default=MANUAL, choices=[(MANUAL, "Manual"), (CLOSING, "Closing")])
    fiscal_year = models.ForeignKey(FiscalYear, null=True, blank=True, on_delete=models.SET_NULL, related_name="closing_entries")
    created_by = models.CharField(max_length=150, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "gl_entry"
        ordering = ["date", "id"]

    @property
    def number(self) -> str:
        return f"JV-{self.pk}"


class JournalLine(models.Model):
    entry = models.ForeignKey(JournalEntry, related_name="lines", on_delete=models.CASCADE)
    account = models.ForeignKey(GLAccount, on_delete=models.PROTECT, related_name="lines")
    debit = models.DecimalField(max_digits=16, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)])
    credit = models.DecimalField(max_digits=16, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)])
    note = models.CharField(max_length=300, blank=True)

    class Meta:
        db_table = "gl_line"
        constraints = [
            models.CheckConstraint(condition=models.Q(debit__gte=0) & models.Q(credit__gte=0), name="gl_line_not_negative"),
            models.CheckConstraint(condition=~(models.Q(debit__gt=0) & models.Q(credit__gt=0)), name="gl_line_one_side"),
        ]
