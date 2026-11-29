import asyncio
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from jarvis_business import owner_allowed, handle_business_message, format_report

class Message:
    def __init__(self, uid=123, chat=123, kind="private", text="/business"):
        self.from_user=SimpleNamespace(id=uid,is_bot=False)
        self.chat=SimpleNamespace(id=chat,type=kind)
        self.text=text
        self.replies=[]
    async def reply_text(self, text, **kwargs):
        self.replies.append(text)

class BusinessTests(unittest.TestCase):
    def test_owner(self):
        self.assertTrue(owner_allowed(Message(),"123"))
        for msg in [Message(uid=456),Message(chat=456),Message(kind="group")]:
            self.assertFalse(owner_allowed(msg,"123"))
        self.assertFalse(owner_allowed(Message(),None))

    def test_disabled_and_unauthorized_no_request(self):
        with patch.dict(os.environ,{"JARVIS_OWNER_TELEGRAM_ID":"123","JARVIS_BUSINESS_ENABLED":"0"}):
            with patch("jarvis_business.fetch_overview") as fetch:
                other=Message(uid=456)
                self.assertTrue(asyncio.run(handle_business_message(other)))
                self.assertFalse(other.replies)
                owner=Message()
                self.assertTrue(asyncio.run(handle_business_message(owner)))
                self.assertIn("отключён",owner.replies[0])
                fetch.assert_not_called()

    def test_report(self):
        data={"businessDate":"2026-11-30","observedAt":"2026-11-29T21:00:00Z",
              "sales":{"value":None,"ozonAccruals":{"status":"observed","value":-101}},
              "stock":{"value":None,"status":"partial","positiveUnits":4,"negativeUnits":1},
              "production":{"status":"observed"},
              "sewingQueue":{"status":"unavailable","value":None},
              "problems":[{"kind":"data_quality","action":"Проверить данные"}]}
        report=format_report(data,"/director")
        self.assertIn("-1.01",report)
        self.assertIn("Продажи за день: Н/Д",report)
        self.assertIn("пошиве, шт.: Н/Д",report)
        self.assertIn("не доказывают убытки",report)

if __name__=="__main__":
    unittest.main()
