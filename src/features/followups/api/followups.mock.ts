import type { FollowupsApi } from './followups.api';
import type {
  FollowupCheckin,
  GetFollowupRequest,
  SubmitFollowupRequest,
  SubmitFollowupResponse,
  ListDoctorFollowupsRequest,
  ListDoctorFollowupsResponse,
  ApprovalRequest,
  ApprovalResponse,
  TranscribeRequest,
  TranscribeResponse,
  DoctorFollowupItem,
} from '../models/followup';
import {
  INITIAL_FOLLOWUP_CHECKIN,
  INITIAL_DOCTOR_FOLLOWUPS,
} from '../mocks/followups.data';
import { ApiError } from '@/core/api/api-error';

class FollowupsMockApi implements FollowupsApi {
  private checkin: FollowupCheckin = { ...INITIAL_FOLLOWUP_CHECKIN };
  private doctorItems: DoctorFollowupItem[] = [...INITIAL_DOCTOR_FOLLOWUPS];

  async getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin> {
    if (req.followup_id && req.followup_id !== this.checkin.followup_id) {
      throw new ApiError(
        404,
        'NOT_FOUND',
        `Follow-up ${req.followup_id} was not found.`
      );
    }

    if (this.checkin.status === 'expired') {
      throw new ApiError(
        410,
        'FOLLOWUP_EXPIRED',
        'This follow-up check-in has expired and can no longer be answered.'
      );
    }

    if (this.checkin.status === 'answered') {
      throw new ApiError(
        409,
        'FOLLOWUP_ALREADY_ANSWERED',
        'You have already submitted your answers for this follow-up.'
      );
    }

    return { ...this.checkin };
  }

  async submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse> {
    if (this.checkin.status === 'answered') {
      throw new ApiError(
        409,
        'FOLLOWUP_ALREADY_ANSWERED',
        'This follow-up check-in has already been completed.'
      );
    }

    if (this.checkin.status === 'expired') {
      throw new ApiError(
        410,
        'FOLLOWUP_EXPIRED',
        'This follow-up has expired.'
      );
    }

    this.checkin.status = 'answered';

    // Find choice answer to determine trend
    const q1Answer = req.answers.find((a) => a.question_id === 'q1')?.choice;
    const q2Answer = req.answers.find((a) => a.question_id === 'q2')?.text;

    let trend: DoctorFollowupItem['trend'] = 'same';
    let flagged = false;
    let flagReason: string | null = null;

    if (q1Answer === 'worse') {
      trend = 'worsening';
      flagged = true;
      flagReason = 'Patient reports worsening symptoms post-visit';
    } else if (q1Answer === 'better') {
      trend = 'improving';
    }

    // Add or update to doctor list
    const newDoctorItem: DoctorFollowupItem = {
      followup_id: req.followup_id,
      patient_id: req.patient_id,
      patient_name: 'Demo Patient One',
      answered_at: new Date().toISOString(),
      trend,
      flagged,
      flag_reason: flagReason,
      ai_summary: q2Answer
        ? `Patient reports feeling ${q1Answer || 'same'}. Additional comments: "${q2Answer}".`
        : `Patient reports feeling ${q1Answer || 'same'}.`,
      approval_status: 'draft',
    };

    const existingIndex = this.doctorItems.findIndex(
      (item) => item.followup_id === req.followup_id
    );
    if (existingIndex >= 0) {
      this.doctorItems[existingIndex] = newDoctorItem;
    } else {
      this.doctorItems.unshift(newDoctorItem);
    }

    return {
      followup_id: req.followup_id,
      status: 'answered',
      confirmation_message:
        req.language === 'ar'
          ? 'شكراً لك. سيراجع طبيبك إجاباتك.'
          : 'Thank you. Your doctor will review your answers.',
    };
  }

  async listDoctorFollowups(
    req: ListDoctorFollowupsRequest
  ): Promise<ListDoctorFollowupsResponse> {
    let items = [...this.doctorItems];

    if (req.status) {
      // The mock's check-ins keep no status: answered ones have an answer time, and none has expired.
      items = items.filter((item) =>
        req.status === 'answered' ? item.answered_at !== null : req.status === 'pending' && item.answered_at === null
      );
    }

    if (req.flagged_only) {
      items = items.filter((item) => item.flagged);
    }

    // Flagged rows FIRST per prompt specification
    items.sort((a, b) => {
      if (a.flagged && !b.flagged) return -1;
      if (!a.flagged && b.flagged) return 1;
      return new Date(b.answered_at ?? 0).getTime() - new Date(a.answered_at ?? 0).getTime();
    });

    if (req.limit && req.limit > 0) {
      items = items.slice(0, req.limit);
    }

    return {
      items,
      total: items.length,
    };
  }

  async approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse> {
    const itemIndex = this.doctorItems.findIndex(
      (item) => item.followup_id === req.entity_id
    );

    const found = this.doctorItems[itemIndex];
    // Like the service: only a summary can be reviewed, so not before the patient answers and the AI summarises.
    if (found && !found.ai_summary) {
      throw new ApiError(400, 'INVALID_INPUT', 'Invalid input', ['entity_id: this check-in has no summary to review yet']);
    }

    if (itemIndex >= 0) {
      const current = this.doctorItems[itemIndex]!;
      this.doctorItems[itemIndex] = {
        ...current,
        approval_status: req.decision === 'approve' ? 'approved' : 'rejected',
        ai_summary:
          req.decision === 'edit' && req.edited_fields && typeof req.edited_fields['summary'] === 'string'
            ? req.edited_fields['summary']
            : current.ai_summary,
      };
    }

    return {
      entity_type: req.entity_type,
      entity_id: req.entity_id,
      review_status: req.decision === 'approve' ? 'approved' : 'rejected',
      reviewed_by: req.reviewer_id,
      reviewed_at: new Date().toISOString(),
    };
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    // S6 mock response matching contract
    return {
      transcript:
        req.language === 'ar'
          ? 'الألم لا يزال مستمراً أثناء الليل وصعوبة في النوم'
          : 'The pain is still there at night and I have trouble sleeping',
      language: req.language,
      duration_seconds: 3.4,
    };
  }
}

export const followupsMockApi = new FollowupsMockApi();
