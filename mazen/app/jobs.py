"""The scheduled jobs (what n8n's Schedule Trigger would do).

They run inside the service, so always start it with ONE worker, or every job runs once per worker.
"""

from apscheduler.schedulers.background import BackgroundScheduler

from app.doctors import sync_doctors
from app.follow_up_automation import create_followups, remind_unanswered_checkins, retry_missing_summaries
from app.medication_reminders import reminders_due_now
from app.reminder_format_router import fill_missing_audio
from app.seed import add_future_slots
from app.timeutil import now


def sync_doctors_and_slots() -> None:
    sync_doctors()
    add_future_slots()


def start_jobs() -> BackgroundScheduler:
    scheduler = BackgroundScheduler()
    one_at_a_time = {"max_instances": 1, "coalesce": True}
    immediate = now()

    # Run catch-up right after startup (non-blocking) so waking from sleep doesn't wait up to 5 minutes.
    scheduler.add_job(reminders_due_now, "date", run_date=immediate)
    # On the minute (second 0), so a reminder for 04:01 is sent at 04:01, not up to a minute or two later.
    scheduler.add_job(reminders_due_now, "cron", second=0, **one_at_a_time)
    scheduler.add_job(fill_missing_audio, "interval", minutes=1, next_run_time=immediate, **one_at_a_time)
    scheduler.add_job(create_followups, "interval", minutes=5, next_run_time=immediate, **one_at_a_time)
    scheduler.add_job(remind_unanswered_checkins, "interval", minutes=5, next_run_time=immediate, **one_at_a_time)
    scheduler.add_job(retry_missing_summaries, "interval", minutes=5, next_run_time=immediate, **one_at_a_time)
    scheduler.add_job(add_future_slots, "interval", hours=24, **one_at_a_time)
    # The team's doctors (TEAM_SCHEMA): a doctor the admin adds can be booked within 10 minutes; their slots follow.
    scheduler.add_job(sync_doctors_and_slots, "interval", minutes=10, **one_at_a_time)

    scheduler.start()
    return scheduler
