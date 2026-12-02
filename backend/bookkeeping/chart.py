"""The default Arabic chart of accounts, created the first time the module is used."""
from .models import GLAccount

A, L, E, I, X = (GLAccount.ASSET, GLAccount.LIABILITY, GLAccount.EQUITY, GLAccount.INCOME, GLAccount.EXPENSE)

# (code, name, type, parent code, system key)
DEFAULT_CHART = [
    ("1000", "الأصول", A, None, None),
    ("1100", "النقدية", A, "1000", None),
    ("1110", "الصندوق النقدي", A, "1100", "cash"),
    ("1120", "محفظة شام كاش", A, "1100", "shamcash"),
    ("1200", "العملاء (الذمم المدينة)", A, "1000", "ar"),
    ("1300", "المخزون", A, "1000", "inventory"),
    ("2000", "الخصوم", L, None, None),
    ("2100", "الموردون (الذمم الدائنة)", L, "2000", "ap"),
    ("2300", "مستحقات الخدمات والمقاولين", L, "2000", "accrued_services"),
    ("3000", "حقوق الملكية", E, None, None),
    ("3100", "رأس المال والأرصدة الافتتاحية", E, "3000", "capital"),
    ("3200", "الأرباح المرحّلة", E, "3000", "retained"),
    ("3300", "جاري الشركاء والمالك (سحوبات)", E, "3000", "drawings"),
    ("3900", "تسويات حسابات الجملة", E, "3000", "adjustments"),
    ("4000", "الإيرادات", I, None, None),
    ("4100", "مبيعات البضاعة", I, "4000", "sales_goods"),
    ("4200", "إيرادات الخدمات", I, "4000", "sales_services"),
    ("4300", "مردودات المبيعات", I, "4000", "sales_returns"),
    ("4400", "خصومات المبيعات", I, "4000", "sales_discount"),
    ("4500", "إيرادات أخرى", I, "4000", "income_other"),
    ("5000", "المصاريف", X, None, None),
    ("5100", "تكلفة البضاعة المباعة", X, "5000", "cogs"),
    ("5200", "تكلفة الخدمات والمقاولين", X, "5000", "services_cost"),
    ("5300", "المصاريف التشغيلية", X, "5000", None),
    ("5310", "إيجار", X, "5300", "exp_rent"),
    ("5320", "كهرباء ومياه ومرافق", X, "5300", "exp_utilities"),
    ("5330", "رواتب", X, "5300", "exp_salary"),
    ("5340", "تسويق", X, "5300", "exp_marketing"),
    ("5350", "وقود", X, "5300", "exp_fuel"),
    ("5360", "صيانة", X, "5300", "exp_maintenance"),
    ("5390", "مصاريف أخرى", X, "5300", "exp_other"),
]


def ensure_default_chart() -> None:
    """Creates the standard accounts that are missing (by system key / code); never touches existing ones."""
    by_code = {a.code: a for a in GLAccount.objects.all()}
    keys = set(GLAccount.objects.exclude(system_key=None).values_list("system_key", flat=True))
    if GLAccount.objects.exists() and all(k in keys for *_, k in DEFAULT_CHART if k):
        return
    for code, name, type_, parent, key in DEFAULT_CHART:
        if (key and key in keys) or code in by_code:
            continue
        account = GLAccount.objects.create(code=code, name=name, type=type_, system_key=key,
                                           parent=by_code.get(parent) if parent else None)
        by_code[code] = account
