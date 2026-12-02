"""Interpret observed Nebula activation text using UK wall-clock time."""

from dataclasses import dataclass
from datetime import datetime, timezone
import re
from zoneinfo import ZoneInfo


LONDON = ZoneInfo("Europe/London")
DATED_SETTING = re.compile(
    r"Date start on (\d{2}/\d{2}/\d{4} \d{2}:\d{2}) and end on "
    r"(\d{2}/\d{2}/\d{4} \d{2}:\d{2})",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Activation:
    status: str
    start: datetime | None = None
    end: datetime | None = None
    open_ended: bool = False


def _uk_instant(text: str) -> datetime:
    wall_time = datetime.strptime(text, "%d/%m/%Y %H:%M")
    candidates = set()
    for fold in (0, 1):
        utc = wall_time.replace(tzinfo=LONDON, fold=fold).astimezone(timezone.utc)
        if utc.astimezone(LONDON).replace(tzinfo=None) == wall_time:
            candidates.add(utc)
    if len(candidates) != 1:
        raise ValueError("Activation time is ambiguous or does not exist in Europe/London")
    return candidates.pop()


def parse_activation(raw: str, now: datetime) -> Activation:
    if now.utcoffset() is None:
        raise ValueError("An aware verification time is required")
    text = " ".join(raw.split())
    if text.casefold() == "on":
        return Activation("active", open_ended=True)
    if text.casefold() == "off":
        return Activation("inactive")
    dates = DATED_SETTING.fullmatch(text)
    if not dates:
        return Activation("review")
    try:
        start, end = map(_uk_instant, dates.groups())
    except ValueError:
        return Activation("review")
    if end < start:
        return Activation("review")
    # Nebula displays minute precision. An end time of 23:59 includes that minute.
    status = "upcoming" if now < start else "expired" if now.replace(second=0, microsecond=0) > end else "active"
    return Activation(status, start, end)
