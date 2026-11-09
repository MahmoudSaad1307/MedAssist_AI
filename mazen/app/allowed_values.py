"""The allowed words from api-contract.md section 2.6. Anything else is rejected with 400 INVALID_INPUT."""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints

Language = Literal["ar", "en"]
TimeOfDay = Literal["morning", "afternoon", "evening", "any"]
AppointmentStatus = Literal["booked", "cancelled", "completed", "missed"]
ReminderFormat = Literal["text", "visual", "audio"]
ReminderType = Literal["appointment", "medication", "followup"]
ReminderStatus = Literal["pending", "sent", "acknowledged", "snoozed", "dismissed"]
ReminderAction = Literal["taken", "snooze", "dismiss", "confirm"]
ReminderIcon = Literal["pill", "calendar", "heart", "clipboard"]
FollowupStatus = Literal["pending", "answered", "expired"]
Trend = Literal["improving", "same", "worsening", "unknown"]
InputMethod = Literal["text", "choice", "voice"]
AnswerChoice = Literal["better", "same", "worse"]

Id = Annotated[str, Field(min_length=1)]
ClockTime = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]  # 24-hour HH:MM
