"""The scheduled jobs (what n8n's Schedule Trigger would do).

They run inside the service, so always start it with ONE worker, or every job runs once per worker.
"""

from apscheduler.schedulers.background import BackgroundScheduler

from app.follow_up_automation import create_followups, remind_unanswered_checkins, retry_missing_summaries
from app.medication_reminders import generate_medication_reminders, send_due_reminders
from app.reminder_format_router import fill_missing_audio
from app.seed import add_future_slots


def start_jobs() -> BackgroundScheduler:
    scheduler = BackgroundScheduler()
    one_at_a_time = {"max_instances": 1, "coalesce": True}

    scheduler.add_job(generate_medication_reminders, "interval", minutes=1, **one_at_a_time)
    scheduler.add_job(fill_missing_audio, "interval", minutes=1, **one_at_a_time)
    scheduler.add_job(send_due_reminders, "interval", minutes=1, **one_at_a_time)
    scheduler.add_job(create_followups, "interval", minutes=5, **one_at_a_time)
    scheduler.add_job(remind_unanswered_checkins, "interval", minutes=5, **one_at_a_time)
    scheduler.add_job(retry_missing_summaries, "interval", minutes=5, **one_at_a_time)
    scheduler.add_job(add_future_slots, "interval", hours=24, **one_at_a_time)

    scheduler.start()
    return scheduler
