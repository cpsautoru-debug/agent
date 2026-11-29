"""Adapter for the existing OpenJarvis Telegram handler; disabled by default."""
import asyncio
import os
import re

from jarvis_overview_probe import fetch_overview

COMMANDS = {"/business", "/sales", "/stock", "/production", "/problems", "/director"}
_LOCK = asyncio.Lock()

def owner_allowed(message, owner_id):
    user = getattr(message, "from_user", None)
    chat = getattr(message, "chat", None)
    if not isinstance(owner_id, str) or not re.fullmatch(r"[1-9][0-9]{0,19}", owner_id):
        return False
    return (user is not None and chat is not None
            and getattr(user, "is_bot", True) is False
            and getattr(chat, "type", None) == "private"
            and str(getattr(user, "id", "")) == owner_id
            and str(getattr(chat, "id", "")) == owner_id)

def amount(value):
    return str(value) if type(value) is int else "Н/Д"

def format_report(data, command):
    sales = data["sales"]
    stock = data["stock"]
    production = data["production"]
    sewing = data["sewingQueue"]
    accruals = sales.get("ozonAccruals") or {}
    lines = ["АвтоСклад63 — сводка", "Бизнес-дата: " + str(data["businessDate"]),
             "Время запроса (UTC): " + str(data["observedAt"])]
    if command in {"/business", "/sales", "/director"}:
        lines += ["", "Продажи за день: Н/Д (нет полного подтверждения)."]
        if accruals.get("status") == "observed" and type(accruals.get("value")) is int:
            rub, kop = divmod(abs(accruals["value"]), 100)
            sign = "-" if accruals["value"] < 0 else ""
            lines.append(f"Начисления Ozon: {sign}{rub}.{kop:02d} ₽. Это не продажи и не прибыль.")
    if command in {"/business", "/stock", "/director"}:
        lines += ["", "Полный остаток готовой продукции: Н/Д."]
        if stock.get("status") == "partial":
            lines += ["Выбранные категории одного склада (не весь склад):",
                      "Положительные остатки: " + amount(stock.get("positiveUnits")),
                      "Отрицательные остатки: " + amount(stock.get("negativeUnits"))]
    if command in {"/business", "/production", "/director"}:
        lines += ["", "Подтверждённая потребность в пошиве, шт.: " +
                  (amount(sewing.get("value")) if sewing.get("status") == "verified" else "Н/Д"),
                  "Монитор производства: " + str(production.get("status", "unavailable")),
                  "Это не количество текущих производственных заданий."]
    if command in {"/business", "/problems", "/director"}:
        lines += ["", "До трёх замечаний по качеству данных:"]
        for problem in data.get("problems", [])[:3]:
            if problem.get("kind") == "data_quality":
                lines.append("• " + str(problem.get("action", ""))[:200])
        lines.append("Замечания не доказывают убытки или дефицит.")
    return "\n".join(lines)[:3500]

async def handle_business_message(message):
    # Call before LLM dispatch, with the original Telegram Message, not transcribed audio.
    command = (getattr(message, "text", None) or "").strip()
    if command not in COMMANDS:
        return False
    # Consume recognized commands silently for everyone except the explicit owner.
    if not owner_allowed(message, os.environ.get("JARVIS_OWNER_TELEGRAM_ID")):
        return True
    if os.environ.get("JARVIS_BUSINESS_ENABLED") != "1":
        await message.reply_text("Бизнес-доступ отключён.")
        return True
    if _LOCK.locked():
        await message.reply_text("Запрос уже выполняется.")
        return True
    async with _LOCK:
        try:
            data = await asyncio.to_thread(fetch_overview, os.environ.get("JARVIS_OVERVIEW_SECRET", ""))
            report = format_report(data, command)
        except Exception:
            report = "Не удалось получить подтверждённые данные онлайн-офиса."
        await message.reply_text(report, parse_mode=None)
    return True
