"""Print options (logo, paper, colour, font, footer) stored on the company profile."""
from rest_framework.test import APIClient

from .tests import Base

PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg=="


class PrintOptionsTests(Base):
    def put(self, client, data):
        return client.put("/api/system/company/", data, format="json")

    def test_defaults(self):
        data = self.client.get("/api/system/company/").data
        self.assertEqual((data["print_paper"], data["print_font"], data["print_accent"], data["print_logo"]), ("A4", "medium", "", ""))

    def test_admin_saves_all_options_and_staff_reads_them(self):
        res = self.put(self.client, {"print_logo": PNG, "print_paper": "RECEIPT", "print_accent": "#0d9488",
                                     "print_font": "large", "print_footer": "شكراً لزيارتكم"})
        self.assertEqual(res.status_code, 200, res.content)
        staff = self.login(self.staff, APIClient())
        got = staff.get("/api/system/company/").data
        self.assertEqual((got["print_paper"], got["print_accent"], got["print_logo"]), ("RECEIPT", "#0d9488", PNG))
        self.assertEqual(self.put(staff, {"print_paper": "A5"}).status_code, 403)

    def test_bad_values_are_refused(self):
        for bad in ({"print_paper": "A0"}, {"print_font": "huge"}, {"print_accent": "red"},
                    {"print_logo": "http://evil.example/x.png"}, {"print_logo": "data:text/html;base64,AAAA"},
                    {"print_logo": "data:image/png;base64," + "A" * 800_000}):
            self.assertEqual(self.put(self.client, bad).status_code, 400, bad)

    def test_logo_can_be_removed(self):
        self.put(self.client, {"print_logo": PNG})
        self.assertEqual(self.put(self.client, {"print_logo": ""}).data["print_logo"], "")
